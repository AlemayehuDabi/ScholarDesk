"""Chunking (IMPLEMENTATION §8.1 step 4): ~400-600 tokens, 15% overlap, page-aware.

Rules that protect citation accuracy:
* a chunk never splits a page's text across two chunks without recording page_start/page_end;
* a page or slide is never merged with another, so a citation always lands on the right page/slide
  (page_start == page_end for paginated documents);
* every chunk keeps its heading path and the boxes of the blocks it contains (for highlighting).
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from itertools import groupby

from scholardesk.ingest.types import Block, Chunk, ParsedDoc
from scholardesk.llm.client import estimate_tokens

TARGET = 500
MAX_TOKENS = 600
OVERLAP = 0.15
UNIT = TARGET // 4  # sentence groups of ~125 tokens: windows hold several, so overlap works
# Chinese and Japanese write no space after a full stop, so split right after the fullwidth marks too.
_SENTENCE = re.compile(r"(?<=[。！？])|(?<=[.!?؟।])\s+|\n+")


def _units(block: Block) -> list[Block]:
    """Split an oversized block into sentence-sized units so windows can be filled evenly."""
    if estimate_tokens(block.text) <= UNIT:
        return [block]
    out: list[Block] = []
    buf = ""
    for sent in _SENTENCE.split(block.text):
        if not sent.strip():
            continue
        if buf and estimate_tokens(buf + " " + sent) > UNIT:
            out.append(Block(buf, block.page, block.bbox, block.heading_path, block.kind))
            buf = sent
        else:
            buf = f"{buf} {sent}".strip()
    if buf:
        out.append(Block(buf, block.page, block.bbox, block.heading_path, block.kind))
    return out


def _make(ordinal: int, parts: list[Block], unit: str) -> Chunk:
    text = "\n".join(p.text for p in parts).strip()
    pages = [p.page for p in parts if p.page is not None]
    boxes = [
        {"page": p.page, "box": list(p.bbox)}
        for p in parts
        if p.bbox is not None and p.page is not None
    ][:40]
    first_page = min(pages) if pages else None
    return Chunk(
        ordinal=ordinal,
        text=text,
        page_start=first_page,
        page_end=max(pages) if pages else None,
        slide=first_page if unit == "slide" else None,
        heading_path=next((p.heading_path for p in parts if p.heading_path), ""),
        boxes=boxes,
        token_count=estimate_tokens(text),
    )


def chunk_document(doc: ParsedDoc) -> list[Chunk]:
    blocks = [u for b in doc.blocks if b.text.strip() for u in _units(b)]
    if not blocks:
        return []
    chunks: list[Chunk] = []
    pending: list[Block] = []
    pending_tokens = 0

    def flush(keep_overlap: bool) -> None:
        nonlocal pending, pending_tokens
        if not pending:
            return
        chunks.append(_make(len(chunks), pending, doc.unit))
        if keep_overlap:
            want = OVERLAP * pending_tokens
            tail: list[Block] = []
            got = 0
            for b in reversed(pending):
                if got >= want:
                    break
                tail.insert(0, b)
                got += estimate_tokens(b.text)
            # overlap only helps when it stays on one page, so a citation never points at the wrong one
            if tail and len({t.page for t in tail}) == 1 and tail[0] is not pending[0]:
                pending, pending_tokens = tail, got
                return
        pending, pending_tokens = [], 0

    for _page, group in _by_page(blocks, doc.paginated):
        page_blocks = list(group)
        for b in page_blocks:
            t = estimate_tokens(b.text)
            if pending and pending_tokens + t > TARGET:
                same_page = pending[-1].page == b.page
                flush(keep_overlap=same_page)
            pending.append(b)
            pending_tokens += t
        flush(keep_overlap=False)  # a page, slide or heading section always closes its own chunk(s)
    flush(keep_overlap=False)
    # drop a trailing fragment that is only overlap duplicated text
    return [c for c in chunks if c.text]


def _by_page(blocks: list[Block], paginated: bool) -> Iterable[tuple[int | None, Iterable[Block]]]:
    if not paginated:
        # unpaginated formats: one logical stream per heading, so chunks do not straddle chapters
        return ((h, g) for h, g in groupby(blocks, key=lambda b: b.heading_path))
    return groupby(blocks, key=lambda b: b.page)
