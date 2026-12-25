"""Background jobs with progress/token/op events, cancellation and SSE replay (IMPLEMENTATION §2, §6)."""

from __future__ import annotations

import json
import threading
import time
import traceback
import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any, Protocol

from scholardesk import errors
from scholardesk.errors import UserError
from scholardesk.llm.client import Cancelled
from scholardesk.storage.db import Database

EVENT_KINDS = ("progress", "token", "op", "done", "error")
TERMINAL = {"done", "error", "cancelled"}


class JobCancelled(Exception):
    """Raised inside a job when the user cancelled it."""


def now_iso() -> str:
    return datetime.now(UTC).isoformat()


@dataclass
class Event:
    id: int
    kind: str
    data: dict[str, Any]

    def to_sse(self) -> str:
        return f"id: {self.id}\nevent: {self.kind}\ndata: {json.dumps(self.data, ensure_ascii=False)}\n\n"


@dataclass
class Job:
    id: str
    kind: str
    status: str = "queued"  # queued | running | done | error | cancelled
    progress: float = 0.0
    message: str = ""
    result: Any = None
    error: str | None = None
    events: list[Event] = field(default_factory=list)
    cancel_flag: threading.Event = field(default_factory=threading.Event)
    lock: threading.Lock = field(default_factory=threading.Lock)

    def summary(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "kind": self.kind,
            "status": self.status,
            "progress": self.progress,
            "message": self.message,
            "result": self.result,
            "error": self.error,
        }


class ProgressSink(Protocol):
    """What long-running helpers need from a job: report progress and honour cancellation."""

    @property
    def cancelled(self) -> bool: ...
    def progress(self, fraction: float, message: str = "") -> None: ...


class JobContext:
    """Handed to the job function. All methods are thread-safe."""

    def __init__(self, manager: JobManager, job: Job) -> None:
        self._m, self.job = manager, job

    def check_cancelled(self) -> None:
        if self.job.cancel_flag.is_set():
            raise JobCancelled()

    def progress(self, fraction: float, message: str = "") -> None:
        self.check_cancelled()
        self.job.progress = max(0.0, min(1.0, fraction))
        self.job.message = message
        self._m._emit(self.job, "progress", {"progress": self.job.progress, "message": message})

    def token(self, text: str) -> None:
        self.check_cancelled()
        self._m._emit(self.job, "token", {"text": text})

    def op(self, payload: dict[str, Any]) -> None:
        self._m._emit(self.job, "op", payload)

    @property
    def cancelled(self) -> bool:
        return self.job.cancel_flag.is_set()


class JobManager:
    def __init__(self, db: Database | None = None, workers: int = 4) -> None:
        self.db = db
        self._jobs: dict[str, Job] = {}
        self._pool = ThreadPoolExecutor(max_workers=workers, thread_name_prefix="scholardesk-job")
        self._lock = threading.Lock()

    # -- submission ---------------------------------------------------------------------
    def submit(self, kind: str, fn: Callable[[JobContext], Any]) -> Job:
        job = Job(id=uuid.uuid4().hex, kind=kind)
        with self._lock:
            self._jobs[job.id] = job
        self._persist(job, created=True)
        self._pool.submit(self._run, job, fn)
        return job

    def _run(self, job: Job, fn: Callable[[JobContext], Any]) -> None:
        ctx = JobContext(self, job)
        if job.cancel_flag.is_set():
            self._finish(job, "cancelled")
            return
        job.status = "running"
        self._persist(job)
        try:
            result = fn(ctx)
        except (JobCancelled, Cancelled):  # stopped between steps, or while the model was answering
            self._finish(job, "cancelled")
        except Exception as exc:  # noqa: BLE001 - job boundary: report everything
            job.error = (
                errors.TRANSLATE(str(exc))
                if isinstance(exc, UserError)
                else f"{type(exc).__name__}: {exc}"
            )
            job.message = traceback.format_exc(limit=3) if _debug() else job.error
            self._emit(job, "error", {"error": job.error})
            self._finish(job, "error")
        else:
            job.result = result
            job.progress = 1.0
            self._emit(job, "done", {"result": result})
            self._finish(job, "done")

    def _finish(self, job: Job, status: str) -> None:
        job.status = status
        if status == "cancelled":
            self._emit(job, "error", {"error": "cancelled", "cancelled": True})
        self._persist(job, finished=True)

    # -- events -------------------------------------------------------------------------
    def _emit(self, job: Job, kind: str, data: dict[str, Any]) -> None:
        with job.lock:
            job.events.append(Event(len(job.events) + 1, kind, data))

    def events_after(self, job: Job, last_id: int) -> list[Event]:
        with job.lock:
            return job.events[last_id:]

    # -- queries ------------------------------------------------------------------------
    def get(self, job_id: str) -> Job | None:
        return self._jobs.get(job_id)

    def cancel(self, job_id: str) -> bool:
        job = self._jobs.get(job_id)
        if job is None or job.status in TERMINAL:
            return False
        job.cancel_flag.set()
        return True

    def active(self) -> list[Job]:
        """Jobs that have not finished (queued or running)."""
        return [j for j in list(self._jobs.values()) if j.status not in TERMINAL]

    def cancel_all(self, wait_s: float = 10.0) -> bool:
        """Ask every unfinished job to stop and wait for them. True when nothing is left running."""
        for j in self.active():
            j.cancel_flag.set()
        end = time.monotonic() + wait_s
        while self.active() and time.monotonic() < end:
            time.sleep(0.02)
        return not self.active()

    def wait(self, job_id: str, timeout: float = 10.0) -> Job:
        """Test helper: block until terminal."""
        job = self._jobs[job_id]
        end = time.monotonic() + timeout
        while job.status not in TERMINAL:
            if time.monotonic() > end:
                raise TimeoutError(job_id)
            time.sleep(0.01)
        return job

    def shutdown(self) -> None:
        for j in list(self._jobs.values()):
            j.cancel_flag.set()
        self._pool.shutdown(wait=False, cancel_futures=True)

    # -- persistence --------------------------------------------------------------------
    def _persist(self, job: Job, created: bool = False, finished: bool = False) -> None:
        if self.db is None:
            return
        try:
            if created:
                self.db.execute(
                    "INSERT INTO jobs(id,kind,status,progress,created_at) VALUES(?,?,?,?,?)",
                    (job.id, job.kind, job.status, 0.0, now_iso()),
                )
            else:
                self.db.execute(
                    "UPDATE jobs SET status=?, progress=?, result_json=?, error=?, finished_at=? WHERE id=?",
                    (
                        job.status,
                        job.progress,
                        json.dumps(job.result, default=str) if job.result is not None else None,
                        job.error,
                        now_iso() if finished else None,
                        job.id,
                    ),
                )
        except Exception:  # noqa: BLE001 - persistence must never break a job
            pass


def _debug() -> bool:
    import os

    return os.environ.get("SCHOLARDESK_DEBUG") == "1"
