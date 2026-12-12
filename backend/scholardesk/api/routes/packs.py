"""Offline knowledge packs (PRODUCT 4.6): catalog, install, import from USB, remove, read an article."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from scholardesk.api.deps import Ctx
from scholardesk.api.registry import ROUTES, RouterSpec
from scholardesk.api.schemas import JobRef
from scholardesk.packs import store, zim

router = APIRouter(tags=["packs"])
ROUTES.register("packs", RouterSpec(router), priority=35)


class PackIdBody(BaseModel):
    id: str


class ImportBody(BaseModel):
    path: str = Field(min_length=1, max_length=2000)


@router.get("/packs/catalog")
def catalog(ctx: Ctx) -> list[dict[str, Any]]:
    return store.catalog_view(ctx)


@router.get("/packs/installed")
def installed(ctx: Ctx) -> list[dict[str, Any]]:
    return store.installed(ctx)


@router.post("/packs/download", response_model=JobRef)
def download(body: PackIdBody, ctx: Ctx) -> JobRef:
    if not any(p["id"] == body.id for p in store.catalog()):
        raise HTTPException(404, "Unknown knowledge pack")
    return JobRef(
        jobId=ctx.jobs.submit("packs.download", lambda jc: store.download(ctx, jc, body.id)).id
    )


@router.post("/packs/import", response_model=JobRef)
def import_pack(body: ImportBody, ctx: Ctx) -> JobRef:
    src = Path(body.path)
    if not src.is_absolute():
        raise HTTPException(422, "Give the full path of the .zim file.")
    return JobRef(
        jobId=ctx.jobs.submit("packs.import", lambda jc: store.import_file(ctx, jc, src)).id
    )


@router.delete("/packs/{pack_id}")
def remove(pack_id: str, ctx: Ctx) -> dict[str, bool]:
    store.remove(ctx, pack_id)
    return {"ok": True}


@router.get("/packs/{pack_id}/search")
def search(pack_id: str, q: str, ctx: Ctx, limit: int = 8) -> list[dict[str, str]]:
    path = store.path_of(ctx, pack_id)
    return [{"path": p, "title": t} for p, t in zim.search(path, q, min(limit, 20))]


@router.get("/packs/{pack_id}/article")
def article(pack_id: str, path: str, ctx: Ctx) -> dict[str, Any]:
    title, sections = zim.article(store.path_of(ctx, pack_id), path)
    return {
        "packId": pack_id,
        "path": path,
        "title": title,
        "sections": [{"heading": s.heading, "text": s.text} for s in sections],
    }
