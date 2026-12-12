"""System, settings and job endpoints."""

from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse

from scholardesk import __version__
from scholardesk.api.deps import Ctx
from scholardesk.api.registry import ROUTES, RouterSpec
from scholardesk.api.schemas import AppSettings, Health, JobInfo
from scholardesk.jobs.manager import TERMINAL
from scholardesk.registry import describe_registries
from scholardesk.settings_store import load_app_settings, save_app_settings
from scholardesk.system.hardware import Hardware

public = APIRouter(tags=["system"])
router = APIRouter(tags=["system"])
ROUTES.register("system.public", RouterSpec(public, public=True), priority=100)
ROUTES.register("system", RouterSpec(router), priority=90)


@public.get("/health", response_model=Health)
def health(ctx: Ctx) -> Health:
    return Health(
        version=__version__,
        schema_version=int(ctx.db.get_meta("schema_version", "0") or 0),
        vector_search=ctx.db.vec_loaded,
        embed_model=ctx.db.get_meta("embed_model"),
    )


@router.get("/settings", response_model=AppSettings)
def get_settings(ctx: Ctx) -> AppSettings:
    return load_app_settings(ctx.settings)


@router.put("/settings", response_model=AppSettings)
def put_settings(body: AppSettings, ctx: Ctx) -> AppSettings:
    save_app_settings(ctx.settings, body)
    return body


@router.get("/system/hardware", response_model=Hardware)
def hardware(ctx: Ctx) -> Hardware:
    hw: Hardware = ctx.services["models"].hardware()
    return hw


@router.get("/system/registries")
def registries() -> dict[str, list[dict[str, object]]]:
    """Which providers/backends/parsers/etc. are registered (diagnostics, dynamic UIs)."""
    return describe_registries()


@router.get("/jobs/{job_id}", response_model=JobInfo)
def get_job(job_id: str, ctx: Ctx) -> JobInfo:
    job = ctx.jobs.get(job_id)
    if job is None:
        raise HTTPException(404, "Unknown job")
    return JobInfo(**job.summary())


@router.post("/jobs/{job_id}/cancel", response_model=JobInfo)
def cancel_job(job_id: str, ctx: Ctx) -> JobInfo:
    job = ctx.jobs.get(job_id)
    if job is None:
        raise HTTPException(404, "Unknown job")
    ctx.jobs.cancel(job_id)
    return JobInfo(**job.summary())


@router.get("/jobs/{job_id}/events")
async def job_events(job_id: str, ctx: Ctx, last_event_id: int = 0) -> StreamingResponse:
    job = ctx.jobs.get(job_id)
    if job is None:
        raise HTTPException(404, "Unknown job")

    async def stream() -> AsyncIterator[str]:
        sent = last_event_id
        while True:
            events = ctx.jobs.events_after(job, sent)
            for ev in events:
                sent = ev.id
                yield ev.to_sse()
            if not events and job.status in TERMINAL:
                # terminal and drained
                if not ctx.jobs.events_after(job, sent):
                    yield f"event: end\ndata: {json.dumps({'status': job.status})}\n\n"
                    return
            else:
                await asyncio.sleep(0.03)

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
