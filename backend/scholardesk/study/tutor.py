"""Socratic tutor chat mode (PRODUCT 4.3): guides with questions and hints and only reveals the answer
after the student has asked for it twice. Grounded in the user's documents like Q&A."""

from __future__ import annotations

import json
import re
from typing import Any

from scholardesk.api.deps import AppContext
from scholardesk.chat.service import CHAT_MODES, PartialReply
from scholardesk.jobs.manager import JobCancelled, JobContext
from scholardesk.llm.client import Cancelled
from scholardesk.llm.prompts import render
from scholardesk.rag.cite import map_citations, numbered_context
from scholardesk.rag.retrieve import Scope, hybrid_search

_ANSWER_REQUEST = re.compile(
    r"(just\s+tell\s+me|give\s+me\s+the\s+answer|what('?s| is)\s+the\s+answer|i\s+give\s+up|tell\s+me\s+the\s+answer|show\s+me\s+the\s+answer"
    r"|donne[- ]moi\s+la\s+r[ée]ponse|dis[- ]moi\s+la\s+r[ée]ponse|je\s+(donne|abandonne)|quelle\s+est\s+la\s+r[ée]ponse"
    r"|أعطني\s+الإجابة|اعطني\s+الاجابة|ما\s+هي\s+الإجابة|ما\s+هو\s+الجواب|أخبرني\s+الإجابة|استسلمت)",
    re.IGNORECASE,
)
MAX_HINT_LEVEL = 2


def is_answer_request(text: str) -> bool:
    return bool(_ANSWER_REQUEST.search(text))


def _state(ctx: AppContext, chat_id: str) -> dict[str, int]:
    raw = ctx.db.get_meta(f"tutor:{chat_id}")
    return json.loads(raw) if raw else {"hints": 0, "asks": 0}


def decide(state: dict[str, int], user_text: str) -> tuple[int, bool, dict[str, int]]:
    """Returns (hint_level, reveal, new_state). Hint level grows with each turn on the same problem; two
    requests for the answer reveal it and reset the state for the next problem."""
    st = dict(state)
    if is_answer_request(user_text):
        st["asks"] = st.get("asks", 0) + 1
        if st["asks"] >= 2:
            return MAX_HINT_LEVEL, True, {"hints": 0, "asks": 0}
    level = min(st.get("hints", 0), MAX_HINT_LEVEL)
    st["hints"] = st.get("hints", 0) + 1
    return level, False, st


@CHAT_MODES.register("tutor", label="Tutor (Socratic)", grounded=True)
def tutor_mode(
    ctx: AppContext,
    job: JobContext,
    chat: dict[str, Any],
    history: list[dict[str, str]],
    language: str,
) -> tuple[str, list[dict[str, Any]]]:
    llm = ctx.services["llm"]
    user_text = next((m["content"] for m in reversed(history) if m["role"] == "user"), "")
    level, reveal, new_state = decide(_state(ctx, chat["id"]), user_text)
    job.progress(0.1, "Looking at your documents")
    hits = hybrid_search(ctx, user_text, Scope.from_json(chat.get("scope")), top_k=4).hits
    context = numbered_context(hits) if hits else "(no passages found)"
    system = render("tutor", language=language, hint_level=level, reveal=reveal)
    prior = history[:-1][-6:]
    messages = [
        {"role": "system", "content": system},
        *prior,
        {"role": "user", "content": f"Passages:\n\n{context}\n\nStudent: {user_text}"},
    ]
    pieces: list[str] = []
    try:
        for piece in llm.stream_chat(messages, should_stop=lambda: job.cancelled, temperature=0.4):
            pieces.append(piece)
            job.token(piece)
    except (Cancelled, JobCancelled) as exc:
        raise PartialReply("".join(pieces).strip()) from exc
    ctx.db.set_meta(f"tutor:{chat['id']}", json.dumps(new_state))
    text, citations = map_citations("".join(pieces), hits)
    job.op({"citations": citations, "hint_level": level, "reveal": reveal})
    return text, citations
