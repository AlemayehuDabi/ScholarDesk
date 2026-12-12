"""Shared request dependencies and the application context."""

from __future__ import annotations

import hmac
from dataclasses import dataclass, field
from typing import Annotated, Any

from fastapi import Depends, Header, HTTPException, Request

from scholardesk.config import Settings
from scholardesk.jobs.manager import JobManager
from scholardesk.storage.db import Database


@dataclass
class AppContext:
    settings: Settings
    db: Database
    jobs: JobManager
    # Filled by later phases (llm client, model manager, online gate...). Kept loose on purpose.
    services: dict[str, Any] = field(default_factory=dict)


def get_ctx(request: Request) -> AppContext:
    return request.app.state.ctx  # type: ignore[no-any-return]


Ctx = Annotated[AppContext, Depends(get_ctx)]


def require_token(ctx: Ctx, authorization: Annotated[str | None, Header()] = None) -> None:
    expected = ctx.settings.token
    supplied = ""
    if authorization and authorization.lower().startswith("bearer "):
        supplied = authorization[7:].strip()
    if not supplied or not hmac.compare_digest(supplied, expected):
        raise HTTPException(status_code=401, detail="Missing or invalid token")


def require_unlocked(ctx: Ctx) -> None:
    """While the vault is locked nothing but the vault's own routes answers (423 Locked)."""
    vault = ctx.services.get("vault")
    if vault is not None and vault.locked:
        raise HTTPException(
            status_code=423, detail="The vault is locked. Enter your passphrase to continue."
        )
