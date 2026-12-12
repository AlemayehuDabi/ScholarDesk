"""Shared test helpers: a Range-capable local HTTP server, tiny GGUF files, a fake hardware profile."""

from __future__ import annotations

import hashlib
import os
import stat
import sys
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from scholardesk.system.hardware import Hardware

FAKE_LLAMA = Path(__file__).parent / "fakes" / "llama_fake.py"


def gguf_bytes(size: int = 4096, seed: int = 0) -> bytes:
    body = hashlib.sha256(str(seed).encode()).digest() * (size // 32 + 1)
    return b"GGUF" + body[: size - 4]


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def hardware(tier: str = "lite", free: float = 6.0, total: float = 8.0, **kw: object) -> Hardware:
    base: dict[str, object] = dict(
        os="Linux",
        arch="x86_64",
        cpu_cores=4,
        cpu_threads=8,
        total_ram_gb=total,
        free_ram_gb=free,
        apple_silicon=False,
        gpus=[],
        best_vram_gb=0.0,
        tier=tier,
    )
    base.update(kw)
    return Hardware(**base)  # type: ignore[arg-type]


def make_fake_llama_binary(directory: Path) -> Path:
    """An executable that behaves like llama-server (wraps tests/fakes/llama_fake.py)."""
    exe = directory / "llama-server"
    exe.write_text(f'#!/bin/sh\nexec "{sys.executable}" "{FAKE_LLAMA}" "$@"\n')
    exe.chmod(exe.stat().st_mode | stat.S_IEXEC)
    return exe


@contextmanager
def serve_bytes(
    data: bytes, *, drop_after: int | None = None, ignore_range: bool = False
) -> Iterator[str]:
    """Serve `data` at /file with HTTP Range support. `drop_after` kills the first response after N
    bytes to simulate a flaky connection; later requests succeed."""
    state = {"drops": 1 if drop_after is not None else 0, "requests": []}

    class H(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *a: object) -> None:
            pass

        def do_GET(self) -> None:
            rng = self.headers.get("Range")
            start = 0
            if rng and not ignore_range:
                start = int(rng.split("=")[1].split("-")[0])
            state["requests"].append(start)  # type: ignore[attr-defined]
            if start >= len(data):
                self.send_response(416)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            chunk = data[start:]
            self.send_response(206 if start else 200)
            self.send_header("Content-Length", str(len(chunk)))
            self.end_headers()
            if state["drops"] and drop_after is not None:
                state["drops"] -= 1  # type: ignore[operator]
                self.wfile.write(chunk[:drop_after])
                self.wfile.flush()
                self.connection.close()
                return
            self.wfile.write(chunk)

    srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        url = f"http://127.0.0.1:{srv.server_address[1]}/file"
        yield url
    finally:
        srv.shutdown()
    _ = os  # keep import used on all platforms


def requests_made(url: str) -> list[int]:  # pragma: no cover - debugging aid
    return []
