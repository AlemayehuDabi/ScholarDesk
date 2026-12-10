from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException

from lumora import updates
from lumora.api.deps import Ctx
from lumora.api.registry import ROUTES, RouterSpec

router = APIRouter(tags=["updates"])
ROUTES.register("updates", RouterSpec(router), priority=37)


@router.post("/system/update-check")
def update_check(ctx: Ctx) -> dict[str, Any]:
    try:
        return updates.check(ctx)
    except updates.UpdateError as exc:
        raise HTTPException(502, str(exc)) from exc
