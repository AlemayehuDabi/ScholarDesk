"""The interface languages ScholarDesk ships, read from `languages.json`.

That file is the one list every part of the product reads: this backend, the desktop app and the marketing site.
Adding a language means one entry there plus its translation files; nothing else lists language codes.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from typing import Literal

LANGUAGES_FILE = Path(__file__).resolve().parent / "languages.json"


@dataclass(frozen=True)
class Language:
    code: str
    name: str  # in the language itself, for pickers
    english_name: str  # used inside LLM prompts
    dir: Literal["ltr", "rtl"]


@cache
def languages() -> tuple[Language, ...]:
    raw = json.loads(LANGUAGES_FILE.read_text(encoding="utf-8"))
    return tuple(Language(**entry) for entry in raw)


def codes() -> tuple[str, ...]:
    return tuple(lang.code for lang in languages())


def is_supported(code: str) -> bool:
    return code in codes()


def english_name(code: str) -> str:
    """The language's English name for prompts; an unknown code is returned unchanged."""
    return next((lang.english_name for lang in languages() if lang.code == code), code)


def resolve(code: str) -> str | None:
    """Map a document language tag ("pt", "zh-CN", "fr-CA") to a shipped code ("pt-BR", "zh-Hans", "fr")."""
    wanted = code.replace("_", "-").lower()
    base = wanted.split("-")[0]
    for lang in languages():
        if lang.code.lower() == wanted:
            return lang.code
    return next(
        (lang.code for lang in languages() if lang.code.lower().split("-")[0] == base), None
    )
