"""Citations (IMPLEMENTATION §8.2): chunks are numbered [1]..[n] in the prompt; markers in the answer are
mapped back to {docId, page, boxes}. A marker that does not map to a provided chunk is removed, so a
citation can only ever point at the user's own library."""

from __future__ import annotations

import re
from typing import Any

from scholardesk.rag.retrieve import Hit

_MARKER = re.compile(r"\[(\d+(?:\s*[,;-]\s*\d+)*)\]")


def locator_label(h: Hit) -> str:
    if h.pack_id:
        return " – ".join(x for x in (h.pack_title, h.heading_path) if x)
    if h.slide is not None:
        return f"slide {h.slide}"
    if h.page_start is not None:
        return (
            f"p. {h.page_start}"
            if h.page_end in (None, h.page_start)
            else f"pp. {h.page_start}–{h.page_end}"
        )
    return h.heading_path.split(" > ")[-1] if h.heading_path else ""


def numbered_context(hits: list[Hit], max_chars: int = 1800) -> str:
    blocks = []
    for i, h in enumerate(hits, start=1):
        where = ", ".join(x for x in (h.doc_title, locator_label(h)) if x)
        blocks.append(f"[{i}] ({where})\n{h.text[:max_chars]}")
    return "\n\n".join(blocks)


def _numbers(group: str) -> list[int]:
    out: list[int] = []
    for part in re.split(r"[,;]", group):
        part = part.strip()
        if "-" in part:
            a, _, b = part.partition("-")
            if a.strip().isdigit() and b.strip().isdigit() and 0 < int(b) - int(a) < 10:
                out += list(range(int(a), int(b) + 1))
        elif part.isdigit():
            out.append(int(part))
    return out


def map_citations(answer: str, hits: list[Hit]) -> tuple[str, list[dict[str, Any]]]:
    """Return (clean answer, citations). Valid markers are kept as [n]; invalid ones are dropped."""
    valid = set(range(1, len(hits) + 1))
    used: list[int] = []

    def fix(m: re.Match[str]) -> str:
        nums = [n for n in _numbers(m.group(1)) if n in valid]
        for n in nums:
            if n not in used:
                used.append(n)
        return "".join(f"[{n}]" for n in nums)

    clean = _MARKER.sub(fix, answer)
    clean = re.sub(r"[ \t]{2,}", " ", clean).strip()
    cites = []
    for n in used:
        h = hits[n - 1]
        cites.append(
            {
                "n": n,
                "chunkId": h.chunk_id,
                "docId": h.doc_id,
                "title": h.doc_title,
                "label": locator_label(h),
                "page": h.page_start,
                "pageEnd": h.page_end,
                "slide": h.slide,
                "heading": h.heading_path,
                "boxes": h.boxes,
                "quote": h.text[:240],
                **(
                    {"packId": h.pack_id, "packTitle": h.pack_title, "articlePath": h.article_path}
                    if h.pack_id
                    else {}
                ),
            }
        )
    return clean, cites
