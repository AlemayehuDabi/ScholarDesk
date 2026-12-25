"""What a slide shows, read from its blocks once so every renderer draws the same thing (D-024).

Layouts never add fields to the Document contract: they read ordinary blocks by convention.
- List items written as `**Head**: body` (or `**Head** — body`) become cards, steps, timeline stops and agenda
  lines with a heading.
- `big_number` takes its number from the first heading block (or the first bold run), and the rest is the caption.
- `kpis` reads items such as `**42%** of students work`.
- Images, charts, tables and quotes are picked out by type.
Anything a layout cannot place is kept in `text`, so no content is ever dropped."""

from __future__ import annotations

import re
from dataclasses import dataclass, field, replace
from typing import Any

from scholardesk.docmodel.blocks import (
    BulletsBlock,
    CalloutBlock,
    ChartBlock,
    DiagramBlock,
    EquationBlock,
    HeadingBlock,
    ImageBlock,
    ParagraphBlock,
    QuoteBlock,
    TableBlock,
)
from scholardesk.docmodel.model import Section
from scholardesk.themes import contrast_ratio

# Layouts that draw their own title treatment (no standard title bar).
FULL_BLEED = {"title", "section_header", "image_full", "closing", "statement", "big_number"}
# Layouts whose list items are shown as separate shapes (and how many fit on one slide).
ITEM_LAYOUTS = {"agenda": 6, "steps": 5, "cards": 6, "timeline": 6, "kpis": 4}

_HEAD = re.compile(r"^\s*\*\*(?P<head>[^*]{1,80})\*\*\s*(?:[:：—–-]\s*)?(?P<body>.*)$", re.S)
_PLAIN_HEAD = re.compile(r"^\s*(?P<head>[^:：\n]{1,40})[:：]\s+(?P<body>.+)$", re.S)
_NUMBER = re.compile(r"[-+±~≈]?[$€£¥]?\d[\d.,\s]*(?:%|×|(?:[kKmMbB]n?|x)\b)?")


@dataclass
class Item:
    head: str
    body: str
    ref: str = ""  # "<block id>.<position>": what this item edits (D-027)


@dataclass
class SlideContent:
    layout: str
    title: str
    kicker: str = ""
    items: list[Item] = field(default_factory=list)
    ordered: bool = False
    start: int = 0  # position of the first item, when items continue on another slide
    number: str = ""
    number_ref: str = ""
    caption: str = ""
    caption_ref: str = ""
    images: list[ImageBlock] = field(default_factory=list)
    chart: ChartBlock | None = None
    table: TableBlock | None = None
    quote: QuoteBlock | None = None
    text: list[Any] = field(default_factory=list)  # blocks the layout did not consume, in order
    overflow: list[Item] = field(default_factory=list)  # items beyond what fits

    @property
    def lead(self) -> str:
        """The first free paragraph (subtitle on a cover, the sentence of a statement, an image's caption)."""
        for b in self.text:
            if isinstance(b, ParagraphBlock):
                return str(b.text)
        return ""


def split_item(text: str) -> Item:
    """`**Head**: body` -> Item(head, body). Without a bold or short `Head:` prefix the whole text is the body."""
    m = _HEAD.match(text)
    if m:
        return Item(m.group("head").strip(), m.group("body").strip())
    m = _PLAIN_HEAD.match(text)
    if m and len(m.group("head").split()) <= 5:
        return Item(m.group("head").strip(), m.group("body").strip())
    return Item("", text.strip())


def split_number(text: str) -> tuple[str, str]:
    """A big number and its label, from `**62%** of birds` or `62% of birds`. ("", text) when there is none.
    A bold start is always the big part, so it may also be a word (`**Half** of all birds`)."""
    item = split_item(text)
    if item.head and (_HEAD.match(text) or _NUMBER.search(item.head)):
        return item.head, item.body
    m = _NUMBER.match(text.strip())
    if m and m.group(0).strip():
        return m.group(0).strip(), text.strip()[m.end() :].strip(" :—–-")
    return "", text.strip()


def kicker_for(index: int) -> str:
    return f"{index:02d}"


def read_slide(sec: Section, index: int = 1, *, blanks: bool = False) -> SlideContent:
    """Pick a section's blocks apart for its layout. Pure: the same section always gives the same result.
    `blanks` keeps empty list items, which the canvas shows while they are being typed."""
    layout = sec.layout or "title_bullets"
    sc = SlideContent(layout=layout, title=sec.title, kicker=kicker_for(index))
    limit = ITEM_LAYOUTS.get(layout)
    for b in sec.blocks:
        if isinstance(b, ImageBlock):
            sc.images.append(b)
        elif isinstance(b, ChartBlock) and sc.chart is None:
            sc.chart = b
        elif isinstance(b, TableBlock) and sc.table is None:
            sc.table = b
        elif isinstance(b, QuoteBlock) and sc.quote is None and layout in ("quote", "statement"):
            sc.quote = b
        elif isinstance(b, HeadingBlock) and layout == "big_number" and not sc.number:
            num, extra = split_number(b.text)
            if (
                not num or len(b.text.strip()) <= 12
            ):  # "120 Gt" is one number, not a number and a caption
                num, extra = b.text.strip(), ""
            sc.number, sc.number_ref = num, b.id
            if extra:
                sc.caption, sc.caption_ref = extra, b.id
        elif isinstance(b, BulletsBlock) and limit is not None and not sc.items:
            sc.ordered = b.ordered or layout in ("agenda", "steps")
            split = split_item if layout != "kpis" else lambda x: Item(*split_number(x))
            items = [
                replace(split(x), ref=f"{b.id}.{i}")
                for i, x in enumerate(b.items)
                if blanks or x.strip()
            ]
            sc.items, sc.overflow = items[:limit], items[limit:]
        else:
            sc.text.append(b)
    if layout == "big_number":
        if not sc.number:  # no heading: take the number from the first paragraph
            for b in list(sc.text):
                if isinstance(b, ParagraphBlock):
                    num, rest = split_number(b.text)
                    if num:
                        sc.number, sc.caption = num, rest
                        sc.number_ref = sc.caption_ref = b.id
                        sc.text.remove(b)
                    break
        if not sc.caption:
            for b in list(sc.text):
                if isinstance(b, ParagraphBlock):
                    sc.caption, sc.caption_ref = b.text, b.id
                    sc.text.remove(b)
                    break
    return sc


def plain_lines(blocks: list[Any]) -> list[tuple[str, str]]:
    """(kind, text) for blocks a layout did not place, for a simple text fallback."""
    out: list[tuple[str, str]] = []
    for b in blocks:
        if isinstance(b, ParagraphBlock):
            out.append(("para", b.text))
        elif isinstance(b, HeadingBlock):
            out.append(("head", b.text))
        elif isinstance(b, BulletsBlock):
            out += [("bullet", x) for x in b.items]
        elif isinstance(b, QuoteBlock):
            out.append(("quote", b.text + (f" — {b.source}" if b.source else "")))
        elif isinstance(b, CalloutBlock):
            out.append(("para", b.text))
        elif isinstance(b, EquationBlock):
            out.append(("code", b.latex))
        elif isinstance(b, DiagramBlock):
            out.append(("code", b.mermaid))
    return out


def ink_on(bg: str, *candidates: str) -> str:
    """The first candidate colour that reads on `bg` (AA, 4.5:1), else whichever reads best."""
    pool = [c for c in candidates if c] + ["#ffffff", "#111111"]
    for c in pool:
        if contrast_ratio(c, bg) >= 4.5:
            return c
    return max(pool, key=lambda c: contrast_ratio(c, bg))
