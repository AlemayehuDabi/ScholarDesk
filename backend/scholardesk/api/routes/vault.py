"""Encrypted vault and app lock. These routes answer while the vault is locked; everything else answers 423."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from scholardesk.api.deps import Ctx
from scholardesk.api.registry import ROUTES, RouterSpec
from scholardesk.api.schemas import JobRef
from scholardesk.vault import MIN_PASSPHRASE, Vault, VaultError
from scholardesk.vault.crypto import VaultCryptoError

router = APIRouter(prefix="/vault", tags=["vault"])
ROUTES.register("vault", RouterSpec(router, locked_ok=True), priority=2)


class EnableBody(BaseModel):
    passphrase: str = Field(min_length=MIN_PASSPHRASE, max_length=500)
    idle_minutes: int = Field(default=10, ge=0, le=240)


class PassphraseBody(BaseModel):
    passphrase: str = Field(min_length=1, max_length=500)


class ChangeBody(BaseModel):
    old: str = Field(min_length=1, max_length=500)
    new: str = Field(min_length=MIN_PASSPHRASE, max_length=500)


class LockBody(BaseModel):
    force: bool = False


class IdleBody(BaseModel):
    minutes: int = Field(ge=0, le=240)


def vault_of(ctx: Ctx) -> Vault:
    v: Vault = ctx.services["vault"]
    return v


def _fail(exc: VaultError | VaultCryptoError) -> HTTPException:
    code = 429 if "Too many" in str(exc) else 403 if "not right" in str(exc) else 409
    return HTTPException(code, str(exc))


@router.get("/status")
def status(ctx: Ctx) -> dict[str, Any]:
    return vault_of(ctx).status()


@router.post("/enable", response_model=JobRef)
def enable(body: EnableBody, ctx: Ctx) -> JobRef:
    v = vault_of(ctx)
    if v.enabled:
        raise HTTPException(409, "The vault is already on.")
    return JobRef(
        jobId=ctx.jobs.submit(
            "vault.enable", lambda jc: v.enable(body.passphrase, body.idle_minutes, jc.progress)
        ).id
    )


@router.post("/unlock")
def unlock(body: PassphraseBody, ctx: Ctx) -> dict[str, Any]:
    v = vault_of(ctx)
    try:
        v.unlock(body.passphrase)
    except (VaultError, VaultCryptoError) as exc:
        raise _fail(exc) from exc
    return v.status()


@router.post("/lock")
def lock(body: LockBody, ctx: Ctx) -> dict[str, Any]:
    v = vault_of(ctx)
    try:
        v.lock(body.force)
    except VaultError as exc:
        raise _fail(exc) from exc
    return v.status()


@router.post("/change-passphrase")
def change(body: ChangeBody, ctx: Ctx) -> dict[str, Any]:
    v = vault_of(ctx)
    try:
        v.change_passphrase(body.old, body.new)
    except (VaultError, VaultCryptoError) as exc:
        raise _fail(exc) from exc
    return v.status()


@router.post("/idle")
def idle(body: IdleBody, ctx: Ctx) -> dict[str, Any]:
    v = vault_of(ctx)
    if not v.enabled:
        raise HTTPException(409, "The vault is not on.")
    v.set_idle(body.minutes)
    return v.status()


@router.post("/disable", response_model=JobRef)
def disable(body: PassphraseBody, ctx: Ctx) -> JobRef:
    v = vault_of(ctx)
    if not v.enabled:
        raise HTTPException(409, "The vault is not on.")
    return JobRef(
        jobId=ctx.jobs.submit(
            "vault.disable", lambda jc: v.disable(body.passphrase, jc.progress)
        ).id
    )
