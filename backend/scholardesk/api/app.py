"""FastAPI application factory. All routes live under /api/v1 (IMPLEMENTATION §6)."""

from __future__ import annotations

import os
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from typing import Any

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from scholardesk import __version__
from scholardesk.api.deps import AppContext, require_token, require_unlocked
from scholardesk.api.registry import ROUTES
from scholardesk.config import Settings
from scholardesk.embeddings import select_embedder
from scholardesk.ingest.ocr import add_component_paths
from scholardesk.jobs.manager import JobManager
from scholardesk.llm.handle import LLMHandle
from scholardesk.models.manager import ModelManager
from scholardesk.net import OnlineGate
from scholardesk.settings_store import load_app_settings
from scholardesk.storage.db import Database
from scholardesk.system.hardware import Hardware
from scholardesk.vault import Vault

API_PREFIX = "/api/v1"
# Origins used by the Tauri webview and the Vite dev server.
ALLOWED_ORIGINS = [
    "tauri://localhost",
    "http://tauri.localhost",
    "https://tauri.localhost",
    "http://localhost:1420",
    "http://127.0.0.1:1420",
    "http://localhost:5173",
]


def build_context(settings: Settings, hardware: Callable[[], Hardware] | None = None) -> AppContext:
    settings.ensure_dirs()
    vault = Vault(
        settings, checkpoint_s=float(os.environ.get("SCHOLARDESK_VAULT_CHECKPOINT_S", "60"))
    )
    # With a vault on, the database starts closed and opens when the passphrase is entered.
    db = Database(settings.db_path, connect=not settings.vault_enabled)
    if db.is_open:
        db.migrate()
    llm = LLMHandle()
    gate = OnlineGate(lambda: load_app_settings(settings).online_enabled)
    ctx = AppContext(settings=settings, db=db, jobs=JobManager(db))
    add_component_paths(settings)  # optional components (OCR) installed under data_dir/components
    embedder = select_embedder(settings)
    needs_reindex = db.ensure_vec_table(embedder.model_id, embedder.dim) if db.is_open else False
    vault.bind(db, ctx.jobs)

    def after_open() -> None:
        """The vault was unlocked: bring the freshly opened database up to date, like a normal start."""
        db.migrate()
        if db.ensure_vec_table(embedder.model_id, embedder.dim):
            from scholardesk.ingest.pipeline import reindex_all

            ctx.jobs.submit("library.reindex", lambda jc: reindex_all(ctx, jc))

    vault.on_open = after_open

    from scholardesk import errors
    from scholardesk.i18n_errors import translate

    errors.TRANSLATE = lambda m: translate(m, load_app_settings(settings).language)
    ctx.services.update(
        vault=vault,
        llm=llm,
        gate=gate,
        embedder=embedder,
        needs_reindex=needs_reindex,
        models=ModelManager(settings, gate, llm, hardware=hardware),
    )
    import scholardesk.create.templates  # noqa: F401  (registers the document templates)
    import scholardesk.rag.qa  # noqa: F401  (registers the grounded Q&A chat mode)
    import scholardesk.study.tutor  # noqa: F401  (registers the Socratic tutor chat mode)

    return ctx


def create_app(settings: Settings | None = None, ctx: AppContext | None = None) -> FastAPI:
    ctx = ctx or build_context(settings or Settings())

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        models: ModelManager = ctx.services["models"]
        if (active := models.active_id()) and os.environ.get("SCHOLARDESK_NO_AUTOSTART") != "1":
            ctx.jobs.submit(
                "model.activate", lambda jc: models.activate(active, jc)
            )  # load last model in the background
        if (
            ctx.services.get("needs_reindex") and not ctx.services["vault"].locked
        ):  # the embedding model changed: rebuild vectors in the background
            from scholardesk.ingest.pipeline import reindex_all

            ctx.jobs.submit("library.reindex", lambda jc: reindex_all(ctx, jc))
        yield
        if (hosting := ctx.services.get("classroom_host")) is not None:
            hosting.stop()  # close the class port when the app quits
        ctx.jobs.shutdown()
        models.shutdown()
        ctx.services[
            "vault"
        ].shutdown()  # seals and wipes the working copy; a no-op without a vault
        ctx.db.close()

    app = FastAPI(
        title="ScholarDesk",
        version=__version__,
        lifespan=lifespan,
        openapi_url=f"{API_PREFIX}/openapi.json",
    )
    app.state.ctx = ctx
    _register_error_handlers(app)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=ALLOWED_ORIGINS,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    # Every module in scholardesk/api/routes registers its router(s); discovery means no include list to edit.
    ROUTES.autodiscover("scholardesk.api.routes")
    secured = [Depends(require_token), Depends(require_unlocked)]
    secured_even_if_locked = [Depends(require_token)]
    for entry in ROUTES.entries():
        spec = entry.obj
        app.include_router(
            spec.router,
            prefix=API_PREFIX,
            dependencies=None
            if spec.public
            else secured_even_if_locked
            if spec.locked_ok
            else secured,
        )
    return app


def _register_error_handlers(app: FastAPI) -> None:
    """Domain errors become the right HTTP status with a message the UI can show as-is."""
    from scholardesk import errors
    from scholardesk.docmodel.ops import OpError
    from scholardesk.docmodel.store import ConflictError, NotFound
    from scholardesk.errors import UserError

    def reply(status: int) -> Any:
        async def handler(_: Request, exc: Exception) -> JSONResponse:
            return JSONResponse({"detail": errors.TRANSLATE(str(exc))}, status_code=status)

        return handler

    app.add_exception_handler(NotFound, reply(404))
    app.add_exception_handler(ConflictError, reply(409))
    app.add_exception_handler(OpError, reply(422))
    app.add_exception_handler(UserError, reply(422))

    from fastapi.exception_handlers import http_exception_handler

    async def http_error(request: Request, exc: Exception) -> Any:
        if isinstance(exc, StarletteHTTPException) and isinstance(exc.detail, str):
            exc.detail = errors.TRANSLATE(exc.detail)
        return await http_exception_handler(request, exc)  # type: ignore[arg-type]

    from starlette.exceptions import HTTPException as StarletteHTTPException

    app.add_exception_handler(StarletteHTTPException, http_error)
