"""Study text tools: summaries, explain-this, glossary (IMPLEMENTATION §6 Study)."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from lumora.api.deps import Ctx
from lumora.api.registry import ROUTES, RouterSpec
from lumora.api.schemas import JobRef
from lumora.settings_store import load_app_settings
from lumora.study import text_tools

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
