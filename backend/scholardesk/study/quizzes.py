"""Taking quizzes and exams, grading, and the progress dashboard."""

from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from scholardesk.api.deps import AppContext
from scholardesk.errors import UserError
from scholardesk.jobs.manager import now_iso
from scholardesk.llm.client import LLMError
from scholardesk.llm.prompts import render
from scholardesk.study import srs
from scholardesk.study.qtypes import QTYPES, Grade, ShortAnswer

GRADE_SCHEMA = {
    "type": "object",
    "properties": {
        "score": {"type": "number", "enum": [0, 0.5, 1]},
        "feedback": {"type": "string"},
    },
    "required": ["score", "feedback"],
}
WEAK_BELOW = 0.7
OVERTIME_GRACE_S = 10


class QuizError(UserError):
    pass


def _quiz_row(ctx: AppContext, quiz_id: str) -> Any:
    r = ctx.db.one("SELECT * FROM quizzes WHERE id=?", (quiz_id,))
    if r is None:
        raise KeyError(quiz_id)
    return r


def _meta(ctx: AppContext, quiz_id: str) -> dict[str, Any]:
    raw = ctx.db.get_meta(f"quiz:{quiz_id}")
    return json.loads(raw) if raw else {}


def list_quizzes(ctx: AppContext, project_id: str | None = None) -> list[dict[str, Any]]:
    rows = ctx.db.query(
        "SELECT * FROM quizzes WHERE (? IS NULL OR project_id=?) ORDER BY created_at DESC",
        (project_id, project_id),
    )
    out = []
    for r in rows:
        best = ctx.db.one(
            "SELECT MAX(score) AS s, COUNT(*) AS n FROM attempts WHERE quiz_id=?", (r["id"],)
        )
        out.append(
            {
                "id": r["id"],
                "kind": r["kind"],
                "title": _meta(ctx, r["id"]).get("title", "Quiz"),
                "questions": len(json.loads(r["questions_json"])),
                "time_limit_s": r["time_limit_s"],
                "created_at": r["created_at"],
                "attempts": best["n"] if best else 0,
                "best_score": best["s"] if best else None,
            }
        )
    return out


def quiz_for_taking(ctx: AppContext, quiz_id: str) -> dict[str, Any]:
    """The quiz without answers or explanations: those are revealed only after submitting."""
    r = _quiz_row(ctx, quiz_id)
    qs = []
    for q in json.loads(r["questions_json"]):
        qs.append(
            {k: v for k, v in q.items() if k in {"id", "type", "question", "options", "topic"}}
        )
    return {
        "id": r["id"],
        "kind": r["kind"],
        "title": _meta(ctx, quiz_id).get("title", "Quiz"),
        "time_limit_s": r["time_limit_s"],
        "questions": qs,
    }


def grade_short(ctx: AppContext, question: dict[str, Any], answer: str, language: str) -> Grade:
    if not (answer or "").strip():
        return Grade(0.0, False, "")
    llm = ctx.services.get("llm")
    if llm is not None and llm.ready:
        try:
            out = llm.json(
                [
                    {"role": "system", "content": render("grade_short", language=language)},
                    {
                        "role": "user",
                        "content": f"Question: {question['question']}\nModel answer: {question['answer']}\nStudent answer: {answer}",
                    },
                ],
                GRADE_SCHEMA,
                max_tokens=200,
            )
            return Grade(float(out["score"]), float(out["score"]) >= 1.0, str(out["feedback"]))
        except LLMError:
            pass
    return ShortAnswer.overlap_grade(question, answer)  # offline fallback: keyword overlap


def _correct_text(q: dict[str, Any]) -> str:
    if q["type"] == "mcq":
        return str(q["options"][q["answer"]])
    if q["type"] == "true_false":
        return "True" if q["answer"] else "False"
    return str(q["answer"])


def submit_attempt(
    ctx: AppContext,
    quiz_id: str,
    answers: dict[str, Any],
    started_at: str | None,
    finished_at: str | None,
    language: str,
) -> dict[str, Any]:
    r = _quiz_row(ctx, quiz_id)
    questions = json.loads(r["questions_json"])
    results: list[dict[str, Any]] = []
    by_topic: dict[str, list[float]] = {}
    for q in questions:
        ans = answers.get(q["id"])
        qt = QTYPES.create(q["type"])
        g = qt.grade(q, ans) if ans is not None else Grade(0.0, False, "")
        if g is None:
            g = grade_short(ctx, q, str(ans or ""), language)
        results.append(
            {
                "id": q["id"],
                "type": q["type"],
                "question": q["question"],
                "options": q.get("options"),
                "your_answer": ans,
                "correct_answer": _correct_text(q),
                "correct": g.correct,
                "score": g.score,
                "feedback": g.feedback,
                "explanation": q.get("explanation", ""),
                "source": q.get("source"),
                "topic": q.get("topic", ""),
            }
        )
        by_topic.setdefault(q.get("topic", ""), []).append(g.score)
    score = sum(x["score"] for x in results) / len(results) if results else 0.0
    topic_scores = {t: {"score": sum(v) / len(v), "n": len(v)} for t, v in by_topic.items()}
    finished = finished_at or now_iso()
    overtime = False
    if r["time_limit_s"] and started_at:
        try:
            spent = (
                datetime.fromisoformat(finished) - datetime.fromisoformat(started_at)
            ).total_seconds()
            overtime = spent > r["time_limit_s"] + OVERTIME_GRACE_S
        except ValueError:
            pass
    aid = uuid.uuid4().hex
    ctx.db.execute(
        "INSERT INTO attempts(id,quiz_id,answers_json,score,topic_scores_json,started_at,finished_at) VALUES(?,?,?,?,?,?,?)",
        (
            aid,
            quiz_id,
            json.dumps({"answers": answers, "results": results}, ensure_ascii=False),
            score,
            json.dumps(topic_scores, ensure_ascii=False),
            started_at,
            finished,
        ),
    )
    return {
        "attempt_id": aid,
        "quiz_id": quiz_id,
        "score": score,
        "correct": sum(1 for x in results if x["correct"]),
        "total": len(results),
        "topic_scores": topic_scores,
        "overtime": overtime,
        "results": results,
    }


def get_attempt(ctx: AppContext, attempt_id: str) -> dict[str, Any]:
    a = ctx.db.one("SELECT * FROM attempts WHERE id=?", (attempt_id,))
    if a is None:
        raise KeyError(attempt_id)
    stored = json.loads(a["answers_json"])
    results = stored["results"]
    return {
        "attempt_id": a["id"],
        "quiz_id": a["quiz_id"],
        "score": a["score"],
        "correct": sum(1 for x in results if x["correct"]),
        "total": len(results),
        "topic_scores": json.loads(a["topic_scores_json"]),
        "overtime": False,
        "results": results,
        "finished_at": a["finished_at"],
    }


def list_attempts(ctx: AppContext, quiz_id: str | None = None) -> list[dict[str, Any]]:
    rows = ctx.db.query(
        "SELECT id, quiz_id, score, finished_at FROM attempts WHERE (? IS NULL OR quiz_id=?) ORDER BY finished_at DESC LIMIT 50",
        (quiz_id, quiz_id),
    )
    return [dict(r) for r in rows]


# -- dashboard -------------------------------------------------------------------------------------------
def _streak(days: set[str], today: datetime) -> int:
    d = today.date()
    if d.isoformat() not in days:
        d -= timedelta(days=1)  # a streak is still alive until the day ends
    n = 0
    while d.isoformat() in days:
        n += 1
        d -= timedelta(days=1)
    return n


def dashboard(ctx: AppContext, now: datetime | None = None) -> dict[str, Any]:
    now = now or datetime.now(UTC)
    now_s = srs.iso(now)

    def count(sql: str, params: tuple[Any, ...] = ()) -> int:
        row = ctx.db.one(sql, params)
        return int(row["n"]) if row else 0

    total = count("SELECT COUNT(*) AS n FROM cards")
    due = count("SELECT COUNT(*) AS n FROM cards WHERE due_at<=?", (now_s,))
    today = count(
        "SELECT COUNT(*) AS n FROM reviews WHERE reviewed_at>=?",
        (srs.iso(now.replace(hour=0, minute=0, second=0, microsecond=0)),),
    )
    days = {
        r["d"] for r in ctx.db.query("SELECT DISTINCT substr(reviewed_at,1,10) AS d FROM reviews")
    }
    days |= {
        r["d"]
        for r in ctx.db.query(
            "SELECT DISTINCT substr(finished_at,1,10) AS d FROM attempts WHERE finished_at IS NOT NULL"
        )
    }
    agg: dict[str, list[float]] = {}
    for r in ctx.db.query(
        "SELECT topic_scores_json FROM attempts ORDER BY finished_at DESC LIMIT 30"
    ):
        for topic, v in json.loads(r["topic_scores_json"] or "{}").items():
            s = agg.setdefault(topic, [0.0, 0.0])
            s[0] += v["score"] * v["n"]
            s[1] += v["n"]
    topics: list[dict[str, Any]] = sorted(
        (
            {"topic": t, "score": s[0] / s[1], "questions": int(s[1])}
            for t, s in agg.items()
            if s[1] > 0
        ),
        key=lambda x: x["score"],
    )
    recent = ctx.db.query(
        "SELECT a.id, a.score, a.finished_at, q.kind FROM attempts a JOIN quizzes q ON q.id=a.quiz_id ORDER BY a.finished_at DESC LIMIT 8"
    )
    week: list[dict[str, Any]] = [
        {"day": (now.date() - timedelta(days=i)).isoformat()} for i in range(6, -1, -1)
    ]
    counts = {
        r["d"]: r["n"]
        for r in ctx.db.query(
            "SELECT substr(reviewed_at,1,10) AS d, COUNT(*) AS n FROM reviews GROUP BY d"
        )
    }
    for w in week:
        w["reviews"] = counts.get(w["day"], 0)
    return {
        "cards_total": total,
        "cards_due": due,
        "reviews_today": today,
        "streak_days": _streak(days, now),
        "topics": topics,
        "weak_topics": [t for t in topics if t["score"] < WEAK_BELOW and t["questions"] >= 2],
        "recent_attempts": [dict(r) for r in recent],
        "week": week,
    }
