"""Generating flashcards and questions from the user's documents (PRODUCT 4.3).

Every item carries `source_chunk_ids` that point at real chunks: the model must pick the source from an
enum of the ids it was shown, and anything that fails validation is dropped, never repaired by guessing."""

from __future__ import annotations

import json
import math
import uuid
from dataclasses import dataclass
from typing import Any

from scholardesk.api.deps import AppContext
from scholardesk.errors import UserError
from scholardesk.jobs.manager import JobContext, now_iso
from scholardesk.llm.client import LLMError
from scholardesk.llm.prompts import render
from scholardesk.rag.cite import locator_label
from scholardesk.rag.retrieve import Hit, Scope, resolve_scope
from scholardesk.study import srs
from scholardesk.study.qtypes import QTYPES

MAX_BATCHES = 8
CARD_SCHEMA_NAME = "flashcards"


class StudyGenError(UserError):
    pass


@dataclass
class SourceChunk:
    sid: str  # short id shown to the model, e.g. "c3"
    chunk_id: str
    doc_id: str
    doc_title: str
    text: str
    topic: str
    page: int | None
    slide: int | None
    heading: str

    def source_json(self) -> dict[str, Any]:
        h = Hit(
            self.chunk_id,
            self.doc_id,
            self.doc_title,
            self.text,
            self.page,
            self.page,
            self.slide,
            self.heading,
            [],
        )
        return {
            "chunkId": self.chunk_id,
            "docId": self.doc_id,
            "title": self.doc_title,
            "page": self.slide or self.page,
            "label": locator_label(h),
        }


def topic_of(heading: str, doc_title: str) -> str:
    return (heading.split(" > ")[0].strip() if heading else "") or doc_title or "General"


def list_topics(ctx: AppContext, scope: Scope) -> list[dict[str, Any]]:
    """Chapters/sections available for selective exams: top-level headings (or the document title)."""
    rows = _rows(ctx, scope)
    counts: dict[str, int] = {}
    for r in rows:
        t = topic_of(r["heading_path"] or "", r["title"] or "")
        counts[t] = counts.get(t, 0) + 1
    return [{"topic": t, "chunks": n} for t, n in counts.items()]


def _rows(ctx: AppContext, scope: Scope) -> list[Any]:
    docs = resolve_scope(ctx, scope)
    sql = (
        "SELECT c.id, c.doc_id, c.text, c.heading_path, c.page_start, c.slide, c.ordinal, d.title FROM chunks c "
        "JOIN library_docs d ON d.id=c.doc_id WHERE d.status='ready'"
    )
    params: list[Any] = []
    if docs is not None:
        if not docs:
            return []
        sql += f" AND c.doc_id IN ({','.join('?' * len(docs))})"
        params += docs
    return ctx.db.query(sql + " ORDER BY d.created_at, c.ordinal", params)


def collect_chunks(
    ctx: AppContext, scope: Scope, topics: list[str] | None = None
) -> list[SourceChunk]:
    out: list[SourceChunk] = []
    for r in _rows(ctx, scope):
        topic = topic_of(r["heading_path"] or "", r["title"] or "")
        if topics and topic not in topics:
            continue
        if len(r["text"]) < 60:
            continue  # titles and fragments make poor study material
        out.append(
            SourceChunk(
                "",
                r["id"],
                r["doc_id"],
                r["title"] or "",
                r["text"],
                topic,
                r["page_start"],
                r["slide"],
                r["heading_path"] or "",
            )
        )
    if not out:
        raise StudyGenError(
            "There is no indexed text to study from in that selection. Add a document to the Library first."
        )
    return out


def make_batches(
    chunks: list[SourceChunk], budget_tokens: int, count_tokens: Any, max_batches: int = MAX_BATCHES
) -> list[list[SourceChunk]]:
    """Greedy batches that fit the context window, then evenly spaced sampling so a long document is
    covered from beginning to end instead of only its first chapters."""
    batches: list[list[SourceChunk]] = []
    cur: list[SourceChunk] = []
    used = 0
    for c in chunks:
        n = count_tokens(c.text)
        if cur and (used + n > budget_tokens or len(cur) >= 6):
            batches.append(cur)
            cur, used = [], 0
        cur.append(c)
        used += n
    if cur:
        batches.append(cur)
    if len(batches) > max_batches:
        step = len(batches) / max_batches
        batches = [batches[int(i * step)] for i in range(max_batches)]
    for b in batches:
        for i, c in enumerate(b, start=1):
            c.sid = f"c{i}"
    return batches


def batch_text(batch: list[SourceChunk]) -> str:
    return "\n\n".join(f"[{c.sid}] {c.text}" for c in batch)


def _llm(ctx: AppContext) -> Any:
    llm = ctx.services["llm"]
    if not llm.ready:
        raise StudyGenError("No model is active. Open Models and choose one first.")
    return llm


def _per_batch(total: int, n_batches: int) -> list[int]:
    base, extra = divmod(total, n_batches)
    return [base + (1 if i < extra else 0) for i in range(n_batches)]


def _batches_for(ctx: AppContext, llm: Any, chunks: list[SourceChunk]) -> list[list[SourceChunk]]:
    return make_batches(chunks, max(500, llm.ctx_size - 1800), llm.count_tokens)


# -- flashcards ------------------------------------------------------------------------------------------
def generate_deck(
    ctx: AppContext,
    job: JobContext,
    *,
    scope: Scope,
    count: int,
    name: str | None,
    language: str,
    project_id: str | None,
    topics: list[str] | None = None,
) -> dict[str, Any]:
    llm = _llm(ctx)
    chunks = collect_chunks(ctx, scope, topics)
    batches = _batches_for(ctx, llm, chunks)
    cards: list[dict[str, Any]] = []
    seen: set[str] = set()
    for i, (batch, want) in enumerate(zip(batches, _per_batch(count, len(batches)), strict=True)):
        if want == 0:
            continue
        job.progress(
            0.05 + 0.85 * i / len(batches), f"Writing flashcards ({i + 1} of {len(batches)})"
        )
        by_sid = {c.sid: c for c in batch}
        schema = {
            "type": "object",
            "properties": {
                "cards": {
                    "type": "array",
                    "minItems": 1,
                    "maxItems": want + 2,
                    "items": {
                        "type": "object",
                        "properties": {
                            "front": {"type": "string"},
                            "back": {"type": "string"},
                            "source": {"type": "string", "enum": list(by_sid)},
                        },
                        "required": ["front", "back", "source"],
                    },
                }
            },
            "required": ["cards"],
        }
        try:
            out = llm.json(
                [
                    {
                        "role": "system",
                        "content": render("flashcards", language=language, count=want),
                    },
                    {"role": "user", "content": batch_text(batch)},
                ],
                schema,
                max_tokens=1200,
            )
        except LLMError:
            continue  # one bad batch must not lose the whole deck
        for item in out["cards"]:
            src = by_sid.get(item["source"])
            key = " ".join(item["front"].lower().split())
            if src is None or key in seen or not item["front"].strip() or not item["back"].strip():
                continue
            seen.add(key)
            cards.append({"front": item["front"].strip(), "back": item["back"].strip(), "src": src})
    cards = cards[:count]
    if not cards:
        raise StudyGenError(
            "The model could not write flashcards from this material. Try a different selection or a larger model."
        )
    deck_id = uuid.uuid4().hex
    docs = sorted({c["src"].doc_id for c in cards})
    now = srs.new_state()
    with ctx.db.tx() as c:
        c.execute(
            "INSERT INTO decks(id,project_id,name,source_doc_ids) VALUES(?,?,?,?)",
            (deck_id, project_id, name or _default_name(cards), json.dumps(docs)),
        )
        for card in cards:
            s: SourceChunk = card["src"]
            c.execute(
                "INSERT INTO cards(id,deck_id,front,back,source_json,fsrs_state_json,due_at,tags) VALUES(?,?,?,?,?,?,?,?)",
                (
                    uuid.uuid4().hex,
                    deck_id,
                    card["front"],
                    card["back"],
                    json.dumps(s.source_json()),
                    now.state_json,
                    now.due_at,
                    s.topic,
                ),
            )
    job.progress(1.0, "Done")
    return {"deckId": deck_id, "cards": len(cards)}


def _default_name(cards: list[dict[str, Any]]) -> str:
    return f"{cards[0]['src'].doc_title or 'Flashcards'} · flashcards"


# -- quizzes and exams -----------------------------------------------------------------------------------
def distribute(count: int, kinds: list[str]) -> dict[str, int]:
    base, extra = divmod(count, len(kinds))
    return {k: base + (1 if i < extra else 0) for i, k in enumerate(kinds)}


def generate_quiz(
    ctx: AppContext,
    job: JobContext,
    *,
    scope: Scope,
    count: int,
    kinds: list[str],
    kind: str,
    language: str,
    project_id: str | None,
    time_limit_s: int | None = None,
    topics: list[str] | None = None,
    title: str | None = None,
) -> dict[str, Any]:
    llm = _llm(ctx)
    unknown = [k for k in kinds if k not in QTYPES]
    if unknown:
        raise StudyGenError(f"Unknown question type: {unknown[0]}")
    chunks = collect_chunks(ctx, scope, topics)
    batches = _batches_for(ctx, llm, chunks)
    plan = distribute(count, kinds)
    questions: list[dict[str, Any]] = []
    seen: set[str] = set()
    steps = [(k, b) for k in kinds for b in range(len(batches))]
    for n, (k, bi) in enumerate(steps):
        want = _per_batch(plan[k], len(batches))[bi]
        if want == 0:
            continue
        job.progress(
            0.05 + 0.85 * n / len(steps), f"Writing {QTYPES.entry(k).label.lower()} questions"
        )
        batch = batches[bi]
        by_sid = {c.sid: c for c in batch}
        qt = QTYPES.create(k)
        schema = {
            "type": "object",
            "properties": {
                "questions": {
                    "type": "array",
                    "minItems": 1,
                    "maxItems": want + 1,
                    "items": qt.item_schema(list(by_sid)),
                }
            },
            "required": ["questions"],
        }
        try:
            out = llm.json(
                [
                    {
                        "role": "system",
                        "content": render(
                            "quiz", language=language, count=want, kind_instruction=qt.instruction()
                        ),
                    },
                    {"role": "user", "content": batch_text(batch)},
                ],
                schema,
                max_tokens=1500,
            )
        except LLMError:
            continue
        for raw in out["questions"]:
            src = by_sid.get(raw.get("source", ""))
            qid = uuid.uuid4().hex[:12]
            item = qt.normalise(raw, qid) if src else None
            key = " ".join(item["question"].lower().split()) if item else ""
            if item is None or src is None or key in seen:
                continue
            seen.add(key)
            questions.append(
                {
                    "id": qid,
                    **item,
                    "topic": src.topic,
                    "source_chunk_ids": [src.chunk_id],
                    "source": src.source_json(),
                }
            )
    questions = questions[:count]
    if not questions:
        raise StudyGenError(
            "The model could not write questions from this material. Try a different selection or a larger model."
        )
    quiz_id = uuid.uuid4().hex
    ctx.db.execute(
        "INSERT INTO quizzes(id,project_id,kind,questions_json,time_limit_s,created_at) VALUES(?,?,?,?,?,?)",
        (
            quiz_id,
            project_id,
            kind,
            json.dumps(questions, ensure_ascii=False),
            time_limit_s,
            now_iso(),
        ),
    )
    docs = sorted({q["source"]["title"] for q in questions})
    ctx.db.set_meta(
        f"quiz:{quiz_id}",
        json.dumps(
            {
                "title": title or (docs[0] if docs else "Quiz"),
                "topics": sorted({q["topic"] for q in questions}),
            },
            ensure_ascii=False,
        ),
    )
    job.progress(1.0, "Done")
    return {"quizId": quiz_id, "questions": len(questions), "short": len(questions) < count}


def expected_minutes(n_questions: int) -> int:
    return max(5, math.ceil(n_questions * 1.2))
