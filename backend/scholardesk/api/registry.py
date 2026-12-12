"""Router registry: a feature adds an API by dropping a module into scholardesk/api/routes/ that registers
a RouterSpec. app.py discovers them all; there is no central include list to edit."""

from __future__ import annotations

from dataclasses import dataclass

from fastapi import APIRouter

from scholardesk.registry import Registry, registry


@dataclass(frozen=True)
class RouterSpec:
    router: APIRouter
    public: bool = False  # public routers skip bearer-token auth (health only)
    locked_ok: bool = False  # reachable while the vault is locked (the vault's own routes)


ROUTES: Registry[RouterSpec] = registry("routers")
