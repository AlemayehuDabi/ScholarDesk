"""Grounded Q&A chat mode ("qa"): retrieve from the user's library, answer with [n] citations."""

from __future__ import annotations

from typing import Any

from scholardesk.api.deps import AppContext
from scholardesk.chat.service import CHAT_MODES, PartialReply
from scholardesk.jobs.manager import JobCancelled, JobContext
from scholardesk.llm.client import Cancelled, fit_to_budget
from scholardesk.llm.prompts import render
from scholardesk.rag.cite import map_citations, numbered_context
from scholardesk.rag.retrieve import Scope, grounded_search

NOT_COVERED = {
    "en": "I couldn't find this in the selected documents, so I won't guess. Try rephrasing, or select more documents.",
    "fr": "Je n'ai pas trouvé cela dans les documents sélectionnés, donc je ne vais pas deviner. Reformulez la question ou sélectionnez plus de documents.",
    "ar": "لم أجد هذا في المستندات المحددة، لذلك لن أخمّن. حاول إعادة صياغة السؤال أو حدّد مستندات أكثر.",
}
NO_DOCUMENTS = {
    "en": "There are no ready documents in this scope yet. Upload a document in the Library first.",
    "fr": "Il n'y a pas encore de documents prêts dans cette portée. Importez d'abord un document dans la bibliothèque.",
    "ar": "لا توجد مستندات جاهزة في هذا النطاق بعد. ارفع مستندًا في المكتبة أولًا.",
}


def _pages_note(hits: list[Any]) -> str:
    pages = sorted({p for h in hits for p in (h.page_start, h.page_end) if p is not None})
    return f"Reading pages {pages[0]}–{pages[-1]}" if pages else "Reading the passages"


@CHAT_MODES.register("qa", label="Ask your documents", grounded=True)
def qa_mode(
    ctx: AppContext,
    job: JobContext,
    chat: dict[str, Any],
    history: list[dict[str, str]],
    language: str,
) -> tuple[str, list[dict[str, Any]]]:
    llm = ctx.services["llm"]
    question = next((m["content"] for m in reversed(history) if m["role"] == "user"), "")
    job.progress(0.1, "Searching your documents")
    result = grounded_search(ctx, question, Scope.from_json(chat.get("scope")))
    if not result.hits:
        empty = NOT_COVERED if Scope.from_json(chat.get("scope")).pack_ids else NO_DOCUMENTS
        return empty.get(language, empty["en"]), []
    if not result.grounded:
        return NOT_COVERED.get(language, NOT_COVERED["en"]), []
    job.progress(0.3, _pages_note(result.hits))
    budget = max(400, llm.ctx_size - 1600)
    kept = fit_to_budget([numbered_context([h]) for h in result.hits], budget, llm.count_tokens)
    hits = result.hits[: max(1, len(kept))]
    prompt_user = f"Passages:\n\n{numbered_context(hits)}\n\nQuestion: {question}"
    prior = [m for m in history[:-1]][-4:]  # a little conversation context for follow-ups
    messages = [
        {"role": "system", "content": render("qa_grounded", language=language)},
        *prior,
        {"role": "user", "content": prompt_user},
    ]
    pieces: list[str] = []
    try:
        for piece in llm.stream_chat(messages, should_stop=lambda: job.cancelled, temperature=0.2):
            pieces.append(piece)
            job.token(piece)
    except (Cancelled, JobCancelled) as exc:
        raise PartialReply("".join(pieces).strip()) from exc
    text, citations = map_citations("".join(pieces), hits)
    if not citations:
        # The model answered without markers. Never leave a grounded answer untraceable: attach the best
        # retrieved passage, flagged so the UI can label it "related" instead of claiming it was quoted.
        _, citations = map_citations("[1]", hits)
        for c in citations:
            c["inferred"] = True
    job.op({"citations": citations})
    return text, citations
