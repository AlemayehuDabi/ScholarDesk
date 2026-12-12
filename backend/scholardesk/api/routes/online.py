"""Online research (PRODUCT 4.5). Every route except /online/status answers 403 while the online switch is
off, and the research package can only reach the network through OnlineGate."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from scholardesk.api.deps import AppContext, Ctx
from scholardesk.api.registry import ROUTES, RouterSpec
from scholardesk.api.schemas import JobRef
from scholardesk.research import PaperMeta, service, to_csl
from scholardesk.settings_store import load_app_settings


def require_online(ctx: Ctx) -> None:
    if not load_app_settings(ctx.settings).online_enabled:
        raise HTTPException(
            403, "Online research is switched off. Turn it on in Settings to use this."
        )


gated = APIRouter(tags=["online"], dependencies=[Depends(require_online)])
open_ = APIRouter(tags=["online"])
router = APIRouter()
router.include_router(open_)
router.include_router(gated)
ROUTES.register("online", RouterSpec(router), priority=33)


class SearchBody(BaseModel):
    query: str = Field(min_length=2, max_length=300)
    providers: list[str] | None = None
    limit: int = Field(default=10, ge=1, le=50)


class LookupBody(BaseModel):
    doi: str | None = Field(default=None, max_length=200)
    title: str | None = Field(default=None, max_length=300)


class FetchBody(BaseModel):
    paper: PaperMeta
    collection_id: str | None = None


class QueueBody(BaseModel):
    kind: str
    payload: dict[str, Any]


@open_.get("/online/status")
def status(ctx: Ctx) -> dict[str, Any]:
    s = load_app_settings(ctx.settings)
    return {
        "enabled": s.online_enabled,
        "providers": service.providers_info(),
        "pending": service.queue_pending(ctx),
        "contactEmailSet": bool(s.contact_email.strip()),
    }


@gated.post("/online/search")
def search(body: SearchBody, ctx: Ctx) -> dict[str, Any]:
    return service.search(ctx, body.query, body.providers, body.limit)


@gated.post("/online/lookup")
def lookup(body: LookupBody, ctx: Ctx) -> dict[str, Any]:
    if not (body.doi or body.title):
        raise HTTPException(422, "Give a DOI or a title.")
    meta = service.lookup(ctx, body.doi, body.title)
    if meta is None:
        raise HTTPException(404, "No matching paper was found.")
    return {"paper": meta.model_dump(), "csl": to_csl(meta)}


@gated.post("/online/fetch", response_model=JobRef)
def fetch(body: FetchBody, ctx: Ctx) -> JobRef:
    job = ctx.jobs.submit(
        "online.fetch", lambda jc: service.download(ctx, jc, body.paper, body.collection_id)
    )
    return JobRef(jobId=job.id)


@gated.get("/online/queue")
def queue(ctx: Ctx) -> list[dict[str, Any]]:
    return service.queue_list(ctx)


@gated.post("/online/queue", status_code=201)
def queue_add(body: QueueBody, ctx: Ctx) -> dict[str, Any]:
    return service.enqueue(ctx, body.kind, body.payload)


@gated.delete("/online/queue/{item_id}")
def queue_remove(item_id: str, ctx: Ctx) -> dict[str, bool]:
    service.queue_remove(ctx, item_id)
    return {"ok": True}


@gated.post("/online/queue/run", response_model=JobRef)
def queue_run(ctx: Ctx) -> JobRef:
    return JobRef(jobId=ctx.jobs.submit("online.queue", lambda jc: service.run_queue(ctx, jc)).id)


__all__ = ["router", "AppContext"]
