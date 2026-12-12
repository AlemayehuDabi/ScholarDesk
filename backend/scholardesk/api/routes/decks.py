"""Flashcard decks and spaced-repetition reviews (IMPLEMENTATION §6 Study)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from scholardesk.api.deps import Ctx
from scholardesk.api.registry import ROUTES, RouterSpec
from scholardesk.study import decks

router = APIRouter(tags=["decks"])
ROUTES.register("decks", RouterSpec(router), priority=34)


class CardBody(BaseModel):
    front: str = Field(min_length=1, max_length=2000)
    back: str = Field(min_length=1, max_length=4000)


class ReviewBody(BaseModel):
    rating: int = Field(ge=1, le=4)  # 1 Again, 2 Hard, 3 Good, 4 Easy


@router.get("/decks")
def list_decks(ctx: Ctx, project_id: str | None = None) -> list[dict[str, Any]]:
    return decks.list_decks(ctx, project_id)


@router.get("/decks/{deck_id}")
def get_deck(deck_id: str, ctx: Ctx) -> dict[str, Any]:
    try:
        return decks.get_deck(ctx, deck_id)
    except KeyError:
        raise HTTPException(404, "Unknown deck") from None


@router.delete("/decks/{deck_id}")
def delete_deck(deck_id: str, ctx: Ctx) -> dict[str, bool]:
    ctx.db.execute("DELETE FROM decks WHERE id=?", (deck_id,))
    return {"ok": True}


@router.get("/decks/{deck_id}/due")
def due(deck_id: str, ctx: Ctx, limit: int = 50) -> list[dict[str, Any]]:
    return decks.due_cards(ctx, deck_id, min(max(limit, 1), 200))


@router.post("/decks/{deck_id}/cards", status_code=201)
def add_card(deck_id: str, body: CardBody, ctx: Ctx) -> dict[str, Any]:
    try:
        return decks.add_card(ctx, deck_id, body.front, body.back)
    except KeyError:
        raise HTTPException(404, "Unknown deck") from None


@router.put("/cards/{card_id}")
def edit_card(card_id: str, body: CardBody, ctx: Ctx) -> dict[str, Any]:
    try:
        return decks.edit_card(ctx, card_id, body.front, body.back)
    except KeyError:
        raise HTTPException(404, "Unknown card") from None


@router.delete("/cards/{card_id}")
def delete_card(card_id: str, ctx: Ctx) -> dict[str, bool]:
    ctx.db.execute("DELETE FROM cards WHERE id=?", (card_id,))
    return {"ok": True}


@router.post("/cards/{card_id}/review")
def review(card_id: str, body: ReviewBody, ctx: Ctx) -> dict[str, Any]:
    try:
        return decks.review(ctx, card_id, body.rating)
    except KeyError:
        raise HTTPException(404, "Unknown card") from None
