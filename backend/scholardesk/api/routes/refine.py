"""Refine and proofread endpoints. Proposals are dry runs (jobs); accepting them is a separate call that
writes one undoable version."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from scholardesk.api.deps import Ctx
from scholardesk.api.registry import ROUTES, RouterSpec
from scholardesk.api.schemas import JobRef
from scholardesk.create.pipeline import store_of
from scholardesk.docmodel.model import Document
from scholardesk.refine import pipeline, proofread
from scholardesk.refine.actions import available_actions

router = APIRouter(tags=["refine"])
ROUTES.register("refine", RouterSpec(router), priority=32)


@router.get("/refine/actions")
def actions() -> list[dict[str, Any]]:
    return available_actions()


@router.post("/documents/{doc_id}/refine", response_model=JobRef)
def refine(doc_id: str, body: pipeline.RefineBody, ctx: Ctx) -> JobRef:
    store_of(ctx).head(doc_id, body.branch)  # 404 early
    pipeline.resolve_instruction(body)  # 422 early for an empty request
    return JobRef(
        jobId=ctx.jobs.submit(
            "document.refine", lambda jc: pipeline.propose(ctx, jc, doc_id, body)
        ).id
    )


@router.post("/documents/{doc_id}/refine/apply", response_model=Document)
def refine_apply(doc_id: str, body: pipeline.ApplyBody, ctx: Ctx) -> Document:
    return pipeline.apply_changes(ctx, doc_id, body)


@router.post("/documents/{doc_id}/proofread", response_model=JobRef)
def proofread_start(doc_id: str, body: proofread.ProofreadBody, ctx: Ctx) -> JobRef:
    store_of(ctx).head(doc_id, body.branch)
    return JobRef(
        jobId=ctx.jobs.submit(
            "document.proofread", lambda jc: proofread.proofread(ctx, jc, doc_id, body)
        ).id
    )


@router.post("/documents/{doc_id}/proofread/apply")
def proofread_apply(doc_id: str, body: proofread.ProofreadApplyBody, ctx: Ctx) -> dict[str, Any]:
    return proofread.apply_suggestions(ctx, doc_id, body)
