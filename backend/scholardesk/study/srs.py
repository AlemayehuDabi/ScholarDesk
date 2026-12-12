"""Spaced repetition with FSRS (IMPLEMENTATION §9.2). A thin wrapper so the rest of the app never
touches the library directly, and card state round-trips through the cards.fsrs_state_json column."""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from fsrs import Card, Rating, Scheduler

RATINGS = {1: Rating.Again, 2: Rating.Hard, 3: Rating.Good, 4: Rating.Easy}
_scheduler = Scheduler()  # default FSRS parameters, 90% desired retention


def iso(dt: datetime) -> str:
    """One fixed UTC timestamp format, so `due_at <= ?` string comparisons are always correct."""
    return dt.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.%f+00:00")


@dataclass
class Scheduled:
    state_json: str
    due_at: str
    stability: float
    difficulty: float
    interval_days: float


def new_state(now: datetime | None = None) -> Scheduled:
    card = Card(due=now or datetime.now(UTC))
    return Scheduled(json.dumps(card.to_dict()), iso(card.due), 0.0, 0.0, 0.0)


def review(state_json: str | None, rating: int, now: datetime | None = None) -> Scheduled:
    """Apply a rating 1-4 (Again/Hard/Good/Easy) and return the next state and due date."""
    if rating not in RATINGS:
        raise ValueError("rating must be 1 (Again), 2 (Hard), 3 (Good) or 4 (Easy)")
    now = now or datetime.now(UTC)
    card = Card.from_dict(json.loads(state_json)) if state_json else Card()
    card, _log = _scheduler.review_card(card, RATINGS[rating], now)
    return Scheduled(
        json.dumps(card.to_dict()),
        iso(card.due),
        float(card.stability or 0.0),
        float(card.difficulty or 0.0),
        (card.due - now).total_seconds() / 86400,
    )


def preview(state_json: str | None, now: datetime | None = None) -> dict[int, float]:
    """Days until the next review for each rating, shown on the review buttons."""
    return {r: round(review(state_json, r, now).interval_days, 4) for r in RATINGS}


def parameters() -> list[float]:
    return [float(w) for w in _scheduler.parameters]


def stats(state_json: str | None) -> dict[str, Any]:
    c = Card.from_dict(json.loads(state_json)) if state_json else Card()
    return {"state": int(c.state), "stability": c.stability, "difficulty": c.difficulty}
