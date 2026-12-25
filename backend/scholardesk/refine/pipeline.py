"""Block refine (IMPLEMENTATION §7.4): selected blocks + instruction -> proposed replacements -> accept/reject.

Scope is enforced here, in code, in two places:
  * `propose` only ever sends the selected blocks to the model and only ever returns changes for them;
  * `build_ops` (used when the user accepts) refuses any change to a block that is not in the selection.
Both mean a misbehaving model, or a hand-made request, cannot alter anything outside what was selected."""

from __future__ import annotations

import json
import re
from collections.abc import Callable
from typing import Any

from pydantic import BaseModel, Field

from scholardesk.api.deps import AppContext
from scholardesk.create.pipeline import CreateError, store_of
from scholardesk.create.schemas import SLIDE_BLOCKS, block_schema
from scholardesk.docmodel.blocks import BLOCKS, CITE_MARKER, new_id
from scholardesk.docmodel.diff import inline_diff
from scholardesk.docmodel.model import Document, Section, parse_block
from scholardesk.errors import UserError
from scholardesk.jobs.manager import JobContext
from scholardesk.llm.client import LLMError
from scholardesk.llm.prompts import render
from scholardesk.refine.actions import TEXT_TYPES, instruction_for
from scholardesk.refine.controls import Controls

MAX_BLOCKS = 40
MAX_REPLACEMENT_BLOCKS = 6
SNIPPET_TYPES = ("paragraph", "heading", "quote", "callout")
CONTEXT_WORDS = 60


class RefineError(UserError):
    pass


class Selection(BaseModel):
    sectionId: str
    blockIds: list[str] = Field(min_length=1, max_length=MAX_BLOCKS)
    snippet: str | None = Field(
        default=None, max_length=4000
    )  # exact RichText inside a single block


class RefineBody(BaseModel):
    selection: Selection
    instruction: str | None = Field(default=None, max_length=2000)
    action: str | None = None  # a registered quick action
    params: dict[str, str] = Field(default_factory=dict)
    controls: Controls = Field(default_factory=Controls)
    branch: str = "main"


class Change(BaseModel):
    blockId: str
    after: list[dict[str, Any]] = Field(min_length=1, max_length=MAX_REPLACEMENT_BLOCKS)


class ApplyBody(BaseModel):
    selection: Selection
    changes: list[Change] = Field(min_length=1, max_length=MAX_BLOCKS)
    base_version: int | None = None
    branch: str = "main"


def refine_schema(*, slide: bool) -> dict[str, Any]:
    keys = [
        k
        for k in (SLIDE_BLOCKS if slide else [e.key for e in BLOCKS.find(writable=True)])
        if k in BLOCKS
    ]
    return {
        "type": "object",
        "properties": {
            "blocks": {
                "type": "array",
                "minItems": 1,
                "maxItems": MAX_REPLACEMENT_BLOCKS,
                "items": {"anyOf": [block_schema(k) for k in keys]},
            }
        },
        "required": ["blocks"],
    }


SNIPPET_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {"replacement": {"type": "string"}},
    "required": ["replacement"],
}


def _short(text: str, words: int = CONTEXT_WORDS, tail: bool = False) -> str:
    w = text.split()
    return " ".join(w[-words:] if tail else w[:words])


def _llm(ctx: AppContext) -> Any:
    llm = ctx.services["llm"]
    if not llm.ready:
        raise CreateError("No model is active. Open Models and choose one first.")
    return llm


def _markers(block: dict[str, Any]) -> list[str]:
    found: list[str] = []
    for f in ("text", "items"):
        v = block.get(f)
        for s in v if isinstance(v, list) else [v]:
            if isinstance(s, str):
                found += CITE_MARKER.findall(s)
    return found


def _drop_invented_markers(block: dict[str, Any], allowed: set[str]) -> dict[str, Any]:
    """The model may keep citation markers but never make new ones (no invented sources)."""

    def fix(s: str) -> str:
        return re.sub(
            r"[ \t]{2,}",
            " ",
            CITE_MARKER.sub(lambda m: m.group(0) if m.group(1) in allowed else "", s),
        )

    out = dict(block)
    if isinstance(out.get("text"), str):
        out["text"] = fix(out["text"])
    if isinstance(out.get("items"), list):
        out["items"] = [fix(i) if isinstance(i, str) else i for i in out["items"]]
    return out


_WORD = re.compile(r"\w{4,}", re.UNICODE)


def drifted(original: str, new: str) -> bool:
    """True when a rewrite shares almost none of the original's content words: a sign the model wrote about
    something else (e.g. a neighbouring paragraph). Translations legitimately share nothing, so callers skip them."""
    src = {w.lower() for w in _WORD.findall(original)}
    if len(src) < 4:
        return False
    out = {w.lower() for w in _WORD.findall(new)}
    return len(src & out) / len(src) < 0.2


def _same(block: Any, raw_blocks: list[dict[str, Any]]) -> bool:
    return len(raw_blocks) == 1 and {**raw_blocks[0], "id": block.id} == block.model_dump()


def _context(section: Section, index: int) -> tuple[str, str]:
    before = section.blocks[index - 1].plain_text() if index > 0 else ""
    after = section.blocks[index + 1].plain_text() if index + 1 < len(section.blocks) else ""
    return _short(before, tail=True), _short(after)


def resolve_instruction(body: RefineBody) -> str:
    if body.action:
        try:
            base = instruction_for(body.action, body.params)
        except KeyError as exc:
            raise RefineError(f"Unknown quick action {body.action!r}.") from exc
        return f"{base} {body.instruction}".strip() if body.instruction else base
    if body.instruction and body.instruction.strip():
        return body.instruction.strip()
    if body.controls.active:
        return "Rewrite this text applying the settings below."
    raise RefineError("Say what to change, or choose a quick action.")


def _selected(doc: Document, sel: Selection) -> tuple[Section, list[int]]:
    section = doc.section(sel.sectionId)
    if section is None:
        raise RefineError("That part of the document no longer exists.")
    index = {b.id: i for i, b in enumerate(section.blocks)}
    missing = [b for b in sel.blockIds if b not in index]
    if missing:
        raise RefineError("The selected text changed. Select it again and retry.")
    return section, sorted({index[b] for b in sel.blockIds})


def _refine_one(
    ctx: AppContext,
    doc: Document,
    section: Section,
    i: int,
    *,
    instruction: str,
    controls: Controls,
    snippet: str | None,
    nudge: bool = False,
    should_stop: Callable[[], bool] | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Returns (replacement block dicts, extra info). Raises LLMError or RefineError."""
    llm = _llm(ctx)
    block = section.blocks[i]
    original = block.model_dump()
    before, after = _context(section, i)
    use_snippet = bool(snippet) and block.type in SNIPPET_TYPES
    raw_field = original.get("text", "") if use_snippet else ""
    info: dict[str, Any] = {}
    if use_snippet and snippet not in raw_field:
        use_snippet = False  # selection crosses formatting: refine the whole block instead
        info["snippetFallback"] = True
    slide = doc.kind == "slides"
    system = render(
        "refine_block",
        language=doc.language,
        doc_title=doc.title,
        section_title=section.title,
        instruction=instruction,
        controls=controls.describe(),
        before=before,
        after=after,
        block_json=json.dumps({k: v for k, v in original.items() if k != "id"}, ensure_ascii=False),
        slide=slide,
        snippet=snippet if use_snippet else "",
    )
    ask = "Do it now."
    if nudge:
        ask = "Your last answer was identical to the original. Actually make the requested change now."
    messages = [{"role": "system", "content": system}, {"role": "user", "content": ask}]
    if use_snippet:
        out = llm.json(messages, SNIPPET_SCHEMA, max_tokens=700, should_stop=should_stop)
        replacement = str(out["replacement"]).strip()
        if not replacement:
            raise RefineError("The model returned nothing for the selected text.")
        at = raw_field.index(str(snippet))
        for rest in (raw_field[:at], raw_field[at + len(str(snippet)) :]):
            key = rest.strip()[
                :25
            ]  # the model must not rewrite or repeat the text outside the selection
            if len(key) >= 10 and key in replacement:
                raise RefineError(
                    "The model changed text outside the selection, so it was discarded."
                )
        new = dict(original)
        new["text"] = raw_field[:at] + replacement + raw_field[at + len(str(snippet)) :]
        return [new], info
    out = llm.json(messages, refine_schema(slide=slide), max_tokens=1600, should_stop=should_stop)
    return list(out["blocks"]), info


def propose(
    ctx: AppContext, job: JobContext, doc_id: str, body: RefineBody, *, language: str | None = None
) -> dict[str, Any]:
    """Dry run: nothing is written. The result is what the user reviews as a diff."""
    _llm(ctx)
    instruction = resolve_instruction(body)
    store = store_of(ctx)
    doc = store.get(doc_id, branch=body.branch)
    section, indexes = _selected(doc, body.selection)
    snippet = body.selection.snippet if len(indexes) == 1 else None
    changes: list[dict[str, Any]] = []
    skipped: list[dict[str, str]] = []
    for n, i in enumerate(indexes):
        block = section.blocks[i]
        job.progress(0.05 + 0.9 * n / len(indexes), f"Refining {n + 1} of {len(indexes)}")
        if block.type not in BLOCKS or block.type in ("image", "diagram", "page_break"):
            skipped.append({"blockId": block.id, "reason": "not_text"})
            continue
        if body.action and block.type not in TEXT_TYPES:
            skipped.append({"blockId": block.id, "reason": "not_text"})
            continue
        try:
            raw_blocks, info = _refine_one(
                ctx,
                doc,
                section,
                i,
                instruction=instruction,
                controls=body.controls,
                snippet=snippet,
                should_stop=lambda: job.cancelled,
            )
            if _same(
                block, raw_blocks
            ):  # small models sometimes echo the block back: ask once more
                raw_blocks, info = _refine_one(
                    ctx,
                    doc,
                    section,
                    i,
                    instruction=instruction,
                    controls=body.controls,
                    snippet=snippet,
                    nudge=True,
                    should_stop=lambda: job.cancelled,
                )
        except (LLMError, RefineError) as exc:
            skipped.append({"blockId": block.id, "reason": "failed", "error": str(exc)})
            continue
        allowed = set(_markers(block.model_dump()))
        after: list[dict[str, Any]] = []
        found: set[str] = set()
        try:
            for k, rb in enumerate(raw_blocks[:MAX_REPLACEMENT_BLOCKS]):
                rb = _drop_invented_markers(dict(rb), allowed)
                found.update(_markers(rb))
                rb["id"] = block.id if k == 0 else new_id()  # the first keeps its identity
                after.append(parse_block(rb).model_dump())
        except Exception:  # noqa: BLE001 - malformed model output must not break the review
            skipped.append({"blockId": block.id, "reason": "invalid"})
            continue
        if len(after) == 1 and after[0] == block.model_dump():
            skipped.append({"blockId": block.id, "reason": "unchanged"})
            continue
        new_text = "\n".join(parse_block(a).plain_text() for a in after)
        translating = body.action == "translate" or "translat" in instruction.lower()
        if not translating and drifted(block.plain_text(), new_text):
            info["drift"] = True
        changes.append(
            {
                "blockId": block.id,
                "before": block.model_dump(),
                "after": after,
                "inline": inline_diff(block.plain_text(), new_text),
                "droppedCitations": sorted(allowed - found),
                **info,
            }
        )
    job.progress(1.0, "Ready to review")
    return {
        "baseVersion": doc.version,
        "selection": body.selection.model_dump(),
        "instruction": instruction,
        "changes": changes,
        "skipped": skipped,
    }


def build_ops(doc: Document, sel: Selection, changes: list[Change]) -> list[dict[str, Any]]:
    """DocOps for the accepted changes. Raises RefineError for anything outside the selection."""
    section, _ = _selected(doc, sel)
    allowed = set(sel.blockIds)
    ops: list[dict[str, Any]] = []
    seen: set[str] = set()
    taken = set(doc.all_block_ids())
    for ch in changes:
        if ch.blockId not in allowed or ch.blockId in seen:
            raise RefineError("A change is outside the selected text, so it was not applied.")
        seen.add(ch.blockId)
        if ch.after[0].get("id", ch.blockId) != ch.blockId:
            raise RefineError("A replacement does not match the block it should replace.")
        ops.append(
            {
                "op": "replace_block",
                "sectionId": section.id,
                "blockId": ch.blockId,
                "block": ch.after[0],
            }
        )
        prev = ch.blockId
        for extra in ch.after[1:]:
            if not extra.get("id") or extra["id"] in taken:
                extra = {
                    **extra,
                    "id": new_id(),
                }  # never reuse an id that is already in the document
            taken.add(str(extra["id"]))
            ops.append(
                {
                    "op": "insert_block",
                    "sectionId": section.id,
                    "afterBlockId": prev,
                    "block": extra,
                }
            )
            prev = str(extra["id"])
    return ops


def apply_changes(ctx: AppContext, doc_id: str, body: ApplyBody) -> Document:
    store = store_of(ctx)
    doc = store.get(doc_id, branch=body.branch)
    ops = build_ops(doc, body.selection, body.changes)
    return store.apply(
        doc_id, ops, author="ai:refine", base_version=body.base_version, branch=body.branch
    )
