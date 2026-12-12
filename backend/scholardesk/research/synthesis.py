"""Multi-paper summary (PRODUCT 4.4): compare and synthesise several papers, every claim cited to a passage."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field

from scholardesk.api.deps import AppContext
from scholardesk.errors import UserError
from scholardesk.jobs.manager import JobCancelled, JobContext
from scholardesk.llm.client import Cancelled, fit_to_budget
from scholardesk.llm.prompts import render
from scholardesk.rag.cite import map_citations, numbered_context
from scholardesk.rag.retrieve import Scope, hybrid_search

PER_PAPER = 3


class SynthesisError(UserError):
    pass


class SynthesisBody(BaseModel):
    doc_ids: list[str] = Field(min_length=2, max_length=12)
    question: str | None = Field(default=None, max_length=500)


def synthesize(
    ctx: AppContext, job: JobContext, body: SynthesisBody, language: str
) -> dict[str, Any]:
    llm = ctx.services["llm"]
    if not llm.ready:
        raise SynthesisError("No model is active. Open Models and choose one first.")
    query = body.question or "main findings, methods and conclusions"
    hits = []
    for n, doc_id in enumerate(dict.fromkeys(body.doc_ids)):
        job.progress(
            0.05 + 0.3 * n / len(body.doc_ids), f"Reading paper {n + 1} of {len(body.doc_ids)}"
        )
        hits += hybrid_search(ctx, query, Scope(doc_ids=[doc_id]), top_k=PER_PAPER).hits
    if len(hits) < 2:
        raise SynthesisError("There is not enough text in these papers to compare them.")
    budget = max(500, llm.ctx_size - 1500)
    kept = fit_to_budget(
        [numbered_context([h], max_chars=900) for h in hits], budget, llm.count_tokens
    )
    hits = hits[: max(2, len(kept))]
    messages = [
        {
            "role": "system",
            "content": render("synthesize", language=language, question=body.question or ""),
        },
        {
            "role": "user",
            "content": "Passages:\n\n"
            + numbered_context(hits, max_chars=900)
            + "\n\nWrite the synthesis.",
        },
    ]
    job.progress(0.4, "Writing the comparison")
    pieces: list[str] = []
    try:
        for piece in llm.stream_chat(messages, should_stop=lambda: job.cancelled, temperature=0.2):
            pieces.append(piece)
            job.token(piece)
    except (Cancelled, JobCancelled):
        pass
    text, citations = map_citations("".join(pieces), hits)
    job.progress(1.0, "Done")
    return {"text": text, "citations": citations}
