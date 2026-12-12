"""Question types (registry). A new kind of question = one class with @QTYPES.register("key"):
the JSON schema the model must follow, how to normalise the model's item, and how to grade an answer."""

from __future__ import annotations

import random
import re
from dataclasses import dataclass
from typing import Any, Protocol, runtime_checkable

from scholardesk.registry import Registry, registry


@dataclass
class Grade:
    score: float  # 0..1
    correct: bool
    feedback: str = ""


@runtime_checkable
class QuestionType(Protocol):
    def item_schema(self, source_ids: list[str]) -> dict[str, Any]: ...
    def instruction(self) -> str: ...
    def normalise(self, raw: dict[str, Any], seed: str) -> dict[str, Any] | None: ...
    def grade(
        self, question: dict[str, Any], answer: Any
    ) -> Grade | None: ...  # None = needs the model


QTYPES: Registry[type] = registry("question_types")


def _tokens(text: str) -> set[str]:
    return {t for t in re.findall(r"\w+", text.lower()) if len(t) > 2}


@QTYPES.register("mcq", label="Multiple choice")
class MultipleChoice:
    def item_schema(self, source_ids: list[str]) -> dict[str, Any]:
        return {
            "type": "object",
            "properties": {
                "question": {"type": "string"},
                "options": {
                    "type": "array",
                    "items": {"type": "string"},
                    "minItems": 4,
                    "maxItems": 4,
                },
                "answer_index": {"type": "integer", "enum": [0, 1, 2, 3]},
                "explanation": {"type": "string"},
                "source": {"type": "string", "enum": source_ids},
            },
            "required": ["question", "options", "answer_index", "explanation", "source"],
        }

    def instruction(self) -> str:
        return (
            "multiple-choice questions with exactly 4 options, one correct, plausible distractors"
        )

    def normalise(self, raw: dict[str, Any], seed: str) -> dict[str, Any] | None:
        opts = [str(o).strip() for o in raw.get("options", [])]
        if len(opts) != 4 or len(set(o.lower() for o in opts)) != 4 or not raw.get("question"):
            return None
        correct = opts[int(raw["answer_index"])]
        random.Random(seed).shuffle(
            opts
        )  # models like to put the answer first: shuffle deterministically
        return {
            "type": "mcq",
            "question": raw["question"].strip(),
            "options": opts,
            "answer": opts.index(correct),
            "explanation": raw.get("explanation", ""),
        }

    def grade(self, question: dict[str, Any], answer: Any) -> Grade | None:
        ok = answer is not None and int(answer) == int(question["answer"])
        return Grade(1.0 if ok else 0.0, ok, "")


@QTYPES.register("true_false", label="True / false")
class TrueFalse:
    def item_schema(self, source_ids: list[str]) -> dict[str, Any]:
        return {
            "type": "object",
            "properties": {
                "question": {"type": "string"},
                "answer": {"type": "boolean"},
                "explanation": {"type": "string"},
                "source": {"type": "string", "enum": source_ids},
            },
            "required": ["question", "answer", "explanation", "source"],
        }

    def instruction(self) -> str:
        return (
            "true/false statements (about half true, half false) that can be judged from the text"
        )

    def normalise(self, raw: dict[str, Any], seed: str) -> dict[str, Any] | None:
        if not raw.get("question"):
            return None
        return {
            "type": "true_false",
            "question": raw["question"].strip(),
            "answer": bool(raw["answer"]),
            "explanation": raw.get("explanation", ""),
        }

    def grade(self, question: dict[str, Any], answer: Any) -> Grade | None:
        ok = answer is not None and bool(answer) == bool(question["answer"])
        return Grade(1.0 if ok else 0.0, ok, "")


@QTYPES.register("short_answer", label="Short answer")
class ShortAnswer:
    def item_schema(self, source_ids: list[str]) -> dict[str, Any]:
        return {
            "type": "object",
            "properties": {
                "question": {"type": "string"},
                "answer": {"type": "string"},
                "explanation": {"type": "string"},
                "source": {"type": "string", "enum": source_ids},
            },
            "required": ["question", "answer", "explanation", "source"],
        }

    def instruction(self) -> str:
        return "short-answer questions that can be answered in one or two sentences, each with a model answer"

    def normalise(self, raw: dict[str, Any], seed: str) -> dict[str, Any] | None:
        if not raw.get("question") or not raw.get("answer"):
            return None
        return {
            "type": "short_answer",
            "question": raw["question"].strip(),
            "answer": raw["answer"].strip(),
            "explanation": raw.get("explanation", ""),
        }

    def grade(self, question: dict[str, Any], answer: Any) -> Grade | None:
        return None  # graded by the model (see quizzes.grade_short), with keyword overlap as the offline fallback

    @staticmethod
    def overlap_grade(question: dict[str, Any], answer: str) -> Grade:
        gold, got = _tokens(question["answer"]), _tokens(answer or "")
        if not gold or not got:
            return Grade(0.0, False, "")
        recall = len(gold & got) / len(gold)
        score = 1.0 if recall >= 0.6 else 0.5 if recall >= 0.35 else 0.0
        return Grade(score, score >= 1.0, "")
