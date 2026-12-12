"""Project backup and restore: one zip a user can copy to a USB stick."""

from __future__ import annotations

import re
import shutil
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from scholardesk import backup
from scholardesk.api.deps import Ctx
from scholardesk.api.registry import ROUTES, RouterSpec
from scholardesk.api.schemas import JobRef
from scholardesk.errors import UserError

router = APIRouter(tags=["backups"])
ROUTES.register("backups", RouterSpec(router), priority=40)
_SAFE = re.compile(r"^[\w][\w .\-]{0,150}\.scholardesk\.zip$", re.UNICODE)


class RestoreBody(BaseModel):
    path: str | None = Field(
        default=None, max_length=2000
    )  # a file chosen by the user (USB, downloads)
    name: str | None = None  # or one of the backups made on this computer


class CopyBody(BaseModel):
    dest: str = Field(min_length=1, max_length=2000)


def _file(ctx: Ctx, name: str) -> Path:
    if not _SAFE.match(name) or ".." in name:
        raise HTTPException(400, "Invalid file name")
    p = backup.backups_dir(ctx) / name
    if not p.is_file():
        raise HTTPException(404, "That backup no longer exists")
    return p


@router.post("/projects/{project_id}/backup", response_model=JobRef)
def make_backup(project_id: str, ctx: Ctx) -> JobRef:
    if ctx.db.one("SELECT 1 FROM projects WHERE id=?", (project_id,)) is None:
        raise HTTPException(404, "Unknown project")
    return JobRef(
        jobId=ctx.jobs.submit("project.backup", lambda jc: backup.backup(ctx, jc, project_id)).id
    )


@router.post("/projects/restore", response_model=JobRef)
def restore(body: RestoreBody, ctx: Ctx) -> JobRef:
    if body.path:
        src = Path(body.path)
        if not src.is_absolute():
            raise HTTPException(422, "Give the full path of the backup file.")
    elif body.name:
        src = _file(ctx, body.name)
    else:
        raise HTTPException(422, "Choose a backup to restore.")
    return JobRef(
        jobId=ctx.jobs.submit("project.restore", lambda jc: backup.restore(ctx, jc, src)).id
    )


@router.get("/backups")
def list_backups(ctx: Ctx) -> list[dict[str, Any]]:
    return backup.list_backups(ctx)


@router.get("/backups/{name}")
def download(name: str, ctx: Ctx) -> FileResponse:
    return FileResponse(_file(ctx, name), media_type="application/zip", filename=name)


@router.post("/backups/{name}/copy")
def copy(name: str, body: CopyBody, ctx: Ctx) -> dict[str, str]:
    src = _file(ctx, name)
    dest = Path(body.dest)
    if not dest.is_absolute() or dest.is_dir() or not dest.parent.is_dir():
        raise UserError("Choose a file name in an existing folder.")
    shutil.copyfile(src, dest)
    return {"saved": str(dest)}


@router.delete("/backups/{name}")
def delete(name: str, ctx: Ctx) -> dict[str, bool]:
    _file(ctx, name).unlink()
    return {"ok": True}
