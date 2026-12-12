"""Pack-grounded retrieval (IMPLEMENTATION §8.3). No pack is indexed up front: the pack's own search finds
candidate articles, their sections are scored by keywords, and only the best few are embedded (then cached
in pack_chunks, so repeating a question is instant). Hits are shaped like library hits, so the same
citation and grounding code serves both."""

from __future__ import annotations

import re
import uuid
from typing import Any

import numpy as np

from scholardesk.api.deps import AppContext
from scholardesk.embeddings import pack as pack_vec
from scholardesk.packs import store, zim
from scholardesk.packs.zim import PackError
from scholardesk.rag.retrieve import Hit, content_tokens

ARTICLES_PER_PACK = 4
PIECES_PER_ARTICLE = 3
PIECE_CHARS = 900
LEAD_BONUS = 0.15  # an article's opening is usually its best summary


def pieces(title: str, sections: list[Any]) -> list[tuple[str, str]]:
    """(heading, text) pieces of at most ~PIECE_CHARS, split on paragraphs; the heading is the section's."""
    out: list[tuple[str, str]] = []
    for s in sections:
        buf = ""
        for para in re.split(r"\n+", s.text):
            if buf and len(buf) + len(para) > PIECE_CHARS:
                out.append((s.heading, buf))
                buf = ""
            buf = (buf + " " + para).strip()
        if buf:
            out.append((s.heading, buf))
    return out


def _lexical(query_tokens: set[str], text: str, lead: bool) -> float:
    toks = set(content_tokens(text))
    base = len(query_tokens & toks) / max(1, len(query_tokens))
    return base + (LEAD_BONUS if lead else 0.0)


def search_packs(
    ctx: AppContext, query: str, pack_ids: list[str] | None = None, top_k: int = 6
) -> list[Hit]:
    """Best passages from the installed packs (or only `pack_ids`), as Hits with pack_id/article_path."""
    embedder = ctx.services["embedder"]
    model = embedder.model_id
    q_tokens = set(content_tokens(query))
    candidates: list[dict[str, Any]] = []
    for p in store.installed(ctx):
        if p.get("broken") or (pack_ids is not None and p["id"] not in pack_ids):
            continue
        path = ctx.settings.packs_dir / p["filename"]
        try:
            found = zim.search(path, query, ARTICLES_PER_PACK)
        except Exception:  # noqa: BLE001 - one unreadable pack must not break the others
            continue
        for apath, atitle in found:
            try:
                title, sections = zim.article(path, apath)
            except PackError:
                continue
            ps = pieces(title, sections)
            scored = sorted(
                ((_lexical(q_tokens, f"{h} {t}", n == 0), n) for n, (h, t) in enumerate(ps)),
                reverse=True,
            )[:PIECES_PER_ARTICLE]
            for lex, n in scored:
                candidates.append(
                    {
                        "pack": p,
                        "path": apath,
                        "title": title or atitle,
                        "n": n,
                        "heading": ps[n][0],
                        "text": ps[n][1],
                        "lex": lex,
                    }
                )
    if not candidates:
        return []
    have = _cached(ctx, candidates, model)
    missing = [c for c in candidates if (c["pack"]["id"], c["path"], c["n"]) not in have]
    if missing:
        vecs = embedder.embed(
            [f"{c['title']}. {c['heading']}. {c['text']}" for c in missing], kind="passage"
        )
        with ctx.db.tx() as con:
            for c, v in zip(missing, vecs, strict=True):
                con.execute(
                    "INSERT OR REPLACE INTO pack_chunks(id,pack_id,path,ordinal,title,heading,text,model,embedding) VALUES(?,?,?,?,?,?,?,?,?)",
                    (
                        uuid.uuid4().hex,
                        c["pack"]["id"],
                        c["path"],
                        c["n"],
                        c["title"],
                        c["heading"],
                        c["text"],
                        model,
                        pack_vec(v),
                    ),
                )
                have[(c["pack"]["id"], c["path"], c["n"])] = np.asarray(v, dtype=np.float32)
    q = np.asarray(embedder.embed([query], kind="query")[0], dtype=np.float32)
    hits: list[Hit] = []
    for c in candidates:
        v = have[(c["pack"]["id"], c["path"], c["n"])]
        sim = float(v @ q / ((np.linalg.norm(v) * np.linalg.norm(q)) or 1.0))
        h = Hit(
            chunk_id=f"{c['pack']['id']}:{c['path']}#{c['n']}",
            doc_id=f"pack:{c['pack']['id']}",
            doc_title=c["title"],
            text=c["text"],
            page_start=None,
            page_end=None,
            slide=None,
            heading_path=c["heading"],
            boxes=[],
            score=sim + 0.3 * c["lex"],
            similarity=sim,
            sources=["pack"],
        )
        h.pack_id = c["pack"]["id"]
        h.pack_title = c["pack"]["title"]
        h.article_path = c["path"]
        hits.append(h)
    hits.sort(key=lambda h: -h.score)
    return hits[:top_k]


def _cached(
    ctx: AppContext, candidates: list[dict[str, Any]], model: str
) -> dict[tuple[str, str, int], Any]:
    out: dict[tuple[str, str, int], Any] = {}
    for pid, path in {(c["pack"]["id"], c["path"]) for c in candidates}:
        for r in ctx.db.query(
            "SELECT ordinal, embedding FROM pack_chunks WHERE pack_id=? AND path=? AND model=?",
            (pid, path, model),
        ):
            out[(pid, path, int(r["ordinal"]))] = np.frombuffer(r["embedding"], dtype=np.float32)
    return out
