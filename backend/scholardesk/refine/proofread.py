"""Proofread pass (PRODUCT 4.2): the model lists problems with exact quotes; each suggestion is checked
against the real text before the user sees it, and accepted one by one."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field

from scholardesk.api.deps import AppContext
from scholardesk.create.pipeline import CreateError, store_of
from scholardesk.docmodel.blocks import cites_in, rich_text_fields
from scholardesk.docmodel.model import Document, parse_block
from scholardesk.errors import UserError
from scholardesk.jobs.manager import JobContext
from scholardesk.llm.client import LLMError
from scholardesk.llm.prompts import render

MAX_UNITS = 150
MIN_WORDS = 3
KINDS = ["spelling", "grammar", "clarity", "repetition"]
SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "suggestions": {
            "type": "array",
            "maxItems": 6,
            "items": {
                "type": "object",
                "properties": {
                    "original": {"type": "string"},
                    "suggestion": {"type": "string"},
                    "reason": {"type": "string"},
                    "kind": {"type": "string", "enum": KINDS},
                },
                "required": ["original", "suggestion", "reason", "kind"],
            },
        }
    },
    "required": ["suggestions"],
}


class ProofreadError(UserError):
    pass


class ProofreadBody(BaseModel):
    section_ids: list[str] | None = None
    branch: str = "main"


class Accepted(BaseModel):
    blockId: str
    index: int | None = None  # which item, for bullet lists
    original: str = Field(min_length=1, max_length=2000)
    suggestion: str = Field(max_length=2000)


class ProofreadApplyBody(BaseModel):
    accept: list[Accepted] = Field(min_length=1, max_length=500)
    base_version: int | None = None
    branch: str = "main"


def units(doc: Document, section_ids: list[str] | None) -> list[dict[str, Any]]:
    """The pieces of text that are checked: one per text field, one per list item."""
    out: list[dict[str, Any]] = []
    for s in doc.sections:
        if section_ids is not None and s.id not in section_ids:
            continue
        for b in s.blocks:
            for f in rich_text_fields(b):
                v = getattr(b, f)
                if isinstance(v, list):
                    out += [
                        {"sectionId": s.id, "blockId": b.id, "index": k, "text": t}
                        for k, t in enumerate(v)
                    ]
                else:
                    out.append({"sectionId": s.id, "blockId": b.id, "index": None, "text": v})
    return [u for u in out if len(u["text"].split()) >= MIN_WORDS]


def _valid(text: str, raw: dict[str, Any]) -> dict[str, str] | None:
    o, n = str(raw["original"]), str(raw["suggestion"])
    if not o or o == n or o not in text or len(o) > 400 or len(n) > 600:
        return None
    if cites_in(o) != cites_in(n):  # citations are never added, removed or moved by a proofread
        return None
    return {
        "original": o,
        "suggestion": n,
        "reason": str(raw["reason"]).strip(),
        "kind": raw["kind"],
    }


def proofread(ctx: AppContext, job: JobContext, doc_id: str, body: ProofreadBody) -> dict[str, Any]:
    llm = ctx.services["llm"]
    if not llm.ready:
        raise CreateError("No model is active. Open Models and choose one first.")
    doc = store_of(ctx).get(doc_id, branch=body.branch)
    todo = units(doc, body.section_ids)[:MAX_UNITS]
    if not todo:
        raise ProofreadError("There is no text to check yet.")
    suggestions: list[dict[str, Any]] = []
    failed = 0
    for n, u in enumerate(todo):
        job.progress(0.03 + 0.94 * n / len(todo), f"Checking {n + 1} of {len(todo)}")
        system = render("proofread", language=doc.language, text=u["text"])
        try:
            out = llm.json(
                [
                    {"role": "system", "content": system},
                    {"role": "user", "content": "Proofread it."},
                ],
                SCHEMA,
                max_tokens=700,
                should_stop=lambda: job.cancelled,
            )
        except LLMError:
            failed += 1
            continue
        taken: list[tuple[int, int]] = []
        for raw in out["suggestions"]:
            ok = _valid(u["text"], raw)
            if ok is None:
                continue
            start = u["text"].index(ok["original"])
            span = (start, start + len(ok["original"]))
            if any(span[0] < e and s < span[1] for s, e in taken):  # overlapping: keep the first
                continue
            taken.append(span)
            suggestions.append(
                {
                    "id": f"{u['blockId']}:{u['index']}:{start}",
                    **ok,
                    **{k: u[k] for k in ("sectionId", "blockId", "index")},
                }
            )
    job.progress(1.0, "Ready to review")
    return {
        "baseVersion": doc.version,
        "suggestions": suggestions,
        "checked": len(todo) - failed,
        "failed": failed,
        "truncated": len(units(doc, body.section_ids)) > MAX_UNITS,
    }


def build_ops(
    doc: Document, accepted: list[Accepted]
) -> tuple[list[dict[str, Any]], list[dict[str, str]]]:
    """(ops, skipped). A suggestion whose original text is no longer there is skipped, never guessed."""
    by_block: dict[str, list[Accepted]] = {}
    for a in accepted:
        by_block.setdefault(a.blockId, []).append(a)
    ops: list[dict[str, Any]] = []
    skipped: list[dict[str, str]] = []
    for bid, items in by_block.items():
        found = next(((s, b) for s in doc.sections for b in s.blocks if b.id == bid), None)
        if found is None:
            skipped += [{"blockId": bid, "original": a.original} for a in items]
            continue
        section, block = found
        data = block.model_dump()
        changed = False
        for a in items:
            field = "items" if a.index is not None else "text"
            if field == "items":
                lst = data.get("items")
                if (
                    not isinstance(lst, list)
                    or not 0 <= (a.index or 0) < len(lst)
                    or a.original not in lst[a.index or 0]
                ):
                    skipped.append({"blockId": bid, "original": a.original})
                    continue
                lst[a.index or 0] = lst[a.index or 0].replace(a.original, a.suggestion, 1)
            else:
                if not isinstance(data.get("text"), str) or a.original not in data["text"]:
                    skipped.append({"blockId": bid, "original": a.original})
                    continue
                data["text"] = data["text"].replace(a.original, a.suggestion, 1)
            changed = True
        if changed:
            parse_block(data)  # must still be a valid block
            ops.append(
                {"op": "replace_block", "sectionId": section.id, "blockId": bid, "block": data}
            )
    return ops, skipped


def apply_suggestions(ctx: AppContext, doc_id: str, body: ProofreadApplyBody) -> dict[str, Any]:
    store = store_of(ctx)
    doc = store.get(doc_id, branch=body.branch)
    ops, skipped = build_ops(doc, body.accept)
    if not ops:
        raise ProofreadError("Those suggestions no longer match the text, so nothing was changed.")
    new = store.apply(
        doc_id, ops, author="ai:proofread", base_version=body.base_version, branch=body.branch
    )
    return {
        "document": new.model_dump(),
        "applied": len(body.accept) - len(skipped),
        "skipped": skipped,
    }
