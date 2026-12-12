"""Chat endpoints (IMPLEMENTATION §6 Chat / Q&A). Replies are jobs that stream tokens over SSE."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException

from scholardesk.api.deps import Ctx
from scholardesk.api.registry import ROUTES, RouterSpec
from scholardesk.api.schemas import ChatCreate, JobRef, MessageBody
from scholardesk.chat import service
from scholardesk.settings_store import load_app_settings

router = APIRouter(prefix="/chats", tags=["chat"])
ROUTES.register("chats", RouterSpec(router), priority=40)


@router.post("")
def create(body: ChatCreate, ctx: Ctx) -> dict[str, Any]:
    try:
        return service.create_chat(
            ctx, project_id=body.project_id, mode=body.mode, scope=body.scope, title=body.title
        )
    except service.ChatError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.get("")
def list_all(ctx: Ctx, project_id: str | None = None) -> list[dict[str, Any]]:
    return service.list_chats(ctx, project_id)


@router.get("/{chat_id}")
def get_one(chat_id: str, ctx: Ctx) -> dict[str, Any]:
    try:
        return service.get_chat(ctx, chat_id)
    except KeyError:
        raise HTTPException(404, "Unknown chat") from None


@router.delete("/{chat_id}")
def delete(chat_id: str, ctx: Ctx) -> dict[str, bool]:
    service.delete_chat(ctx, chat_id)
    return {"ok": True}


@router.post("/{chat_id}/messages", response_model=JobRef)
def send(chat_id: str, body: MessageBody, ctx: Ctx) -> JobRef:
    try:
        service.get_chat(ctx, chat_id)
    except KeyError:
        raise HTTPException(404, "Unknown chat") from None
    service.add_user_message(ctx, chat_id, body.text)
    language = load_app_settings(ctx.settings).language
    job = ctx.jobs.submit("chat.turn", lambda jc: service.run_turn(ctx, jc, chat_id, language))
    return JobRef(jobId=job.id)
