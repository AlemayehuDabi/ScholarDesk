"""Study text tools: summaries, explain-this, glossary (IMPLEMENTATION §6 Study)."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from scholardesk.api.deps import Ctx
from scholardesk.api.registry import ROUTES, RouterSpec
from scholardesk.api.schemas import JobRef
from scholardesk.rag.retrieve import Scope
from scholardesk.settings_store import load_app_settings
from scholardesk.study import generate, text_tools
from scholardesk.study.qtypes import QTYPES

router = APIRouter(prefix="/study", tags=["study"])
ROUTES.register("study", RouterSpec(router), priority=35)


class SummarizeBody(BaseModel):
    doc_id: str | None = None
    text: str | None = Field(default=None, max_length=60000)
    style: Literal["short", "detailed", "bullets"] = "short"
    heading: str | None = None
    page_from: int | None = None
    page_to: int | None = None


class ExplainBody(BaseModel):
    text: str = Field(min_length=1, max_length=4000)
    mode: Literal["simpler", "example", "analogy"] = "simpler"


class GlossaryBody(BaseModel):
    doc_id: str


@router.post("/summarize", response_model=JobRef)
def summarize(body: SummarizeBody, ctx: Ctx) -> JobRef:
    lang = load_app_settings(ctx.settings).language
    pages = (body.page_from, body.page_to or body.page_from) if body.page_from else None
    job = ctx.jobs.submit(
        "study.summarize",
        lambda jc: text_tools.summarize(
            ctx,
            jc,
            doc_id=body.doc_id,
            text=body.text,
            style=body.style,
            language=lang,
            heading=body.heading,
            pages=pages,
        ),
    )
    return JobRef(jobId=job.id)


@router.post("/explain", response_model=JobRef)
def explain(body: ExplainBody, ctx: Ctx) -> JobRef:
    lang = load_app_settings(ctx.settings).language
    job = ctx.jobs.submit(
        "study.explain",
        lambda jc: text_tools.explain(ctx, jc, text=body.text, mode=body.mode, language=lang),
    )
    return JobRef(jobId=job.id)


@router.post("/glossary", response_model=JobRef)
def glossary(body: GlossaryBody, ctx: Ctx) -> JobRef:
    lang = load_app_settings(ctx.settings).language
    job = ctx.jobs.submit(
        "study.glossary", lambda jc: text_tools.glossary(ctx, jc, doc_id=body.doc_id, language=lang)
    )
    return JobRef(jobId=job.id)


@router.get("/glossary/{doc_id}")
def get_glossary(doc_id: str, ctx: Ctx) -> dict[str, Any]:
    return {"terms": text_tools.cached_glossary(ctx, doc_id)}


# -- generation: flashcards, quizzes, exams ---------------------------------------------------------------
class ScopeBody(BaseModel):
    doc_ids: list[str] | None = None
    collection_id: str | None = None
    project_id: str | None = None  # the project the result is filed under
    topics: list[str] | None = None  # restrict to chapters/sections (see /study/topics)


class FlashcardsBody(ScopeBody):
    count: int = Field(default=20, ge=1, le=80)
    name: str | None = Field(default=None, max_length=120)


class QuizBody(ScopeBody):
    count: int = Field(default=10, ge=1, le=60)
    types: list[str] = Field(
        default_factory=lambda: ["mcq", "true_false", "short_answer"], min_length=1
    )
    title: str | None = Field(default=None, max_length=120)


class ExamBody(ScopeBody):
    count: int = Field(default=20, ge=3, le=80)
    minutes: int | None = Field(default=None, ge=1, le=300)
    types: list[str] = Field(
        default_factory=lambda: ["mcq", "true_false", "short_answer"], min_length=1
    )
    title: str | None = Field(default=None, max_length=120)


def _scope(b: ScopeBody) -> Scope:
    return Scope(doc_ids=b.doc_ids, collection_id=b.collection_id)


@router.get("/topics")
def topics(
    ctx: Ctx, doc_ids: str | None = None, collection_id: str | None = None
) -> list[dict[str, Any]]:
    ids = [d for d in (doc_ids or "").split(",") if d] or None
    try:
        return generate.list_topics(ctx, Scope(doc_ids=ids, collection_id=collection_id))
    except generate.StudyGenError:
        return []


@router.post("/flashcards", response_model=JobRef)
def flashcards(body: FlashcardsBody, ctx: Ctx) -> JobRef:
    lang = load_app_settings(ctx.settings).language
    job = ctx.jobs.submit(
        "study.flashcards",
        lambda jc: generate.generate_deck(
            ctx,
            jc,
            scope=_scope(body),
            count=body.count,
            name=body.name,
            language=lang,
            project_id=body.project_id,
            topics=body.topics,
        ),
    )
    return JobRef(jobId=job.id)


@router.post("/quiz", response_model=JobRef)
def quiz(body: QuizBody, ctx: Ctx) -> JobRef:
    lang = load_app_settings(ctx.settings).language
    job = ctx.jobs.submit(
        "study.quiz",
        lambda jc: generate.generate_quiz(
            ctx,
            jc,
            scope=_scope(body),
            count=body.count,
            kinds=body.types,
            kind="quiz",
            language=lang,
            project_id=body.project_id,
            topics=body.topics,
            title=body.title,
        ),
    )
    return JobRef(jobId=job.id)


@router.post("/exam", response_model=JobRef)
def exam(body: ExamBody, ctx: Ctx) -> JobRef:
    lang = load_app_settings(ctx.settings).language
    minutes = body.minutes or generate.expected_minutes(body.count)
    job = ctx.jobs.submit(
        "study.exam",
        lambda jc: generate.generate_quiz(
            ctx,
            jc,
            scope=_scope(body),
            count=body.count,
            kinds=body.types,
            kind="exam",
            language=lang,
            project_id=body.project_id,
            time_limit_s=minutes * 60,
            topics=body.topics,
            title=body.title,
        ),
    )
    return JobRef(jobId=job.id)


@router.get("/question-types")
def question_types() -> list[dict[str, Any]]:
    return [{"key": e.key, "label": e.label} for e in QTYPES.entries()]
