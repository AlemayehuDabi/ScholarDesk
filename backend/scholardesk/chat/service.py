"""Chat sessions: persistence + streaming generation as jobs (IMPLEMENTATION §6 Chat / Q&A)."""

from __future__ import annotations

import json
import uuid
from collections.abc import Callable
from typing import Any

from scholardesk.api.deps import AppContext
from scholardesk.errors import UserError
from scholardesk.jobs.manager import JobCancelled, JobContext, now_iso
from scholardesk.llm.client import Cancelled, LLMError, context_budget, estimate_tokens
from scholardesk.llm.prompts import render
from scholardesk.registry import Registry, registry

# A chat mode streams the assistant reply for one user turn and returns (text, citations).
ModeHandler = Callable[
    [AppContext, JobContext, dict[str, Any], list[dict[str, str]], str],
    tuple[str, list[dict[str, Any]]],
]
CHAT_MODES: Registry[ModeHandler] = registry("chat_modes")


@CHAT_MODES.register("free", label="Free chat", grounded=False)
def free_mode(
    ctx: AppContext,
    job: JobContext,
    chat: dict[str, Any],
    history: list[dict[str, str]],
    language: str,
) -> tuple[str, list[dict[str, Any]]]:
    llm = ctx.services["llm"]
    messages = [{"role": "system", "content": render("free_chat", language=language)}, *history]
    pieces: list[str] = []
    try:
        for piece in llm.stream_chat(messages, should_stop=lambda: job.cancelled):
            pieces.append(piece)
            job.token(piece)
    except (Cancelled, JobCancelled) as exc:
        raise PartialReply("".join(pieces).strip()) from exc
    return "".join(pieces).strip(), []


class PartialReply(Exception):
    """A handler was stopped by the user; carries what was already streamed so it can be kept."""

    def __init__(self, text: str) -> None:
        super().__init__(text)
        self.text = text


class ChatError(UserError, RuntimeError):
    pass


def create_chat(
    ctx: AppContext,
    *,
    project_id: str | None,
    mode: str,
    scope: dict[str, Any] | None,
    title: str | None,
) -> dict[str, Any]:
    if mode not in CHAT_MODES:
        raise ChatError(f"Unknown chat mode: {mode}")
    cid = uuid.uuid4().hex
    ctx.db.execute(
        "INSERT INTO chats(id,project_id,scope_json,mode,title,created_at) VALUES(?,?,?,?,?,?)",
        (cid, project_id, json.dumps(scope or {}), mode, title or "New chat", now_iso()),
    )
    return get_chat(ctx, cid)


def get_chat(ctx: AppContext, chat_id: str) -> dict[str, Any]:
    row = ctx.db.one("SELECT * FROM chats WHERE id=?", (chat_id,))
    if row is None:
        raise KeyError(chat_id)
    msgs = ctx.db.query(
        "SELECT id,role,content,citations_json,created_at FROM messages WHERE chat_id=? ORDER BY rowid",
        (chat_id,),
    )
    return {
        "id": row["id"],
        "project_id": row["project_id"],
        "mode": row["mode"],
        "title": row["title"],
        "scope": json.loads(row["scope_json"] or "{}"),
        "created_at": row["created_at"],
        "messages": [
            {
                "id": m["id"],
                "role": m["role"],
                "content": m["content"],
                "created_at": m["created_at"],
                "citations": json.loads(m["citations_json"] or "[]"),
            }
            for m in msgs
        ],
    }


def list_chats(ctx: AppContext, project_id: str | None = None) -> list[dict[str, Any]]:
    rows = ctx.db.query(
        "SELECT id,title,mode,created_at FROM chats WHERE (? IS NULL OR project_id=?) ORDER BY created_at DESC",
        (project_id, project_id),
    )
    return [dict(r) for r in rows]


def delete_chat(ctx: AppContext, chat_id: str) -> None:
    ctx.db.execute("DELETE FROM chats WHERE id=?", (chat_id,))


def _history(ctx: AppContext, chat_id: str, budget: int) -> list[dict[str, str]]:
    """Newest messages that fit the token budget, in chronological order."""
    rows = ctx.db.query(
        "SELECT role, content FROM messages WHERE chat_id=? ORDER BY rowid DESC", (chat_id,)
    )
    kept: list[dict[str, str]] = []
    used = 0
    for r in rows:
        n = estimate_tokens(r["content"]) + 4
        if used + n > budget and kept:
            break
        kept.append({"role": r["role"], "content": r["content"]})
        used += n
    return list(reversed(kept))


def add_user_message(ctx: AppContext, chat_id: str, text: str) -> str:
    mid = uuid.uuid4().hex
    with ctx.db.tx() as c:
        c.execute(
            "INSERT INTO messages(id,chat_id,role,content,created_at) VALUES(?,?,?,?,?)",
            (mid, chat_id, "user", text, now_iso()),
        )
        first = (
            c.execute("SELECT COUNT(*) FROM messages WHERE chat_id=?", (chat_id,)).fetchone()[0]
            == 1
        )
        if first:
            c.execute(
                "UPDATE chats SET title=? WHERE id=? AND title='New chat'",
                (text.strip().splitlines()[0][:60], chat_id),
            )
    return mid


def run_turn(ctx: AppContext, job: JobContext, chat_id: str, language: str) -> dict[str, Any]:
    """Generate the assistant reply for the latest user message, streaming tokens, then persist it."""
    chat = get_chat(ctx, chat_id)
    llm = ctx.services["llm"]
    if not llm.ready:
        raise LLMError("No model is active. Open Models and choose one first.")
    history = _history(ctx, chat_id, context_budget(llm.ctx_size))
    handler = CHAT_MODES.get(chat["mode"])
    job.progress(0.05, "Thinking")
    try:
        text, citations = handler(ctx, job, chat, history, language)
    except PartialReply as partial:  # the user pressed Stop: keep what they already saw
        _save_assistant(ctx, chat_id, partial.text, [])
        raise JobCancelled() from partial
    mid = _save_assistant(ctx, chat_id, text, citations)
    return {"messageId": mid, "content": text, "citations": citations}


def _save_assistant(
    ctx: AppContext, chat_id: str, text: str, citations: list[dict[str, Any]]
) -> str:
    mid = uuid.uuid4().hex
    if text:
        ctx.db.execute(
            "INSERT INTO messages(id,chat_id,role,content,citations_json,created_at) VALUES(?,?,?,?,?,?)",
            (mid, chat_id, "assistant", text, json.dumps(citations), now_iso()),
        )
    return mid
