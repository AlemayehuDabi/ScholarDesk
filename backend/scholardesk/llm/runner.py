"""Supervises one llama-server process (IMPLEMENTATION §2 process rules).

* binds 127.0.0.1 only, protected by a per-launch --api-key
* one model at a time: switching models restarts the process
* flags are derived from hardware (system/hardware.py)
"""

from __future__ import annotations

import os
import secrets
import shutil
import socket
import subprocess
import sys
import threading
import time
from collections import deque
from collections.abc import Sequence
from pathlib import Path

import httpx

from scholardesk.system.hardware import LlamaFlags


class RunnerError(RuntimeError):
    pass


class _EarlyExit(RunnerError):
    """The child died before it was ready (internal: lets start() retry once)."""


def find_llama_server(configured: str = "") -> str | None:
    """Locate llama-server: explicit setting, env var, next to the app bundle, then PATH."""
    candidates: list[str | Path] = [configured, os.environ.get("SCHOLARDESK_LLAMA_SERVER", "")]
    exe_dir = Path(sys.executable).resolve().parent
    name = "llama-server.exe" if os.name == "nt" else "llama-server"
    candidates += [exe_dir / "llama" / name, exe_dir / name]
    for c in candidates:
        if c and Path(c).is_file():
            return str(c)
    return shutil.which("llama-server")


def free_port(host: str = "127.0.0.1") -> int:
    with socket.socket() as s:
        s.bind((host, 0))
        return int(s.getsockname()[1])


class LlamaRunner:
    def __init__(self, binary: str | Sequence[str], host: str = "127.0.0.1") -> None:
        self.cmd_prefix = [binary] if isinstance(binary, str) else list(binary)
        self.host = host
        self.port = 0
        self.api_key = ""
        self.model_path: Path | None = None
        self._proc: subprocess.Popen[bytes] | None = None
        self._pump_thread: threading.Thread | None = None
        self._log: deque[str] = deque(maxlen=60)
        self._lock = threading.RLock()

    # -- state -------------------------------------------------------------------------------
    @property
    def base_url(self) -> str:
        return f"http://{self.host}:{self.port}"

    @property
    def running(self) -> bool:
        return self._proc is not None and self._proc.poll() is None

    def log_tail(self) -> str:
        return "\n".join(self._log)

    # -- lifecycle ---------------------------------------------------------------------------
    def build_args(self, model: Path, flags: LlamaFlags) -> list[str]:
        args = [
            *self.cmd_prefix,
            "-m",
            str(model),
            "--host",
            self.host,
            "--port",
            str(self.port),
            "--api-key",
            self.api_key,
            "-c",
            str(flags.ctx_size),
            "-t",
            str(flags.threads),
            "-ngl",
            str(flags.n_gpu_layers),
            *flags.extra,
        ]
        return args

    def start(self, model: Path, flags: LlamaFlags, ready_timeout: float = 120.0) -> None:
        """Start (or restart) the server. A free port is picked before the child binds it, and the OS
        ephemeral range is shared with outgoing connections, so another socket can win that race. An
        early exit is therefore retried once on a fresh port before it is reported."""
        with self._lock:
            self.stop()
            for attempt in (1, 2):
                self.port = free_port(self.host)
                self.api_key = secrets.token_urlsafe(16)
                self.model_path = model
                self._log.clear()
                self._proc = subprocess.Popen(
                    self.build_args(model, flags), stdout=subprocess.PIPE, stderr=subprocess.STDOUT
                )
                self._pump_thread = threading.Thread(
                    target=self._pump, args=(self._proc,), daemon=True
                )
                self._pump_thread.start()
                try:
                    self._wait_ready(ready_timeout)
                    return
                except _EarlyExit as exc:
                    if attempt == 2:
                        raise RunnerError(str(exc)) from None
                    self.stop()

    def _pump(self, proc: subprocess.Popen[bytes]) -> None:
        assert proc.stdout is not None
        for raw in proc.stdout:
            self._log.append(raw.decode(errors="replace").rstrip())

    def _wait_ready(self, timeout: float) -> None:
        deadline = time.monotonic() + timeout
        with httpx.Client(timeout=2.0) as http:
            while time.monotonic() < deadline:
                if self._proc is None or self._proc.poll() is not None:
                    if self._pump_thread:
                        self._pump_thread.join(
                            timeout=3
                        )  # let the reader drain, or the real error is lost
                    raise _EarlyExit(
                        f"llama-server exited while loading the model:\n{self.log_tail()}"
                    )
                try:
                    if http.get(f"{self.base_url}/health").status_code == 200:
                        return
                except httpx.HTTPError:
                    pass
                time.sleep(0.1)
        self.stop()
        raise RunnerError(
            f"llama-server did not become ready in {timeout:.0f}s:\n{self.log_tail()}"
        )

    def stop(self) -> None:
        with self._lock:
            proc, self._proc = self._proc, None
            if proc is None:
                return
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait(timeout=5)
            if proc.stdout:
                proc.stdout.close()
