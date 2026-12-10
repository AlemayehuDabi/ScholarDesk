"""FastAPI application factory. All routes live under /api/v1 (IMPLEMENTATION §6)."""

from __future__ import annotations

import os
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from typing import Any

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from lumora import __version__
from lumora.api.deps import AppContext, require_token
from lumora.api.registry import ROUTES
from lumora.config import Settings
from lumora.embeddings import select_embedder
from lumora.ingest.ocr import add_component_paths
from lumora.jobs.manager import JobManager
from lumora.llm.handle import LLMHandle
from lumora.models.manager import ModelManager
from lumora.net import OnlineGate
from lumora.settings_store import load_app_settings
from lumora.storage.db import Database
from lumora.system.hardware import Hardware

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
    db = Database(settings.db_path)
    db.migrate()
    llm = LLMHandle()
    gate = OnlineGate(lambda: load_app_settings(settings).online_enabled)
    ctx = AppContext(settings=settings, db=db, jobs=JobManager(db))
    add_component_paths(settings)  # optional components (OCR) installed under data_dir/components
    embedder = select_embedder(settings)
    needs_reindex = db.ensure_vec_table(embedder.model_id, embedder.dim)
    ctx.services.update(
        llm=llm,
        gate=gate,
        embedder=embedder,
        needs_reindex=needs_reindex,
        models=ModelManager(settings, gate, llm, hardware=hardware),
    )
    import lumora.create.templates  # noqa: F401  (registers the document templates)
    import lumora.rag.qa  # noqa: F401  (registers the grounded Q&A chat mode)
    import lumora.study.tutor  # noqa: F401  (registers the Socratic tutor chat mode)

    return ctx


def create_app(settings: Settings | None = None, ctx: AppContext | None = None) -> FastAPI:
    ctx = ctx or build_context(settings or Settings())

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        models: ModelManager = ctx.services["models"]
        if (active := models.active_id()) and os.environ.get("LUMORA_NO_AUTOSTART") != "1":
            ctx.jobs.submit(
                "model.activate", lambda jc: models.activate(active, jc)
            )  # load last model in the background
        if ctx.services.get(
            "needs_reindex"
        ):  # the embedding model changed: rebuild vectors in the background
            from lumora.ingest.pipeline import reindex_all

            ctx.jobs.submit("library.reindex", lambda jc: reindex_all(ctx, jc))
        yield
        if (hosting := ctx.services.get("classroom_host")) is not None:
            hosting.stop()  # close the class port when the app quits
        ctx.jobs.shutdown()
        models.shutdown()
        ctx.db.close()

    app = FastAPI(
        title="Lumora",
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
    # Every module in lumora/api/routes registers its router(s); discovery means no include list to edit.
    ROUTES.autodiscover("lumora.api.routes")
    secured = [Depends(require_token)]
    for entry in ROUTES.entries():
        spec = entry.obj
        app.include_router(
            spec.router, prefix=API_PREFIX, dependencies=None if spec.public else secured
        )
    return app


def _register_error_handlers(app: FastAPI) -> None:
    """Domain errors become the right HTTP status with a message the UI can show as-is."""
    from lumora.docmodel.ops import OpError
    from lumora.docmodel.store import ConflictError, NotFound
    from lumora.errors import UserError

    def reply(status: int) -> Any:
        async def handler(_: Request, exc: Exception) -> JSONResponse:
            return JSONResponse({"detail": str(exc)}, status_code=status)

        return handler

    app.add_exception_handler(NotFound, reply(404))
    app.add_exception_handler(ConflictError, reply(409))
    app.add_exception_handler(OpError, reply(422))
    app.add_exception_handler(UserError, reply(422))
