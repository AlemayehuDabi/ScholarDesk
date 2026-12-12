"""Quizzes, exams, attempts and the progress dashboard."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from scholardesk.api.deps import Ctx
from scholardesk.api.registry import ROUTES, RouterSpec
from scholardesk.settings_store import load_app_settings
from scholardesk.study import quizzes

router = APIRouter(tags=["quizzes"])
ROUTES.register("quizzes", RouterSpec(router), priority=33)


class AttemptBody(BaseModel):
    quiz_id: str
    answers: dict[str, Any]
    started_at: str | None = None
    finished_at: str | None = None


@router.get("/quizzes")
def list_quizzes(ctx: Ctx, project_id: str | None = None) -> list[dict[str, Any]]:
    return quizzes.list_quizzes(ctx, project_id)


@router.get("/quizzes/{quiz_id}")
def get_quiz(quiz_id: str, ctx: Ctx) -> dict[str, Any]:
    try:
        return quizzes.quiz_for_taking(ctx, quiz_id)
    except KeyError:
        raise HTTPException(404, "Unknown quiz") from None


@router.delete("/quizzes/{quiz_id}")
def delete_quiz(quiz_id: str, ctx: Ctx) -> dict[str, bool]:
    ctx.db.execute("DELETE FROM quizzes WHERE id=?", (quiz_id,))
    return {"ok": True}


@router.post("/attempts")
def submit(body: AttemptBody, ctx: Ctx) -> dict[str, Any]:
    try:
        return quizzes.submit_attempt(
            ctx,
            body.quiz_id,
            body.answers,
            body.started_at,
            body.finished_at,
            load_app_settings(ctx.settings).language,
        )
    except KeyError:
        raise HTTPException(404, "Unknown quiz") from None


@router.get("/attempts")
def list_attempts(ctx: Ctx, quiz_id: str | None = None) -> list[dict[str, Any]]:
    return quizzes.list_attempts(ctx, quiz_id)


@router.get("/attempts/{attempt_id}")
def get_attempt(attempt_id: str, ctx: Ctx) -> dict[str, Any]:
    try:
        return quizzes.get_attempt(ctx, attempt_id)
    except KeyError:
        raise HTTPException(404, "Unknown attempt") from None


@router.get("/study/dashboard")
def dashboard(ctx: Ctx) -> dict[str, Any]:
    return quizzes.dashboard(ctx)
