"""Summaries, "explain this" and glossary over the user's documents (PRODUCT 4.3)."""

from __future__ import annotations

import json
from typing import Any

from scholardesk.api.deps import AppContext
from scholardesk.errors import UserError
from scholardesk.jobs.manager import JobContext
from scholardesk.llm.client import fit_to_budget
from scholardesk.llm.prompts import render

MAX_MAP_CALLS = 10  # keep whole-document summaries tractable on Lite hardware
GLOSSARY_SCHEMA = {
    "type": "object",
    "properties": {
        "terms": {
            "type": "array",
            "maxItems": 25,
            "items": {
                "type": "object",
                "properties": {"term": {"type": "string"}, "definition": {"type": "string"}},
                "required": ["term", "definition"],
            },
        }
    },
    "required": ["terms"],
}


class StudyError(UserError):
    pass


def _doc_chunks(
    ctx: AppContext, doc_id: str, heading: str | None = None, pages: tuple[int, int] | None = None
) -> list[dict[str, Any]]:
    sql = "SELECT text, heading_path, page_start FROM chunks WHERE doc_id=?"
    params: list[Any] = [doc_id]
    if heading:
        sql += " AND (heading_path=? OR heading_path LIKE ?)"
        params += [heading, heading + " > %"]
    if pages:
        sql += " AND page_start BETWEEN ? AND ?"
        params += list(pages)
    rows = ctx.db.query(sql + " ORDER BY ordinal", params)
    if not rows:
        raise StudyError(
            "There is no text for that selection yet. Wait for the document to finish indexing."
        )
    return [dict(r) for r in rows]


def _batches(texts: list[str], budget: int, count: Any) -> list[str]:
    out: list[str] = []
    cur: list[str] = []
    used = 0
    for t in texts:
        n = count(t)
        if cur and used + n > budget:
            out.append("\n\n".join(cur))
            cur, used = [], 0
        cur.append(t)
        used += n
    if cur:
        out.append("\n\n".join(cur))
    return out


def summarize(
    ctx: AppContext,
    job: JobContext,
    *,
    doc_id: str | None,
    text: str | None,
    style: str,
    language: str,
    heading: str | None = None,
    pages: tuple[int, int] | None = None,
) -> dict[str, Any]:
    llm = ctx.services["llm"]
    if not llm.ready:
        raise StudyError("No model is active. Open Models and choose one first.")
    subject = "the selected passage"
    if text:
        material = [text]
    elif doc_id:
        row = ctx.db.one("SELECT title FROM library_docs WHERE id=?", (doc_id,))
        if row is None:
            raise StudyError("That document no longer exists.")
        subject = heading or row["title"] or "the document"
        material = [c["text"] for c in _doc_chunks(ctx, doc_id, heading, pages)]
    else:
        raise StudyError("Choose a document or select some text.")
    budget = max(600, llm.ctx_size - 1500)
    batches = _batches(material, budget, llm.count_tokens)
    sampled = False
    if len(batches) > MAX_MAP_CALLS:  # evenly spaced sections keep coverage of the whole document
        step = len(batches) / MAX_MAP_CALLS
        batches = [batches[int(i * step)] for i in range(MAX_MAP_CALLS)]
        sampled = True
    system = render(
        "summarize",
        language=language,
        style=style if len(batches) == 1 else "bullets",
        subject=subject,
    )
    partials: list[str] = []
    for i, b in enumerate(batches):
        job.progress(
            0.1 + 0.7 * i / len(batches),
            f"Summarizing part {i + 1} of {len(batches)}" if len(batches) > 1 else "Summarizing",
        )
        partials.append(
            llm.chat(
                [{"role": "system", "content": system}, {"role": "user", "content": b}],
                temperature=0.2,
                max_tokens=700,
            ).strip()
        )
    if len(partials) == 1:
        final = partials[0]
        job.token(final)
    else:
        job.progress(0.85, "Combining")
        merge_system = render("summarize", language=language, style=style, subject=subject)
        combined = "\n\n".join(fit_to_budget(partials, budget, llm.count_tokens))
        final = ""
        for piece in llm.stream_chat(
            [
                {"role": "system", "content": merge_system},
                {
                    "role": "user",
                    "content": "Combine these partial summaries into one:\n\n" + combined,
                },
            ],
            should_stop=lambda: job.cancelled,
            temperature=0.2,
            max_tokens=900,
        ):
            final += piece
            job.token(piece)
    return {"summary": final.strip(), "parts": len(batches), "sampled": sampled}


def explain(
    ctx: AppContext, job: JobContext, *, text: str, mode: str, language: str
) -> dict[str, Any]:
    llm = ctx.services["llm"]
    if not llm.ready:
        raise StudyError("No model is active. Open Models and choose one first.")
    job.progress(0.2, "Thinking")
    out = ""
    for piece in llm.stream_chat(
        [
            {"role": "system", "content": render("explain", language=language, mode=mode)},
            {"role": "user", "content": text[:4000]},
        ],
        should_stop=lambda: job.cancelled,
        temperature=0.4,
        max_tokens=500,
    ):
        out += piece
        job.token(piece)
    return {"explanation": out.strip()}


def glossary(ctx: AppContext, job: JobContext, *, doc_id: str, language: str) -> dict[str, Any]:
    llm = ctx.services["llm"]
    if not llm.ready:
        raise StudyError("No model is active. Open Models and choose one first.")
    chunks = [c["text"] for c in _doc_chunks(ctx, doc_id)]
    budget = max(600, llm.ctx_size - 1800)
    batches = _batches(chunks, budget, llm.count_tokens)
    if len(batches) > 4:
        step = len(batches) / 4
        batches = [batches[int(i * step)] for i in range(4)]
    seen: dict[str, str] = {}
    for i, b in enumerate(batches):
        job.progress(0.1 + 0.8 * i / len(batches), f"Finding terms ({i + 1} of {len(batches)})")
        out = llm.json(
            [
                {"role": "system", "content": render("glossary", language=language)},
                {"role": "user", "content": b},
            ],
            GLOSSARY_SCHEMA,
            max_tokens=900,
        )
        for t in out["terms"]:
            seen.setdefault(t["term"].strip().lower(), t["definition"].strip())
            seen.setdefault(t["term"].strip().lower(), t["definition"].strip())
    terms = sorted(({"term": k, "definition": v} for k, v in seen.items()), key=lambda t: t["term"])
    ctx.db.set_meta(f"glossary:{doc_id}", json.dumps(terms, ensure_ascii=False))
    return {"terms": terms}


def cached_glossary(ctx: AppContext, doc_id: str) -> list[dict[str, str]]:
    raw = ctx.db.get_meta(f"glossary:{doc_id}")
    return json.loads(raw) if raw else []
