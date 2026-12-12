"""Model manager endpoints (IMPLEMENTATION §6 Models)."""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, HTTPException

from scholardesk.api.deps import Ctx
from scholardesk.api.registry import ROUTES, RouterSpec
from scholardesk.api.schemas import ConnectBody, ImportBody, JobRef, ModelIdBody
from scholardesk.jobs.manager import JobContext
from scholardesk.models import embedding
from scholardesk.models.manager import (
    CatalogView,
    EngineStatus,
    InstalledModel,
    ModelError,
    ModelManager,
)

router = APIRouter(prefix="/models", tags=["models"])
ROUTES.register("models", RouterSpec(router), priority=50)


def _mm(ctx: Ctx) -> ModelManager:
    mm: ModelManager = ctx.services["models"]
    return mm


@router.get("/catalog", response_model=list[CatalogView])
def catalog(ctx: Ctx) -> list[CatalogView]:
    return _mm(ctx).catalog()


@router.get("/installed", response_model=list[InstalledModel])
def installed(ctx: Ctx) -> list[InstalledModel]:
    return _mm(ctx).installed()


@router.get("/engine", response_model=EngineStatus)
def engine(ctx: Ctx) -> EngineStatus:
    return _mm(ctx).engine_status()


@router.post("/download", response_model=JobRef)
def download(body: ModelIdBody, ctx: Ctx) -> JobRef:
    mm = _mm(ctx)
    if body.id not in {m.id for m in mm.catalog_entries()}:
        raise HTTPException(404, "Unknown model")
    job = ctx.jobs.submit("model.download", lambda jc: mm.download(body.id, jc))
    return JobRef(jobId=job.id)


@router.post("/import", response_model=JobRef)
def import_model(body: ImportBody, ctx: Ctx) -> JobRef:
    mm = _mm(ctx)
    job = ctx.jobs.submit("model.import", lambda jc: mm.import_file(Path(body.path), jc, body.name))
    return JobRef(jobId=job.id)


@router.post("/activate", response_model=JobRef)
def activate(body: ModelIdBody, ctx: Ctx) -> JobRef:
    mm = _mm(ctx)
    job = ctx.jobs.submit("model.activate", lambda jc: mm.activate(body.id, jc))
    return JobRef(jobId=job.id)


@router.post("/connect")
def connect(body: ConnectBody, ctx: Ctx) -> dict[str, str]:
    try:
        return _mm(ctx).connect_remote(body.url, body.token, body.model)
    except ModelError as exc:
        raise HTTPException(409, str(exc)) from exc


@router.post("/deactivate")
def deactivate(ctx: Ctx) -> dict[str, bool]:
    _mm(ctx).deactivate()
    return {"ok": True}


@router.delete("/{model_id:path}")
def delete(model_id: str, ctx: Ctx) -> dict[str, bool]:
    try:
        _mm(ctx).delete(model_id)
    except ModelError as exc:
        raise HTTPException(409, str(exc)) from exc
    return {"ok": True}


__all__ = ["router", "JobContext"]


# -- search (embedding) model ----------------------------------------------------------------------------
@router.get("/embedding", response_model=embedding.EmbeddingStatus)
def embedding_status(ctx: Ctx) -> embedding.EmbeddingStatus:
    return embedding.status(ctx)


@router.post("/embedding/download", response_model=JobRef)
def embedding_download(ctx: Ctx) -> JobRef:
    return JobRef(
        jobId=ctx.jobs.submit("model.embedding", lambda jc: embedding.download(ctx, jc)).id
    )
