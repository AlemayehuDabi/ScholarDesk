"""LLM backend registry. A backend turns "a model the user chose" into a ready `LLM` client and owns
its lifecycle (start/stop). To add a vendor (LM Studio, vLLM, a cloud key later…) write one class and
register it; nothing else changes.

Built-ins: "llama-server" (bundled, default), "ollama" (if detected on this machine), "remote"
(any OpenAI-compatible URL: a Classroom host, D-007).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol, runtime_checkable

import httpx

from scholardesk.config import Settings
from scholardesk.errors import UserError
from scholardesk.llm.client import LLM, LLMClient
from scholardesk.llm.runner import LlamaRunner, RunnerError, find_llama_server
from scholardesk.registry import Registry, registry
from scholardesk.system.hardware import Hardware, choose_llama_flags


@dataclass
class ModelSpec:
    id: str
    name: str
    path: Path | None = None  # local file, when the backend loads files
    size_gb: float = 0.0
    context: int = 4096
    chat_template_kwargs: dict[str, Any] = field(default_factory=dict)
    options: dict[str, Any] = field(
        default_factory=dict
    )  # backend-specific (e.g. remote url/token)


@dataclass
class BackendStatus:
    available: bool
    detail: str = ""
    path: str | None = None


@dataclass
class StartResult:
    client: LLM
    ctx_size: int
    default_opts: dict[str, Any] = field(default_factory=dict)


class BackendError(UserError, RuntimeError):
    """User-facing problem starting a backend."""


@runtime_checkable
class LLMBackend(Protocol):
    key: str

    def detect(self) -> BackendStatus: ...
    def start(self, spec: ModelSpec, hw: Hardware) -> StartResult: ...
    def stop(self) -> None: ...
    def log_tail(self) -> str: ...
    @property
    def running(self) -> bool: ...


LLM_BACKENDS: Registry[type] = registry("llm_backends", protocol=LLMBackend)


@LLM_BACKENDS.register(
    "llama-server", label="Built-in engine (llama.cpp)", loads_files=True, priority=10
)
class LlamaServerBackend:
    key = "llama-server"

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.runner: LlamaRunner | None = None
        self.runner_factory = LlamaRunner  # tests replace this

    def detect(self) -> BackendStatus:
        path = find_llama_server(self.settings.llama_server_path)
        if path is None:
            return BackendStatus(False, "The model engine (llama-server) was not found.")
        return BackendStatus(True, "ready", path)

    def start(self, spec: ModelSpec, hw: Hardware) -> StartResult:
        st = self.detect()
        if not st.available or st.path is None or spec.path is None:
            raise BackendError(st.detail or "No model file to load.")
        if self.runner is None or self.runner.cmd_prefix != [st.path]:
            self.stop()
            self.runner = self.runner_factory(st.path)
        flags = choose_llama_flags(hw, spec.context, spec.size_gb)
        if spec.chat_template_kwargs:
            flags.extra.append(
                "--jinja"
            )  # chat_template_kwargs (e.g. enable_thinking=false) needs jinja
        try:
            self.runner.start(spec.path, flags)
        except RunnerError as exc:
            raise BackendError(f"The model could not be loaded: {exc}") from exc
        client = LLMClient(self.runner.base_url, self.runner.api_key)
        opts = (
            {"chat_template_kwargs": spec.chat_template_kwargs} if spec.chat_template_kwargs else {}
        )
        return StartResult(client, flags.ctx_size, opts)

    def stop(self) -> None:
        if self.runner:
            self.runner.stop()

    def log_tail(self) -> str:
        return self.runner.log_tail() if self.runner else ""

    @property
    def running(self) -> bool:
        return bool(self.runner and self.runner.running)


@LLM_BACKENDS.register(
    "ollama", label="Ollama (detected on this computer)", loads_files=False, priority=0
)
class OllamaBackend:
    key = "ollama"

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._active = False

    @property
    def base(self) -> str:
        return self.settings.ollama_url.rstrip("/")

    def detect(self) -> BackendStatus:
        if not self.base:
            return BackendStatus(False, "Ollama detection is switched off.")
        try:
            r = httpx.get(
                f"{self.base}/api/tags", timeout=1.0
            )  # loopback only: not internet traffic
        except httpx.HTTPError:
            return BackendStatus(False, "Ollama was not detected.")
        ok = r.status_code == 200
        return BackendStatus(ok, "ollama is running" if ok else "ollama not ready")

    def models(self) -> list[str]:
        if not self.base:
            return []
        try:
            r = httpx.get(f"{self.base}/api/tags", timeout=2.0)
            return [m["name"] for m in r.json().get("models", [])]
        except (httpx.HTTPError, ValueError, KeyError):
            return []

    def start(self, spec: ModelSpec, hw: Hardware) -> StartResult:
        if not self.detect().available:
            raise BackendError("Ollama is not running.")
        self._active = True
        client = LLMClient(self.base, model=spec.options.get("ollama_name", spec.name))
        return StartResult(client, spec.context or 4096)

    def stop(self) -> None:
        self._active = False

    def log_tail(self) -> str:
        return ""

    @property
    def running(self) -> bool:
        return self._active


@LLM_BACKENDS.register(
    "remote",
    label="Another computer (Classroom host / OpenAI-compatible)",
    loads_files=False,
    priority=-5,
)
class RemoteBackend:
    key = "remote"

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._active = False

    def detect(self) -> BackendStatus:
        return BackendStatus(True, "Connect with a URL and code")

    def start(self, spec: ModelSpec, hw: Hardware) -> StartResult:
        url = spec.options.get("url", "")
        if not url:
            raise BackendError("No host address was given.")
        client = LLMClient(url, spec.options.get("token", ""), model=spec.options.get("model"))
        if not client.healthy():
            raise BackendError(
                "Could not reach that computer. Check the address and that you are on the same network."
            )
        self._active = True
        return StartResult(client, int(spec.options.get("ctx_size", 4096)))

    def stop(self) -> None:
        self._active = False

    def log_tail(self) -> str:
        return ""

    @property
    def running(self) -> bool:
        return self._active
