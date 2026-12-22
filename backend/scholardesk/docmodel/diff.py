"""Block-level diff between two versions of a document (IMPLEMENTATION §4.2, PRODUCT 4.2 Compare)."""

from __future__ import annotations

import difflib
import json
from bisect import bisect_left
from dataclasses import dataclass
from typing import Any, Literal

from pydantic import BaseModel

from scholardesk.docmodel.model import Document, Section


def inline_diff(before: str, after: str) -> list[dict[str, str]]:
    """Word-level diff as [{op: equal|insert|delete, text}], for showing what changed inside a paragraph."""
    a, b = before.split(), after.split()
    out: list[dict[str, str]] = []
    for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(a=a, b=b, autojunk=False).get_opcodes():
        if tag == "equal":
            out.append({"op": "equal", "text": " ".join(a[i1:i2])})
        else:
            if i2 > i1:
                out.append({"op": "delete", "text": " ".join(a[i1:i2])})
            if j2 > j1:
                out.append({"op": "insert", "text": " ".join(b[j1:j2])})
    return out


def _blocks(s: Section | None) -> dict[str, Any]:
    return {b.id: b for b in s.blocks} if s else {}


def _block_entry(bid: str, before: Any, after: Any, ordered_changed: bool) -> dict[str, Any]:
    if before is None:
        return {"blockId": bid, "status": "added", "after": after.model_dump()}
    if after is None:
        return {"blockId": bid, "status": "removed", "before": before.model_dump()}
    if before.model_dump() != after.model_dump():
        return {
            "blockId": bid,
            "status": "changed",
            "before": before.model_dump(),
            "after": after.model_dump(),
            "inline": inline_diff(before.plain_text(), after.plain_text()),
        }
    return {"blockId": bid, "status": "moved" if ordered_changed else "unchanged"}


def diff_documents(a: Document, b: Document) -> dict[str, Any]:
    sections: list[dict[str, Any]] = []
    a_ids, b_ids = [s.id for s in a.sections], [s.id for s in b.sections]
    for sid in dict.fromkeys([*a_ids, *b_ids]):  # keep a stable, readable order
        sa, sb = a.section(sid), b.section(sid)
        entry: dict[str, Any] = {"sectionId": sid, "title": (sb or sa).title if (sb or sa) else ""}  # type: ignore[union-attr]
        if sa is None:
            entry["status"] = "added"
        elif sb is None:
            entry["status"] = "removed"
        else:
            moved = a_ids.index(sid) != b_ids.index(sid)
            meta_changed = (sa.title, sa.level, sa.layout, sa.notes) != (
                sb.title,
                sb.level,
                sb.layout,
                sb.notes,
            )
            entry["status"] = "changed" if meta_changed else "moved" if moved else "unchanged"
            if sa.title != sb.title:
                entry["titleDiff"] = inline_diff(sa.title, sb.title)
            if (sa.notes or "") != (sb.notes or ""):
                entry["notesDiff"] = inline_diff(sa.notes or "", sb.notes or "")
        ba, bb = _blocks(sa), _blocks(sb)
        order_a, order_b = [i for i in ba if i in bb], [i for i in bb if i in ba]
        blocks = []
        for bid in dict.fromkeys([*ba, *bb]):
            blocks.append(
                _block_entry(
                    bid,
                    ba.get(bid),
                    bb.get(bid),
                    order_a != order_b
                    and bid in ba
                    and bid in bb
                    and order_a.index(bid) != order_b.index(bid),
                )
            )
        entry["blocks"] = blocks
        if entry["status"] == "unchanged" and any(x["status"] != "unchanged" for x in blocks):
            entry["status"] = "changed"
        sections.append(entry)
    meta = {
        k: [getattr(a, k), getattr(b, k)]
        for k in ("title", "subtitle", "themeId", "language")
        if getattr(a, k) != getattr(b, k)
    }
    if a.settings != b.settings:
        meta["settings"] = [a.settings.model_dump(), b.settings.model_dump()]
    counts = {"added": 0, "removed": 0, "changed": 0, "moved": 0}
    for s in sections:
        for x in s["blocks"]:
            if x["status"] in counts:
                counts[x["status"]] += 1
        if s["status"] in ("added", "removed"):
            counts[s["status"]] += 0
    return {
        "meta": meta,
        "sections": sections,
        "summary": counts,
        "from": a.version,
        "to": b.version,
        "wordsBefore": a.word_count(),
        "wordsAfter": b.word_count(),
    }


# -- what one version did, for the history list -----------------------------------------------------------------
What = Literal[
    "nothing", "added", "removed", "moved", "layout", "notes", "title", "edited",
    "chart", "table", "picture", "theme", "settings", "details",
]  # fmt: skip
_THINGS: dict[str, What] = {"chart": "chart", "table": "table", "image": "picture"}


class VersionChange(BaseModel):
    """The main thing a version changed. Only places and names, never the text itself."""

    what: What = "nothing"
    at: list[int] = []  # which sections or slides, from 1 (removed ones: where they were)
    name: str | None = None  # the theme or layout chosen, or the title of the one part removed


@dataclass(frozen=True)
class Outline:
    """What is needed of a stored version to tell what the next one changed."""

    ids: list[str]
    titles: list[str]
    layouts: list[str | None]
    notes: list[int]
    texts: list[int]
    things: list[dict[str, str]]  # id -> kind, of charts, tables and pictures
    meta: list[Any]

    @classmethod
    def of(cls, raw: dict[str, Any]) -> Outline:
        secs = raw["sections"]
        return cls(
            ids=[s["id"] for s in secs],
            titles=[s["title"] for s in secs],
            layouts=[s.get("layout") for s in secs],
            notes=[hash(s.get("notes") or "") for s in secs],
            texts=[hash(json.dumps(s["blocks"])) for s in secs],
            things=[
                {b["id"]: b["type"] for b in s["blocks"] if b["type"] in _THINGS} for s in secs
            ],
            meta=[
                raw.get("themeId"),
                raw.get("title"),
                raw.get("settings"),
                [raw.get("subtitle"), raw.get("authors"), raw.get("language")],
            ],
        )


def _moved(order: list[int]) -> list[int]:
    """Positions outside the longest run that kept its order: the fewest parts that were moved."""
    tails: list[int] = []
    ends: list[int] = []
    back: list[int] = []
    for i, x in enumerate(order):
        k = bisect_left(tails, x)
        tails[k : k + 1], ends[k : k + 1] = [x], [i]
        back.append(ends[k - 1] if k else -1)
    kept, i = set(), ends[-1] if ends else -1
    while i >= 0:
        kept.add(i)
        i = back[i]
    return [i for i in range(len(order)) if i not in kept]


def what_changed(a: Outline, b: Outline) -> VersionChange:
    """One line's worth of the difference: slides that came or went first, then order, text, and the look."""
    was, now = {x: i for i, x in enumerate(a.ids)}, {x: i for i, x in enumerate(b.ids)}
    added = [i + 1 for i, x in enumerate(b.ids) if x not in was]
    removed = [i + 1 for i, x in enumerate(a.ids) if x not in now]
    if added:
        return VersionChange(what="added", at=added)
    if removed:
        return VersionChange(
            what="removed", at=removed, name=a.titles[removed[0] - 1] if len(removed) == 1 else None
        )
    if a.ids != b.ids:
        return VersionChange(what="moved", at=[i + 1 for i in _moved([was[x] for x in b.ids])])
    kinds: dict[int, set[What]] = {}
    for i in range(len(b.ids)):
        did: set[What] = set()
        if a.texts[i] != b.texts[i]:
            new = [k for x, k in b.things[i].items() if x not in a.things[i]]
            did.add(_THINGS[new[0]] if new else "edited")
        if a.titles[i] != b.titles[i]:
            did.add("edited")
        if a.layouts[i] != b.layouts[i]:
            did.add("layout")
        if a.notes[i] != b.notes[i]:
            did.add("notes")
        if did:
            kinds[i + 1] = did
    if kinds:
        every = set().union(*kinds.values())
        what: What = next(iter(every)) if len(every) == 1 else "edited"
        at = list(kinds)
        return VersionChange(
            what=what, at=at, name=b.layouts[at[0] - 1] if what == "layout" else None
        )
    if a.meta[0] != b.meta[0]:
        return VersionChange(what="theme", name=b.meta[0])
    rest: tuple[What, ...] = ("title", "settings", "details")
    return VersionChange(
        what=next((w for i, w in enumerate(rest, 1) if a.meta[i] != b.meta[i]), "nothing")
    )
