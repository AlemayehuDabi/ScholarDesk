"""RichText (**bold**, *italic*, `code`, [@cite:id]) parsed into runs that every renderer shares."""

from __future__ import annotations

import re
from dataclasses import dataclass

_TOKEN = re.compile(
    r"(\[@cite:[A-Za-z0-9_-]+\]|\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`)"
)


@dataclass(frozen=True)
class Run:
    text: str = ""
    bold: bool = False
    italic: bool = False
    code: bool = False
    cite: str | None = (
        None  # a reference id; renderers replace it with the formatted in-text citation
    )


def parse_inline(text: str) -> list[Run]:
    runs: list[Run] = []
    for part in _TOKEN.split(text or ""):
        if not part:
            continue
        if part.startswith("[@cite:"):
            runs.append(Run(cite=part[7:-1]))
        elif part.startswith("***"):
            runs.append(Run(part[3:-3], bold=True, italic=True))
        elif part.startswith("**"):
            runs.append(Run(part[2:-2], bold=True))
        elif part.startswith("`"):
            runs.append(Run(part[1:-1], code=True))
        elif part.startswith("*") and len(part) > 2 and part.endswith("*"):
            runs.append(Run(part[1:-1], italic=True))
        else:
            runs.append(Run(part))
    return runs
