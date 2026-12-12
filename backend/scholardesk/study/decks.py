"""Decks and spaced-repetition reviews."""

from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime
from typing import Any

from scholardesk.api.deps import AppContext
from scholardesk.errors import UserError
from scholardesk.study import srs


class DeckError(UserError):
    pass


def _now() -> datetime:
    return datetime.now(UTC)


def _card(r: Any, with_preview: bool = False) -> dict[str, Any]:
    out = {
        "id": r["id"],
        "deck_id": r["deck_id"],
        "front": r["front"],
        "back": r["back"],
        "source": json.loads(r["source_json"]) if r["source_json"] else None,
        "due_at": r["due_at"],
        "tags": r["tags"],
    }
    if with_preview:
        out["next_days"] = srs.preview(r["fsrs_state_json"])
    return out


def list_decks(ctx: AppContext, project_id: str | None = None) -> list[dict[str, Any]]:
    now = srs.iso(_now())
    rows = ctx.db.query(
        "SELECT d.id, d.name, d.project_id, (SELECT COUNT(*) FROM cards c WHERE c.deck_id=d.id) AS total, "
        "(SELECT COUNT(*) FROM cards c WHERE c.deck_id=d.id AND c.due_at<=?) AS due FROM decks d "
        "WHERE (? IS NULL OR d.project_id=?) ORDER BY d.rowid DESC",
        (now, project_id, project_id),
    )
    return [
        {
            "id": r["id"],
            "name": r["name"],
            "project_id": r["project_id"],
            "total": r["total"],
            "due": r["due"],
        }
        for r in rows
    ]


def get_deck(ctx: AppContext, deck_id: str) -> dict[str, Any]:
    d = ctx.db.one("SELECT * FROM decks WHERE id=?", (deck_id,))
    if d is None:
        raise KeyError(deck_id)
    cards = ctx.db.query("SELECT * FROM cards WHERE deck_id=? ORDER BY rowid", (deck_id,))
    return {"id": d["id"], "name": d["name"], "cards": [_card(c) for c in cards]}


def due_cards(ctx: AppContext, deck_id: str, limit: int = 50) -> list[dict[str, Any]]:
    rows = ctx.db.query(
        "SELECT * FROM cards WHERE deck_id=? AND due_at<=? ORDER BY due_at LIMIT ?",
        (deck_id, srs.iso(_now()), limit),
    )
    return [_card(r, with_preview=True) for r in rows]


def review(ctx: AppContext, card_id: str, rating: int) -> dict[str, Any]:
    row = ctx.db.one("SELECT * FROM cards WHERE id=?", (card_id,))
    if row is None:
        raise KeyError(card_id)
    try:
        nxt = srs.review(row["fsrs_state_json"], rating, _now())
    except ValueError as exc:
        raise DeckError(str(exc)) from exc
    with ctx.db.tx() as c:
        c.execute(
            "UPDATE cards SET fsrs_state_json=?, due_at=? WHERE id=?",
            (nxt.state_json, nxt.due_at, card_id),
        )
        c.execute(
            "INSERT INTO reviews(id,card_id,rating,reviewed_at) VALUES(?,?,?,?)",
            (uuid.uuid4().hex, card_id, rating, srs.iso(_now())),
        )
    left = ctx.db.one(
        "SELECT COUNT(*) AS n FROM cards WHERE deck_id=? AND due_at<=?",
        (row["deck_id"], srs.iso(_now())),
    )
    return {
        "due_at": nxt.due_at,
        "interval_days": round(nxt.interval_days, 4),
        "remaining_due": int(left["n"]) if left else 0,
    }


def add_card(ctx: AppContext, deck_id: str, front: str, back: str) -> dict[str, Any]:
    if ctx.db.one("SELECT 1 FROM decks WHERE id=?", (deck_id,)) is None:
        raise KeyError(deck_id)
    st = srs.new_state()
    cid = uuid.uuid4().hex
    ctx.db.execute(
        "INSERT INTO cards(id,deck_id,front,back,source_json,fsrs_state_json,due_at,tags) VALUES(?,?,?,?,?,?,?,?)",
        (cid, deck_id, front.strip(), back.strip(), None, st.state_json, st.due_at, "manual"),
    )
    return _card(ctx.db.query("SELECT * FROM cards WHERE id=?", (cid,))[0])


def edit_card(ctx: AppContext, card_id: str, front: str, back: str) -> dict[str, Any]:
    if (
        ctx.db.execute(
            "UPDATE cards SET front=?, back=? WHERE id=?", (front.strip(), back.strip(), card_id)
        ).rowcount
        == 0
    ):
        raise KeyError(card_id)
    return _card(ctx.db.query("SELECT * FROM cards WHERE id=?", (card_id,))[0])
