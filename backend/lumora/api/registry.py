"""Router registry: a feature adds an API by dropping a module into lumora/api/routes/ that registers
a RouterSpec. app.py discovers them all; there is no central include list to edit."""

from __future__ import annotations

from dataclasses import dataclass

from fastapi import APIRouter

from lumora.registry import Registry, registry


@dataclass(frozen=True)
class RouterSpec:
    router: APIRouter
    public: bool = False  # public routers skip bearer-token auth (health only)


ROUTES: Registry[RouterSpec] = registry("routers")
