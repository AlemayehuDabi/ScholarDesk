"""Versioned prompt templates (AGENTS rule 3: no prompts in code).
Files live in scholardesk/prompts/<name>.md as:

    ---
    purpose: one line
    version: 1
    inputs: a, b
    output: text | json:<schema name>
    ---
    Jinja body
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import cache
from pathlib import Path

from jinja2 import Environment, StrictUndefined

PROMPTS_DIR = Path(__file__).resolve().parent.parent / "prompts"
LANGUAGE_NAMES = {"en": "English", "fr": "French", "ar": "Arabic"}
_env = Environment(
    undefined=StrictUndefined, keep_trailing_newline=False, trim_blocks=True, lstrip_blocks=True
)


@dataclass(frozen=True)
class Prompt:
    name: str
    purpose: str
    version: int
    inputs: tuple[str, ...]
    output: str
    body: str

    def render(self, **vars: object) -> str:
        missing = [i for i in self.inputs if i not in vars]
        if missing:
            raise KeyError(f"prompt {self.name!r} missing inputs: {missing}")
        vars.setdefault(
            "language_name",
            LANGUAGE_NAMES.get(str(vars.get("language", "en")), str(vars.get("language", "en"))),
        )
        return _env.from_string(self.body).render(**vars).strip()


def _parse(name: str, text: str) -> Prompt:
    if not text.startswith("---\n"):
        raise ValueError(f"prompt {name}: missing front-matter")
    head, _, body = text[4:].partition("\n---\n")
    meta = dict(line.split(":", 1) for line in head.splitlines() if ":" in line)
    meta = {k.strip(): v.strip() for k, v in meta.items()}
    for key in ("purpose", "version", "inputs", "output"):
        if key not in meta:
            raise ValueError(f"prompt {name}: front-matter missing {key!r}")
    inputs = tuple(i.strip() for i in meta["inputs"].split(",") if i.strip())
    return Prompt(name, meta["purpose"], int(meta["version"]), inputs, meta["output"], body.strip())


@cache
def load_prompt(name: str) -> Prompt:
    return _parse(name, (PROMPTS_DIR / f"{name}.md").read_text(encoding="utf-8"))


def all_prompt_names() -> list[str]:
    return sorted(p.stem for p in PROMPTS_DIR.glob("*.md"))


def render(name: str, **vars: object) -> str:
    return load_prompt(name).render(**vars)
