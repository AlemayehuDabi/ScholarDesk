"""The tone / length / reading-level controls (PRODUCT 4.2). Each is a step on a scale where 0 means
"leave it as it is", so untouched controls never influence the prompt."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

FORMALITY = {
    -2: "very casual and conversational",
    -1: "relaxed and friendly",
    1: "formal",
    2: "very formal and academic",
}
LENGTH = {
    -2: "about a third of the original length",
    -1: "about two thirds of the original length",
    1: "about one and a half times the original length",
    2: "about twice the original length",
}
LEVELS = {
    "school": "a high-school student",
    "undergrad": "a university undergraduate",
    "graduate": "a master's or doctoral student",
    "expert": "a specialist in the field (PhD level)",
}


class Controls(BaseModel):
    formality: int = Field(default=0, ge=-2, le=2)
    length: int = Field(default=0, ge=-2, le=2)
    level: Literal["school", "undergrad", "graduate", "expert"] | None = None

    def describe(self) -> str:
        """The controls as instructions for the prompt ('' when nothing is set)."""
        parts: list[str] = []
        if self.formality:
            parts.append(f"Tone: {FORMALITY[self.formality]}.")
        if self.length:
            parts.append(f"Length: {LENGTH[self.length]}.")
        if self.level:
            parts.append(f"Reading level: written for {LEVELS[self.level]}.")
        return " ".join(parts)

    @property
    def active(self) -> bool:
        return bool(self.formality or self.length or self.level)
