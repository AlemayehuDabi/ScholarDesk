"""PDF (Typst) drawing for template slide layouts (D-024), from the same reading of the blocks as PowerPoint and
HTML. The slide page is 33.867 x 19.05 cm with 1.6 / 1.3 cm margins; `start`/`end` alignment and grids follow
the text direction, so right-to-left decks mirror."""

from __future__ import annotations

import json
from typing import TYPE_CHECKING, Any

from scholardesk.docmodel.blocks import ImageBlock
from scholardesk.render.layouts import Item, SlideContent, ink_on, plain_lines, read_slide
from scholardesk.themes import contrast_ratio

if TYPE_CHECKING:
    from scholardesk.docmodel.model import Section
    from scholardesk.render.formats.pdf import TypstWriter

PW, PH, MX, MY = 33.867, 19.05, 1.6, 1.3
CW, CH = PW - 2 * MX, PH - 2 * MY  # content box, cm
LIGHT = "#fbfaf7"


def S(text: str) -> str:
    return json.dumps(text, ensure_ascii=False)


def rgb(h: str, alpha: float | None = None) -> str:
    if alpha is None:
        return f'rgb("{h}")'
    r, g, b = (int(h[i : i + 2], 16) for i in (1, 3, 5))
    return f"rgb({r}, {g}, {b}, {round(alpha * 100)}%)"


def mix(a: str, b: str, t: float) -> str:
    pa = [int(a[i : i + 2], 16) for i in (1, 3, 5)]
    pb = [int(b[i : i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{round(x + (y - x) * t):02x}" for x, y in zip(pa, pb, strict=True))


class TypstSlides:
    def __init__(self, w: TypstWriter) -> None:
        self.w = w
        self.t = w.theme
        self.sl = w.theme.slides
        self.c = w.theme.colors
        self.rtl = w.ctx.rtl
        self.parts = 0

    # -- helpers --------------------------------------------------------------------------------------------
    @property
    def styled(self) -> bool:
        return self.sl.kicker or self.sl.titleRule or self.sl.decor != "none"

    @property
    def surface(self) -> str:
        return self.sl.surface or self.c.tableStripe

    @property
    def soft(self) -> str:
        return mix(self.sl.text, self.sl.bg, 0.28)

    def acc(self, bg: str) -> str:
        return (
            self.sl.accent if contrast_ratio(self.sl.accent, bg) >= 3 else ink_on(bg, self.sl.text)
        )

    def txt(
        self, text: str, size: float, color: str, *, bold: bool = False, head: bool = False
    ) -> str:
        font = f', font: ("{self.t.fonts.heading}", "{self.t.fonts.arabicHeading}")' if head else ""
        weight = ', weight: "bold"' if bold else ""
        return f"#text(size: {size:.1f}pt, fill: {rgb(color)}{weight}{font})[{self.w.inline(text)}]"

    def at(self, x: float, y: float, body: str, *, end: bool = False) -> str:
        """Place `body` at (x, y) cm from the page's top-start (or top-end) corner, ignoring margins."""
        side = "end" if end else "start"
        sign = -1 if (end != self.rtl) else 1  # dx is always measured to the right
        return f"#place(top + {side}, dx: {sign * (x - MX):.2f}cm, dy: {y - MY:.2f}cm, {body})\n"

    def photo(self, img: ImageBlock | None, w: float, h: float, shape: str = "rect") -> str:
        radius = {
            "rect": "0pt",
            "rounded": f"{self.sl.radius}pt",
            "circle": "50%",
            "arch": f"(top: {w / 2:.2f}cm)",
        }[shape]
        name = self.w.image_file(img)
        if name is None:
            label = img.alt if img is not None and img.alt else self.w.ctx.strings["image"]
            return (
                f"box(width: {w:.2f}cm, height: {h:.2f}cm, radius: {radius}, clip: true, fill: {rgb(mix(self.surface, self.sl.text, 0.08))})"
                f"[#align(center + horizon)[#text(size: 14pt, fill: {rgb(mix(self.sl.text, self.surface, 0.35))})[▣ {self.w.inline(label)}]]]"
            )
        return (
            f"box(width: {w:.2f}cm, height: {h:.2f}cm, radius: {radius}, clip: true)"
            f'[#image({S(name)}, width: 100%, height: 100%, fit: "cover", alt: {S(img.alt if img else "")})]'
        )

    def decor(self) -> str:
        d, col, sl = self.sl.decor, self.sl.decorColor or self.c.accent2, self.sl
        if d == "circle":
            return self.at(PW - 7.6, -4.1, f"circle(radius: 5.6cm, fill: {rgb(col, 0.18)})")
        if d == "orbs":
            return self.at(
                PW - 6.1, -3.3, f"circle(radius: 4.57cm, fill: {rgb(col, 0.32)})"
            ) + self.at(-2.5, PH - 4.3, f"circle(radius: 3.3cm, fill: {rgb(sl.accent, 0.22)})")
        if d == "quarter":
            dx = -5.33 if self.rtl else 0
            return self.at(
                0,
                PH - 5.33,
                f"box(width: 5.33cm, height: 5.33cm, clip: true, place(top + left, dx: {dx}cm, circle(radius: 5.33cm, fill: {rgb(col)})))",
                end=True,
            )
        if d == "band":
            return self.at(
                0, 0, f"rect(width: {PW}cm, height: 0.36cm, fill: {rgb(sl.accent)})"
            ) + self.at(
                0, PH - 0.36, f"rect(width: {PW}cm, height: 0.36cm, fill: {rgb(sl.accent)})"
            )
        if d == "frame":
            return self.at(
                0.81,
                0.81,
                f"rect(width: {PW - 1.62}cm, height: {PH - 1.62}cm, stroke: 0.75pt + {rgb(sl.accent)})",
            )
        if d == "grid":
            stroke = f"0.5pt + {rgb(sl.text, 0.08)}"
            v = "".join(
                f"#place(top + left, dx: {i * 2.117:.2f}cm, line(length: {PH}cm, angle: 90deg, stroke: {stroke}))"
                for i in range(1, 16)
            )
            hz = "".join(
                f"#place(top + left, dy: {j * 2.117:.2f}cm, line(length: {PW}cm, stroke: {stroke}))"
                for j in range(1, 9)
            )
            return self.at(0, 0, f"box(width: {PW}cm, height: {PH}cm)[{v}{hz}]")
        if d == "dots":
            dots = "".join(
                f"#place(top + left, dx: {i * 0.61:.2f}cm, dy: {j * 0.61:.2f}cm, circle(radius: 0.09cm, fill: {rgb(col, 0.55)}))"
                for i in range(7)
                for j in range(5)
            )
            return self.at(PW - 5.2, 1.07, f"box(width: 4cm, height: 3cm)[{dots}]")
        if d == "rules":
            return self.at(
                2.03, 0.86, f"line(length: {PW - 4.06}cm, stroke: 0.75pt + {rgb(sl.text, 0.4)})"
            ) + self.at(
                2.03,
                PH - 0.86,
                f"line(length: {PW - 4.06}cm, stroke: 0.75pt + {rgb(sl.text, 0.4)})",
            )
        return ""

    def page_no(self, n: int, color: str | None = None) -> str:
        return f"#place(bottom + end, dx: {(-1 if self.rtl else 1) * 1.2}cm, dy: 0.9cm, text(size: 11pt, fill: {rgb(color or self.c.muted)})[{n}])\n"

    def header(self, sc: SlideContent, lead: str = "") -> tuple[str, float]:
        """Kicker, title, rule and lead. Returns the markup and the content height left (cm)."""
        sl = self.sl
        al = "center" if sl.titleAlign == "center" else "start"
        out, used = f"#set align({al})\n", 3.0
        if sl.kicker:
            out += self.txt(sc.kicker, 14, self.acc(sl.bg), bold=True) + "\n#v(0.15cm)\n"
            used += 0.75
        title = sc.title.upper() if sl.titleCase == "upper" else sc.title
        out += f"#block(height: 2.1cm, clip: true)[#align(horizon)[{self.txt(title, sl.titleSize, sl.title, bold=True, head=True)}]]\n"
        if sl.titleRule:
            out += f"#v(-0.25cm)#rect(width: 2.3cm, height: 0.14cm, fill: {rgb(sl.accent)})\n"
            used += 0.3
        if lead:
            out += f"#v(0.1cm){self.txt(lead, 18, self.soft)}\n"
            used += 1.0
        out += "#set align(start)\n#v(0.5cm)\n"
        return out, CH - used - 0.6

    def lead_rest(self, sc: SlideContent) -> tuple[str, str]:
        lead = sc.lead
        rest = [t for k, t in plain_lines(sc.text) if not (k == "para" and t == lead)]
        return lead, "\\ ".join(self.w.inline(t) for t in rest)

    def rest_line(self, rest: str) -> str:
        return f"#v(0.3cm)#text(size: 15pt, fill: {rgb(self.soft)})[{rest}]\n" if rest else ""

    def card(self, body: str, h: float) -> tuple[str, str]:
        sl = self.sl
        if sl.cardStyle == "fill":
            ink = ink_on(self.surface, sl.text, self.c.text)
            return (
                f"block(width: 100%, height: {h:.2f}cm, fill: {rgb(self.surface)}, radius: {sl.radius}pt, inset: 0.6cm, clip: true)[{body}]",
                ink,
            )
        if sl.cardStyle == "outline":
            return (
                f"block(width: 100%, height: {h:.2f}cm, stroke: 1pt + {rgb(mix(sl.bg, sl.text, 0.3))}, radius: {sl.radius}pt, inset: 0.6cm, clip: true)[{body}]",
                sl.text,
            )
        return (
            f"block(width: 100%, height: {h:.2f}cm, stroke: (top: 3.6pt + {rgb(sl.accent)}), inset: (top: 0.45cm, x: 0.05cm), clip: true)[{body}]",
            sl.text,
        )

    def item(self, it: Item, ink: str, head_ink: str, size: float = 22) -> str:
        out = (
            self.txt(it.head, size, head_ink, bold=True, head=True) + "\\ #v(0.1cm)"
            if it.head
            else ""
        )
        return out + (self.txt(it.body, size * 0.86, ink) if it.body else "")

    def grid(self, cells: list[str], cols: int, h: float | None = None) -> str:
        return f"#grid(columns: ({', '.join(['1fr'] * cols)}), column-gutter: 0.75cm, row-gutter: 0.75cm, {', '.join(cells)})\n"

    # -- dispatch ---------------------------------------------------------------------------------------------
    def render(self, sec: Section, n: int, total: int) -> str | None:
        layout = sec.layout or "title_bullets"
        sc = read_slide(sec, n)
        if layout == "section_header":
            self.parts += 1
            sc.kicker = f"{self.parts:02d}"
        if (sc.chart is not None or sc.table is not None) and layout not in (
            "title",
            "section_header",
        ):
            return None
        fn = {
            "image_full": self.image_full,
            "closing": self.closing,
            "statement": self.statement,
            "big_number": self.big_number,
            "kpis": self.kpis,
            "steps": self.steps,
            "cards": self.cards,
            "timeline": self.timeline,
            "agenda": self.agenda,
            "gallery": self.gallery,
            "image_text": self.image_text,
            "two_column": self.two_column,
        }.get(layout)
        if fn is None and layout == "title" and (sc.images or self.styled):
            fn = self.cover
        if fn is None and layout == "section_header" and (sc.images or self.styled):
            fn = self.section
        if fn is None and layout == "quote" and self.styled:
            fn = self.statement
        if fn is None:
            return None
        # one slide = one page: a fixed-height block that cannot break, so nothing spills onto a new page
        return f"#block(width: 100%, height: 100%, breakable: false)[\n{fn(sec, sc, n)}]\n"

    # -- layouts ------------------------------------------------------------------------------------------------
    def cover(self, sec: Section, sc: SlideContent, n: int) -> str:
        sl = self.sl
        lead, rest = self.lead_rest(sc)
        img = sc.images[0] if sc.images else None
        out, width = self.decor(), CW
        if img is not None:
            if sl.imageShape == "rect":
                out += self.at(0, 0, self.photo(img, PW * 0.5, PH), end=True)
            else:
                out += self.at(
                    PW * 0.08, 2.16, self.photo(img, PW * 0.37, PH - 4.32, sl.imageShape), end=True
                )
            width = PW * 0.5 - MX - 1.1
        al = "center" if sl.titleAlign == "center" and img is None else "start"
        authors = ", ".join(self.w.doc.authors or [])
        body = (
            f"#set align({al})\n#v(1fr)\n"
            + (
                f"#rect(width: 2.8cm, height: 0.18cm, fill: {rgb(sl.accent)})\n#v(0.3cm)\n"
                if (sl.titleRule or sl.kicker)
                else ""
            )
            + self.txt(
                sc.title.upper() if sl.titleCase == "upper" else sc.title,
                sl.titleSize * 1.45,
                sl.title,
                bold=True,
                head=True,
            )
            + (f"\n#v(0.5cm)\n{self.txt(lead, sl.bodySize * 0.8, self.soft)}" if lead else "")
            + (
                f"\\ #text(size: {sl.bodySize * 0.8:.1f}pt, fill: {rgb(self.soft)})[{rest}]"
                if rest
                else ""
            )
            + (f"\n#v(0.5cm)\n{self.txt(authors, 15, self.soft, bold=True)}" if authors else "")
            + "\n#v(1fr)\n"
        )
        return out + f"#block(width: {width:.2f}cm, height: 100%)[{body}]\n" + self.page_no(n)

    def section(self, sec: Section, sc: SlideContent, n: int) -> str:
        sl = self.sl
        lead, rest = self.lead_rest(sc)
        ink, num, out = sl.title, sl.accent, ""
        if sc.images:
            out += self.at(0, 0, self.photo(sc.images[0], PW, PH)) + self.at(
                0,
                0,
                f"rect(width: {PW}cm, height: {PH}cm, fill: {rgb('#000000', max(0.45, sl.scrim))})",
            )
            ink = num = LIGHT
        else:
            out += self.decor()
        return (
            out
            + "#v(1fr)\n"
            + self.txt(sc.kicker, 96, num, bold=True, head=True)
            + "\n#v(0.2cm)\n"
            + self.txt(sc.title, sl.titleSize * 1.25, ink, bold=True, head=True)
            + (
                f"\n#v(0.4cm)\n{self.txt(lead, 20, LIGHT if sc.images else self.soft)}"
                if lead
                else ""
            )
            + (
                f"\\ #text(size: 16pt, fill: {rgb(LIGHT if sc.images else self.soft)})[{rest}]"
                if rest
                else ""
            )
            + "\n#v(1fr)\n"
            + self.page_no(n, LIGHT if sc.images else None)
        )

    def image_full(self, sec: Section, sc: SlideContent, n: int) -> str:
        sl = self.sl
        lead, rest = self.lead_rest(sc)
        img = sc.images[0] if sc.images else None
        out = self.at(0, 0, self.photo(img, PW, PH))
        out += self.at(
            0,
            0,
            f"rect(width: {PW}cm, height: {PH}cm, fill: gradient.linear({rgb('#000000', 0.05)}, {rgb('#000000', sl.scrim)}, angle: 90deg))",
        )
        body = (
            "#v(1fr)\n"
            + (self.txt(sc.kicker, 13, LIGHT, bold=True) + "\n#v(0.15cm)\n" if sl.kicker else "")
            + f"#block(width: 70%)[{self.txt(sc.title, sl.titleSize * 1.2, LIGHT, bold=True, head=True)}"
            + (f"\n#v(0.3cm)\n{self.txt(lead, 18, LIGHT)}" if lead else "")
            + (f"\\ #text(size: 15pt, fill: {rgb(LIGHT)})[{rest}]" if rest else "")
            + "]\n"
        )
        if img is not None and img.caption:
            body += f"#place(bottom + end, dy: 0.5cm, text(size: 11pt, fill: {rgb(LIGHT)})[{self.w.inline(img.caption)}])\n"
        return out + body + self.page_no(n, LIGHT)

    def closing(self, sec: Section, sc: SlideContent, n: int) -> str:
        sl = self.sl
        lead, rest = self.lead_rest(sc)
        ink, soft, out = sl.title, self.soft, ""
        if sc.images:
            out += self.at(0, 0, self.photo(sc.images[0], PW, PH)) + self.at(
                0,
                0,
                f"rect(width: {PW}cm, height: {PH}cm, fill: {rgb('#000000', max(0.5, sl.scrim))})",
            )
            ink = soft = LIGHT
        else:
            out += self.decor()
        al = "center" if sl.titleAlign == "center" else "start"
        lines = [f"{it.head} {it.body}".strip() for it in sc.items]
        extra = "\\ ".join([*(self.w.inline(x) for x in lines), *([rest] if rest else [])])
        return (
            out
            + f"#set align({al})\n#v(1fr)\n#rect(width: 2.8cm, height: 0.18cm, fill: {rgb(LIGHT if sc.images else sl.accent)})\n#v(0.3cm)\n"
            + self.txt(sc.title, sl.titleSize * 1.3, ink, bold=True, head=True)
            + (f"\n#v(0.5cm)\n{self.txt(lead, 22, ink)}" if lead else "")
            + (f"\n#v(0.4cm)\n#text(size: 16pt, fill: {rgb(soft)})[{extra}]" if extra else "")
            + "\n#v(1fr)\n#set align(start)\n"
            + self.page_no(n, LIGHT if sc.images else None)
        )

    def statement(self, sec: Section, sc: SlideContent, n: int) -> str:
        sl = self.sl
        al = "center" if sl.titleAlign == "center" else "start"
        big = sc.quote.text if sc.quote else sc.lead
        lead, rest = self.lead_rest(sc)
        if sc.quote is None and big:
            rest = "\\ ".join(self.w.inline(t) for k, t in plain_lines(sc.text) if t != big)
        out = self.decor() + f"#set align({al})\n"
        if not big:
            out += f"#v(1fr)\n{self.txt(sc.title, sl.titleSize * 1.15, sl.title, bold=True, head=True)}\n#v(1fr)\n"
        else:
            out += self.txt(sc.title, 18, self.acc(sl.bg), bold=True) + "\n#v(1fr)\n"
            if sc.quote:
                out += self.txt("“", 96, sl.accent, head=True) + "\n#v(-1.6cm)\n"
            out += self.txt(big, 36, sl.title, head=True) + "\n"
            if sc.quote and sc.quote.source:
                out += f"#v(0.4cm){self.txt('— ' + sc.quote.source, 16, self.soft)}\n"
            out += "#v(1fr)\n"
        return out + self.rest_line(rest) + "#set align(start)\n" + self.page_no(n)

    def big_number(self, sec: Section, sc: SlideContent, n: int) -> str:
        sl = self.sl
        img = sc.images[0] if sc.images else None
        head, _ = self.header(sc)
        _, rest = self.lead_rest(sc)
        out = self.decor()
        width = CW
        if img is not None:
            out += self.at(
                MX,
                2.16,
                self.photo(
                    img,
                    PW * 0.48 - 2 * MX,
                    PH - 4.32,
                    sl.imageShape if sl.imageShape != "rect" else "rounded",
                ),
                end=True,
            )
            width = PW * 0.5 - MX - 0.8
        body = (
            head
            + "#v(1fr)\n"
            + self.txt(
                sc.number or "—", 132 if img is None else 104, sl.accent, bold=True, head=True
            )
            + (f"\n#v(0.3cm)\n{self.txt(sc.caption, 24, sl.text)}" if sc.caption else "")
            + "\n#v(1fr)\n"
            + self.rest_line(rest)
        )
        return out + f"#block(width: {width:.2f}cm, height: 100%)[{body}]\n" + self.page_no(n)

    def _items(
        self,
        sec: Section,
        sc: SlideContent,
        n: int,
        cells: list[str],
        cols: int,
        rows: int = 1,
        cap: float = 99,
    ) -> str:
        lead, rest = self.lead_rest(sc)
        head, h = self.header(sc, lead)
        if rest:
            h -= 1.0
        cell_h = min(cap, (h - 0.75 * (rows - 1)) / rows)
        cells = [c.replace("{H}", f"{cell_h:.2f}") for c in cells]
        return self.decor() + head + self.grid(cells, cols) + self.rest_line(rest) + self.page_no(n)

    def _card_cells(self, items: list[Item], body: Any) -> list[str]:
        out = []
        for i, it in enumerate(items):
            box, ink = self.card("{BODY}", 0)
            bg = self.surface if self.sl.cardStyle == "fill" else self.sl.bg
            box = box.replace("height: 0.00cm", "height: {H}cm").replace(
                "{BODY}", body(i, it, ink, bg)
            )
            out.append(box)
        return out

    def kpis(self, sec: Section, sc: SlideContent, n: int) -> str:
        items = sc.items or [Item("—", "")]
        cells = self._card_cells(
            items,
            lambda i, it, ink, bg: (
                self.txt(
                    it.head or "—", 52 if len(items) < 4 else 44, self.acc(bg), bold=True, head=True
                )
                + "\\ #v(0.3cm)"
                + self.txt(it.body, 20, ink)
            ),
        )
        return self._items(sec, sc, n, cells, len(items), cap=5.6)

    def steps(self, sec: Section, sc: SlideContent, n: int) -> str:
        items = sc.items or [Item("", "")]
        cells = self._card_cells(
            items,
            lambda i, it, ink, bg: (
                self.txt(f"{i + 1:02d}", 40, self.acc(bg), bold=True, head=True)
                + "\\ #v(0.35cm)"
                + self.item(it, ink, ink, 22 if len(items) < 5 else 19)
            ),
        )
        return self._items(sec, sc, n, cells, len(items))

    def cards(self, sec: Section, sc: SlideContent, n: int) -> str:
        items = sc.items or [Item("", "")]
        k = len(items)
        cols = k if k <= 3 else (2 if k == 4 else 3)
        rows = -(-k // cols)
        filled = self.sl.cardStyle == "fill"
        cells = self._card_cells(
            items,
            lambda i, it, ink, bg: self.item(
                it, ink, ink if filled else self.acc(bg), 23 if rows == 1 else 21
            ),
        )
        return self._items(sec, sc, n, cells, cols, rows)

    def timeline(self, sec: Section, sc: SlideContent, n: int) -> str:
        sl = self.sl
        lead, rest = self.lead_rest(sc)
        head, _ = self.header(sc, lead)
        items = sc.items or [Item("", "")]
        stop = (
            "block(width: 100%)[#set align(center)\n#block(height: 2.2cm)[#align(bottom)[{HEAD}]]\n"
            f"#circle(radius: 0.33cm, fill: {rgb(sl.accent)}, stroke: 2pt + {rgb(sl.bg)})\n#v(0.25cm)\n{{BODY}}]"
        )
        cells = [
            stop.replace(
                "{HEAD}", self.txt(it.head, 22, self.acc(sl.bg), bold=True, head=True)
            ).replace("{BODY}", self.txt(it.body, 19, sl.text))
            for it in items
        ]
        line = f"#place(top + left, dy: 2.55cm, line(length: 100%, stroke: 2.25pt + {rgb(sl.accent)}))\n"
        return (
            self.decor()
            + head
            + f"#block(width: 100%)[{line}{self.grid(cells, len(items))}]\n"
            + self.rest_line(rest)
            + self.page_no(n)
        )

    def agenda(self, sec: Section, sc: SlideContent, n: int) -> str:
        sl = self.sl
        lead, rest = self.lead_rest(sc)
        head, _ = self.header(sc, lead)
        items = sc.items or [Item("", "")]
        cols = 1 if len(items) <= 4 else 2
        per = -(-len(items) // cols)
        cells = []
        for c in range(cols):
            rows = []
            for i in range(c * per, min(len(items), (c + 1) * per)):
                it = items[i]
                text = f"**{it.head}** — {it.body}" if it.head and it.body else (it.head or it.body)
                line = (
                    f", stroke: (bottom: 0.75pt + {rgb(sl.text, 0.25)})"
                    if sl.cardStyle == "line"
                    else ""
                )
                rows.append(
                    f"block(width: 100%, inset: (y: 0.3cm){line})[#grid(columns: (2.3cm, 1fr), {self.txt(f'{i + 1:02d}' if sc.ordered else '•', 30, self.acc(sl.bg), bold=True, head=True).lstrip('#')}, {self.txt(text, 23 if cols == 1 else 20, sl.text).lstrip('#')})]"
                )
            cells.append("block[" + "".join("#" + r + "\n" for r in rows) + "]")
        return (
            self.decor()
            + head
            + f"#grid(columns: ({', '.join(['1fr'] * cols)}), column-gutter: 1.3cm, {', '.join(cells)})\n"
            + self.rest_line(rest)
            + self.page_no(n)
        )

    def image_text(self, sec: Section, sc: SlideContent, n: int) -> str:
        sl = self.sl
        img = sc.images[0] if sc.images else None
        out = self.decor()
        if sl.imageShape == "rect":
            out += self.at(0, 0, self.photo(img, PW * 0.48, PH), end=True)
        else:
            out += self.at(
                PW * 0.08, 2.16, self.photo(img, PW * 0.37, PH - 4.32, sl.imageShape), end=True
            )
        if img is not None and img.caption:
            cx = 0.3 if sl.imageShape == "rect" else PW * 0.08 + 0.3
            out += self.at(
                cx,
                PH - (0.9 if sl.imageShape == "rect" else 2.9),
                f"box(fill: {rgb('#000000', 0.5)}, inset: 0.2cm)[#text(size: 12pt, fill: {rgb(LIGHT)})[{self.w.inline(img.caption)}]]",
                end=True,
            )
        head, h = self.header(sc)
        body = "".join(self.w.block(b) for b in sec.blocks if not isinstance(b, ImageBlock))
        width = PW * 0.52 - MX - 1.1
        return (
            out
            + f"#block(width: {width:.2f}cm)[{head}#block(height: {h:.2f}cm, clip: true)[#set text(size: {sl.bodySize * 0.85:.1f}pt)\n{body}]]\n"
            + self.page_no(n, LIGHT if sl.imageShape == "rect" and not self.rtl else None)
        )

    def gallery(self, sec: Section, sc: SlideContent, n: int) -> str:
        sl = self.sl
        lead, rest = self.lead_rest(sc)
        head, h = self.header(sc, lead)
        imgs: list[ImageBlock | None] = list(sc.images[:4]) or [None, None, None]
        k = len(imgs)
        w = (CW - 0.75 * (k - 1)) / k
        caps = any(i is not None and (i.caption or i.alt) for i in imgs)
        ih = h - (1.2 if caps else 0) - (1.0 if rest else 0)
        cells = []
        for i, img in enumerate(imgs):
            cap = (
                f"\\ #v(0.15cm)#text(size: 13pt, fill: {rgb(self.soft)})[{i + 1:02d}  {self.w.inline(img.caption or img.alt)}]"
                if img is not None and (img.caption or img.alt)
                else ""
            )
            cells.append(
                f"block[#{self.photo(img, w, ih, 'rounded' if sl.radius > 0 else 'rect')}{cap}]"
            )
        return self.decor() + head + self.grid(cells, k) + self.rest_line(rest) + self.page_no(n)

    def two_column(self, sec: Section, sc: SlideContent, n: int) -> str:
        from scholardesk.docmodel.blocks import BulletsBlock, HeadingBlock

        sl = self.sl
        head, h = self.header(sc)
        blocks = [b for b in sec.blocks if not isinstance(b, ImageBlock)]
        heads = [i for i, x in enumerate(blocks) if isinstance(x, HeadingBlock)]
        lists = [i for i, x in enumerate(blocks) if isinstance(x, BulletsBlock)]
        cut = (
            heads[1] if len(heads) >= 2 else (lists[1] if len(lists) >= 2 else -(-len(blocks) // 2))
        )
        cols = [blocks[:cut], blocks[cut:]]
        cells = []
        for col in cols:
            body = f"#set text(size: {sl.bodySize * 0.85:.1f}pt)\n" + "".join(
                self.w.block(b) for b in col
            )
            if sl.cardStyle in ("fill", "outline"):
                box, ink = self.card(
                    f"#set text(fill: {rgb(ink_on(self.surface, sl.text, self.c.text) if sl.cardStyle == 'fill' else sl.text)})\n{body}",
                    h,
                )
                cells.append(box)
            else:
                cells.append(f"block(height: {h:.2f}cm, clip: true)[{body}]")
        return self.decor() + head + self.grid(cells, 2) + self.page_no(n)
