"""One slide, placed once (D-027): positions in inches on a 13.333 x 7.5 slide, sizes in points, colours resolved.

`Composer` turns a section into `Slide` pages made of a few element types. PowerPoint, PDF and HTML only paint
these elements, and the editor's canvas is the HTML, so all of them show the same slide. A layout is changed here,
never in a painter.

- Text is sized to fill its box: up from the theme's size when there is little of it, down to `MIN_PT` when there is
  a lot. What still does not fit continues on another slide in exports; the canvas (`split=False`) always shows one
  slide and shrinks further, marked `crowded`.
- Elements carry a `ref` ("title", "<block id>", "<block id>.<item>") so the canvas knows what a click edits.
- Positions are written left to right; `Composer` mirrors the finished slide for right-to-left documents."""

from __future__ import annotations

import math
from collections.abc import Callable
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
from scholardesk.render.layouts import FULL_BLEED, Item, SlideContent, ink_on, read_slide
from scholardesk.render.measure import Fit, Ruler
from scholardesk.render.registry import RenderContext
from scholardesk.themes import Theme, contrast_ratio

W, H = 13.333, 7.5
MARGIN, TOP, BOTTOM = 0.8, 0.62, 6.72
CW = W - 2 * MARGIN
MIN_PT = 16.0  # an export continues on another slide rather than go below this
FLOOR_PT = 6.0  # the canvas keeps everything on one slide, down to this
LIGHT = "#fbfaf7"  # text on pictures
NEW = "new.0"  # marks the place of a first list item on a slide that has none yet (canvas only)


def mix(a: str, b: str, t: float) -> str:
    pa, pb = ([int(x[i : i + 2], 16) for i in (1, 3, 5)] for x in (a, b))
    return "#" + "".join(f"{round(x + (y - x) * t):02x}" for x, y in zip(pa, pb, strict=True))


# -- elements ------------------------------------------------------------------------------------------------------
@dataclass
class Para:
    text: str
    kind: str = "para"  # para | bullet | number | head | quote | code | equation
    ref: str = ""
    n: int = 0  # position in a numbered list
    scale: float = 1.0  # size relative to the text box
    color: str | None = None
    bold: bool = False
    italic: bool = False
    heading: bool = False  # set in the theme's heading font
    space: float | None = None  # em above it, instead of the box's gap
    lh: float = 1.25  # line height, em; set when the slide is finished


@dataclass
class El:
    x: float
    y: float
    w: float
    h: float
    mirror: bool = field(default=True, kw_only=True)


@dataclass
class Text(El):
    paras: list[Para]
    size: float
    color: str
    role: str = "body"  # title | kicker | lead | body | item | number | caption | source | page
    align: str = "start"  # start | center | end
    anchor: str = "top"  # top | middle | bottom
    gap: float = 0.4  # em between paragraphs
    lh: float = 1.25
    caps: bool = False
    marker: str | None = None  # colour of bullets and list numbers


@dataclass
class Shape(El):
    kind: str  # rect | oval | quarter | line | grid | dots | scrim (gradient) | shade (flat)
    fill: str | None = None
    alpha: float = 1.0
    line: str | None = None
    line_w: float = 0.75  # points
    radius: float = 0.0  # points


@dataclass
class Picture(El):
    image: ImageBlock | None
    shape: str = "rect"  # rect | rounded | circle | arch
    radius: float = 0.0
    fill: str = "#cccccc"  # behind a placeholder
    ink: str = "#333333"


@dataclass
class Chart(El):
    block: ChartBlock


@dataclass
class Table(El):
    block: TableBlock
    size: float
    cols: list[float]  # column widths, inches
    rows: list[float]  # row heights, inches, header first
    first: int = 0  # index of the first body row (tables that continue)
    numeric: list[bool] = field(default_factory=list)


@dataclass
class Slide:
    id: str
    title: str
    layout: str
    n: int
    bg: str
    els: list[El] = field(default_factory=list)
    notes: str | None = None
    crowded: bool = False  # more than comfortably fits; exports continue on another slide
    cont: bool = False  # a continuation of the slide before


class Look:
    """The theme's slide colours, resolved so that every pair is readable."""

    def __init__(self, theme: Theme) -> None:
        sl, c = theme.slides, theme.colors
        self.bg, self.text, self.accent = sl.bg, sl.text, sl.accent
        self.soft = mix(sl.text, sl.bg, 0.28)
        self.faint = mix(sl.bg, sl.text, 0.22)  # rules and table lines
        self.stripe = mix(sl.bg, sl.text, 0.05)
        self.surface = sl.surface or c.tableStripe
        self.card_ink = ink_on(self.surface, sl.text, c.text)
        self.acc = self.on(sl.bg, sl.accent, sl.text)
        self.title = self.on(sl.bg, sl.title, sl.accent, sl.text)
        self.band_title = self.on(sl.accent, sl.title, "#ffffff", "#111111")
        self.card_acc = self.on(self.surface, sl.accent, self.card_ink)
        self.muted = self.on(sl.bg, c.muted, self.soft)
        self.head_bg = c.tableHeader if contrast_ratio(c.tableHeader, sl.bg) >= 1.5 else sl.accent
        self.head_ink = ink_on(self.head_bg, c.tableHeaderText)
        self.decor = sl.decorColor or c.accent2
        self.chart = c.chart
        self.styled = sl.kicker or sl.titleRule or sl.decor != "none"

    @staticmethod
    def on(bg: str, *colors: str) -> str:
        """The first of `colors` that shows on `bg` as large text (3:1), else the strongest."""
        return next(
            (c for c in colors if contrast_ratio(c, bg) >= 3),
            max(colors, key=lambda c: contrast_ratio(c, bg)),
        )


def _numeric(cells: list[str]) -> bool:
    filled = [c.strip() for c in cells if c.strip()]
    return bool(filled) and all(
        any(ch.isdigit() for ch in c) and sum(ch.isalpha() for ch in c) <= 2 for c in filled
    )


class Composer:
    def __init__(self, theme: Theme, ctx: RenderContext, *, split: bool = True) -> None:
        self.theme, self.sl, self.ctx, self.split = theme, theme.slides, ctx, split
        self.look = Look(theme)
        self.ruler = Ruler(theme, ctx.doc.language, ctx.citations)
        self.index = 1  # the section being drawn, for warnings
        self.parts = 0  # section dividers so far, for their "01", "02" numbers
        self.al = "center" if theme.slides.titleAlign == "center" else "start"

    # -- the deck -----------------------------------------------------------------------------------------------
    def deck(self) -> list[Slide]:
        out: list[Slide] = []
        for i, sec in enumerate(self.ctx.doc.sections):
            out += self.section(sec, len(out) + 1, i + 1)
        return out + self.references(len(out) + 1)

    def references(self, n: int) -> list[Slide]:
        refs = self.ctx.citations.bibliography
        labels = self.ctx.citations.labels
        paras = [Para((f"{lab} " if lab else "") + r) for lab, r in zip(labels, refs, strict=True)]
        out: list[Slide] = []
        title = self.ctx.strings["references"]
        while paras:
            s = self.page("references", title, "title_bullets", n + len(out))
            y = self.header(s, title)
            take = len(paras)
            while take > 1 and not self.fit(paras[:take], CW, BOTTOM - y, 18, 12).ok:
                take -= 1
            f = self.fit(paras[:take], CW, BOTTOM - y, 18, 12)
            s.els.append(self.body(paras[:take], MARGIN, y, CW, BOTTOM - y, f))
            out.append(self.finish(s))
            paras = paras[take:]
        return out

    def section(self, sec: Section, n: int, index: int) -> list[Slide]:
        """The slide for one section, plus continuation slides when it holds more than fits."""
        self.index = index
        sc = read_slide(sec, n, blanks=not self.split)
        if sc.layout == "section_header":
            self.parts += 1
            sc.kicker = f"{self.parts:02d}"
        draw = self.pick(sc)
        pages: list[Slide] = []
        if sc.overflow and not self.split:
            sc.items, sc.overflow = sc.items + sc.overflow, []
            pages = draw(sec, sc, n)
            pages[0].crowded = True
        elif sc.overflow:
            per, rest = len(sc.items), sc.items + sc.overflow
            for k in range(0, len(rest), per):
                part = replace(sc, items=rest[k : k + per], overflow=[], start=k)
                if k:
                    part.title, part.text = self.continued(sec), []
                pages += draw(sec, part, n + len(pages))
            self.ctx.warn(f"Slide {index} had more items than fit and continues on the next slide.")
        else:
            pages = draw(sec, sc, n)
        for i, s in enumerate(pages):
            s.cont = i > 0
            s.notes = sec.notes if i == 0 else None
            self.finish(s)
        return pages

    def skip(self, sec: Section) -> None:
        """Count a slide that is not drawn, so later section dividers keep their number."""
        self.parts += sec.layout == "section_header"

    def continued(self, sec: Section) -> str:
        return f"{sec.title} {self.ctx.strings['continued']}"

    def pick(self, sc: SlideContent) -> Callable[[Section, SlideContent, int], list[Slide]]:
        visual = sc.chart is not None or sc.table is not None
        fancy = self.look.styled or bool(sc.images)
        if visual:  # also on title and section slides, whose own designs have no place for one
            return self.plain
        if sc.layout == "title":
            return self.cover if fancy else self.centered
        if sc.layout == "section_header":
            return self.divider if fancy else self.centered
        found = {
            "image_full": self.image_full,
            "closing": self.closing,
            "statement": self.statement,
            "quote": self.statement,
            "big_number": self.big_number,
            "kpis": self.kpis,
            "steps": self.steps,
            "cards": self.cards,
            "timeline": self.timeline,
            "agenda": self.agenda,
            "gallery": self.gallery,
            "image_text": self.image_text,
            "two_column": self.two_column,
        }.get(sc.layout)
        if found is None:
            return self.image_text if len(sc.images) == 1 else self.plain
        return found

    # -- scaffolding ---------------------------------------------------------------------------------------------
    def page(self, sid: str, title: str, layout: str, n: int, *, bare: bool = False) -> Slide:
        s = Slide(sid, title, layout, n, self.look.bg)
        if not bare:
            self.decor(s)
        return s

    def new(self, sec: Section, sc: SlideContent, n: int, *, bare: bool = False) -> Slide:
        return self.page(sec.id, sc.title, sc.layout, n, bare=bare)

    def finish(self, s: Slide) -> Slide:
        """Add the page number and mirror the slide for right-to-left documents."""
        dark = any(isinstance(e, Shape) and e.kind in ("scrim", "shade") for e in s.els)
        over = any(
            isinstance(e, Picture) and e.x + e.w > W - 0.2 and e.y + e.h > H - 0.2 for e in s.els
        )
        s.els.append(
            Text(
                W - 1.2, H - 0.52, 0.8, 0.26, [Para(str(s.n))], 11,
                LIGHT if dark or over else self.look.muted, role="page", align="end",
            )
        )  # fmt: skip
        for e in s.els:
            if isinstance(e, Text):
                for p in e.paras:
                    p.lh = self._lh(p, e.lh)
        if self.ctx.rtl:
            for e in s.els:
                if e.mirror:
                    e.x = W - e.x - e.w
        return s

    def decor(self, s: Slide) -> None:
        d, look, add = self.sl.decor, self.look, s.els.append
        if self.sl.accentBar == "left":
            add(Shape(0, 0, 0.35, H, "rect", look.accent))
        elif self.sl.accentBar == "top":
            add(Shape(0, 0, W, 0.3, "rect", look.accent))
        if d == "circle":
            add(Shape(W - 3.0, -1.6, 4.4, 4.4, "oval", look.decor, 0.18))
        elif d == "orbs":
            add(Shape(W - 2.4, -1.3, 3.6, 3.6, "oval", look.decor, 0.32))
            add(Shape(-1.0, H - 1.7, 2.6, 2.6, "oval", look.accent, 0.22))
        elif d == "quarter":
            r = (
                2.1 if s.layout in FULL_BLEED or s.layout == "quote" else 1.1
            )  # clear of charts and text
            add(Shape(W - r, H - r, r, r, "quarter", look.decor))
        elif d == "band":
            add(Shape(0, 0, W, 0.14, "rect", look.accent))
            add(Shape(0, H - 0.14, W, 0.14, "rect", look.accent))
        elif d == "frame":
            add(Shape(0.32, 0.32, W - 0.64, H - 0.64, "rect", line=look.accent))
        elif d == "grid":
            add(Shape(0, 0, W, H, "grid", look.text, 0.08))
        elif d == "dots":
            add(Shape(W - 2.05, 0.42, 1.68, 1.2, "dots", look.decor, 0.55))
        elif d == "rules":
            line = mix(look.bg, look.text, 0.4)
            add(Shape(MARGIN, 0.34, CW, 0, "line", line=line))
            add(Shape(MARGIN, H - 0.34, CW, 0, "line", line=line))

    def fit(
        self, paras: list[Para], w: float, h: float, big: float, small: float = MIN_PT, *,
        gap: tuple[float, float] = (0.4, 0.95), lh: float | None = None, caps: bool = False,
    ) -> Fit:  # fmt: skip
        """The largest size (points) at which `paras` fill a box of w x h inches, and the gap that spreads them."""
        size, line = big, lh or self.ruler.lh
        need = self.height(paras, size, w, gap[0], line, caps)
        while size > small and (need > h + 0.01 or self.breaks(paras, size, w, caps)):
            size = max(small, size - (1 if size > 16 else 0.5))
            need = self.height(paras, size, w, gap[0], line, caps)
        ok, k, g = need <= h + 0.01, sum(p.space is None for p in paras[1:]), gap[0]
        if ok and k:
            g = min(gap[1], g + (h - need) * 72 / size / k)
            need = self.height(paras, size, w, g, line, caps)
        return Fit(size, g, need, ok)

    def breaks(self, paras: list[Para], size: float, w: float, caps: bool = False) -> bool:
        """Whether some word is wider than the box, so it would be cut in two."""
        return any(
            p.kind not in ("code", "equation")
            and self.ruler.longest_word(
                p.text.upper() if caps else p.text, heading=p.heading, bold=p.bold
            )
            * size
            * p.scale
            > (w * 72 - (1.3 * size * p.scale if p.kind in ("bullet", "number") else 0)) * 0.985
            for p in paras
        )

    def tidy(self, p: Para, size: float, w: float, caps: bool = False) -> float:
        """A slightly smaller size when that brings a stray last word back up to the line above."""
        text = p.text.upper() if caps else p.text
        lines, last = self.ruler.wrap(text, size, w, heading=p.heading, bold=p.bold)
        if lines < 2 or last > 0.3:
            return size
        for k in range(1, 8):
            s = size * (1 - 0.02 * k)
            if self.ruler.lines(text, s, w, heading=p.heading, bold=p.bold) < lines:
                return s
        return size

    def _lh(self, p: Para, lh: float) -> float:
        """Headings inside body text are set tighter than the text around them."""
        return self.ruler.lh_head if p.heading and lh == self.ruler.lh else lh

    def height(
        self, paras: list[Para], size: float, w: float, gap: float, lh: float, caps: bool = False
    ) -> float:
        total = 0.0
        for i, p in enumerate(paras):
            s = size * p.scale
            text = p.text.upper() if caps else p.text
            if p.kind == "equation":
                lines = 1.6
            elif p.kind == "code":
                lines = float(
                    sum(max(1, math.ceil(len(x) * 0.6 * s / (w * 72))) for x in text.split("\n"))
                )
            else:
                inner = w - (1.3 * s / 72 if p.kind in ("bullet", "number") else 0)
                lines = self.ruler.lines(text, s, inner, heading=p.heading, bold=p.bold)
            total += lines * s * self._lh(p, lh) / 72
            if i:
                total += (gap if p.space is None else p.space) * size / 72
        return total

    def body(
        self, paras: list[Para], x: float, y: float, w: float, h: float, f: Fit, color: str = ""
    ) -> Text:
        ink = color or self.look.text
        marker = self.look.acc if ink == self.look.text else None
        return Text(x, y, w, h, paras, f.size, ink, gap=f.gap, lh=self.ruler.lh, marker=marker)

    def title(
        self, s: Slide, text: str, x: float, y: float, w: float, size: float, color: str, *,
        align: str = "", lines: int = 2, h: float | None = None, anchor: str = "top",
    ) -> float:  # fmt: skip
        """The slide's title, shrunk by up to a third to stay within `lines`. Returns the height it takes."""
        caps, lh = self.sl.titleCase == "upper", self.ruler.lh_head
        p = Para(text, "head", "title", bold=True, heading=True)
        f = self.fit(
            [p], w, size * lh / 72, size, size * 0.85, lh=lh, caps=caps
        )  # a little smaller, on one line
        if not f.ok:
            f = self.fit([p], w, lines * size * lh / 72, size, round(size * 0.66), lh=lh, caps=caps)
        f.size = self.tidy(p, f.size, w, caps)
        f.height = self.height([p], f.size, w, 0, lh, caps)
        tall = h if h is not None else max(f.height, f.size * lh / 72)
        s.els.append(
            Text(
                x,
                y,
                w,
                tall,
                [p],
                f.size,
                color,
                "title",
                align or self.al,
                anchor,
                lh=lh,
                caps=caps,
            )
        )
        return f.height

    def header(self, s: Slide, title: str, kicker: str = "", lead: Para | None = None, *, x: float = MARGIN, w: float = CW, align: str = "") -> float:  # fmt: skip
        """Kicker, title, rule and lead at the top. Returns where the content starts."""
        sl, look, lh, al = self.sl, self.look, self.ruler.lh_head, align or self.al
        if sl.titleBlock:
            size, room = sl.titleSize, W - 2 * MARGIN
            p = Para(title, bold=True, heading=True)
            need = self.fit([p], room, 2 * size * lh / 72, size, round(size * 0.66), lh=lh).height
            band = max(1.35, need + 0.6)
            s.els.append(Shape(0, 0, W, band, "rect", look.accent))
            self.title(
                s, title, MARGIN, 0, room, size, look.band_title, h=band, anchor="middle", align=al
            )
            y = band
        else:
            y = TOP + (0.14 if sl.accentBar == "top" else 0)
            if sl.kicker and kicker:
                s.els.append(
                    Text(x, y, w, 0.28, [Para(kicker, bold=True)], 14, look.acc, "kicker", al)
                )
                y += 0.3
            y += self.title(s, title, x, y, w, sl.titleSize, look.title, align=al)
            if sl.titleRule:
                rx = x + (w - 0.9) / 2 if al == "center" else x
                s.els.append(Shape(rx, y + 0.13, 0.9, 0.055, "rect", look.accent))
                y += 0.18
        if lead and (lead.text or not self.split):
            y += 0.16 if not sl.titleBlock else 0.3
            f = self.fit([lead], w, 1.0, 20, 14)
            s.els.append(
                Text(x, y, w, f.height, [lead], f.size, look.soft, "lead", al, lh=self.ruler.lh)
            )
            y += f.height
        return y + 0.42

    # -- reading blocks ------------------------------------------------------------------------------------------
    def paras(self, blocks: list[Any]) -> list[Para]:
        """Text-like blocks as paragraphs, flattened so they can be measured and split."""
        out: list[Para] = []
        for b in blocks:
            if isinstance(b, BulletsBlock):
                kind = "number" if b.ordered else "bullet"
                out += [Para(t, kind, f"{b.id}.{i}", i + 1) for i, t in enumerate(b.items)]
            elif isinstance(b, ParagraphBlock):
                out.append(Para(b.text, ref=b.id))
            elif isinstance(b, HeadingBlock):
                out.append(
                    Para(
                        b.text,
                        "head",
                        b.id,
                        scale=1.1,
                        bold=True,
                        heading=True,
                        color=self.look.title,
                    )
                )
            elif isinstance(b, QuoteBlock):
                out.append(
                    Para(
                        b.text + (f" — {b.source}" if b.source else ""), "quote", b.id, italic=True
                    )
                )
            elif isinstance(b, CalloutBlock):
                out.append(Para(f"**{b.variant.capitalize()}:** {b.text}", ref=b.id))
            elif isinstance(b, EquationBlock):
                out.append(Para(b.latex, "equation", b.id))
            elif isinstance(b, DiagramBlock):
                out.append(Para(b.mermaid, "code", b.id, scale=0.8))
        return out

    def lead_rest(self, sc: SlideContent) -> tuple[Para | None, list[Para]]:
        """The first free paragraph and everything after it."""
        rest = self.paras(sc.text)
        lead = next((p for p in rest if p.kind == "para"), None)
        return lead, [p for p in rest if p is not lead]

    def picture(
        self, img: ImageBlock | None, x: float, y: float, w: float, h: float, shape: str = "rect"
    ) -> Picture:
        look = self.look
        r = self.sl.radius if shape == "rounded" else 0
        return Picture(
            x,
            y,
            w,
            h,
            img,
            shape,
            r,
            mix(look.surface, look.card_ink, 0.08),
            mix(look.card_ink, look.surface, 0.35),
        )

    def stack(
        self, s: Slide, parts: list[tuple[Text, float]], top: float, bottom: float, at: float = 0.5
    ) -> None:
        """Place text boxes under each other (each with the space above it), as one centred group."""
        total = sum(t.h + g for t, g in parts) - (parts[0][1] if parts else 0)
        y = top + max(0.0, (bottom - top - total) * at)
        for i, (t, g) in enumerate(parts):
            y += g if i else 0
            t.y = y
            y += t.h
            s.els.append(t)

    def text(self, paras: list[Para], x: float, w: float, h: float, big: float, color: str, role: str = "lead", *, small: float = 12, align: str = "", lh: float | None = None) -> Text:  # fmt: skip
        """A text box as tall as its content (at most `h`), to be placed by `stack`."""
        line, side = lh or self.ruler.lh, align or self.al
        if (
            side == "center" or role != "body"
        ):  # display text: a bullet in front of one line looks like a mistake
            paras = [
                replace(p, kind="para", text=f"{p.n}. {p.text}" if p.kind == "number" else p.text)
                if p.kind in ("bullet", "number")
                else p
                for p in paras
            ]
        f = self.fit(paras, w, h, big, small, lh=line, gap=(0.35, 0.35))
        if len(paras) == 1:
            f.size = self.tidy(paras[0], f.size, w)
            f.height = self.height(paras, f.size, w, 0, line)
        return Text(x, 0, w, f.height, paras, f.size, color, role, side, gap=f.gap, lh=line)

    def title_text(
        self,
        text: str,
        x: float,
        w: float,
        size: float,
        color: str,
        lines: int = 3,
        align: str = "",
    ) -> Text:
        s = Slide("", "", "", 0, "")
        self.title(s, text, x, 0, w, size, color, lines=lines, align=align)
        t = s.els[0]
        assert isinstance(t, Text)
        return t

    # -- ordinary slides: text, tables, charts and pictures --------------------------------------------------------
    def plain(self, sec: Section, sc: SlideContent, n: int) -> list[Slide]:
        paras = self.paras(sec.blocks)
        visuals = [
            (b, 0) for b in sec.blocks if isinstance(b, ChartBlock | TableBlock | ImageBlock)
        ]
        s = self.new(sec, sc, n)
        y = self.header(s, sc.title, sc.kicker)
        big, small = min(34.0, self.sl.bodySize * 1.2), MIN_PT if self.split else FLOOR_PT
        room = BOTTOM - y
        if not visuals:
            f = self.fit(paras, CW, room, big, small)
            if not f.ok and self.split and len(paras) > 1:
                return self.split_text(sec, sc, n, paras, [])
            if not f.ok:
                f = self.fit(paras, CW, room, big, FLOOR_PT)
            s.crowded = f.size < MIN_PT
            if f.size < 18 and f.size < self.sl.bodySize * 0.75:
                self.ctx.warn(f"Slide {self.index} had a lot of text and was shrunk to fit.")
            s.els.append(self.body(paras, MARGIN, y, CW, room, f))
            return [s]
        x, w = MARGIN, CW
        if paras:
            tables = all(isinstance(b, TableBlock) for b, _ in visuals)
            short = self.fit(paras, CW, 0.75, 20, 18)
            if (
                short.ok and len(paras) == 1
            ) or tables:  # above it, so the table or chart keeps the full width
                f = short if short.ok else self.fit(paras, CW, room * 0.42, 22, small)
                box = self.body(paras, MARGIN, y, CW, f.height, f)
                used = f.height + 0.32
                y, room = y + used, room - used
            else:  # text beside the picture or chart
                tw = CW * 0.38
                f = self.fit(paras, tw, room, min(big, 26), small)
                box = self.body(paras, MARGIN, y, tw, room, f)
                x, w = MARGIN + tw + 0.5, CW - tw - 0.5
            if not f.ok and self.split:
                return self.split_text(sec, sc, n, paras, visuals)
            s.crowded = not f.ok or f.size < 12
            s.els.append(box)
        pages, left = [s], visuals
        while left:
            now, left = (left[:4], left[4:]) if self.split else (left, [])
            more = self.visuals(pages[-1], sc, now, x, y, w, room)
            if more or left:
                left = more + left
                part = replace(sc, title=self.continued(sec))
                pages.append(self.new(sec, part, n + len(pages)))
                x, w = MARGIN, CW
                y = self.header(pages[-1], part.title, sc.kicker)
                room = BOTTOM - y
        if len(pages) > 1:
            self.ctx.warn(f"Slide {self.index} had more than fits and continues on the next slide.")
        return pages

    def split_text(
        self,
        sec: Section,
        sc: SlideContent,
        n: int,
        paras: list[Para],
        visuals: list[tuple[Any, int]],
        *,
        cont: bool = False,
    ) -> list[Slide]:
        """Too much text even at the smallest size: continue on more slides, then any chart, table or picture."""
        self.ctx.warn(f"Slide {self.index} had too much text and was split into two slides.")
        big = min(34.0, self.sl.bodySize)
        out: list[Slide] = []
        while paras:
            title = self.continued(sec) if out or cont else sc.title
            s = self.page(sec.id, title, sc.layout, n + len(out))
            y = self.header(s, title, sc.kicker)
            room, take = BOTTOM - y, len(paras)
            while take > 1 and not self.fit(paras[:take], CW, room, big).ok:
                take -= 1
            if (
                1 < take < len(paras) < 2 * take
            ):  # share the text evenly instead of leaving one line over
                take = math.ceil(len(paras) / 2)
            f = self.fit(paras[:take], CW, room, big, MIN_PT if take > 1 else FLOOR_PT)
            s.els.append(self.body(paras[:take], MARGIN, y, CW, room, f))
            out.append(s)
            paras = paras[take:]
        if visuals:
            only = sec.model_copy(update={"blocks": [b for b, _ in visuals]})
            out += self.plain(only, replace(sc, title=self.continued(sec)), n + len(out))
        return out

    def visuals(
        self,
        s: Slide,
        sc: SlideContent,
        blocks: list[tuple[Any, int]],
        x: float,
        y: float,
        w: float,
        h: float,
    ) -> list[tuple[Any, int]]:
        """Charts, tables and pictures side by side. Returns what must continue on another slide (long tables)."""
        k = len(blocks)
        cols = k if k <= 2 else math.ceil(math.sqrt(k))
        rows, gap = math.ceil(k / cols), 0.4
        cw, ch = (w - gap * (cols - 1)) / cols, (h - gap * (rows - 1)) / rows
        more = []
        for i, (b, first) in enumerate(blocks):
            bx, by, bh = x + (i % cols) * (cw + gap), y + (i // cols) * (ch + gap), ch
            cap = b.caption or ""
            title = b.chart.title if isinstance(b, ChartBlock) else ""
            if cap and cap not in (sc.title, title):
                bh -= 0.42
                note = Text(
                    bx,
                    by + bh + 0.14,
                    cw,
                    0.28,
                    [Para(cap, ref=f"{b.id}.caption")],
                    13,
                    self.look.soft,
                    "caption",
                )
                note.size = self.fit(note.paras, cw, 0.28, 13, 9).size
            else:
                note = None
            if isinstance(b, TableBlock):
                t, rest = self.table(b, first, bx, by, cw, bh)
                s.crowded = s.crowded or t.size < 12
                s.els.append(t)
                if note:
                    note.y = by + sum(t.rows) + 0.14
                if rest:
                    more.append(rest)
            elif isinstance(b, ChartBlock):
                s.els.append(Chart(bx, by, cw, bh, b))
            else:
                s.els.append(
                    self.picture(b, bx, by, cw, bh, "rounded" if self.sl.radius > 0 else "rect")
                )
            if note:
                s.els.append(note)
        return more

    def table(
        self, b: TableBlock, first: int, x: float, y: float, w: float, h: float
    ) -> tuple[Table, tuple[Any, int] | None]:
        """Column widths follow the content, and rows are as tall as the space allows, up to a comfortable size."""
        k = max(len(b.header), max((len(r) for r in b.rows), default=0), 1)
        body = [[*r, *[""] * (k - len(r))][:k] for r in b.rows]
        head = [*b.header, *[""] * (k - len(b.header))]
        r, pad = self.ruler, 0.16

        def lay(size: float) -> tuple[list[float], list[float]]:
            em = size / 72
            want, least = [], []
            for j in range(k):
                cells = [(head[j], True), *((row[j], False) for row in body)]
                want.append(max(r.plain_width(t, bold=hd) for t, hd in cells) * em * 1.03 + 2 * pad)
                least.append(
                    max(r.longest_word(t, bold=hd) for t, hd in cells) * em * 1.03 + 2 * pad
                )
            if sum(want) <= w:
                extra = (w - sum(want)) / k
                widths = [v + extra for v in want]
            else:
                spare, over = max(0.0, w - sum(least)), sum(want) - sum(least)
                widths = [
                    lo + (hi - lo) * spare / max(over, 1e-6)
                    for lo, hi in zip(least, want, strict=True)
                ]
                widths = [v * w / sum(widths) for v in widths]
            heights = []
            for row, hd in [(head, True), *((q, False) for q in body)]:
                n = max(r.lines(t, size, widths[j] - 2 * pad, bold=hd) for j, t in enumerate(row))
                heights.append(n * em * r.lh + 0.18)
            return widths, heights

        size, small = 22.0, 13.0 if self.split else FLOOR_PT
        widths, heights = lay(size)
        while sum(heights) > h and size > small:
            size -= 1
            widths, heights = lay(size)
        rest = None
        if sum(heights) > h and self.split and len(body) > 1:
            keep, used = 0, heights[0]
            while keep < len(body) and used + heights[keep + 1] <= h:
                used += heights[keep + 1]
                keep += 1
            keep = max(1, keep)
            if keep < len(body):
                rest = (b.model_copy(update={"rows": b.rows[keep:], "caption": ""}), first + keep)
                body, heights = body[:keep], heights[: keep + 1]
        roomy = min(
            0.3, max(0.0, h - sum(heights)) / len(heights)
        )  # spread the rows into free space
        heights = [v + roomy for v in heights]
        shown = b.model_copy(update={"header": head, "rows": body})
        num = [_numeric([row[j] for row in body]) for j in range(k)]
        return Table(x, y, w, sum(heights), shown, size, widths, heights, first, num), rest

    # -- covers and dividers ---------------------------------------------------------------------------------------
    def centered(self, sec: Section, sc: SlideContent, n: int) -> list[Slide]:
        """Cover and section slides of the plain themes: the title in the middle, its subtitle under it."""
        s = self.new(sec, sc, n)
        x, w = 1.0, W - 2.0
        parts = [
            (
                self.title_text(
                    sc.title, x, w, self.sl.titleSize * 1.45, self.look.title, align="center"
                ),
                0.0,
            )
        ]
        if text := self.paras(sc.text):
            parts.append((self.text(text, x, w, 2.2, 24, self.look.soft, align="center"), 0.3))
        self.stack(s, parts, 0.6, BOTTOM, 0.48)
        return [s]

    def cover(self, sec: Section, sc: SlideContent, n: int) -> list[Slide]:
        sl, look = self.sl, self.look
        s = self.new(sec, sc, n)
        x, w, al = 1.0, W - 2.0, self.al
        if sc.images:
            x, w, al = MARGIN, W * 0.5 - MARGIN - 0.45, "start"
            if sl.imageShape == "rect":
                s.els.append(self.picture(sc.images[0], W * 0.5, 0, W * 0.5, H))
            else:
                s.els.append(
                    self.picture(sc.images[0], W * 0.55, 0.85, W * 0.37, H - 1.7, sl.imageShape)
                )
        parts = [(self.title_text(sc.title, x, w, sl.titleSize * 1.45, look.title, align=al), 0.0)]
        if text := self.paras(sc.text):
            parts.append((self.text(text, x, w, 1.6, 22, look.soft, align=al), 0.28))
        if authors := ", ".join(self.ctx.doc.authors or []):
            by = Para(authors, bold=True, ref="authors")
            parts.append((self.text([by], x, w, 0.6, 16, look.soft, "caption", align=al), 0.34))
        self.stack(s, parts, 1.0, BOTTOM, 0.48)
        if sl.titleRule or sl.kicker:
            rx = x + (w - 1.1) / 2 if al == "center" else x
            s.els.append(Shape(rx, parts[0][0].y - 0.36, 1.1, 0.07, "rect", look.accent))
        return [s]

    def on_picture(self, s: Slide, sc: SlideContent, flat: bool) -> bool:
        """The first picture edge to edge, darkened for the text on it."""
        if not sc.images and flat:
            return False
        s.els.append(self.picture(sc.images[0] if sc.images else None, 0, 0, W, H))
        kind, least = ("shade", 0.5) if flat else ("scrim", 0.6)
        s.els.append(Shape(0, 0, W, H, kind, "#000000", max(least, self.sl.scrim)))
        return True

    def divider(self, sec: Section, sc: SlideContent, n: int) -> list[Slide]:
        s = self.new(sec, sc, n, bare=bool(sc.images))
        pic, look, x, w = self.on_picture(s, sc, True), self.look, MARGIN, CW
        ink = LIGHT if pic else look.title
        num = Para(sc.kicker, bold=True, heading=True)
        parts = [
            (self.text([num], x, w, 1.6, 96, LIGHT if pic else look.acc, "number", lh=1.0), 0.0),
            (self.title_text(sc.title, x, w, self.sl.titleSize * 1.25, ink), 0.12),
        ]
        if text := self.paras(sc.text):
            parts.append((self.text(text, x, w, 1.5, 22, LIGHT if pic else look.soft), 0.24))
        self.stack(s, parts, 0.8, BOTTOM, 0.45)
        return [s]

    def image_full(self, sec: Section, sc: SlideContent, n: int) -> list[Slide]:
        s = self.new(sec, sc, n, bare=True)
        self.on_picture(s, sc, False)
        x, w = MARGIN, W * 0.7
        parts = [
            (self.title_text(sc.title, x, w, self.sl.titleSize * 1.2, LIGHT, align="start"), 0.0)
        ]
        if text := self.paras(sc.text):
            parts.append((self.text(text, x, w, 1.8, 22, LIGHT, align="start"), 0.16))
        if self.sl.kicker:
            kick = self.text(
                [Para(sc.kicker, bold=True)], x, w, 0.3, 14, LIGHT, "kicker", align="start"
            )
            parts.insert(0, (kick, 0.0))
            parts[1] = (parts[1][0], 0.06)
        self.stack(s, parts, 0.8, BOTTOM + 0.1, 1.0)
        if sc.images and (cap := sc.images[0].caption):
            ref = f"{sc.images[0].id}.caption"
            s.els.append(
                Text(
                    W - 5.3, H - 0.52, 4.0, 0.26, [Para(cap, ref=ref)], 11, LIGHT, "caption", "end"
                )
            )
        return [s]

    def closing(self, sec: Section, sc: SlideContent, n: int) -> list[Slide]:
        s = self.new(sec, sc, n, bare=bool(sc.images))
        pic, look, x, w = self.on_picture(s, sc, True), self.look, 1.0, W - 2.0
        ink, soft = (LIGHT, LIGHT) if pic else (look.title, look.soft)
        lead, rest = self.lead_rest(sc)
        rest += [Para(f"{it.head} {it.body}".strip(), ref=it.ref) for it in sc.items]
        parts = [(self.title_text(sc.title, x, w, self.sl.titleSize * 1.35, ink), 0.0)]
        if lead:
            parts.append((self.text([lead], x, w, 1.2, 24, LIGHT if pic else look.text), 0.26))
        if rest:
            parts.append((self.text(rest, x, w, 1.9, 18, soft), 0.22))
        self.stack(s, parts, 1.0, BOTTOM, 0.48)
        rx = x + (w - 1.1) / 2 if self.al == "center" else x
        s.els.append(
            Shape(rx, parts[0][0].y - 0.36, 1.1, 0.07, "rect", LIGHT if pic else look.accent)
        )
        return [s]

    # -- one big thing -----------------------------------------------------------------------------------------------
    def statement(self, sec: Section, sc: SlideContent, n: int) -> list[Slide]:
        look, s, x, w = self.look, self.new(sec, sc, n), 1.0, W - 2.0
        lead, rest = self.lead_rest(sc)
        big = Para(sc.quote.text, ref=sc.quote.id) if sc.quote else lead
        if sc.quote and lead:
            rest = [lead, *rest]
        if big is None or not (
            big.text or not self.split
        ):  # nothing to state: the title is the statement
            parts = [(self.title_text(sc.title, x, w, self.sl.titleSize * 1.4, look.title, 4), 0.0)]
            if rest:
                parts.append((self.text(rest, x, w, 2.0, 22, look.soft, "body"), 0.3))
            self.stack(s, parts, 1.0, BOTTOM, 0.48)
            return [s]
        top = TOP + (0.2 if self.sl.accentBar == "top" else 0.06)
        p = Para(sc.title, "head", "title", bold=True, heading=True)
        s.els.append(
            Text(
                x,
                top,
                w,
                0.4,
                [p],
                self.fit([p], w, 0.4, 18, 11).size,
                look.acc,
                "title",
                self.al,
                lh=self.ruler.lh_head,
            )
        )
        say = replace(big, kind="para", heading=True)
        line = self.ruler.lh_head + 0.1
        parts = [
            (
                self.text(
                    [say],
                    x,
                    w,
                    3.6 if rest else 4.2,
                    48,
                    look.title,
                    "statement",
                    small=18,
                    lh=line,
                ),
                0.0,
            )
        ]
        if sc.quote:
            mark = Text(
                x,
                0,
                w,
                0.62,
                [Para("“", heading=True, bold=True)],
                96,
                look.acc,
                "mark",
                self.al,
                lh=1.0,
            )
            parts.insert(0, (mark, 0.0))
            parts[1] = (parts[1][0], 0.12)
            if sc.quote.source:
                src = Para(f"— {sc.quote.source}", ref=f"{sc.quote.id}.source")
                parts.append((self.text([src], x, w, 0.6, 20, look.soft, "source"), 0.28))
        if rest:
            parts.append((self.text(rest, x, w, 1.3, 18, look.soft, "body"), 0.3))
        self.stack(s, parts, top + 0.6, BOTTOM, 0.45)
        return [s]

    def big_number(self, sec: Section, sc: SlideContent, n: int) -> list[Slide]:
        look, s = self.look, self.new(sec, sc, n)
        img = sc.images[0] if sc.images else None
        w = W * 0.5 - MARGIN - 0.3 if img is not None and not self.sl.titleBlock else CW
        y = self.header(s, sc.title, sc.kicker, w=w, align="start" if img is not None else "")
        if img is not None:
            w, py = W * 0.5 - MARGIN - 0.3, y if self.sl.titleBlock else 0.85
            shape = self.sl.imageShape if self.sl.imageShape != "rect" else "rounded"
            s.els.append(self.picture(img, W * 0.52, py, W * 0.48 - MARGIN, H - 0.85 - py, shape))
        num = Para(sc.number or "—", ref=sc.number_ref or "number", bold=True, heading=True)
        wide = self.ruler.width(num.text, heading=True, bold=True)
        size = min(150.0 if img is None else 110.0, w * 72 * 0.95 / max(wide, 0.1))
        parts = [
            (self.text([num], x := MARGIN, w, 2.6, size, look.acc, "number", small=28, lh=1.0), 0.0)
        ]
        if sc.caption or (sc.caption_ref and not self.split):
            parts.append(
                (
                    self.text(
                        [Para(sc.caption, ref=sc.caption_ref)],
                        x,
                        w,
                        1.4,
                        30,
                        look.text,
                        "body",
                        small=16,
                    ),
                    0.1,
                )
            )
        if rest := self.paras(sc.text):
            parts.append((self.text(rest, x, w, 1.3, 20, look.soft, "body"), 0.22))
        self.stack(s, parts, y, BOTTOM, 0.38)
        return [s]

    # -- items as shapes -----------------------------------------------------------------------------------------------
    def frame(self, sec: Section, sc: SlideContent, n: int) -> tuple[Slide, float, float]:
        """Header, with any extra text above the content and below it. Returns the free top and bottom."""
        s = self.new(sec, sc, n)
        lead, rest = self.lead_rest(sc)
        y, bottom = self.header(s, sc.title, sc.kicker, lead), BOTTOM
        if rest:
            f = self.fit(rest, CW, 1.0, 16, 11, gap=(0.2, 0.2))
            bottom -= f.height + 0.25
            s.els.append(self.body(rest, MARGIN, bottom + 0.25, CW, f.height, f, self.look.soft))
        return s, y, bottom

    def grid(
        self,
        s: Slide,
        cells: list[list[Para]],
        cols: int,
        y: float,
        bottom: float,
        big: float,
        least: float = 0.0,
    ) -> None:
        """Cards of one text size: as large as the fullest card allows, all as tall as they need to be."""
        sl, look, gap = self.sl, self.look, 0.3
        rows = math.ceil(len(cells) / cols)
        cw, room = (CW - gap * (cols - 1)) / cols, (bottom - y - gap * (rows - 1)) / rows
        line = sl.cardStyle == "line"
        px, pt, pb = (0.03, 0.26, 0.05) if line else (0.3, 0.3, 0.3)
        small = MIN_PT * 0.75 if self.split else FLOOR_PT
        size = min(
            self.fit(c, cw - 2 * px, room - pt - pb, big, small, gap=(0.3, 0.3)).size for c in cells
        )
        tall = max(self.height(c, size, cw - 2 * px, 0.3, self.ruler.lh) for c in cells) + pt + pb
        s.crowded = s.crowded or size < 12
        ch = min(room, max(tall, least, room * (0.68 if rows == 1 and not line else 0.0)))
        for i, c in enumerate(cells):
            x, top = MARGIN + (i % cols) * (cw + gap), y + (i // cols) * (ch + gap)
            if sl.cardStyle == "fill":
                s.els.append(Shape(x, top, cw, ch, "rect", look.surface, radius=sl.radius))
            elif sl.cardStyle == "outline":
                s.els.append(
                    Shape(
                        x,
                        top,
                        cw,
                        ch,
                        "rect",
                        line=mix(look.bg, look.text, 0.3),
                        line_w=1,
                        radius=sl.radius,
                    )
                )
            else:
                s.els.append(Shape(x, top, cw, 0.05, "rect", look.accent))
            ink = look.card_ink if sl.cardStyle == "fill" else look.text
            s.els.append(
                Text(
                    x + px,
                    top + pt,
                    cw - 2 * px,
                    ch - pt - pb,
                    c,
                    size,
                    ink,
                    "item",
                    gap=0.3,
                    lh=self.ruler.lh,
                )
            )

    def card_colors(self) -> tuple[str, str]:
        """(accent, heading) colours that read inside a card."""
        filled = self.sl.cardStyle == "fill"
        return (
            (self.look.card_acc, self.look.card_ink) if filled else (self.look.acc, self.look.title)
        )

    def item_paras(self, it: Item, space: float | None = None) -> list[Para]:
        out = []
        if it.head:
            out.append(
                Para(
                    it.head,
                    "head",
                    f"{it.ref}.head",
                    scale=1.18,
                    bold=True,
                    heading=True,
                    color=self.card_colors()[1],
                    space=space,
                )
            )
        if it.body or not it.head:
            out.append(
                Para(
                    it.body,
                    ref=f"{it.ref}.body" if it.head else it.ref,
                    space=None if it.head else space,
                )
            )
        return out

    def kpis(self, sec: Section, sc: SlideContent, n: int) -> list[Slide]:
        s, y, bottom = self.frame(sec, sc, n)
        items = sc.items or [Item("—", "", NEW)]
        k = len(items)
        cols = k if k <= 4 else math.ceil(k / 2)
        cw = (CW - 0.3 * (cols - 1)) / cols - (0.06 if self.sl.cardStyle == "line" else 0.6)
        wide = max(self.ruler.width(it.head or "—", heading=True, bold=True) for it in items)
        scale = min(3.0, cw * 72 * 0.96 / 26 / max(wide, 0.1))
        cells = [
            [
                Para(
                    it.head or "—",
                    "head",
                    f"{it.ref}.head",
                    scale=scale,
                    bold=True,
                    heading=True,
                    color=self.card_colors()[0],
                ),
                Para(it.body, ref=f"{it.ref}.body"),
            ]
            for it in items
        ]
        self.grid(s, cells, cols, y, bottom, 26, 2.4)
        return [s]

    def steps(self, sec: Section, sc: SlideContent, n: int) -> list[Slide]:
        s, y, bottom = self.frame(sec, sc, n)
        items = sc.items or [Item("", "", NEW)]
        cells = [
            [
                Para(
                    f"{sc.start + i + 1:02d}",
                    "head",
                    scale=1.9,
                    bold=True,
                    heading=True,
                    color=self.card_colors()[0],
                ),
                *self.item_paras(it, 0.55),
            ]
            for i, it in enumerate(items)
        ]
        k = len(items)
        self.grid(s, cells, k if k <= 5 else math.ceil(k / 2), y, bottom, 28)
        return [s]

    def cards(self, sec: Section, sc: SlideContent, n: int) -> list[Slide]:
        s, y, bottom = self.frame(sec, sc, n)
        items = sc.items or [Item("", "", NEW)]
        k = len(items)
        cols = k if k <= 3 else 2 if k == 4 else 3 if k <= 9 else 4
        self.grid(s, [self.item_paras(it) for it in items], cols, y, bottom, 28)
        return [s]

    def timeline(self, sec: Section, sc: SlideContent, n: int) -> list[Slide]:
        s, y, bottom = self.frame(sec, sc, n)
        look, items = self.look, sc.items or [Item("", "", NEW)]
        cw = CW / len(items)
        inner = cw - 0.3
        heads = [
            Para(
                it.head,
                "head",
                f"{it.ref}.head",
                scale=1.25,
                bold=True,
                heading=True,
                color=look.acc,
            )
            for it in items
        ]
        texts = [Para(it.body, ref=f"{it.ref}.body" if it.head else it.ref) for it in items]
        room, size = bottom - y, 26.0
        while True:
            up = max(self.height([p], size, inner, 0, self.ruler.lh) for p in heads)
            down = max(self.height([p], size, inner, 0, self.ruler.lh) for p in texts)
            whole = not self.breaks([*heads, *texts], size, inner)
            if (up + down + 0.7 <= room and whole) or size <= (12 if self.split else FLOOR_PT):
                break
            size -= 1
        s.crowded = s.crowded or size < 12
        top = y + max(0.0, (room - up - down - 0.7) * 0.36)
        axis = top + up + 0.32
        s.els.append(Shape(MARGIN, axis, CW, 0, "line", line=look.accent, line_w=2.25))
        for i, (hd, tx) in enumerate(zip(heads, texts, strict=True)):
            x = MARGIN + i * cw
            if hd.text:
                s.els.append(
                    Text(
                        x + 0.15,
                        top,
                        inner,
                        up,
                        [hd],
                        size,
                        look.acc,
                        "item",
                        "center",
                        "bottom",
                        lh=self.ruler.lh,
                    )
                )
            s.els.append(
                Shape(
                    x + cw / 2 - 0.13,
                    axis - 0.13,
                    0.26,
                    0.26,
                    "oval",
                    look.accent,
                    line=look.bg,
                    line_w=2,
                )
            )
            s.els.append(
                Text(
                    x + 0.15,
                    axis + 0.38,
                    inner,
                    down,
                    [tx],
                    size,
                    look.text,
                    "item",
                    "center",
                    lh=self.ruler.lh,
                )
            )
        return [s]

    def agenda(self, sec: Section, sc: SlideContent, n: int) -> list[Slide]:
        s, y, bottom = self.frame(sec, sc, n)
        look, items = self.look, sc.items or [Item("", "", NEW)]
        k = len(items)
        per = k if k <= 5 else math.ceil(k / 2)
        cols, gap = math.ceil(k / per), 0.5
        cw, room = (CW - gap * (cols - 1)) / cols, bottom - y
        lead = 1.0 if sc.ordered else 0.5
        texts = [
            Para(
                f"**{it.head}** — {it.body}" if it.head and it.body else (it.head or it.body),
                ref=it.ref,
            )
            for it in items
        ]
        size = 30.0
        while True:
            need = [self.height([p], size, cw - lead, 0, self.ruler.lh) for p in texts]
            tall = max(sum(need[c * per : (c + 1) * per]) for c in range(cols)) + per * 0.24
            if tall <= room or size <= (12 if self.split else FLOOR_PT):
                break
            size -= 1
        s.crowded = s.crowded or size < 12
        air = 0.24 + min(0.34, max(0.0, room - tall) / per)
        top = y - 0.1
        for i, (p, h) in enumerate(zip(texts, need, strict=True)):
            if i % per == 0:
                top = y - 0.1
            x = MARGIN + (i // per) * (cw + gap)
            mark = Para(f"{sc.start + i + 1:02d}" if sc.ordered else "•", bold=True, heading=True)
            s.els.append(
                Text(x, top + air / 2, lead, h, [mark], size, look.acc, "number", lh=self.ruler.lh)
            )
            s.els.append(
                Text(
                    x + lead,
                    top + air / 2,
                    cw - lead,
                    h,
                    [p],
                    size,
                    look.text,
                    "item",
                    lh=self.ruler.lh,
                )
            )
            top += h + air
            if self.sl.cardStyle == "line":
                s.els.append(Shape(x, top, cw, 0, "line", line=look.faint))
        return [s]

    # -- pictures and columns ----------------------------------------------------------------------------------------
    def image_text(self, sec: Section, sc: SlideContent, n: int) -> list[Slide]:
        sl, s = self.sl, self.new(sec, sc, n)
        img = sc.images[0] if sc.images else None
        tw = W * 0.52 - MARGIN - 0.45
        y = self.header(s, sc.title, sc.kicker, w=CW if sl.titleBlock else tw, align="start")
        band = y - 0.42 if sl.titleBlock else 0.0
        if sl.imageShape == "rect":
            pic = self.picture(img, W * 0.52, band, W * 0.48, H - band)
        else:
            pic = self.picture(
                img,
                W * 0.55,
                band + 0.6 if band else 0.85,
                W * 0.37,
                H - 0.85 - (band + 0.6 if band else 0.85),
                sl.imageShape,
            )
        s.els.append(pic)
        if img is not None and img.caption:
            strip = 0.5
            room_w = pic.w - (1.5 if sl.imageShape == "rect" else 0.5)  # clear of the page number
            s.els.append(Shape(pic.x, pic.y + pic.h - strip, pic.w, strip, "rect", "#000000", 0.5))
            p = Para(img.caption, ref=f"{img.id}.caption")
            size = self.fit([p], room_w, 0.26, 13, 8).size
            s.els.append(
                Text(
                    pic.x + 0.25,
                    pic.y + pic.h - strip,
                    room_w,
                    strip,
                    [p],
                    size,
                    LIGHT,
                    "caption",
                    anchor="middle",
                )
            )
        paras = self.paras([b for b in sec.blocks if not isinstance(b, ImageBlock)])
        big, room, take = min(30.0, sl.bodySize * 1.1), BOTTOM - y, len(paras)
        while self.split and take > 1 and not self.fit(paras[:take], tw, room, big, 14).ok:
            take -= 1  # the rest continues on a slide of its own
        if paras:
            f = self.fit(paras[:take], tw, room, big, FLOOR_PT)
            s.crowded = f.size < 14
            s.els.append(self.body(paras[:take], MARGIN, y, tw, room, f))
        if take < len(paras):
            return [s, *self.split_text(sec, sc, n + 1, paras[take:], [], cont=True)]
        return [s]

    def gallery(self, sec: Section, sc: SlideContent, n: int) -> list[Slide]:
        s, y, bottom = self.frame(sec, sc, n)
        imgs: list[ImageBlock | None] = list(sc.images) or [None, None, None]
        k, gap = len(imgs), 0.3
        cols = k if k <= 4 else math.ceil(k / 2)
        rows = math.ceil(k / cols)
        cw, ch = (CW - gap * (cols - 1)) / cols, (bottom - y - gap * (rows - 1)) / rows
        capped = any(i is not None and (i.caption or i.alt) for i in imgs)
        ih = ch - (0.42 if capped else 0)
        for i, img in enumerate(imgs):
            x, top = MARGIN + (i % cols) * (cw + gap), y + (i // cols) * (ch + gap)
            s.els.append(
                self.picture(img, x, top, cw, ih, "rounded" if self.sl.radius > 0 else "rect")
            )
            if img is not None and (img.caption or img.alt):
                p = Para(img.caption or img.alt, ref=f"{img.id}.caption")
                size = self.fit([p], cw, 0.3, 14, 9).size
                s.els.append(
                    Text(x, top + ih + 0.12, cw, 0.3, [p], size, self.look.soft, "caption")
                )
        return [s]

    def two_column(self, sec: Section, sc: SlideContent, n: int) -> list[Slide]:
        s = self.new(sec, sc, n)
        y = self.header(s, sc.title, sc.kicker)
        cols = self.columns([b for b in sec.blocks if not isinstance(b, ImageBlock)])
        boxed, gap = self.sl.cardStyle in ("fill", "outline"), 0.45
        cw, pad = (CW - gap) / 2, 0.35 if boxed else 0.0
        room = BOTTOM - y
        ink = self.look.card_ink if self.sl.cardStyle == "fill" else self.look.text
        head = self.card_colors()[1]
        for c in cols:
            for p in c:
                p.color = head if p.kind == "head" else p.color
        full = [
            self.fit(c, cw - 2 * pad, room - 2 * pad, min(30.0, self.sl.bodySize * 1.1), FLOOR_PT)
            for c in cols
            if c
        ]
        size = min((f.size for f in full), default=self.sl.bodySize)
        if (
            size < 13 and self.split
        ):  # too much for two columns: give the text the whole width, and more slides
            return self.plain(sec, sc, n)
        s.crowded = size < 14
        for i, c in enumerate(cols):
            x = MARGIN + i * (cw + gap)
            if boxed:
                fill = self.sl.cardStyle == "fill"
                s.els.append(
                    Shape(
                        x,
                        y,
                        cw,
                        room,
                        "rect",
                        self.look.surface if fill else None,
                        line=None if fill else mix(self.look.bg, self.look.text, 0.3),
                        line_w=1,
                        radius=self.sl.radius,
                    )
                )
            if c:
                f = self.fit(c, cw - 2 * pad, room - 2 * pad, size, size, gap=(0.4, 0.7))
                s.els.append(self.body(c, x + pad, y + pad, cw - 2 * pad, room - 2 * pad, f, ink))
        return [s]

    def columns(self, blocks: list[Any]) -> list[list[Para]]:
        """Where a two-column slide breaks: at its second heading, else at its second list, else halfway."""
        heads = [i for i, x in enumerate(blocks) if isinstance(x, HeadingBlock)]
        lists = [i for i, x in enumerate(blocks) if isinstance(x, BulletsBlock)]
        cut = heads[1] if len(heads) >= 2 else (lists[1] if len(lists) >= 2 else -1)
        if cut > 0:
            return [self.paras(blocks[:cut]), self.paras(blocks[cut:])]
        every = self.paras(blocks)
        half = math.ceil(len(every) / 2)
        return [every[:half], every[half:]]
