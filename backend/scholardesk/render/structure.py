"""Helpers every renderer shares: heading numbers, cover/TOC data, and inline text with citations."""

from __future__ import annotations

from collections.abc import Callable

from scholardesk.docmodel.model import Document, Section
from scholardesk.render.richtext import Run, parse_inline


def section_numbers(doc: Document) -> list[str]:
    """'1', '1.1', '1.1.1' labels following section levels (a level-2 section after a level-1 is 1.1)."""
    counters = [0, 0, 0]
    labels = []
    for s in doc.sections:
        lvl = max(1, min(3, int(s.level))) - 1
        counters[lvl] += 1
        for k in range(lvl + 1, 3):
            counters[k] = 0
        labels.append(
            ".".join(str(c) for c in counters[: lvl + 1] if c)
            if counters[0]
            else str(counters[lvl])
        )
    return labels


def is_slides(doc: Document) -> bool:
    return doc.kind == "slides"


def runs_text(runs: list[Run], cite: Callable[[str], str]) -> str:
    return "".join(cite(r.cite) if r.cite else r.text for r in runs)


def plain_text(text: str, cite: Callable[[str], str]) -> str:
    return runs_text(parse_inline(text), cite)


def written_sections(doc: Document) -> list[Section]:
    return doc.sections
