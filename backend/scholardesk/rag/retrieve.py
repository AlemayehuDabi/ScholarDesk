"""Hybrid retrieval (IMPLEMENTATION §8.2): vector top-k + FTS5 BM25 top-k, merged with Reciprocal Rank
Fusion. Scope filters limit the search to one document, a collection, a project or the whole library."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any

import numpy as np

from scholardesk.api.deps import AppContext
from scholardesk.embeddings import pack

K_EACH = 20
RRF_K = 60
EXACT_SCOPE_LIMIT = 20000  # scoped searches below this many chunks are scored exactly in numpy
TOP_BY_TIER = {"lite": 6, "standard": 8, "pro": 10}
_TOKEN = re.compile(r"\w+", re.UNICODE)
_STOP = {
    "the",
    "a",
    "an",
    "of",
    "and",
    "or",
    "to",
    "in",
    "on",
    "is",
    "are",
    "was",
    "what",
    "which",
    "how",
    "do",
    "does",
    "between",
    "difference",
    "about",
    "for",
    "with",
    "le",
    "la",
    "les",
    "de",
    "des",
    "du",
    "un",
    "une",
    "et",
    "est",
    "que",
    "qui",
    "quoi",
    "quelle",
    "quel",
    "dans",
    "pour",
    "في",
    "من",
    "ما",
    "هو",
    "هي",
    "على",
    "عن",
    "إلى",
}


@dataclass
class Scope:
    doc_ids: list[str] | None = None
    collection_id: str | None = None
    project_id: str | None = None
    # Knowledge packs to ground in as well: ids, or ["*"] for every installed pack.
    pack_ids: list[str] | None = None
    library: bool = True  # False: answer from the packs only

    @classmethod
    def from_json(cls, data: dict[str, Any] | None) -> Scope:
        d = data or {}
        return cls(
            d.get("doc_ids") or ([d["doc_id"]] if d.get("doc_id") else None),
            d.get("collection_id"),
            d.get("project_id"),
            d.get("pack_ids") or None,
            d.get("library", True) is not False,
        )


@dataclass
class Hit:
    chunk_id: str
    doc_id: str
    doc_title: str
    text: str
    page_start: int | None
    page_end: int | None
    slide: int | None
    heading_path: str
    boxes: list[dict[str, Any]]
    score: float = 0.0
    similarity: float = 0.0
    sources: list[str] = field(default_factory=list)
    # Set for passages that come from an offline knowledge pack instead of the user's library.
    pack_id: str | None = None
    pack_title: str | None = None
    article_path: str | None = None


@dataclass
class Retrieval:
    hits: list[Hit]
    grounded: bool
    max_similarity: float
    lexical_overlap: float


def content_tokens(text: str) -> list[str]:
    return [t for t in (m.lower() for m in _TOKEN.findall(text)) if t not in _STOP and len(t) > 1]


def fts_query(text: str) -> str | None:
    toks = list(dict.fromkeys(content_tokens(text)))[:24]
    return " OR ".join(f'"{t}"' for t in toks) if toks else None


def resolve_scope(ctx: AppContext, scope: Scope) -> list[str] | None:
    """Doc ids in scope (ready docs only), or None meaning the whole library."""
    if scope.doc_ids:
        ph = ",".join("?" * len(scope.doc_ids))
        return [
            r["id"]
            for r in ctx.db.query(
                f"SELECT id FROM library_docs WHERE status='ready' AND id IN ({ph})", scope.doc_ids
            )
        ]
    if scope.collection_id:
        return [
            r["id"]
            for r in ctx.db.query(
                "SELECT d.id FROM library_docs d JOIN collection_docs cd ON cd.doc_id=d.id WHERE d.status='ready' AND cd.collection_id=?",
                (scope.collection_id,),
            )
        ]
    if scope.project_id:
        return [
            r["id"]
            for r in ctx.db.query(
                "SELECT DISTINCT d.id FROM library_docs d JOIN collection_docs cd ON cd.doc_id=d.id JOIN collections c ON c.id=cd.collection_id "
                "WHERE d.status='ready' AND c.project_id=?",
                (scope.project_id,),
            )
        ]
    return None


def _vector_ranking(
    ctx: AppContext, qvec: list[float], doc_ids: list[str] | None
) -> list[tuple[str, float]]:
    """(chunk_id, cosine) best first."""
    if not ctx.db.vec_loaded:
        return []
    q = np.asarray(qvec, dtype=np.float32)
    if doc_ids is None:
        rows = ctx.db.query(
            "SELECT chunk_id FROM chunk_vecs WHERE embedding MATCH ? AND k=?", (pack(qvec), K_EACH)
        )
        ids = [r["chunk_id"] for r in rows]
    else:
        ph = ",".join("?" * len(doc_ids))
        row = (
            ctx.db.one(f"SELECT COUNT(*) AS n FROM chunks WHERE doc_id IN ({ph})", doc_ids)
            if doc_ids
            else None
        )
        count = int(row["n"]) if row else 0
        if count == 0:
            return []
        if count > EXACT_SCOPE_LIMIT:  # huge scope: KNN over-fetch then filter
            rows = ctx.db.query(
                "SELECT chunk_id FROM chunk_vecs WHERE embedding MATCH ? AND k=?",
                (pack(qvec), K_EACH * 25),
            )
            allowed = {
                r["id"]
                for r in ctx.db.query(f"SELECT id FROM chunks WHERE doc_id IN ({ph})", doc_ids)
            }
            ids = [r["chunk_id"] for r in rows if r["chunk_id"] in allowed][:K_EACH]
        else:
            ids = [
                r["id"]
                for r in ctx.db.query(f"SELECT id FROM chunks WHERE doc_id IN ({ph})", doc_ids)
            ]
    if not ids:
        return []
    out: list[tuple[str, float]] = []
    for start in range(0, len(ids), 500):
        part = ids[start : start + 500]
        ph = ",".join("?" * len(part))
        for r in ctx.db.query(
            f"SELECT chunk_id, embedding FROM chunk_vecs WHERE chunk_id IN ({ph})", part
        ):
            v = np.frombuffer(r["embedding"], dtype=np.float32)
            denom = float(np.linalg.norm(v) * np.linalg.norm(q)) or 1.0
            out.append((r["chunk_id"], float(v @ q) / denom))
    out.sort(key=lambda t: -t[1])
    return out[:K_EACH]


def _keyword_ranking(ctx: AppContext, query: str, doc_ids: list[str] | None) -> list[str]:
    fq = fts_query(query)
    if fq is None:
        return []
    sql = "SELECT c.id FROM chunks_fts f JOIN chunks c ON c.rowid=f.rowid WHERE chunks_fts MATCH ?"
    params: list[Any] = [fq]
    if doc_ids is not None:
        if not doc_ids:
            return []
        sql += f" AND c.doc_id IN ({','.join('?' * len(doc_ids))})"
        params += doc_ids
    sql += " ORDER BY bm25(chunks_fts) LIMIT ?"
    params.append(K_EACH)
    return [r["id"] for r in ctx.db.query(sql, params)]


def _load_hits(ctx: AppContext, ids: list[str]) -> dict[str, Hit]:
    if not ids:
        return {}
    ph = ",".join("?" * len(ids))
    rows = ctx.db.query(
        f"SELECT c.*, d.title AS doc_title FROM chunks c JOIN library_docs d ON d.id=c.doc_id WHERE c.id IN ({ph})",
        ids,
    )
    return {
        r["id"]: Hit(
            r["id"],
            r["doc_id"],
            r["doc_title"] or "",
            r["text"],
            r["page_start"],
            r["page_end"],
            r["slide"],
            r["heading_path"] or "",
            json.loads(r["bbox_json"] or "[]"),
        )
        for r in rows
    }


def hybrid_search(
    ctx: AppContext, query: str, scope: Scope | None = None, top_k: int | None = None
) -> Retrieval:
    scope = scope or Scope()
    embedder = ctx.services["embedder"]
    doc_ids = resolve_scope(ctx, scope)
    qvec = embedder.embed([query], kind="query")[0]
    vec = _vector_ranking(ctx, qvec, doc_ids)
    kw = _keyword_ranking(ctx, query, doc_ids)
    sims = dict(vec)
    fused: dict[str, float] = {}
    sources: dict[str, list[str]] = {}
    for name, ranking in (("vector", [c for c, _ in vec]), ("keyword", kw)):
        for rank, cid in enumerate(ranking):
            fused[cid] = fused.get(cid, 0.0) + 1.0 / (RRF_K + rank + 1)
            sources.setdefault(cid, []).append(name)
    k = top_k or TOP_BY_TIER.get(ctx.services.get("tier", "lite"), 6)
    top = sorted(fused, key=lambda c: -fused[c])[:k]
    loaded = _load_hits(ctx, top)
    hits: list[Hit] = []
    for cid in top:
        if cid in loaded:
            h = loaded[cid]
            h.score, h.similarity, h.sources = fused[cid], sims.get(cid, 0.0), sources[cid]
            hits.append(h)
    max_sim = max((h.similarity for h in hits), default=0.0)
    q_tokens = set(content_tokens(query))
    best_overlap = 0.0
    if q_tokens:
        for h in hits[:3]:
            best_overlap = max(
                best_overlap, len(q_tokens & set(content_tokens(h.text))) / len(q_tokens)
            )
    return Retrieval(
        hits, _is_grounded(ctx, max_sim, best_overlap, len(q_tokens)), max_sim, best_overlap
    )


def _is_grounded(
    ctx: AppContext,
    max_sim: float,
    overlap: float,
    n_query_tokens: int,
    *,
    semantic_only: bool = False,
) -> bool:
    """Grounding guard (IMPLEMENTATION §8.2): refuse to answer from documents that do not cover the
    question. Passes on strong semantic similarity (calibrated per embedder) or real keyword overlap.
    `semantic_only` (knowledge packs, which are broad) trusts keyword overlap only when the embedder has no
    semantic model to calibrate against (the hashing fallback)."""
    thr = float(getattr(ctx.services["embedder"], "min_similarity", 0.99))
    if max_sim >= thr:
        return True
    if semantic_only and thr < 0.99:
        return False
    need = 0.34 if n_query_tokens >= 3 else 0.5
    return overlap >= need


def grounded_search(
    ctx: AppContext, query: str, scope: Scope | None = None, top_k: int | None = None
) -> Retrieval:
    """Library and/or knowledge-pack passages for a question. With both in scope each contributes about half
    of the passages, and a source that does not actually cover the question is left out."""
    scope = scope or Scope()
    if not scope.pack_ids:
        return hybrid_search(ctx, query, scope, top_k)
    from scholardesk.packs.retrieve import search_packs

    k = top_k or TOP_BY_TIER.get(ctx.services.get("tier", "lite"), 6)
    ids = None if scope.pack_ids == ["*"] else scope.pack_ids
    pack_hits = search_packs(ctx, query, ids, top_k=k)
    q_tokens = set(content_tokens(query))

    def overlap(hits: list[Hit]) -> float:
        if not q_tokens:
            return 0.0
        return max(
            (len(q_tokens & set(content_tokens(h.text))) / len(q_tokens) for h in hits[:3]),
            default=0.0,
        )

    p_sim = max((h.similarity for h in pack_hits), default=0.0)
    p_ok = bool(pack_hits) and _is_grounded(
        ctx, p_sim, overlap(pack_hits), len(q_tokens), semantic_only=True
    )
    if not scope.library:
        return Retrieval(pack_hits[:k] if p_ok else pack_hits, p_ok, p_sim, overlap(pack_hits))
    lib = hybrid_search(ctx, query, scope, top_k)
    if not lib.grounded and not p_ok:
        both = (lib.hits + pack_hits)[:k]
        return Retrieval(
            both,
            False,
            max(lib.max_similarity, p_sim),
            max(lib.lexical_overlap, overlap(pack_hits)),
        )
    use_lib, use_pack = lib.hits if lib.grounded else [], pack_hits if p_ok else []
    if use_lib and use_pack:
        take_lib = (k + 1) // 2
        hits = use_lib[:take_lib] + use_pack[: k - min(take_lib, len(use_lib))]
    else:
        hits = (use_lib or use_pack)[:k]
    return Retrieval(
        hits, True, max(lib.max_similarity, p_sim), max(lib.lexical_overlap, overlap(pack_hits))
    )
