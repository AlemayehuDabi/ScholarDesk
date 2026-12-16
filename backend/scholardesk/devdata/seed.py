"""Fill a data folder with realistic sample content ("Biology 101") so every screen can be reviewed with data.

Nothing is faked at the storage level: files go through the real ingestion pipeline (parse, chunk, embed), written
documents through the versioned document store, flashcards through the FSRS scheduler and quiz attempts through
the real grader. Only the language model is skipped, so chat replies, flashcards and matrix cells are authored
text instead of generated text."""

from __future__ import annotations

import argparse
import json
import random
import sqlite3
import sys
import tempfile
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pymupdf

from scholardesk.api.deps import AppContext
from scholardesk.chat.service import CHAT_MODES
from scholardesk.devdata import clear
from scholardesk.devdata.content_chat import CHATS, ChatSpec, CiteRef
from scholardesk.devdata.content_docs import DOCS, DocSpec
from scholardesk.devdata.content_library import COLLECTIONS, LIBRARY
from scholardesk.devdata.content_research import (
    COLUMNS,
    EXTERNAL_REFERENCES,
    MATRIX_NAME,
    QUEUED_SEARCHES,
    ROWS,
)
from scholardesk.devdata.content_study import (
    ATTEMPTS,
    DECKS,
    QUESTIONS,
    QUIZZES,
    CardSpec,
    DeckSpec,
    QuestionSpec,
)
from scholardesk.devdata.samplefiles import make_sample
from scholardesk.devdata.target import (
    BACKEND_NOTE,
    DevDataError,
    Log,
    check_target,
    close_context,
    open_context,
    resolve_settings,
)
from scholardesk.docmodel.model import Document
from scholardesk.docmodel.store import DocumentStore
from scholardesk.ingest.pipeline import ingest, register_file, reindex_all
from scholardesk.jobs.manager import now_iso
from scholardesk.rag.cite import map_citations
from scholardesk.rag.retrieve import Hit
from scholardesk.settings_store import load_app_settings, save_app_settings
from scholardesk.study import srs
from scholardesk.study.generate import SourceChunk
from scholardesk.study.quizzes import submit_attempt

MARKER = "devdata:seed"
PROJECT_NAME = "Biology 101"
GAP_DAY = 11  # the one recent day with no study activity, so the streak is exactly 11 days
STREAK_DAYS = range(0, GAP_DAY)
TARGET_DUE = 12


def _iso(dt: datetime) -> str:
    return dt.astimezone(UTC).isoformat()


# -- passages --------------------------------------------------------------------------------------------------
def find_chunk(ctx: AppContext, doc_id: str, phrase: str) -> sqlite3.Row:
    """The chunk of `doc_id` that contains `phrase` (case-insensitive). A phrase that matches nothing is a bug in
    the sample content, so it fails loudly instead of silently pointing somewhere else."""
    rows = ctx.db.query("SELECT * FROM chunks WHERE doc_id=? ORDER BY ordinal", (doc_id,))
    needle = " ".join(phrase.lower().split())
    for row in rows:
        if needle in " ".join(str(row["text"]).lower().split()):
            return row
    raise DevDataError(f"Sample content bug: no passage contains {phrase!r} in document {doc_id}.")


def load_hit(ctx: AppContext, chunk_id: str) -> Hit:
    r = ctx.db.one(
        "SELECT c.*, d.title AS doc_title FROM chunks c JOIN library_docs d ON d.id=c.doc_id WHERE c.id=?",
        (chunk_id,),
    )
    if r is None:
        raise DevDataError(f"Unknown chunk {chunk_id}")
    return Hit(
        r["id"],
        r["doc_id"],
        r["doc_title"] or "",
        r["text"],
        r["page_start"],
        r["page_end"],
        r["slide"],
        r["heading_path"] or "",
        json.loads(r["bbox_json"] or "[]"),
    )


# -- project, collections, library --------------------------------------------------------------------------------
@dataclass
class Library:
    docs: dict[str, str]  # sample key -> library doc id
    collections: dict[str, str]  # collection name -> id
    project_id: str


def _project_and_collections(ctx: AppContext, now: datetime) -> tuple[str, dict[str, str]]:
    project_id = uuid.uuid4().hex
    ctx.db.execute(
        "INSERT INTO projects(id,name,created_at) VALUES(?,?,?)",
        (project_id, PROJECT_NAME, _iso(now - timedelta(days=30))),
    )
    collections: dict[str, str] = {}
    for n, name in enumerate(COLLECTIONS):
        cid = uuid.uuid4().hex
        ctx.db.execute(
            "INSERT INTO collections(id,project_id,name,created_at) VALUES(?,?,?,?)",
            (cid, project_id, name, _iso(now - timedelta(days=30, minutes=-n))),
        )
        collections[name] = cid
    return project_id, collections


def _seed_library(ctx: AppContext, lib: Library, now: datetime, log: Log) -> None:
    with tempfile.TemporaryDirectory(prefix="scholardesk-seed-") as tmp:
        for item in LIBRARY:
            path = make_sample(Path(tmp), item.file)
            doc_id, duplicate = register_file(
                ctx, path, item.file.filename, lib.collections[item.collection]
            )
            row = ctx.db.one("SELECT status FROM library_docs WHERE id=?", (doc_id,))
            if not (duplicate and row is not None and row["status"] == "ready"):
                job = ctx.jobs.submit("library.ingest", lambda jc, d=doc_id: ingest(ctx, jc, d))  # type: ignore[misc]
                ctx.jobs.wait(job.id, timeout=600)
            status = ctx.db.one("SELECT status, error FROM library_docs WHERE id=?", (doc_id,))
            ready = status is not None and status["status"] == "ready"
            if item.expect_ready and not ready:
                detail = status["error"] if status else "missing"
                raise DevDataError(f"{item.file.filename} did not finish indexing: {detail}")
            ctx.db.execute(
                "UPDATE library_docs SET created_at=? WHERE id=?",
                (_iso(now - timedelta(days=item.age_days, hours=3)), doc_id),
            )
            lib.docs[item.file.key] = doc_id
            log(f"  {'ready' if ready else 'not ready (expected)':<22} {item.file.title}")


def _highlight(
    ctx: AppContext, doc_id: str, page: int, phrase: str, note: str, color: str, when: datetime
) -> bool:
    """A highlight over `phrase` on a PDF page, with rectangles located in the real file."""
    row = ctx.db.one("SELECT file_path FROM library_docs WHERE id=?", (doc_id,))
    if row is None:
        return False
    pdf = pymupdf.open(row["file_path"])
    try:
        pg = pdf.load_page(page - 1)
        w, h = pg.rect.width, pg.rect.height
        hits = pg.search_for(phrase)
    finally:
        pdf.close()
    if not hits:
        return False
    rects = [
        [round(r.x0 / w, 4), round(r.y0 / h, 4), round(r.x1 / w, 4), round(r.y1 / h, 4)]
        for r in hits
    ]
    ctx.db.execute(
        "INSERT INTO annotations(id,doc_id,page,rects_json,quote,note,color,created_at) VALUES(?,?,?,?,?,?,?,?)",
        (uuid.uuid4().hex, doc_id, page, json.dumps(rects), phrase, note, color, _iso(when)),
    )
    return True


def _seed_annotations(ctx: AppContext, lib: Library, now: datetime) -> int:
    marks = (
        (
            "ch3",
            3,
            "rubisco attaches carbon dioxide",
            "Definition for the exam. Contrast with C4, where the first product has four carbons.",
            "yellow",
            9,
        ),
        ("ch3", 2, "excite electrons", "", "yellow", 9),
        ("ch3", 3, "Rice, wheat and soybeans", "", "green", 8),
        ("ch3", 4, "photorespiration", "Why did maize beat wheat in our lab?", "pink", 7),
        ("ch3", 5, "much higher affinity", "", "yellow", 7),
        ("ch3", 6, "open their stomata at night", "", "blue", 6),
        (
            "sandoval-2004-c4-evolution",
            3,
            "heat and aridity",
            "Use in the lab report introduction.",
            "yellow",
            4,
        ),
    )
    made = 0
    for key, page, phrase, note, color, days in marks:
        if _highlight(ctx, lib.docs[key], page, phrase, note, color, now - timedelta(days=days)):
            made += 1
    return made


# -- written documents ---------------------------------------------------------------------------------------------
def _bibliography(ctx: AppContext, lib: Library, spec: DocSpec) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for sample_key, cite_id in spec.cites:
        doc_id = lib.docs[sample_key]
        row = ctx.db.one("SELECT csl_json, title FROM library_docs WHERE id=?", (doc_id,))
        csl = (
            json.loads(row["csl_json"])
            if row and row["csl_json"]
            else {"type": "document", "title": row["title"] if row else ""}
        )
        out.append({"id": cite_id, "libraryDocId": doc_id, "csl": {**csl, "id": cite_id}})
    return out


def _seed_document(
    ctx: AppContext, store: DocumentStore, lib: Library, spec: DocSpec, now: datetime
) -> int:
    skeleton = [
        {
            **s,
            "blocks": [],
            "status": "outline",
            "notes": None if s["layout"] is None else s["notes"],
        }
        for s in spec.sections
    ]
    doc = Document.model_validate(
        {
            "id": store.new_id(),
            "kind": spec.kind,
            "title": spec.title,
            "subtitle": spec.subtitle,
            "authors": spec.authors,
            "themeId": spec.theme,
            "settings": spec.settings,
            "sections": skeleton,
        }
    )
    store.create(doc, lib.project_id)
    bibliography = _bibliography(ctx, lib, spec)
    ops: list[dict[str, Any]] = [
        {"op": "replace_section", "section": s} for s in spec.sections if s["status"] == "done"
    ]
    if bibliography:
        ops.append({"op": "set_bibliography", "bibliography": bibliography})
    store.apply(doc.id, ops, author="ai:write")
    for edit, author in ((spec.user_edit, "user"), (spec.refine, "ai:refine")):
        if edit:
            section_id, block_id, block = edit
            store.apply(
                doc.id,
                [
                    {
                        "op": "replace_block",
                        "sectionId": section_id,
                        "blockId": block_id,
                        "block": block,
                    }
                ],
                author=author,
            )
    if spec.final_insert:
        section_id, after, block = spec.final_insert
        store.apply(
            doc.id,
            [
                {
                    "op": "insert_block",
                    "sectionId": section_id,
                    "afterBlockId": after,
                    "block": block,
                }
            ],
            author="user",
        )
    versions = store.versions(doc.id)  # newest first
    stamps = spec.version_hours_ago
    for n, v in enumerate(sorted(versions, key=lambda x: x["version"])):
        when = now - timedelta(hours=stamps[min(n, len(stamps) - 1)])
        ctx.db.execute(
            "UPDATE doc_versions SET created_at=? WHERE doc_id=? AND version=?",
            (_iso(when), doc.id, v["version"]),
        )
    last = now - timedelta(hours=stamps[min(len(versions) - 1, len(stamps) - 1)])
    ctx.db.execute("UPDATE documents SET updated_at=? WHERE id=?", (_iso(last), doc.id))
    return len(versions)


def _seed_documents(ctx: AppContext, lib: Library, now: datetime) -> tuple[int, int]:
    store = DocumentStore(ctx.db)
    versions = sum(_seed_document(ctx, store, lib, spec, now) for spec in DOCS)
    return len(DOCS), versions


# -- chats -------------------------------------------------------------------------------------------------------------
def _scope_json(lib: Library, scope: str | None) -> dict[str, str]:
    if scope is None:
        return {}
    if scope in lib.collections:
        return {"collection_id": lib.collections[scope]}
    return {"doc_id": lib.docs[scope]}


def _citations_for(
    ctx: AppContext, lib: Library, text: str, refs: tuple[CiteRef, ...]
) -> tuple[str, list[dict[str, Any]]]:
    hits = [load_hit(ctx, str(find_chunk(ctx, lib.docs[r.doc], r.find)["id"])) for r in refs]
    return map_citations(text, hits)


def _seed_chats(ctx: AppContext, lib: Library, now: datetime) -> tuple[int, int]:
    messages = 0
    for spec in CHATS:
        if spec.mode not in CHAT_MODES:
            raise DevDataError(f"Unknown chat mode {spec.mode!r} in the sample content.")
        messages += _seed_chat(ctx, lib, spec, now)
    return len(CHATS), messages


def _seed_chat(ctx: AppContext, lib: Library, spec: ChatSpec, now: datetime) -> int:
    created = now - timedelta(hours=spec.hours_ago)
    chat_id = uuid.uuid4().hex
    ctx.db.execute(
        "INSERT INTO chats(id,project_id,scope_json,mode,title,created_at) VALUES(?,?,?,?,?,?)",
        (
            chat_id,
            lib.project_id,
            json.dumps(_scope_json(lib, spec.scope)),
            spec.mode,
            spec.title,
            _iso(created),
        ),
    )
    for n, m in enumerate(spec.messages):
        text, cites = (
            (m.text, []) if m.role == "user" else _citations_for(ctx, lib, m.text, m.cites)
        )
        ctx.db.execute(
            "INSERT INTO messages(id,chat_id,role,content,citations_json,created_at) VALUES(?,?,?,?,?,?)",
            (
                uuid.uuid4().hex,
                chat_id,
                m.role,
                text,
                None if m.role == "user" else json.dumps(cites),
                _iso(created + timedelta(minutes=2 * n)),
            ),
        )
    if spec.tutor_state:
        hints, asks = spec.tutor_state
        ctx.db.set_meta(f"tutor:{chat_id}", json.dumps({"hints": hints, "asks": asks}))
    return len(spec.messages)


# -- study ---------------------------------------------------------------------------------------------------------------
@dataclass
class Review:
    when: datetime
    rating: int
    before_state: str | None
    before_due: datetime | None


@dataclass
class CardRun:
    deck: DeckSpec
    spec: CardSpec
    intro_day: int  # how many days ago the student first met the card
    history: list[Review]
    state_json: str | None = None
    due: datetime | None = None


def _session_time(now: datetime, day: int, rng: random.Random) -> datetime | None:
    """When the student studied on that day (UTC). Today's session happened a while ago, earlier today."""
    if day == 0:
        midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
        t = max(now - timedelta(minutes=rng.uniform(25, 240)), midnight + timedelta(minutes=1))
        return t if t < now - timedelta(minutes=5) else None
    base = (now - timedelta(days=day)).replace(
        hour=rng.randint(7, 20), minute=rng.randint(0, 59), second=0, microsecond=0
    )
    return base


def _simulate(now: datetime, seed: int) -> list[CardRun]:
    """Let a plausible student study every card with the real FSRS scheduler. Each deck's cards are introduced
    over a span of days; every day (except one quiet day) the student reviews whatever is due. Today's session is
    cut short so that about TARGET_DUE cards are still waiting."""
    rng = random.Random(seed)
    runs: list[CardRun] = []
    for deck in DECKS:
        lo, hi = deck.first_review_days
        for j, spec in enumerate(deck.cards):
            day = round(hi - (hi - lo) * (j + rng.random()) / len(deck.cards))
            runs.append(CardRun(deck, spec, GAP_DAY - 1 if day == GAP_DAY else day, []))
    for day in range(max(r.intro_day for r in runs), -1, -1):
        session = _session_time(now, day, rng) if day != GAP_DAY else None
        if session is None:
            continue
        queue = [
            r
            for r in runs
            if (r.state_json is None and r.intro_day == day)
            or (r.due is not None and r.due <= session)
        ]
        rng.shuffle(queue)
        for k, r in enumerate(queue):
            when = session + timedelta(seconds=40 * k)
            if when > now - timedelta(minutes=1):
                break
            rating = rng.choices([1, 2, 3, 4], [8, 17, 65, 10])[0]
            result = srs.review(r.state_json, rating, when)
            r.history.append(Review(when, rating, r.state_json, r.due))
            r.state_json, r.due = result.state_json, datetime.fromisoformat(result.due_at)
    _leave_due(runs, now, rng)
    return runs


def _is_due(r: CardRun, now: datetime) -> bool:
    return r.state_json is None or (r.due is not None and r.due <= now)


def _leave_due(runs: list[CardRun], now: datetime, rng: random.Random) -> None:
    """Undo some of today's reviews (the student stopped mid-session) until TARGET_DUE cards are due."""
    reviewed_today = [r for r in runs if r.history and r.history[-1].when.date() == now.date()]
    rng.shuffle(reviewed_today)
    due = sum(1 for r in runs if _is_due(r, now))
    for r in reviewed_today:
        if due >= TARGET_DUE:
            break
        last = r.history.pop()
        r.state_json, r.due = last.before_state, last.before_due
        due += 1


def _penalty(runs: list[CardRun], now: datetime) -> int:
    """How far a simulated run is from the screens we want to review: TARGET_DUE cards due, study activity on each
    of the last 11 days, a modest number of reviews so far today, and none on the quiet day."""
    due = sum(1 for r in runs if _is_due(r, now))
    per_day: dict[int, int] = {}
    for r in runs:
        for rev in r.history:
            d = (now.date() - rev.when.date()).days
            per_day[d] = per_day.get(d, 0) + 1
    score = abs(due - TARGET_DUE) * 3
    score += 0 if 4 <= per_day.get(0, 0) <= 14 else 5
    score += sum(max(0, 3 - per_day.get(d, 0)) for d in STREAK_DAYS) * 2
    score += 50 * per_day.get(GAP_DAY, 0)
    return score


def _best_simulation(now: datetime) -> list[CardRun]:
    best: tuple[int, list[CardRun]] | None = None
    for seed in range(1, 61):
        runs = _simulate(now, seed)
        score = _penalty(runs, now)
        if best is None or score < best[0]:
            best = (score, runs)
        if score <= 3:  # close enough: at most one card off the target and every day active
            break
    assert best is not None
    return best[1]


def _source_chunk(
    ctx: AppContext, lib: Library, spec: CardSpec | QuestionSpec, topic: str
) -> SourceChunk:
    doc_id = lib.docs[spec.doc]
    row = find_chunk(ctx, doc_id, spec.find)
    doc = ctx.db.one("SELECT title FROM library_docs WHERE id=?", (doc_id,))
    return SourceChunk(
        sid="c0",
        chunk_id=row["id"],
        doc_id=doc_id,
        doc_title=(doc["title"] if doc else "") or "",
        text=row["text"],
        topic=topic,
        page=row["page_start"],
        slide=row["slide"],
        heading=row["heading_path"] or "",
    )


def _seed_decks(ctx: AppContext, lib: Library, now: datetime) -> tuple[int, int, int]:
    runs = _best_simulation(now)
    by_deck: dict[str, list[CardRun]] = {}
    for r in runs:
        by_deck.setdefault(r.deck.name, []).append(r)
    reviews = 0
    for deck in reversed(DECKS):  # newest first in the app: the deck added last shows on top
        deck_id = uuid.uuid4().hex
        ctx.db.execute(
            "INSERT INTO decks(id,project_id,name,source_doc_ids) VALUES(?,?,?,?)",
            (deck_id, lib.project_id, deck.name, json.dumps([lib.docs[k] for k in deck.doc_keys])),
        )
        for run in by_deck[deck.name]:
            card_id = uuid.uuid4().hex
            src = _source_chunk(ctx, lib, run.spec, run.spec.topic)
            if (
                run.state_json is None or run.due is None
            ):  # never reviewed: a new card, due right away
                fresh = srs.new_state(now - timedelta(days=run.intro_day))
                state_json, due_at = fresh.state_json, fresh.due_at
            else:
                state_json, due_at = run.state_json, srs.iso(run.due)
            ctx.db.execute(
                "INSERT INTO cards(id,deck_id,front,back,source_json,fsrs_state_json,due_at,tags) VALUES(?,?,?,?,?,?,?,?)",
                (
                    card_id,
                    deck_id,
                    run.spec.front,
                    run.spec.back,
                    json.dumps(src.source_json()),
                    state_json,
                    due_at,
                    run.spec.topic,
                ),
            )
            for rev in run.history:
                ctx.db.execute(
                    "INSERT INTO reviews(id,card_id,rating,reviewed_at) VALUES(?,?,?,?)",
                    (uuid.uuid4().hex, card_id, rev.rating, srs.iso(rev.when)),
                )
                reviews += 1
    return len(DECKS), len(runs), reviews


def _question_json(ctx: AppContext, lib: Library, q: QuestionSpec) -> dict[str, Any]:
    src = _source_chunk(ctx, lib, q, q.topic)
    item: dict[str, Any] = {
        "id": uuid.uuid4().hex[:12],
        "type": q.type,
        "question": q.question,
        "answer": q.answer,
        "explanation": q.explanation,
        "topic": q.topic,
        "source_chunk_ids": [src.chunk_id],
        "source": src.source_json(),
    }
    if q.options:
        item["options"] = list(q.options)
    return item


def _answers(
    questions: list[dict[str, Any]], keys: dict[str, str], wrong: set[str]
) -> dict[str, Any]:
    """Right answers for every question except the ones listed as wrong, in the shape the app submits."""
    out: dict[str, Any] = {}
    for q in questions:
        is_wrong = keys[q["id"]] in wrong
        if q["type"] == "mcq":
            out[q["id"]] = (q["answer"] + 1) % len(q["options"]) if is_wrong else q["answer"]
        elif q["type"] == "true_false":
            out[q["id"]] = (not q["answer"]) if is_wrong else q["answer"]
        else:
            out[q["id"]] = "I am not sure about this one." if is_wrong else q["answer"]
    return out


def _seed_quizzes(ctx: AppContext, lib: Library, now: datetime) -> tuple[int, int]:
    quiz_ids: dict[str, str] = {}
    questions_by_quiz: dict[str, list[dict[str, Any]]] = {}
    keys_by_quiz: dict[str, dict[str, str]] = {}
    ages = {
        "Photosynthesis basics": 20,
        "Calvin cycle": 15,
        "Chapter 3 practice": 3,
        "Midterm mock exam": 8,
    }
    for quiz in QUIZZES:
        quiz_id = uuid.uuid4().hex
        items = [_question_json(ctx, lib, QUESTIONS[k]) for k in quiz.questions]
        questions_by_quiz[quiz.title] = items
        keys_by_quiz[quiz.title] = {
            item["id"]: k for item, k in zip(items, quiz.questions, strict=True)
        }
        ctx.db.execute(
            "INSERT INTO quizzes(id,project_id,kind,questions_json,time_limit_s,created_at) VALUES(?,?,?,?,?,?)",
            (
                quiz_id,
                lib.project_id,
                quiz.kind,
                json.dumps(items, ensure_ascii=False),
                quiz.time_limit_s,
                _iso(now - timedelta(days=ages[quiz.title])),
            ),
        )
        ctx.db.set_meta(
            f"quiz:{quiz_id}",
            json.dumps(
                {"title": quiz.title, "topics": sorted({i["topic"] for i in items})},
                ensure_ascii=False,
            ),
        )
        quiz_ids[quiz.title] = quiz_id
    for attempt in ATTEMPTS:
        finished = now - timedelta(days=attempt.days_ago)
        started = finished - timedelta(minutes=attempt.minutes)
        answers = _answers(
            questions_by_quiz[attempt.quiz], keys_by_quiz[attempt.quiz], set(attempt.wrong)
        )
        submit_attempt(ctx, quiz_ids[attempt.quiz], answers, _iso(started), _iso(finished), "en")
    return len(QUIZZES), len(ATTEMPTS)


# -- research ------------------------------------------------------------------------------------------------------------
def _seed_research(ctx: AppContext, lib: Library, now: datetime) -> tuple[int, int]:
    rows: list[dict[str, Any]] = []
    for r in ROWS:
        doc_id = lib.docs[r.doc]
        title = ctx.db.one("SELECT title FROM library_docs WHERE id=?", (doc_id,))
        cells = {
            k: ({"text": c.text, "page": c.page} | ({"edited": True} if c.edited else {}))
            for k, c in r.cells.items()
        }
        rows.append(
            {
                "docId": doc_id,
                "title": title["title"] if title else "",
                "authors": r.authors,
                "year": r.year,
                "cells": cells,
            }
        )
    ctx.db.execute(
        "INSERT INTO matrices(id,project_id,name,columns_json,rows_json,created_at) VALUES(?,?,?,?,?,?)",
        (
            uuid.uuid4().hex,
            lib.project_id,
            MATRIX_NAME,
            json.dumps(COLUMNS),
            json.dumps(rows),
            _iso(now - timedelta(minutes=4)),
        ),
    )
    refs = 0
    for row in ROWS:  # the sample papers themselves are references in the library
        doc = ctx.db.one("SELECT id, csl_json FROM library_docs WHERE id=?", (lib.docs[row.doc],))
        if doc and doc["csl_json"]:
            ctx.db.execute(
                "INSERT INTO refs(id,project_id,csl_json,raw,doc_id,created_at) VALUES(?,?,?,?,?,?)",
                (
                    uuid.uuid4().hex,
                    lib.project_id,
                    doc["csl_json"],
                    None,
                    doc["id"],
                    _iso(now - timedelta(days=10)),
                ),
            )
            refs += 1
    for ext in EXTERNAL_REFERENCES:
        csl = {
            "type": "article-journal",
            "title": ext.title,
            "author": [{"family": ext.family, "given": ext.given}],
            "issued": {"date-parts": [[ext.year]]},
            "container-title": ext.container,
            "id": "ref-" + uuid.uuid4().hex[:8],
        }
        ctx.db.execute(
            "INSERT INTO refs(id,project_id,csl_json,source_doc_id,raw,doc_id,created_at) VALUES(?,?,?,?,?,?,?)",
            (
                uuid.uuid4().hex,
                lib.project_id,
                json.dumps(csl),
                lib.docs[ext.source_doc],
                ext.raw,
                None,
                _iso(now - timedelta(days=9)),
            ),
        )
        refs += 1
    for query in (
        QUEUED_SEARCHES
    ):  # waiting for a connection: nothing runs until the person starts the queue
        ctx.db.execute(
            "INSERT INTO fetch_queue(id,kind,payload_json,status,created_at,updated_at) VALUES(?,?,?,?,?,?)",
            (
                uuid.uuid4().hex,
                "search",
                json.dumps({"query": query, "limit": 10}),
                "pending",
                _iso(now - timedelta(hours=1)),
                _iso(now - timedelta(hours=1)),
            ),
        )
    return 1, refs


# -- orchestration -----------------------------------------------------------------------------------------------------------
def seed(ctx: AppContext, log: Log = print, now: datetime | None = None) -> dict[str, int]:
    """Add the sample content to an open data folder. Returns what was created."""
    now = now or datetime.now(UTC)
    if ctx.services.get("needs_reindex"):  # the embedding model changed since the app last ran
        log("Re-indexing existing passages for the current embedding model first...")
        job = ctx.jobs.submit("library.reindex", lambda jc: reindex_all(ctx, jc))
        ctx.jobs.wait(job.id, timeout=3600)
    project_id, collections = _project_and_collections(ctx, now)
    lib = Library({}, collections, project_id)
    log("Library documents (parsed, chunked and embedded by the real pipeline):")
    _seed_library(ctx, lib, now, log)
    log("Highlights, written documents, chats, flashcards, quizzes, research...")
    highlights = _seed_annotations(ctx, lib, now)
    documents, versions = _seed_documents(ctx, lib, now)
    chats, messages = _seed_chats(ctx, lib, now)
    decks, cards, reviews = _seed_decks(ctx, lib, now)
    quizzes, attempts = _seed_quizzes(ctx, lib, now)
    matrices, refs = _seed_research(ctx, lib, now)
    settings = load_app_settings(ctx.settings)
    save_app_settings(
        ctx.settings, settings.model_copy(update={"onboarding_done": True})
    )  # open straight to Home
    counts = {
        "projects": 1,
        "collections": len(collections),
        "library documents": len(lib.docs),
        "highlights": highlights,
        "written documents": documents,
        "document versions": versions,
        "chats": chats,
        "chat messages": messages,
        "flashcard decks": decks,
        "flashcards": cards,
        "card reviews": reviews,
        "quizzes": quizzes,
        "quiz attempts": attempts,
        "literature matrices": matrices,
        "references": refs,
        "queued searches": len(QUEUED_SEARCHES),
    }
    ctx.db.set_meta(MARKER, json.dumps({"at": now_iso(), "counts": counts}))
    return counts


def summarize(ctx: AppContext, now: datetime | None = None) -> list[str]:
    """What the seeded study data looks like to the dashboard, for the closing message."""
    from scholardesk.study.quizzes import dashboard

    d = dashboard(ctx, now)
    weak = ", ".join(f"{t['topic']} {round(t['score'] * 100)}%" for t in d["weak_topics"]) or "none"
    return [
        f"  flashcards due today: {d['cards_due']} of {d['cards_total']}",
        f"  study streak: {d['streak_days']} days, reviews today: {d['reviews_today']}",
        f"  weak topics: {weak}",
    ]


def run(
    *,
    data_dir: str | None,
    init: bool,
    reset: bool,
    assume_yes: bool,
    log: Log = print,
) -> int:
    settings = resolve_settings(data_dir)
    log(f"Data folder: {settings.data_dir}")
    check_target(settings, init=init)
    ctx = open_context(settings)
    try:
        if ctx.db.get_meta(MARKER) and not reset:
            log(
                "This data folder is already seeded, so nothing was added. Use --reset to clear it and seed again."
            )
            return 0
        existing = clear.count_content(ctx)
        has_content = any(existing.values())
        if reset:
            if has_content and not assume_yes and not clear.confirm(existing, False, log):
                log("Nothing was changed.")
                return 1
            clear.clear_content(ctx)
        elif has_content:
            log(
                "Note: this folder already has content. The sample data is added next to it; "
                "use --reset to start from a clean slate (that deletes the existing content)."
            )
        counts = seed(ctx, log)
        summary = summarize(ctx)
    finally:
        close_context(ctx)
    log("Created:")
    for label, n in counts.items():
        log(f"  {n:>6}  {label}")
    for line in summary:
        log(line)
    log("The sample material is fictional (titles, authors and papers are made up).")
    log(BACKEND_NOTE)
    return 0


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(
        prog="seed-data",
        description="Fill a ScholarDesk data folder with realistic sample data ('Biology 101') to review every page with data.",
        epilog=BACKEND_NOTE,
    )
    p.add_argument(
        "--data-dir",
        default=None,
        help="data folder (default: SCHOLARDESK_DATA_DIR, else the app's folder)",
    )
    p.add_argument(
        "--init",
        action="store_true",
        help="create the folder if it is new or empty (otherwise it must already hold a ScholarDesk database)",
    )
    p.add_argument(
        "--reset", action="store_true", help="delete all existing content first, then seed"
    )
    p.add_argument(
        "--yes", action="store_true", help="do not ask for confirmation (only matters with --reset)"
    )
    args = p.parse_args(argv)
    try:
        return run(data_dir=args.data_dir, init=args.init, reset=args.reset, assume_yes=args.yes)
    except DevDataError as exc:
        print(f"Refused: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
