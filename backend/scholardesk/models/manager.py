"""Model manager (IMPLEMENTATION §9.5): catalog, download (resume + checksum), import from USB/file,
activate (restarts llama-server), delete. One model is loaded at a time."""

from __future__ import annotations

import json
import re
import threading
from collections.abc import Callable
from pathlib import Path
from typing import Any

from pydantic import BaseModel

from scholardesk.config import Settings
from scholardesk.errors import UserError
from scholardesk.jobs.manager import JobContext
from scholardesk.llm.backends import (
    LLM_BACKENDS,
    BackendError,
    BackendStatus,
    LLMBackend,
    ModelSpec,
)
from scholardesk.llm.handle import LLMHandle
from scholardesk.llm.runner import find_llama_server
from scholardesk.models.catalog import CatalogModel, load_catalog
from scholardesk.models.download import (
    ChecksumMismatch,
    copy_with_progress,
    download_file,
    is_gguf,
    sha256_file,
)
from scholardesk.net import OnlineGate
from scholardesk.system.hardware import (
    TIER_ORDER,
    Hardware,
    detect_hardware,
    fits_in_memory,
)


class ModelError(UserError, RuntimeError):
    """User-facing model problem (message is safe to show)."""


class InstalledModel(BaseModel):
    id: str
    name: str
    filename: str
    size_bytes: int
    sha256: str
    catalog_id: str | None = None
    context: int = 4096
    chat_template_kwargs: dict[str, Any] = {}
    backend: str = "llama-server"
    active: bool = False


class CatalogView(CatalogModel):
    installed: bool = False
    recommended: bool = False
    fits: bool = True
    fit_note: str = ""
    active: bool = False


class BackendView(BaseModel):
    key: str
    label: str
    available: bool
    detail: str = ""
    path: str | None = None
    running: bool = False
    loads_files: bool = True


class EngineStatus(BaseModel):
    found: bool  # the default engine is installed
    path: str | None = None
    running: bool = False
    model_id: str | None = None
    loading: str | None = None  # the model being loaded now, also right after the app starts
    log_tail: str = ""
    backends: list[BackendView] = []


def _slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:48] or "model"


class ModelManager:
    def __init__(
        self,
        settings: Settings,
        gate: OnlineGate,
        llm: LLMHandle,
        *,
        hardware: Callable[[], Hardware] | None = None,
        backend_factory: Callable[[str], LLMBackend] | None = None,
    ) -> None:
        self.settings, self.gate, self.llm = settings, gate, llm
        self._hardware = hardware
        self._backend_factory = backend_factory or (lambda key: LLM_BACKENDS.create(key, settings))
        self._backends: dict[str, LLMBackend] = {}
        self._lock = threading.RLock()
        self._state_path = settings.models_dir / "installed.json"
        self.active_backend: str | None = None
        self.loading: str | None = None

    def backend(self, key: str) -> LLMBackend:
        with self._lock:
            if key not in self._backends:
                self._backends[key] = self._backend_factory(key)
            return self._backends[key]

    # -- persistence -------------------------------------------------------------------------
    def _load_state(self) -> dict[str, Any]:
        if self._state_path.exists():
            try:
                data = json.loads(self._state_path.read_text())
                if isinstance(data, dict):
                    return data
            except json.JSONDecodeError:
                pass
        return {"models": {}, "active": None}

    def _save_state(self, state: dict[str, Any]) -> None:
        self.settings.models_dir.mkdir(parents=True, exist_ok=True)
        tmp = self._state_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(state, indent=2))
        tmp.replace(self._state_path)

    # -- queries -----------------------------------------------------------------------------
    def hardware(self) -> Hardware:
        if self._hardware:
            return self._hardware()
        return detect_hardware(find_llama_server(self.settings.llama_server_path))

    def catalog_entries(self) -> list[CatalogModel]:
        return [m for m in load_catalog(self.settings.data_dir) if m.kind == "chat"]

    def installed(self) -> list[InstalledModel]:
        state = self._load_state()
        out: list[InstalledModel] = []
        for mid, meta in state["models"].items():
            path = self.settings.models_dir / meta["filename"]
            if not path.exists():
                continue  # file deleted behind our back
            out.append(InstalledModel(id=mid, active=(self.llm.model_id == mid), **meta))
        out += self._external_models()
        return out

    def _external_models(self) -> list[InstalledModel]:
        """Models served by backends that manage their own files (e.g. Ollama)."""
        out: list[InstalledModel] = []
        for e in LLM_BACKENDS.find(loads_files=False):
            backend = self.backend(e.key)
            lister = getattr(backend, "models", None)
            if callable(lister) and backend.detect().available:
                for name in lister():
                    mid = f"{e.key}:{name}"
                    out.append(
                        InstalledModel(
                            id=mid,
                            name=name,
                            filename="",
                            size_bytes=0,
                            sha256="",
                            backend=e.key,
                            active=(self.llm.model_id == mid),
                        )
                    )
        return out

    def recommended_id(self, hw: Hardware | None = None) -> str | None:
        hw = hw or self.hardware()
        entries = self.catalog_entries()
        by_tier = {t: [e for e in entries if e.tier == t] for t in TIER_ORDER}
        for tier in sorted(TIER_ORDER, key=lambda t: -TIER_ORDER[t]):
            if TIER_ORDER[tier] > TIER_ORDER[hw.tier]:
                continue
            for e in sorted(by_tier[tier], key=lambda e: (not e.default_for_tier, -e.size_bytes)):
                # on Lite, fall back to the tiny model when there is not enough free RAM for the default
                if fits_in_memory(hw, e.size_gb)[0]:
                    return e.id
        return entries[0].id if entries else None

    def catalog(self) -> list[CatalogView]:
        hw = self.hardware()
        installed = {m.catalog_id: m for m in self.installed() if m.catalog_id}
        rec = self.recommended_id(hw)
        views: list[CatalogView] = []
        for e in self.catalog_entries():
            fits, note = fits_in_memory(hw, e.size_gb)
            inst = installed.get(e.id)
            views.append(
                CatalogView(
                    **e.model_dump(),
                    installed=inst is not None,
                    recommended=(e.id == rec),
                    fits=fits,
                    fit_note=note,
                    active=bool(inst and inst.active),
                )
            )
        return views

    def backend_views(self) -> list[BackendView]:
        views = []
        for e in LLM_BACKENDS.entries():
            b = self.backend(e.key)
            st: BackendStatus = b.detect()
            views.append(
                BackendView(
                    key=e.key,
                    label=e.label,
                    available=st.available,
                    detail=st.detail,
                    path=st.path,
                    running=b.running,
                    loads_files=bool(e.meta.get("loads_files", True)),
                )
            )
        return views

    def engine_status(self) -> EngineStatus:
        views = self.backend_views()
        default = next((v for v in views if v.key == "llama-server"), None)
        active = self.backend(self.active_backend) if self.active_backend else None
        return EngineStatus(
            found=bool(default and default.available),
            path=default.path if default else None,
            running=bool(active and active.running),
            model_id=self.llm.model_id,
            loading=self.loading,
            log_tail=active.log_tail() if active else "",
            backends=views,
        )

    # -- download / import -------------------------------------------------------------------
    def _register(self, model_id: str, **meta: Any) -> None:
        with self._lock:
            state = self._load_state()
            state["models"][model_id] = meta
            self._save_state(state)

    def download(self, catalog_id: str, ctx: JobContext) -> dict[str, str]:
        entry = next((m for m in self.catalog_entries() if m.id == catalog_id), None)
        if entry is None:
            raise ModelError(f"Unknown model: {catalog_id}")
        dest = self.settings.models_dir / entry.filename
        ctx.progress(0.0, f"Downloading {entry.name}")

        def on_progress(done: int, total: int) -> None:
            ctx.progress(0.95 * done / max(total, 1), f"{done / 1e6:.0f} / {total / 1e6:.0f} MB")

        with self.gate.client("download", user_initiated=True, timeout=60.0) as http:
            try:
                download_file(
                    http,
                    entry.file_url,
                    dest,
                    expected_sha256=entry.sha256,
                    on_progress=on_progress,
                    should_cancel=lambda: ctx.cancelled,
                )
            except ChecksumMismatch as exc:
                raise ModelError(str(exc)) from exc
        ctx.progress(0.97, "Verifying")
        self._register(
            entry.id,
            name=entry.name,
            filename=entry.filename,
            size_bytes=dest.stat().st_size,
            sha256=entry.sha256 or sha256_file(dest),
            catalog_id=entry.id,
            context=entry.context,
            chat_template_kwargs=entry.chat_template_kwargs,
        )
        return {"modelId": entry.id}

    def import_file(self, src: Path, ctx: JobContext, name: str | None = None) -> dict[str, str]:
        if not src.is_file():
            raise ModelError("That file does not exist.")
        if not is_gguf(src):
            raise ModelError("This is not a GGUF model file.")
        ctx.progress(0.0, "Copying")
        dest = self.settings.models_dir / src.name
        if dest.resolve() != src.resolve():
            copy_with_progress(src, dest, lambda d, t: ctx.progress(0.7 * d / max(t, 1), "Copying"))
        ctx.progress(0.7, "Checking")
        digest = sha256_file(
            dest, lambda d, t: ctx.progress(0.7 + 0.28 * d / max(t, 1), "Checking")
        )
        match = next((m for m in self.catalog_entries() if m.sha256 and m.sha256 == digest), None)
        if match:  # a catalog model copied over USB: it gets its proper identity and settings
            model_id, meta_name, ctxlen, kwargs = (
                match.id,
                match.name,
                match.context,
                match.chat_template_kwargs,
            )
        else:
            model_id, meta_name, ctxlen, kwargs = (
                f"local-{_slug(name or src.stem)}",
                name or src.stem,
                4096,
                {},
            )
        self._register(
            model_id,
            name=meta_name,
            filename=dest.name,
            size_bytes=dest.stat().st_size,
            sha256=digest,
            catalog_id=match.id if match else None,
            context=ctxlen,
            chat_template_kwargs=kwargs,
        )
        return {"modelId": model_id, "matchedCatalog": str(bool(match)).lower()}

    # -- activate / delete -------------------------------------------------------------------
    def _spec(self, model_id: str) -> tuple[ModelSpec, str]:
        if ":" in model_id and model_id.split(":", 1)[0] in LLM_BACKENDS:  # e.g. "ollama:llama3"
            key, name = model_id.split(":", 1)
            return ModelSpec(id=model_id, name=name, options={"ollama_name": name}), key
        meta = self._load_state()["models"].get(model_id)
        if meta is None or not (self.settings.models_dir / meta["filename"]).exists():
            raise ModelError("That model is not installed.")
        spec = ModelSpec(
            id=model_id,
            name=meta["name"],
            path=self.settings.models_dir / meta["filename"],
            size_gb=meta["size_bytes"] / 1024**3,
            context=meta.get("context", 4096),
            chat_template_kwargs=meta.get("chat_template_kwargs", {}),
        )
        return spec, meta.get("backend", "llama-server")

    def activate(self, model_id: str, ctx: JobContext | None = None) -> dict[str, str]:
        self.loading = model_id
        try:
            return self._activate(model_id, ctx)
        finally:
            self.loading = None

    def _activate(self, model_id: str, ctx: JobContext | None) -> dict[str, str]:
        spec, key = self._spec(model_id)
        hw = self.hardware()
        if spec.path is not None:
            ok, why = fits_in_memory(hw, spec.size_gb)
            if not ok:
                raise ModelError(
                    f"Not enough free memory to load this model: {why}. Close other programs or pick a smaller model."
                )
        if ctx:
            ctx.progress(0.1, "Loading model")
        with self._lock:
            self._stop_active()
            try:
                result = self.backend(key).start(spec, hw)
            except BackendError as exc:
                raise ModelError(str(exc)) from exc
            self.active_backend = key
            self.llm.set(result.client, model_id, result.default_opts, result.ctx_size)
            if (
                spec.path is not None
            ):  # remember file models for auto-start; remote hosts are session-only
                state = self._load_state()
                state["active"] = model_id
                self._save_state(state)
        if ctx:
            ctx.progress(1.0, "Ready")
        return {"modelId": model_id}

    def connect_remote(
        self, url: str, token: str = "", model: str | None = None, ctx_size: int = 4096
    ) -> dict[str, str]:
        """Use another machine's model (Classroom host or any OpenAI-compatible server)."""
        spec = ModelSpec(
            id=f"remote:{url}",
            name=url,
            options={"url": url, "token": token, "model": model, "ctx_size": ctx_size},
        )
        with self._lock:
            self._stop_active()
            try:
                result = self.backend("remote").start(spec, self.hardware())
            except BackendError as exc:
                raise ModelError(str(exc)) from exc
            self.active_backend = "remote"
            self.llm.set(result.client, spec.id, result.default_opts, result.ctx_size)
        return {"modelId": spec.id}

    def _stop_active(self) -> None:
        self.llm.set(None)
        if self.active_backend:
            self.backend(self.active_backend).stop()
            self.active_backend = None

    def deactivate(self) -> None:
        with self._lock:
            self._stop_active()

    def delete(self, model_id: str) -> None:
        with self._lock:
            state = self._load_state()
            meta = state["models"].get(model_id)
            if meta is None:
                raise ModelError("That model is not installed.")
            if self.llm.model_id == model_id:
                raise ModelError("This model is in use. Choose another model first.")
            (self.settings.models_dir / meta["filename"]).unlink(missing_ok=True)
            del state["models"][model_id]
            if state.get("active") == model_id:
                state["active"] = None
            self._save_state(state)

    def active_id(self) -> str | None:
        return self._load_state().get("active")

    def shutdown(self) -> None:
        with self._lock:
            for b in self._backends.values():
                b.stop()
