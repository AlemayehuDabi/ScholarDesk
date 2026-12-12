"""Block-level diff between two versions of a document (IMPLEMENTATION §4.2, PRODUCT 4.2 Compare)."""

from __future__ import annotations

import difflib
from typing import Any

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
