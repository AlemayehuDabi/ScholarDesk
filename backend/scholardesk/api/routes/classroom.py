"""Classroom mode (PRODUCT Flow E): host this computer's model for a class, or join a host. LAN only."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from scholardesk.api.deps import Ctx
from scholardesk.api.registry import ROUTES, RouterSpec
from scholardesk.api.schemas import JobRef
from scholardesk.classroom import DEFAULT_PORT, client
from scholardesk.classroom.discovery import discover_all
from scholardesk.classroom.host import ClassroomError, ClassroomHost, host_name_default

router = APIRouter(tags=["classroom"])
ROUTES.register("classroom", RouterSpec(router), priority=36)


def host_of(ctx: Ctx) -> ClassroomHost:
    h = ctx.services.get("classroom_host")
    if h is None:
        mm, llm = ctx.services["models"], ctx.services["llm"]

        def upstream() -> tuple[str, dict[str, str]] | None:
            return None if mm.active_backend == "remote" else llm.upstream()

        h = ClassroomHost(upstream, lambda: llm.model_id, lambda: dict(llm.default_opts))
        ctx.services["classroom_host"] = h
    return h


class StartBody(BaseModel):
    name: str | None = Field(default=None, max_length=60)
    port: int = Field(default=DEFAULT_PORT, ge=0, le=65535)
    concurrency: int = Field(default=2, ge=1, le=16)


class JoinBody(BaseModel):
    host: str = Field(min_length=1, max_length=200)
    port: int = Field(default=DEFAULT_PORT, ge=1, le=65535)
    code: str = Field(min_length=3, max_length=20)
    name: str = Field(default="Student", max_length=40)


@router.get("/classroom/status")
def status(ctx: Ctx) -> dict[str, Any]:
    return {"host": host_of(ctx).status(), "client": client.status(ctx)}


@router.post("/classroom/host/start")
def start(body: StartBody, ctx: Ctx) -> dict[str, Any]:
    h = host_of(ctx)
    if client.load_state(ctx) is not None and ctx.services["models"].active_backend == "remote":
        raise HTTPException(
            409, "This computer is using a class host's model. Leave the class first."
        )
    try:
        h.start(name=body.name or host_name_default(), port=body.port, concurrency=body.concurrency)
    except ClassroomError as exc:
        raise HTTPException(409, str(exc)) from exc
    return h.status()


@router.post("/classroom/host/stop")
def stop(ctx: Ctx) -> dict[str, Any]:
    h = host_of(ctx)
    h.stop()
    return h.status()


@router.post("/classroom/host/rotate-code")
def rotate(ctx: Ctx) -> dict[str, Any]:
    h = host_of(ctx)
    if not h.running:
        raise HTTPException(409, "This computer is not hosting.")
    h.rotate_code()
    return h.status()


@router.delete("/classroom/host/students/{student_id}")
def kick(student_id: str, ctx: Ctx) -> dict[str, Any]:
    h = host_of(ctx)
    h.kick(student_id)
    return h.status()


@router.post("/classroom/discover", response_model=JobRef)
def discover(ctx: Ctx) -> JobRef:
    def run(jc: Any) -> dict[str, Any]:
        jc.progress(0.1, "Looking for classes on your network")
        hosts = discover_all(2.5)
        jc.progress(1.0, "Done")
        return {"hosts": hosts}

    return JobRef(jobId=ctx.jobs.submit("classroom.discover", run).id)


@router.post("/classroom/join")
def join(body: JoinBody, ctx: Ctx) -> dict[str, Any]:
    try:
        client.join(ctx, body.host, body.port, body.code, body.name)
    except ClassroomError as exc:
        raise HTTPException(409, str(exc)) from exc
    return {"host": host_of(ctx).status(), "client": client.status(ctx)}


@router.post("/classroom/leave")
def leave(ctx: Ctx) -> dict[str, Any]:
    client.leave(ctx)
    return {"host": host_of(ctx).status(), "client": client.status(ctx)}


@router.post("/classroom/reconnect")
def reconnect(ctx: Ctx) -> dict[str, Any]:
    try:
        client.reconnect(ctx)
    except ClassroomError as exc:
        raise HTTPException(409, str(exc)) from exc
    return {"host": host_of(ctx).status(), "client": client.status(ctx)}
