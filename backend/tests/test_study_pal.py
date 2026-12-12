from __future__ import annotations

import json
import re
import time
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from evals.citations.build import build_pdf
from fastapi.testclient import TestClient

from scholardesk.api.app import build_context, create_app
from scholardesk.config import Settings
from scholardesk.llm.testing import ScriptedLLM
from scholardesk.study import quizzes, srs
from scholardesk.study.qtypes import QTYPES, Grade
from scholardesk.study.tutor import decide, is_answer_request

from .conftest import TOKEN

A = "/api/v1"


# -- FSRS ----------------------------------------------------------------------------------------------
def test_first_review_matches_the_fsrs_reference_initial_stabilities() -> None:
    """FSRS reference: after the first review S0 equals the model's initial stability w[rating-1]."""
    w = srs.parameters()
    now = datetime(2026, 1, 1, tzinfo=UTC)
    for rating in (1, 2, 3, 4):
        s = srs.review(srs.new_state(now).state_json, rating, now)
        assert s.stability == pytest.approx(w[rating - 1], rel=1e-6), rating
    assert w[:4] == pytest.approx([0.212, 1.2931, 2.3065, 8.2956])  # published FSRS-6 defaults


def test_intervals_increase_with_rating_and_with_repeated_success() -> None:
    now = datetime(2026, 1, 1, tzinfo=UTC)
    first = [srs.review(None, r, now).interval_days for r in (1, 2, 3, 4)]
    assert (
        first == sorted(first) and first[0] < 1 / 60 * 2 and first[3] >= 5
    )  # Again ~1 min, Easy ~8 days
    state, t, intervals = None, now, []
    for _ in range(5):
        s = srs.review(state, 3, t)
        intervals.append(s.interval_days)
        state, t = s.state_json, datetime.fromisoformat(s.due_at)
    assert intervals[1:] == sorted(
        intervals[1:]
    )  # spacing never shrinks while the student succeeds
    assert intervals[-1] > intervals[1] * 2  # and it grows substantially


def test_failing_a_mature_card_shortens_the_next_interval() -> None:
    now = datetime(2026, 1, 1, tzinfo=UTC)
    state, t = None, now
    for _ in range(4):
        s = srs.review(state, 3, t)
        state, t = s.state_json, datetime.fromisoformat(s.due_at)
    good = srs.review(state, 3, t).interval_days
    again = srs.review(state, 1, t).interval_days
    assert again < good / 10


def test_state_round_trips_and_preview_has_all_four_ratings() -> None:
    s = srs.review(None, 3, datetime(2026, 1, 1, tzinfo=UTC))
    assert srs.stats(s.state_json)["stability"] == pytest.approx(s.stability)
    assert set(srs.preview(s.state_json)) == {1, 2, 3, 4}
    with pytest.raises(ValueError):
        srs.review(None, 9)


def test_timestamps_use_one_fixed_format_so_string_comparison_is_chronological() -> None:
    a = datetime(2026, 1, 1, 0, 0, 0, tzinfo=UTC)
    b = a + timedelta(microseconds=5)
    c = a + timedelta(days=40)
    assert srs.iso(a) < srs.iso(b) < srs.iso(c)
    assert len(srs.iso(a)) == len(srs.iso(b)) == len(srs.iso(c))


# -- question types (registry) ---------------------------------------------------------------------------
def test_question_types_are_a_registry_with_three_builtins() -> None:
    assert {"mcq", "true_false", "short_answer"} <= set(QTYPES.keys())


def test_mcq_normalise_shuffles_deterministically_and_tracks_the_answer() -> None:
    qt = QTYPES.create("mcq")
    raw = {
        "question": "Q?",
        "options": ["right", "w1", "w2", "w3"],
        "answer_index": 0,
        "explanation": "e",
    }
    a, b = qt.normalise(raw, "seed-1"), qt.normalise(raw, "seed-1")
    assert a == b and a["options"][a["answer"]] == "right"
    positions = {qt.normalise(raw, f"s{i}")["answer"] for i in range(30)}
    assert len(positions) > 1  # not always the first option
    assert qt.normalise({**raw, "options": ["a", "A", "b", "c"]}, "x") is None  # duplicate options
    assert qt.normalise({**raw, "options": ["a", "b", "c"]}, "x") is None


def test_exact_grading_for_mcq_and_true_false() -> None:
    mcq = QTYPES.create("mcq")
    assert mcq.grade({"answer": 2}, 2).correct and not mcq.grade({"answer": 2}, 1).correct
    tf = QTYPES.create("true_false")
    assert (
        tf.grade({"answer": True}, True).correct and not tf.grade({"answer": True}, False).correct
    )
    assert QTYPES.create("short_answer").grade({}, "x") is None  # needs the model


# -- fixtures ------------------------------------------------------------------------------------------
@pytest.fixture()
def api(tmp_path: Path) -> Iterator[TestClient]:
    ctx = build_context(Settings(data_dir=tmp_path / "d", token=TOKEN))
    with TestClient(create_app(ctx=ctx), headers={"Authorization": f"Bearer {TOKEN}"}) as c:
        c.ctx, c.tmp = ctx, tmp_path  # type: ignore[attr-defined]
        with build_pdf(tmp_path / "b.pdf").open("rb") as f:
            ref = c.post(f"{A}/library/upload", files={"file": ("b.pdf", f)}).json()
        wait(c, ref["jobId"])
        c.doc = ref["docId"]  # type: ignore[attr-defined]
        yield c


def wait(c: TestClient, job_id: str, timeout: float = 60) -> dict[str, Any]:
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        j: dict[str, Any] = c.get(f"{A}/jobs/{job_id}").json()
        if j["status"] in {"done", "error", "cancelled"}:
            return j
        time.sleep(0.03)
    raise TimeoutError


def sids(ms: Any) -> list[str]:
    return re.findall(r"\[(c\d+)\]", ms[-1]["content"])


def scripted_cards(n_per_call: int = 2) -> ScriptedLLM:
    def respond(ms: Any) -> dict[str, Any]:
        ids = sids(ms)
        return {
            "cards": [
                {
                    "front": f"Question about {ids[i % len(ids)]} #{i}?",
                    "back": "A fact from the text.",
                    "source": ids[i % len(ids)],
                }
                for i in range(n_per_call)
            ]
        }

    return ScriptedLLM().when("flashcards for studying", respond)


def use(api: TestClient, llm: ScriptedLLM, ctx_size: int = 4096) -> ScriptedLLM:
    api.ctx.services["llm"].set(llm, ctx_size=ctx_size)  # type: ignore[attr-defined]
    return llm


def chunk_ids(api: TestClient, doc: str) -> set[str]:
    return {c["id"] for c in api.get(f"{A}/library/{doc}/chunks").json()}


# -- flashcards ----------------------------------------------------------------------------------------
def test_generate_deck_every_card_links_to_a_real_source_chunk(api: TestClient) -> None:
    use(api, scripted_cards(3), ctx_size=900)
    j = wait(
        api,
        api.post(f"{A}/study/flashcards", json={"doc_ids": [api.doc], "count": 12}).json()["jobId"],
    )  # type: ignore[attr-defined]
    assert j["status"] == "done", j
    deck = api.get(f"{A}/decks/{j['result']['deckId']}").json()
    assert 1 <= len(deck["cards"]) <= 12 and deck["name"].startswith("Introductory Biology")
    valid = chunk_ids(api, api.doc)  # type: ignore[attr-defined]
    for card in deck["cards"]:
        assert card["source"]["chunkId"] in valid and card["source"]["docId"] == api.doc  # type: ignore[attr-defined]
        assert card["source"]["label"].startswith("p.") and card["tags"]
    pages = {c["source"]["page"] for c in deck["cards"]}
    assert (
        min(pages) <= 3 and max(pages) >= 8
    )  # coverage spans the whole document, not just the start


def test_cards_are_deduplicated_and_capped(api: TestClient) -> None:
    llm = ScriptedLLM().when(
        "flashcards for studying",
        lambda ms: {"cards": [{"front": "Same question?", "back": "x", "source": sids(ms)[0]}] * 3},
    )
    use(api, llm)
    j = wait(
        api,
        api.post(f"{A}/study/flashcards", json={"doc_ids": [api.doc], "count": 5}).json()["jobId"],
    )  # type: ignore[attr-defined]
    assert j["result"]["cards"] == 1


def test_a_failing_batch_is_skipped_and_total_failure_is_a_clear_error(api: TestClient) -> None:
    calls = {"n": 0}

    def flaky(ms: Any) -> dict[str, Any]:
        calls["n"] += 1
        if calls["n"] == 1:
            return {
                "cards": [{"front": "q", "back": "a", "source": "c99"}]
            }  # not an id the model was shown: schema rejects
        return {"cards": [{"front": f"Q{calls['n']}?", "back": "a", "source": sids(ms)[0]}]}

    use(api, ScriptedLLM().when("flashcards for studying", flaky), ctx_size=900)
    ok = wait(
        api,
        api.post(f"{A}/study/flashcards", json={"doc_ids": [api.doc], "count": 6}).json()["jobId"],
    )  # type: ignore[attr-defined]
    assert ok["status"] == "done" and ok["result"]["cards"] >= 1
    use(
        api,
        ScriptedLLM().when(
            "flashcards for studying", {"cards": [{"front": "q", "back": "a", "source": "zz"}]}
        ),
    )
    bad = wait(
        api,
        api.post(f"{A}/study/flashcards", json={"doc_ids": [api.doc], "count": 4}).json()["jobId"],
    )  # type: ignore[attr-defined]
    assert bad["status"] == "error" and "could not write flashcards" in bad["error"]


def test_generation_requires_a_model_and_documents(api: TestClient) -> None:
    no_model = wait(
        api, api.post(f"{A}/study/flashcards", json={"doc_ids": [api.doc]}).json()["jobId"]
    )  # type: ignore[attr-defined]
    assert "No model is active" in no_model["error"]
    use(api, scripted_cards())
    empty = wait(api, api.post(f"{A}/study/flashcards", json={"doc_ids": ["nope"]}).json()["jobId"])
    assert "no indexed text" in empty["error"]
    assert api.post(f"{A}/study/flashcards", json={"count": 0}).status_code == 422


# -- reviews / decks API ----------------------------------------------------------------------------------
def make_deck(api: TestClient) -> str:
    use(api, scripted_cards(2))
    j = wait(
        api,
        api.post(f"{A}/study/flashcards", json={"doc_ids": [api.doc], "count": 4}).json()["jobId"],
    )  # type: ignore[attr-defined]
    deck = str(j["result"]["deckId"])
    for i in range(3):  # a few manual cards too, so reviews have enough to work with
        api.post(f"{A}/decks/{deck}/cards", json={"front": f"Manual {i}?", "back": "Yes."})
    return deck


def test_review_flow_reschedules_and_records(api: TestClient) -> None:
    deck = make_deck(api)
    decks = api.get(f"{A}/decks").json()
    assert decks[0]["total"] == decks[0]["due"] > 0  # new cards are due immediately
    due = api.get(f"{A}/decks/{deck}/due").json()
    assert all(set(c["next_days"]) == {"1", "2", "3", "4"} for c in due)
    first = due[0]
    r = api.post(f"{A}/cards/{first['id']}/review", json={"rating": 3}).json()
    assert r["interval_days"] > 0 and r["remaining_due"] == len(due) - 1
    assert api.ctx.db.one("SELECT COUNT(*) AS n FROM reviews")["n"] == 1  # type: ignore[attr-defined]
    after = {c["id"] for c in api.get(f"{A}/decks/{deck}/due").json()}
    assert first["id"] not in after
    # "Again" brings a card back within the session (minutes), "Easy" pushes it days out
    c2 = due[1]
    assert api.post(f"{A}/cards/{c2['id']}/review", json={"rating": 4}).json()["interval_days"] > 5
    assert (
        api.post(f"{A}/cards/{due[2]['id']}/review", json={"rating": 1}).json()["interval_days"]
        < 0.01
    )
    assert api.post(f"{A}/cards/{first['id']}/review", json={"rating": 7}).status_code == 422
    assert api.post(f"{A}/cards/nope/review", json={"rating": 3}).status_code == 404


def test_card_editing_manual_cards_and_cascade_delete(api: TestClient) -> None:
    deck = make_deck(api)
    card = api.get(f"{A}/decks/{deck}").json()["cards"][0]
    assert (
        api.put(f"{A}/cards/{card['id']}", json={"front": "Edited?", "back": "Yes."}).json()[
            "front"
        ]
        == "Edited?"
    )
    mine = api.post(f"{A}/decks/{deck}/cards", json={"front": "My card?", "back": "Mine"}).json()
    assert mine["tags"] == "manual" and mine["source"] is None
    api.delete(f"{A}/cards/{mine['id']}")
    assert api.delete(f"{A}/decks/{deck}").status_code == 200
    assert api.ctx.db.one("SELECT COUNT(*) AS n FROM cards")["n"] == 0  # type: ignore[attr-defined]
    assert api.get(f"{A}/decks/{deck}").status_code == 404
    assert api.put(f"{A}/cards/zzz", json={"front": "a", "back": "b"}).status_code == 404


# -- quizzes ----------------------------------------------------------------------------------------------
def scripted_quiz() -> ScriptedLLM:
    def mcq(ms: Any) -> dict[str, Any]:
        s = sids(ms)[0]
        return {
            "questions": [
                {
                    "question": f"MCQ about {s}?",
                    "options": ["Right answer", "Wrong one", "Wrong two", "Wrong three"],
                    "answer_index": 0,
                    "explanation": "Because.",
                    "source": s,
                }
            ]
        }

    def tf(ms: Any) -> dict[str, Any]:
        return {
            "questions": [
                {
                    "question": f"Statement {sids(ms)[0]} is true.",
                    "answer": True,
                    "explanation": "It says so.",
                    "source": sids(ms)[0],
                }
            ]
        }

    def sa(ms: Any) -> dict[str, Any]:
        return {
            "questions": [
                {
                    "question": f"Explain {sids(ms)[0]}.",
                    "answer": "Light energy becomes chemical energy in glucose",
                    "explanation": "See text.",
                    "source": sids(ms)[0],
                }
            ]
        }

    return (
        ScriptedLLM().when("multiple-choice", mcq).when("true/false", tf).when("short-answer", sa)
    )


def make_quiz(api: TestClient, **body: Any) -> dict[str, Any]:
    use(api, scripted_quiz(), ctx_size=900)
    j = wait(
        api,
        api.post(f"{A}/study/quiz", json={"doc_ids": [api.doc], "count": 6, **body}).json()[
            "jobId"
        ],
    )  # type: ignore[attr-defined]
    assert j["status"] == "done", j
    return j["result"]  # type: ignore[no-any-return]


def test_quiz_has_mixed_types_valid_sources_and_hides_answers(api: TestClient) -> None:
    res = make_quiz(api)
    quiz = api.get(f"{A}/quizzes/{res['quizId']}").json()
    assert {q["type"] for q in quiz["questions"]} == {"mcq", "true_false", "short_answer"}
    assert all(
        "answer" not in q and "explanation" not in q for q in quiz["questions"]
    )  # not revealed before submitting
    stored = json.loads(
        api.ctx.db.one("SELECT questions_json FROM quizzes WHERE id=?", (res["quizId"],))[
            "questions_json"
        ]
    )  # type: ignore[attr-defined]
    valid = chunk_ids(api, api.doc)  # type: ignore[attr-defined]
    assert all(
        set(q["source_chunk_ids"]) <= valid and q["source"]["label"].startswith("p.")
        for q in stored
    )
    assert all(q["topic"] for q in stored)
    assert api.get(f"{A}/quizzes").json()[0]["questions"] == len(stored)


def test_unknown_question_type_and_invalid_items(api: TestClient) -> None:
    use(api, scripted_quiz())
    bad = wait(
        api,
        api.post(f"{A}/study/quiz", json={"doc_ids": [api.doc], "types": ["telepathy"]}).json()[
            "jobId"
        ],
    )  # type: ignore[attr-defined]
    assert "Unknown question type" in bad["error"]
    llm = ScriptedLLM().when(
        "multiple-choice",
        lambda ms: {
            "questions": [
                {
                    "question": "Dup?",
                    "options": ["a", "a", "b", "c"],
                    "answer_index": 0,
                    "explanation": "",
                    "source": sids(ms)[0],
                }
            ]
        },
    )
    use(api, llm)
    j = wait(
        api,
        api.post(
            f"{A}/study/quiz", json={"doc_ids": [api.doc], "types": ["mcq"], "count": 3}
        ).json()["jobId"],
    )  # type: ignore[attr-defined]
    assert j["status"] == "error" and "could not write questions" in j["error"]


def test_a_new_question_type_is_one_class(api: TestClient) -> None:
    """Extensibility: register a type and the generator, grader and API all use it with no core edits."""
    with QTYPES.temporary():

        @QTYPES.register("fill_blank", label="Fill in the blank")
        class FillBlank:
            def item_schema(self, source_ids: list[str]) -> dict[str, Any]:
                return {
                    "type": "object",
                    "properties": {
                        "question": {"type": "string"},
                        "answer": {"type": "string"},
                        "source": {"type": "string", "enum": source_ids},
                    },
                    "required": ["question", "answer", "source"],
                }

            def instruction(self) -> str:
                return "fill-in-the-blank sentences"

            def normalise(self, raw: dict[str, Any], seed: str) -> dict[str, Any] | None:
                return {
                    "type": "fill_blank",
                    "question": raw["question"],
                    "answer": raw["answer"],
                    "explanation": "",
                }

            def grade(self, question: dict[str, Any], answer: Any) -> Grade | None:
                ok = str(answer).strip().lower() == question["answer"].lower()
                return Grade(1.0 if ok else 0.0, ok)

        use(
            api,
            ScriptedLLM().when(
                "fill-in-the-blank",
                lambda ms: {
                    "questions": [
                        {
                            "question": "Plants make ____.",
                            "answer": "glucose",
                            "source": sids(ms)[0],
                        }
                    ]
                },
            ),
        )
        assert "fill_blank" in {t["key"] for t in api.get(f"{A}/study/question-types").json()}
        res = wait(
            api,
            api.post(
                f"{A}/study/quiz", json={"doc_ids": [api.doc], "types": ["fill_blank"], "count": 1}
            ).json()["jobId"],
        )["result"]  # type: ignore[attr-defined]
        qid = api.get(f"{A}/quizzes/{res['quizId']}").json()["questions"][0]["id"]
        out = api.post(
            f"{A}/attempts", json={"quiz_id": res["quizId"], "answers": {qid: " Glucose "}}
        ).json()
        assert out["score"] == 1.0 and out["results"][0]["correct_answer"] == "glucose"


# -- attempts and grading ---------------------------------------------------------------------------------
def answers_for(api: TestClient, quiz_id: str, correct: bool = True) -> dict[str, Any]:
    stored = json.loads(
        api.ctx.db.one("SELECT questions_json FROM quizzes WHERE id=?", (quiz_id,))[
            "questions_json"
        ]
    )  # type: ignore[attr-defined]
    out: dict[str, Any] = {}
    for q in stored:
        if q["type"] == "mcq":
            out[q["id"]] = q["answer"] if correct else (q["answer"] + 1) % 4
        elif q["type"] == "true_false":
            out[q["id"]] = q["answer"] if correct else not q["answer"]
        else:
            out[q["id"]] = (
                "Light energy becomes chemical energy stored in glucose"
                if correct
                else "I do not know"
            )
    return out


def test_attempt_scores_per_topic_and_returns_sources_and_explanations(api: TestClient) -> None:
    res = make_quiz(api)
    use(api, ScriptedLLM().when("grade a student", {"score": 1, "feedback": "Correct."}))
    out = api.post(
        f"{A}/attempts", json={"quiz_id": res["quizId"], "answers": answers_for(api, res["quizId"])}
    ).json()
    assert out["score"] == 1.0 and out["correct"] == out["total"] == res["questions"]
    r0 = out["results"][0]
    assert (
        r0["explanation"]
        and r0["source"]["chunkId"]
        and r0["correct_answer"]
        and r0["topic"] in out["topic_scores"]
    )
    got = api.get(f"{A}/attempts/{out['attempt_id']}").json()
    assert got["score"] == 1.0 and got["results"] == out["results"]
    assert (
        api.get(f"{A}/attempts", params={"quiz_id": res["quizId"]}).json()[0]["id"]
        == out["attempt_id"]
    )


def test_wrong_and_missing_answers_score_zero_and_short_answers_use_the_model(
    api: TestClient,
) -> None:
    res = make_quiz(api)
    llm = use(
        api, ScriptedLLM().when("grade a student", {"score": 0.5, "feedback": "Partly right."})
    )
    wrong = answers_for(api, res["quizId"], correct=False)
    out = api.post(f"{A}/attempts", json={"quiz_id": res["quizId"], "answers": wrong}).json()
    by_type = {r["type"]: r for r in out["results"]}
    assert by_type["mcq"]["score"] == 0 and by_type["true_false"]["score"] == 0
    assert (
        by_type["short_answer"]["score"] == 0.5
        and by_type["short_answer"]["feedback"] == "Partly right."
    )
    assert any("Student answer: I do not know" in c["messages"][-1]["content"] for c in llm.calls)
    blank = api.post(f"{A}/attempts", json={"quiz_id": res["quizId"], "answers": {}}).json()
    assert blank["score"] == 0 and blank["correct"] == 0


def test_short_answer_falls_back_to_keyword_overlap_when_the_model_is_unavailable(
    api: TestClient,
) -> None:
    res = make_quiz(api)
    api.ctx.services["llm"].set(None)  # type: ignore[attr-defined]
    good = api.post(
        f"{A}/attempts", json={"quiz_id": res["quizId"], "answers": answers_for(api, res["quizId"])}
    ).json()
    assert {r["type"]: r["score"] for r in good["results"]}["short_answer"] == 1.0
    bad = api.post(
        f"{A}/attempts",
        json={"quiz_id": res["quizId"], "answers": answers_for(api, res["quizId"], correct=False)},
    ).json()
    assert {r["type"]: r["score"] for r in bad["results"]}["short_answer"] == 0.0
    assert api.post(f"{A}/attempts", json={"quiz_id": "nope", "answers": {}}).status_code == 404


# -- exams ----------------------------------------------------------------------------------------------
def test_exam_is_timed_filters_by_topic_and_flags_overtime(api: TestClient) -> None:
    topics = api.get(f"{A}/study/topics", params={"doc_ids": api.doc}).json()  # type: ignore[attr-defined]
    assert {t["topic"] for t in topics} >= {"Photosynthesis", "Mitochondria", "Osmosis"} and len(
        topics
    ) == 10
    use(api, scripted_quiz(), ctx_size=900)
    j = wait(
        api,
        api.post(
            f"{A}/study/exam",
            json={
                "doc_ids": [api.doc],
                "count": 6,
                "minutes": 2,
                "topics": ["Photosynthesis", "Osmosis"],
            },
        ).json()["jobId"],
    )  # type: ignore[attr-defined]
    assert j["status"] == "done", j
    quiz = api.get(f"{A}/quizzes/{j['result']['quizId']}").json()
    assert quiz["kind"] == "exam" and quiz["time_limit_s"] == 120
    assert {q["topic"] for q in quiz["questions"]} <= {"Photosynthesis", "Osmosis"}
    start = datetime.now(UTC)
    late = api.post(
        f"{A}/attempts",
        json={
            "quiz_id": quiz["id"],
            "answers": {},
            "started_at": start.isoformat(),
            "finished_at": (start + timedelta(minutes=5)).isoformat(),
        },
    ).json()
    ontime = api.post(
        f"{A}/attempts",
        json={
            "quiz_id": quiz["id"],
            "answers": {},
            "started_at": start.isoformat(),
            "finished_at": (start + timedelta(minutes=1)).isoformat(),
        },
    ).json()
    assert late["overtime"] is True and ontime["overtime"] is False
    default_minutes = wait(
        api, api.post(f"{A}/study/exam", json={"doc_ids": [api.doc], "count": 10}).json()["jobId"]
    )  # type: ignore[attr-defined]
    assert (
        api.get(f"{A}/quizzes/{default_minutes['result']['quizId']}").json()["time_limit_s"]
        == 12 * 60
    )


# -- dashboard ------------------------------------------------------------------------------------------
def test_dashboard_streak_due_cards_and_weak_topics(api: TestClient) -> None:
    deck = make_deck(api)
    cards = api.get(f"{A}/decks/{deck}/due").json()
    for c in cards[:2]:
        api.post(f"{A}/cards/{c['id']}/review", json={"rating": 3})
    res = make_quiz(api)
    use(api, ScriptedLLM().when("grade a student", {"score": 0, "feedback": "no"}))
    api.post(
        f"{A}/attempts",
        json={"quiz_id": res["quizId"], "answers": answers_for(api, res["quizId"], correct=False)},
    )
    d = api.get(f"{A}/study/dashboard").json()
    assert d["cards_total"] == len(cards) and d["reviews_today"] == 2
    assert d["cards_due"] == len(cards) - 2  # reviewed cards moved into the future
    assert d["streak_days"] == 1 and d["week"][-1]["reviews"] == 2 and len(d["week"]) == 7
    assert d["topics"] and d["topics"][0]["score"] <= d["topics"][-1]["score"]
    assert (
        all(t["score"] < 0.7 for t in d["weak_topics"])
        and d["recent_attempts"][0]["kind"] == "quiz"
    )


def test_streak_rules() -> None:
    today = datetime(2026, 3, 10, 12, tzinfo=UTC)
    days = {"2026-03-10", "2026-03-09", "2026-03-08", "2026-03-05"}
    assert quizzes._streak(days, today) == 3
    assert quizzes._streak({"2026-03-09", "2026-03-08"}, today) == 2  # still alive until today ends
    assert quizzes._streak({"2026-03-07"}, today) == 0
    assert quizzes._streak(set(), today) == 0


# -- tutor ---------------------------------------------------------------------------------------------
def test_answer_request_detection_in_three_languages() -> None:
    for yes in (
        "just tell me",
        "Please give me the answer",
        "I give up",
        "donne-moi la réponse",
        "Je donne ma langue",
        "أعطني الإجابة",
        "ما هي الإجابة؟",
    ):
        assert is_answer_request(yes), yes
    for no in ("What is osmosis?", "I think it is the mitochondria", "Can I get a hint?", ""):
        assert not is_answer_request(no), no


def test_hints_escalate_and_the_answer_needs_two_requests() -> None:
    st: dict[str, int] = {"hints": 0, "asks": 0}
    lvl, reveal, st = decide(st, "What produces ATP?")
    assert (lvl, reveal) == (0, False)
    lvl, reveal, st = decide(st, "maybe the nucleus?")
    assert (lvl, reveal) == (1, False)
    lvl, reveal, st = decide(st, "just tell me")  # first request: still a hint, not the answer
    assert (lvl, reveal) == (2, False) and st["asks"] == 1
    lvl, reveal, st = decide(st, "give me the answer")  # second request: reveal and reset
    assert reveal is True and st == {"hints": 0, "asks": 0}
    assert (
        decide(st, "Next question: what is osmosis?")[0] == 0
    )  # a fresh problem starts at level 0


def tutor_chat(api: TestClient, **scope: Any) -> str:
    return str(
        api.post(
            f"{A}/chats", json={"mode": "tutor", "scope": scope or {"doc_id": api.doc}}
        ).json()["id"]
    )  # type: ignore[attr-defined]


def say(api: TestClient, chat: str, text: str) -> dict[str, Any]:
    return wait(api, api.post(f"{A}/chats/{chat}/messages", json={"text": text}).json()["jobId"])


def test_tutor_guides_with_hints_and_only_reveals_after_two_requests(api: TestClient) -> None:
    llm = use(
        api,
        ScriptedLLM().when(
            "Socratic tutor",
            [
                "What organelle do you think makes energy?",
                "Think about the double membrane [1].",
                "Look at the folded inner membrane.",
                "It is the mitochondria [1], because oxidative phosphorylation happens there.",
            ],
        ),
    )
    chat = tutor_chat(api)
    say(api, chat, "Which organelle produces ATP in the cell?")
    say(api, chat, "the nucleus?")
    say(api, chat, "just tell me")
    last = say(api, chat, "please give me the answer")
    systems = [c["messages"][0]["content"] for c in llm.calls]
    assert (
        "ONE guiding question" in systems[0]
        and "small hint" in systems[1]
        and "stronger hint" in systems[2]
    )
    assert "complete answer" in systems[3] and all(
        "Do NOT give the answer" in s or "Do NOT give the final answer" in s for s in systems[:3]
    )
    assert (
        last["result"]["content"].startswith("It is the mitochondria")
        and last["result"]["citations"]
    )
    events = [e for e in api.ctx.jobs.get(last["id"]).events if e.kind == "op"]  # type: ignore[attr-defined]
    assert events[0].data["reveal"] is True
    assert all(
        "Passages:" in c["messages"][-1]["content"] for c in llm.calls
    )  # grounded in the user's documents
    # the next question starts again at the first hint level
    say(api, chat, "Now, what is osmosis?")
    assert "ONE guiding question" in llm.calls[-1]["messages"][0]["content"]


def test_tutor_state_is_per_chat(api: TestClient) -> None:
    llm = use(api, ScriptedLLM().when("Socratic tutor", "hint"))
    a, b = tutor_chat(api), tutor_chat(api)
    say(api, a, "question one?")
    say(api, a, "my guess")
    say(api, b, "question two?")
    assert (
        "ONE guiding question" in llm.calls[-1]["messages"][0]["content"]
    )  # chat b is unaffected by chat a
