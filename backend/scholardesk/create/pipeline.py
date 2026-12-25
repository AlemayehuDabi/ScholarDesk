"""Generating documents (IMPLEMENTATION §7.3): plan -> ground -> write -> validate -> bibliography.

The model only ever returns schema-validated JSON for one piece at a time. Every result goes through
DocOps, so each step is a version that can be undone and the document is never left half-parsed."""

from __future__ import annotations

import re
from collections.abc import Callable
from typing import Any

from scholardesk.api.deps import AppContext
from scholardesk.create.schemas import outline_schema, writer_schema
from scholardesk.docmodel.blocks import ImageBlock, cites_in, new_id, strip_markup
from scholardesk.docmodel.model import Document, Section, parse_block
from scholardesk.docmodel.ops import apply_ops, parse_ops
from scholardesk.docmodel.store import DocumentStore
from scholardesk.errors import UserError
from scholardesk.jobs.manager import JobContext
from scholardesk.llm.client import LLMError
from scholardesk.llm.prompts import render
from scholardesk.rag.retrieve import Hit, Scope, hybrid_search, resolve_scope
from scholardesk.study.generate import collect_chunks

_MARKER = re.compile(r"\[(\d+)\]")
DEFAULTS = {"tone": "neutral", "readingLevel": "undergrad"}


class CreateError(UserError):
    pass


def store_of(ctx: AppContext) -> DocumentStore:
    return DocumentStore(ctx.db)


def _llm(ctx: AppContext) -> Any:
    llm = ctx.services["llm"]
    if not llm.ready:
        raise CreateError("No model is active. Open Models and choose one first.")
    return llm


def planned_sections(doc: Document) -> tuple[int, int]:
    """(min, max) number of sections to ask for, from the slide count or word target."""
    if doc.kind == "slides":
        n = doc.settings.slideCount or 10
        return n, n  # a slide count is a promise: exactly what was asked for
    words = doc.settings.targetWords or 1200
    n = max(3, min(10, round(words / 350)))
    return max(2, n - 1), n + 2


def _source_overview(ctx: AppContext, scope: Scope, limit_chars: int = 3500) -> str:
    """A compact view of the user's sources for planning: evenly spaced excerpts from start to end."""
    chunks = collect_chunks(ctx, scope)
    step = max(1, len(chunks) // 8)
    parts = [f"[{c.topic}] {c.text[:420]}" for c in chunks[::step][:8]]
    return "\n\n".join(parts)[:limit_chars]


def _sections_ops(
    doc: Document, sections: list[Section], title: str, subtitle: str | None
) -> list[Any]:
    raw: list[dict[str, Any]] = [
        {"op": "set_meta", "patch": {"title": title, "subtitle": subtitle}}
    ]
    raw += [{"op": "delete_section", "sectionId": s.id} for s in doc.sections]
    prev: str | None = None
    for s in sections:
        raw.append({"op": "insert_section", "afterSectionId": prev, "section": s.model_dump()})
        prev = s.id
    return parse_ops(raw)


def template_slots(doc: Document) -> list[Section]:
    """The sections of a document fresh from a template: two or more, none written yet, only pictures inside."""
    secs = doc.sections
    if len(secs) < 2 or any(
        x.status != "outline" or any(not isinstance(b, ImageBlock) for b in x.blocks) for x in secs
    ):
        return []
    return list(secs) if any(x.layout or x.blocks for x in secs) else []


# -- plan ------------------------------------------------------------------------------------------------
def generate_outline(
    ctx: AppContext,
    job: JobContext,
    doc_id: str,
    *,
    request: str,
    language: str,
    scope: Scope | None = None,
) -> dict[str, Any]:
    llm = _llm(ctx)
    store = store_of(ctx)
    doc = store.get(doc_id)
    lo, hi = planned_sections(doc)
    slide = doc.kind == "slides"
    context = ""
    if scope is not None and (scope.doc_ids or scope.collection_id or scope.project_id):
        job.progress(0.1, "Reading your sources")
        context = _source_overview(ctx, scope)
    s = doc.settings
    # D-024: a document made from a template keeps its slots (order, layouts, pictures); the model only fits the
    # titles and intents to the request
    template = template_slots(doc)
    if template:
        lo = hi = len(template)
    system = render(
        "outline",
        language=language,
        kind=doc.kind,
        request=request,
        count=str(lo) if lo == hi else f"{lo} to {hi}",
        tone=s.tone or DEFAULTS["tone"],
        reading_level=s.readingLevel or DEFAULTS["readingLevel"],
        has_sources=bool(context),
        structure=[
            x.title + (f' (layout "{x.layout}")' if x.layout else "") + f": {x.intent or x.title}"
            for x in template
        ],
    )
    user = f"Source material:\n\n{context}\n\nRequest: {request}" if context else request
    job.progress(0.3, "Planning the structure")
    out = llm.json(
        [{"role": "system", "content": system}, {"role": "user", "content": user}],
        outline_schema(slide=slide, min_sections=lo, max_sections=hi),
        max_tokens=max(1200, 100 * hi),  # a long deck must fit, or its JSON is cut off
        should_stop=lambda: job.cancelled,
    )
    job.check_cancelled()  # stopped just as the answer arrived: the document must not change
    sections: list[Section] = []
    for i, item in enumerate(out["sections"]):
        layout = item.get("layout") if slide else None
        if slide and i == 0:
            layout = "title"
        slot = template[i] if i < len(template) else None
        sections.append(
            Section(
                id=new_id(),
                title=item["title"].strip() or (slot.title if slot else ""),
                level=slot.level if slot else int(item["level"]),
                layout=slot.layout if slot else layout,
                intent=item["intent"].strip(),
                status="outline",
                blocks=[b for b in slot.blocks if isinstance(b, ImageBlock)] if slot else [],
            )
        )
    new_doc = store.apply(
        doc_id,
        _sections_ops(
            doc,
            sections,
            out["title"].strip() or doc.title,
            (out.get("subtitle") or "").strip() or None,
        ),
        author="ai:outline",
    )
    job.op({"op": "outline", "version": new_doc.version, "sections": len(sections)})
    job.progress(1.0, "Outline ready")
    return {"version": new_doc.version, "sections": len(sections), "title": new_doc.title}


# -- write -----------------------------------------------------------------------------------------------
def _summary(section: Section, words: int = 150) -> str:
    text = " ".join(b.plain_text() for b in section.blocks)
    return " ".join(text.split()[:words])


def _ref_for(ctx: AppContext, hit: Hit) -> dict[str, Any]:
    row = ctx.db.one("SELECT csl_json, title FROM library_docs WHERE id=?", (hit.doc_id,))
    import json

    csl = (
        json.loads(row["csl_json"])
        if row and row["csl_json"]
        else {"type": "document", "title": hit.doc_title}
    )
    csl.setdefault("id", "ref-" + hit.doc_id[:8])
    return {"id": "ref-" + hit.doc_id[:8], "libraryDocId": hit.doc_id, "csl": csl}


def _convert_markers(
    text: str, hits: list[Hit], refs: dict[str, dict[str, Any]], ctx: AppContext
) -> str:
    """[n] markers from the prompt become [@cite:refId]; markers that match no passage are dropped."""

    def fix(m: re.Match[str]) -> str:
        n = int(m.group(1))
        if not 1 <= n <= len(hits):
            return ""
        ref = _ref_for(ctx, hits[n - 1])
        refs.setdefault(ref["id"], ref)
        return f"[@cite:{ref['id']}]"

    return re.sub(r"[ \t]{2,}", " ", _MARKER.sub(fix, text))


def _rich(block: dict[str, Any], fn: Any) -> dict[str, Any]:
    for f in ("text",):
        if isinstance(block.get(f), str):
            block[f] = fn(block[f])
    if isinstance(block.get("items"), list):
        block["items"] = [fn(i) if isinstance(i, str) else i for i in block["items"]]
    return block


def _fallback_blocks(
    llm: Any, messages: list[dict[str, str]], should_stop: Callable[[], bool] | None
) -> list[dict[str, Any]]:
    """If structured output fails twice: ask for plain prose and make paragraph blocks of it."""
    text = llm.chat(
        messages[:-1]
        + [
            {
                "role": "user",
                "content": messages[-1]["content"] + "\n\nWrite plain paragraphs only.",
            }
        ],
        max_tokens=900,
        should_stop=should_stop,
    ).strip()
    paras = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    return [{"type": "paragraph", "text": p} for p in paras[:6]]


def write_section(
    ctx: AppContext,
    doc: Document,
    section: Section,
    previous: str,
    scope: Scope | None,
    language: str,
    should_stop: Callable[[], bool] | None = None,
) -> tuple[Section, list[dict[str, Any]], str | None]:
    """Returns (written section, new bibliography entries, warning). Raises LLMError only if every attempt failed,
    and Cancelled when stopped."""
    llm = _llm(ctx)
    slide = doc.kind == "slides"
    s = doc.settings
    words = max(80, (s.targetWords or 1200) // max(1, len(doc.sections)))
    hits: list[Hit] = []
    if (
        scope is not None
        and (scope.doc_ids or scope.collection_id or scope.project_id)
        and resolve_scope(ctx, scope)
    ):
        hits = hybrid_search(ctx, f"{section.title}. {section.intent}", scope, top_k=5).hits
    system = render(
        "section_write",
        language=language,
        kind=doc.kind,
        doc_title=doc.title,
        section_title=section.title,
        intent=section.intent or section.title,
        outline="; ".join(x.title for x in doc.sections),
        previous=previous,
        target_words=words,
        tone=s.tone or DEFAULTS["tone"],
        reading_level=s.readingLevel or DEFAULTS["readingLevel"],
        slide=slide,
        layout=section.layout or "title_bullets",
        has_sources=bool(hits),
    )
    user = "Write this part now."
    if hits:
        user = (
            "Passages:\n\n"
            + "\n\n".join(f"[{i}] {h.text[:1400]}" for i, h in enumerate(hits, 1))
            + "\n\n"
            + user
        )
    messages = [{"role": "system", "content": system}, {"role": "user", "content": user}]
    warning: str | None = None
    try:
        out = llm.json(
            messages,
            writer_schema(slide=slide),
            max_tokens=min(2200, words * 3 + 400),
            should_stop=should_stop,
        )
        raw_blocks, notes = out["blocks"], out.get("notes")
    except LLMError:
        raw_blocks, notes = _fallback_blocks(llm, messages, should_stop), None
        warning = "The model did not follow the structure, so this part is plain text."
    refs: dict[str, dict[str, Any]] = {}
    blocks = []
    for rb in raw_blocks:
        rb = _rich(dict(rb), lambda t: _convert_markers(t, hits, refs, ctx))
        rb["id"] = new_id()
        try:
            blocks.append(parse_block(rb))
        except Exception:  # noqa: BLE001 - one malformed block must not lose the section
            warning = warning or "Some blocks were dropped because they were not valid."
    if not blocks:
        raise LLMError("The model returned nothing usable for this section.")
    blocks += [
        b for b in section.blocks if isinstance(b, ImageBlock)
    ]  # the section's pictures stay
    written = section.model_copy(
        update={"blocks": blocks, "notes": (notes or "").strip() or section.notes, "status": "done"}
    )
    return written, list(refs.values()), warning


def generate_sections(
    ctx: AppContext,
    job: JobContext,
    doc_id: str,
    *,
    language: str,
    section_ids: list[str] | None = None,
    scope: Scope | None = None,
) -> dict[str, Any]:
    _llm(ctx)
    store = store_of(ctx)
    doc = store.get(doc_id)
    todo = [s for s in doc.sections if (s.id in section_ids if section_ids else s.status != "done")]
    if not todo:
        raise CreateError("There is nothing left to write. Add sections to the outline first.")
    written: list[str] = []
    failed: list[dict[str, str]] = []
    for i, target in enumerate(todo):
        job.progress(
            0.03 + 0.94 * i / len(todo), f"Writing “{target.title}” ({i + 1} of {len(todo)})"
        )
        job.op({"op": "section_status", "sectionId": target.id, "status": "generating"})
        doc = store.get(doc_id)  # re-read: the user may have edited meanwhile
        current = doc.section(target.id)
        if current is None:
            continue
        idx = doc.sections.index(current)
        previous = (
            _summary(doc.sections[idx - 1])
            if idx > 0 and doc.sections[idx - 1].status == "done"
            else ""
        )
        try:
            sec, new_refs, warning = write_section(
                ctx, doc, current, previous, scope, language, lambda: job.cancelled
            )
        except LLMError as exc:
            failed.append({"sectionId": target.id, "error": str(exc)})
            job.op({"op": "section_status", "sectionId": target.id, "status": "outline"})
            continue
        ops: list[dict[str, Any]] = [{"op": "replace_section", "section": sec.model_dump()}]
        if new_refs:
            have = {r.id for r in doc.bibliography}
            ops.append(
                {
                    "op": "set_bibliography",
                    "bibliography": [r.model_dump() for r in doc.bibliography]
                    + [r for r in new_refs if r["id"] not in have],
                }
            )
        new_doc = store.apply(doc_id, ops, author="ai:write")
        written.append(target.id)
        job.op(
            {
                "op": "replace_section",
                "section": sec.model_dump(),
                "version": new_doc.version,
                "warning": warning,
            }
        )
    final = store.get(doc_id)
    job.progress(1.0, "Done")
    return {
        "written": len(written),
        "failed": failed,
        "version": final.version,
        "words": final.word_count(),
    }


def used_citation_ids(doc: Document) -> set[str]:
    from scholardesk.docmodel.blocks import block_text_with_markers

    return {c for s in doc.sections for b in s.blocks for c in cites_in(block_text_with_markers(b))}


def check_ops(
    doc: Document, raw_ops: list[dict[str, Any]]
) -> Document:  # convenience for callers/tests
    return apply_ops(doc, parse_ops(raw_ops))


def plain(doc: Document) -> str:
    return "\n\n".join(
        f"{s.title}\n" + "\n".join(strip_markup(b.plain_text()) for b in s.blocks)
        for s in doc.sections
    )
