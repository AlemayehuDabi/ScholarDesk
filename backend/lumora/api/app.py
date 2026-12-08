"""FastAPI application factory. All routes live under /api/v1 (IMPLEMENTATION §6)."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from lumora import __version__
from lumora.api.deps import AppContext, require_token
from lumora.api.registry import ROUTES
from lumora.config import Settings
from lumora.jobs.manager import JobManager
from lumora.storage.db import Database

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


def build_context(settings: Settings) -> AppContext:
    settings.ensure_dirs()
    db = Database(settings.db_path)
    db.migrate()
    return AppContext(settings=settings, db=db, jobs=JobManager(db))


def create_app(settings: Settings | None = None, ctx: AppContext | None = None) -> FastAPI:
    ctx = ctx or build_context(settings or Settings())

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        yield
        ctx.jobs.shutdown()
        ctx.db.close()

    app = FastAPI(
        title="Lumora",
        version=__version__,
        lifespan=lifespan,
        openapi_url=f"{API_PREFIX}/openapi.json",
    )
    app.state.ctx = ctx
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
