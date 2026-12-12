from __future__ import annotations

import json
import time

from fastapi.testclient import TestClient

from scholardesk.api.deps import AppContext
from scholardesk.jobs.manager import JobContext, JobManager


def _parse(lines: list[str]) -> list[tuple[str, dict]]:  # type: ignore[type-arg]
    out, kind = [], ""
    for ln in lines:
        if ln.startswith("event: "):
            kind = ln[7:]
        elif ln.startswith("data: "):
            out.append((kind, json.loads(ln[6:])))
    return out


def test_job_runs_and_emits_events() -> None:
    m = JobManager()

    def work(ctx: JobContext) -> dict[str, int]:
        ctx.progress(0.5, "half")
        ctx.token("hi")
        ctx.op({"op": "insert_block"})
        return {"n": 1}

    job = m.wait(m.submit("t", work).id)
    assert job.status == "done" and job.result == {"n": 1} and job.progress == 1.0
    assert [e.kind for e in job.events] == ["progress", "token", "op", "done"]


def test_job_error_is_reported() -> None:
    m = JobManager()

    def boom(ctx: JobContext) -> None:
        raise ValueError("nope")

    job = m.wait(m.submit("t", boom).id)
    assert job.status == "error" and "nope" in (job.error or "")
    assert job.events[-1].kind == "error"


def test_job_cancel() -> None:
    m = JobManager()

    def slow(ctx: JobContext) -> None:
        for i in range(500):
            ctx.progress(i / 500)
            time.sleep(0.01)

    job = m.submit("t", slow)
    time.sleep(0.05)
    assert m.cancel(job.id) is True
    m.wait(job.id)
    assert job.status == "cancelled"
    assert m.cancel(job.id) is False


def test_job_is_persisted(client: TestClient) -> None:
    ctx: AppContext = client.app.state.ctx  # type: ignore[attr-defined]
    job = ctx.jobs.wait(ctx.jobs.submit("persist", lambda c: {"ok": True}).id)
    row = ctx.db.one("SELECT status, result_json FROM jobs WHERE id=?", (job.id,))
    assert row["status"] == "done" and json.loads(row["result_json"]) == {"ok": True}


def test_sse_stream_and_replay(client: TestClient) -> None:
    ctx: AppContext = client.app.state.ctx  # type: ignore[attr-defined]

    def work(c: JobContext) -> str:
        c.progress(0.25, "a")
        c.token("x")
        return "fin"

    job = ctx.jobs.submit("sse", work)
    ctx.jobs.wait(job.id)  # late subscriber still gets everything (replay)
    with client.stream("GET", f"/api/v1/jobs/{job.id}/events") as r:
        assert r.headers["content-type"].startswith("text/event-stream")
        events = _parse(list(r.iter_lines()))
    assert [k for k, _ in events] == ["progress", "token", "done", "end"]
    assert events[-2][1]["result"] == "fin"
    with client.stream("GET", f"/api/v1/jobs/{job.id}/events", params={"last_event_id": 2}) as r:
        assert [k for k, _ in _parse(list(r.iter_lines()))] == ["done", "end"]


def test_job_endpoints(client: TestClient) -> None:
    ctx: AppContext = client.app.state.ctx  # type: ignore[attr-defined]
    job = ctx.jobs.wait(ctx.jobs.submit("x", lambda c: 7).id)
    assert client.get(f"/api/v1/jobs/{job.id}").json()["result"] == 7
    assert client.get("/api/v1/jobs/missing").status_code == 404
    assert client.post("/api/v1/jobs/missing/cancel").status_code == 404
