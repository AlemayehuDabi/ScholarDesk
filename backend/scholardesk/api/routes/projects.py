"""Projects (workspaces of documents, chats, notes, flashcards). Rows in the shared DB (D-002)."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, HTTPException

from scholardesk.api.deps import Ctx
from scholardesk.api.registry import ROUTES, RouterSpec
from scholardesk.api.schemas import Project, ProjectBody
from scholardesk.jobs.manager import now_iso

router = APIRouter(prefix="/projects", tags=["projects"])
ROUTES.register("projects", RouterSpec(router), priority=60)


def _row(r: object) -> Project:
    return Project(id=r["id"], name=r["name"], created_at=r["created_at"])  # type: ignore[index]


@router.get("", response_model=list[Project])
def list_projects(ctx: Ctx) -> list[Project]:
    return [_row(r) for r in ctx.db.query("SELECT * FROM projects ORDER BY created_at")]


@router.post("", response_model=Project, status_code=201)
def create(body: ProjectBody, ctx: Ctx) -> Project:
    pid = uuid.uuid4().hex
    ctx.db.execute(
        "INSERT INTO projects(id,name,created_at) VALUES(?,?,?)",
        (pid, body.name.strip(), now_iso()),
    )
    return _row(ctx.db.one("SELECT * FROM projects WHERE id=?", (pid,)))


@router.put("/{project_id}", response_model=Project)
def rename(project_id: str, body: ProjectBody, ctx: Ctx) -> Project:
    cur = ctx.db.execute("UPDATE projects SET name=? WHERE id=?", (body.name.strip(), project_id))
    if cur.rowcount == 0:
        raise HTTPException(404, "Unknown project")
    return _row(ctx.db.one("SELECT * FROM projects WHERE id=?", (project_id,)))


@router.delete("/{project_id}")
def delete(project_id: str, ctx: Ctx) -> dict[str, bool]:
    ctx.db.execute("DELETE FROM projects WHERE id=?", (project_id,))
    return {"ok": True}
