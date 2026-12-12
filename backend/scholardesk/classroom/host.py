"""The Classroom host: a small authenticated proxy in front of this computer's model server, reachable on
the local network. It forwards chat requests only (no files, no library, no settings) through a fair
first-come queue, with a join code that students exchange for a private token."""

from __future__ import annotations

import asyncio
import contextlib
import json
import secrets
import socket
import threading
import time
import uuid
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import httpx
import uvicorn
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response, StreamingResponse

from scholardesk.classroom import DEFAULT_PORT, new_code, normalize_code
from scholardesk.classroom.discovery import ADVERTISERS, lan_addresses
from scholardesk.errors import UserError

MAX_BODY = 512 * 1024
MAX_PER_CLIENT = 2  # in-flight requests (running + waiting) one student may have
JOIN_FAILS = 5
JOIN_WINDOW_S = 60.0
LOOPBACK = {"127.0.0.1", "::1"}


class ClassroomError(UserError):
    pass


@dataclass
class Student:
    id: str
    name: str
    ip: str
    token: str
    joined_at: float
    last_seen: float
    requests: int = 0
    chunks: int = 0
    inflight: int = 0


@dataclass
class Ticket:
    student: str
    since: float = field(default_factory=time.monotonic)


class ClassroomHost:
    """State + proxy. `upstream` returns (base_url, headers) of the local model server, or None."""

    def __init__(self, upstream: Any, model_name: Any, default_opts: Any = None) -> None:
        self._upstream = upstream
        self._model_name = model_name
        self._default_opts: Callable[[], dict[str, Any]] = default_opts or dict
        self.lock = threading.RLock()
        self.running = False
        self.port = 0
        self.name = "Classroom"
        self.code = ""
        self.concurrency = 2
        self.max_tokens = 4096
        self.students: dict[str, Student] = {}
        self._by_token: dict[str, str] = {}
        self._waiting: deque[Ticket] = deque()
        self._active = 0
        self._fails: dict[str, list[float]] = {}
        self.served = 0
        self._server: uvicorn.Server | None = None
        self._thread: threading.Thread | None = None
        self._advert: Any = None

    # -- lifecycle ---------------------------------------------------------------------------------------
    def start(
        self, *, name: str, port: int = DEFAULT_PORT, concurrency: int = 2, bind: str = "0.0.0.0"
    ) -> None:  # noqa: S104 - the whole point: reachable on the LAN
        with self.lock:
            if self.running:
                raise ClassroomError("This computer is already hosting.")
            if self._upstream() is None:
                raise ClassroomError(
                    "Choose a model first: the host needs a model on this computer."
                )
            self.name = name.strip() or "Classroom"
            self.concurrency = max(1, min(16, concurrency))
            self.code = new_code()
            self.students.clear()
            self._by_token.clear()
            self._waiting.clear()
            self._active = 0
            self.served = 0
        app = build_proxy_app(self)
        last: Exception | None = None
        for p in [port] if port == 0 else range(port, port + 20):
            if p and not _port_free(p, bind):
                continue
            try:
                cfg = uvicorn.Config(app, host=bind, port=p, log_level="warning", access_log=False)
                server = uvicorn.Server(cfg)
                thread = threading.Thread(target=server.run, name="classroom-host", daemon=True)
                thread.start()
                deadline = time.monotonic() + 8
                while not server.started and thread.is_alive() and time.monotonic() < deadline:
                    time.sleep(0.02)
                if not server.started:
                    thread.join(1)
                    raise OSError(f"port {p} is busy")
                self._server, self._thread = server, thread
                self.port = int(server.servers[0].sockets[0].getsockname()[1])
                break
            except OSError as exc:
                last = exc
        else:
            raise ClassroomError(f"Could not open a port for the class ({last}).")
        with self.lock:
            self.running = True
        self._advertise()

    def _advertise(self) -> None:
        ADVERTISERS.autodiscover("scholardesk.classroom")
        addrs = lan_addresses()
        if not addrs:
            return
        for e in ADVERTISERS.entries():
            try:
                self._advert = ADVERTISERS.create(e.key).advertise(
                    self.name,
                    self.port,
                    addrs,
                    {"name": self.name, "model": str(self._model_name() or ""), "v": "1"},
                )
                return
            except Exception:  # noqa: BLE001 - discovery is a convenience; typing the address still works
                continue

    def stop(self) -> None:
        with self.lock:
            was = self.running
            self.running = False
            self.students.clear()
            self._by_token.clear()
            self._waiting.clear()
        if self._advert is not None:
            with contextlib.suppress(Exception):
                self._advert.close()
            self._advert = None
        if was and self._server is not None:
            self._server.should_exit = True
            if self._thread:
                self._thread.join(5)
        self._server = self._thread = None
        self.port = 0

    def rotate_code(self) -> str:
        with self.lock:
            self.code = new_code()
            return self.code

    # -- students ----------------------------------------------------------------------------------------
    def join(self, code: str, name: str, ip: str) -> dict[str, Any]:
        now = time.monotonic()
        with self.lock:
            recent = [t for t in self._fails.get(ip, []) if now - t < JOIN_WINDOW_S]
            if len(recent) >= JOIN_FAILS:
                raise ClassroomError("Too many wrong codes. Wait a minute and try again.")
            if not self.running or normalize_code(code) != self.code:
                self._fails[ip] = [*recent, now]
                raise ClassroomError("That code is not right. Check it with your teacher.")
            self._fails.pop(ip, None)
            s = Student(
                id=uuid.uuid4().hex[:10],
                name=(name.strip() or "Student")[:40],
                ip=ip,
                token=secrets.token_urlsafe(24),
                joined_at=time.time(),
                last_seen=time.time(),
            )
            self.students[s.id] = s
            self._by_token[s.token] = s.id
            return {
                "token": s.token,
                "studentId": s.id,
                "hostName": self.name,
                "model": str(self._model_name() or ""),
                "ctxSize": 4096,
                "maxTokens": self.max_tokens,
            }

    def authenticate(self, token: str) -> Student | None:
        with self.lock:
            sid = self._by_token.get(token)
            s = self.students.get(sid or "")
            if s:
                s.last_seen = time.time()
            return s

    def kick(self, student_id: str) -> None:
        with self.lock:
            s = self.students.pop(student_id, None)
            if s:
                self._by_token.pop(s.token, None)
                self._waiting = deque(t for t in self._waiting if t.student != student_id)

    # -- the queue ---------------------------------------------------------------------------------------
    def enqueue(self, s: Student) -> Ticket | None:
        with self.lock:
            if s.inflight >= MAX_PER_CLIENT:
                return None
            s.inflight += 1
            s.requests += 1
            t = Ticket(s.id)
            self._waiting.append(t)
            return t

    def position(self, t: Ticket) -> int | None:
        """0 = this ticket may run now (and now counts as running); n = how many requests are ahead of it;
        None = it is not waiting any more (cancelled or removed)."""
        with self.lock:
            if t not in self._waiting:
                return None
            idx = list(self._waiting).index(t)
            if idx == 0 and self._active < self.concurrency:
                self._waiting.remove(t)
                self._active += 1
                return 0
            return max(1, idx + max(0, self._active - self.concurrency + 1))

    def release(self, t: Ticket, ran: bool) -> None:
        with self.lock:
            if t in self._waiting:
                self._waiting.remove(t)
            if ran:
                self._active = max(0, self._active - 1)
                self.served += 1
            s = self.students.get(t.student)
            if s:
                s.inflight = max(0, s.inflight - 1)

    # -- status ------------------------------------------------------------------------------------------
    def status(self) -> dict[str, Any]:
        with self.lock:
            now = time.time()
            return {
                "running": self.running,
                "name": self.name,
                "code": self.code if self.running else "",
                "port": self.port,
                "addresses": [f"{a}:{self.port}" for a in lan_addresses()] if self.running else [],
                "model": str(self._model_name() or ""),
                "concurrency": self.concurrency,
                "active": self._active,
                "waiting": len(self._waiting),
                "served": self.served,
                "students": [
                    {
                        "id": s.id,
                        "name": s.name,
                        "ip": s.ip,
                        "requests": s.requests,
                        "inflight": s.inflight,
                        "idleSeconds": int(now - s.last_seen),
                        "joinedAt": s.joined_at,
                    }
                    for s in self.students.values()
                ],
            }


def _port_free(port: int, bind: str) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            s.bind((bind, port))
        except OSError:
            return False
    return True


def build_proxy_app(host: ClassroomHost) -> FastAPI:
    app = FastAPI(
        title="ScholarDesk Classroom host", docs_url=None, redoc_url=None, openapi_url=None
    )

    def deny(code: int, msg: str) -> JSONResponse:
        return JSONResponse({"detail": msg}, status_code=code)

    def student_of(request: Request) -> Student | None:
        auth = request.headers.get("authorization", "")
        return host.authenticate(auth[7:].strip()) if auth.lower().startswith("bearer ") else None

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.post("/classroom/join")
    async def join(request: Request) -> JSONResponse:
        try:
            body = json.loads((await request.body())[:2048] or b"{}")
            code, name = str(body.get("code", "")), str(body.get("name", ""))
        except (ValueError, AttributeError):
            return deny(400, "Send a code and a name.")
        ip = request.client.host if request.client else "?"
        try:
            return JSONResponse(host.join(code, name, ip))
        except ClassroomError as exc:
            return deny(429 if "Too many" in str(exc) else 403, str(exc))

    @app.get("/v1/models")
    async def models(request: Request) -> Response:
        if student_of(request) is None:
            return deny(401, "Join the class first.")
        return JSONResponse(
            {"data": [{"id": str(host._model_name() or "model"), "object": "model"}]}
        )

    @app.post("/tokenize")
    async def tokenize(request: Request) -> Response:
        if student_of(request) is None:
            return deny(401, "Join the class first.")
        up = host._upstream()
        if up is None:
            return deny(503, "The host has no model running.")
        base, headers = up
        async with httpx.AsyncClient(base_url=base, headers=headers, timeout=10) as c:
            r = await c.post(
                "/tokenize",
                content=(await request.body())[:MAX_BODY],
                headers={"content-type": "application/json"},
            )
        return Response(r.content, status_code=r.status_code, media_type="application/json")

    @app.post("/v1/chat/completions")
    async def chat(request: Request) -> Response:
        s = student_of(request)
        if s is None:
            return deny(401, "Join the class first.")
        raw = await request.body()
        if len(raw) > MAX_BODY:
            return deny(413, "That request is too large.")
        try:
            payload = json.loads(raw)
            if not isinstance(payload, dict) or not isinstance(payload.get("messages"), list):
                raise ValueError
        except ValueError:
            return deny(400, "That is not a chat request.")
        # Only chat generation is allowed through; the host's own limits win.
        for (
            k,
            v,
        ) in (
            host._default_opts().items()
        ):  # e.g. the model's chat-template settings, set by the host
            payload.setdefault(k, v)
        payload["max_tokens"] = min(
            int(payload.get("max_tokens") or host.max_tokens), host.max_tokens
        )
        payload.pop("model", None)
        up = host._upstream()
        if up is None:
            return deny(503, "The host has no model running.")
        ticket = host.enqueue(s)
        if ticket is None:
            return deny(429, "You already have requests waiting. Please wait for them to finish.")
        base, headers = up
        stream = bool(payload.get("stream"))
        if stream:
            return StreamingResponse(
                _stream(host, s, ticket, base, headers, payload),
                media_type="text/event-stream",
                headers={"cache-control": "no-cache"},
            )
        ran = False
        try:
            while (pos := host.position(ticket)) != 0:
                if pos is None:
                    return deny(499, "Cancelled.")
                await asyncio.sleep(0.05)
            ran = True
            async with httpx.AsyncClient(
                base_url=base, headers=headers, timeout=httpx.Timeout(600, connect=10)
            ) as c:
                r = await c.post("/v1/chat/completions", json=payload)
            return Response(r.content, status_code=r.status_code, media_type="application/json")
        except httpx.HTTPError:
            return deny(502, "The host's model did not answer.")
        finally:
            host.release(ticket, ran)

    return app


async def _stream(
    host: ClassroomHost,
    s: Student,
    ticket: Ticket,
    base: str,
    headers: dict[str, str],
    payload: dict[str, Any],
) -> Any:
    ran = False
    try:
        last_note = -1
        while (pos := host.position(ticket)) != 0:
            if pos is None:
                return
            if (
                pos != last_note
            ):  # a comment line: invisible to the client's parser, tells it where it is in line
                yield f": queued {pos}\n\n".encode()
                last_note = pos
            await asyncio.sleep(0.1)
        ran = True
        async with (
            httpx.AsyncClient(
                base_url=base, headers=headers, timeout=httpx.Timeout(600, connect=10)
            ) as c,
            c.stream("POST", "/v1/chat/completions", json=payload) as r,
        ):
            if r.status_code != 200:
                body = (await r.aread())[:300].decode("utf-8", "replace")
                yield f"data: {json.dumps({'error': {'message': body, 'code': r.status_code}})}\n\ndata: [DONE]\n\n".encode()
                return
            async for line in r.aiter_lines():
                if line.startswith("data:") and '"content"' in line:
                    s.chunks += 1
                yield (line + "\n").encode()
    except httpx.HTTPError:
        yield b'data: {"error": {"message": "The host model did not answer."}}\n\ndata: [DONE]\n\n'
    finally:
        host.release(ticket, ran)


def host_name_default() -> str:
    return f"{socket.gethostname()} class"
