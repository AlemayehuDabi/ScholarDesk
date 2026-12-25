"""Slides in PDF (D-027): paints what `compose.py` placed, as Typst source, one page per slide."""

from __future__ import annotations

import json
from typing import TYPE_CHECKING

from scholardesk.render.charts import ChartStyle
from scholardesk.render.compose import (
    Chart,
    Composer,
    El,
    H,
    Look,
    Para,
    Picture,
    Shape,
    Slide,
    Table,
    Text,
    W,
)
from scholardesk.render.fonts import script_fonts
from scholardesk.render.measure import ascent, isolate, natural_height

if TYPE_CHECKING:
    from scholardesk.render.formats.pdf import TypstWriter


def S(text: str) -> str:
    return json.dumps(text, ensure_ascii=False)


def rgb(h: str, alpha: float = 1.0) -> str:
    a = "" if alpha >= 1 else f"{round(alpha * 255):02x}"
    return f'rgb("{h}{a}")'


def inch(v: float) -> str:
    return f"{v:.4f}in"


class TypstSlides:
    def __init__(self, w: TypstWriter) -> None:
        self.w, self.t, self.ctx = w, w.theme, w.ctx
        self.look = Look(w.theme)
        self.composer = Composer(w.theme, w.ctx)
        self.ruler = self.composer.ruler
        f, extra = w.theme.fonts, script_fonts(w.doc.language)
        names = [f.arabicHeading, f.heading] if w.ctx.rtl else [f.heading, f.arabicHeading]
        self.head_font = f"({', '.join(S(x) for x in [*names, *extra])})"
        self.style = ChartStyle(self.look.text, self.look.soft, self.look.faint, self.look.bg)

    def deck(self) -> str:
        return "#pagebreak()\n".join(self.slide(s) for s in self.composer.deck())

    def slide(self, s: Slide) -> str:
        body = "".join(self.place(x, self.element(x)) for x in s.els)
        return f"#block(width: 100%, height: 100%, breakable: false)[\n{body}]\n"

    def place(self, x: El, body: str) -> str:
        return f"#place(top + left, dx: {inch(x.x)}, dy: {inch(x.y)}, {body})\n"

    def element(self, x: El) -> str:
        if isinstance(x, Text):
            return self.text(x)
        if isinstance(x, Shape):
            return self.shape(x)
        if isinstance(x, Picture):
            return self.picture(x)
        if isinstance(x, Chart):
            self.w.charts += 1
            name = f"chart{self.w.charts}.svg"
            svg = self.ctx.charts.render(x.block.chart, "svg", x.w, x.h, style=self.style)
            (self.ctx.workdir / name).write_bytes(svg)
            alt = x.block.caption or x.block.chart.title or self.ctx.strings["chart"]
            return f'image({S(name)}, width: {inch(x.w)}, height: {inch(x.h)}, fit: "contain", alt: {S(alt)})'
        assert isinstance(x, Table)
        return self.table(x)

    # -- text -----------------------------------------------------------------------------------------------------
    def edges(self, lh: float, heading: bool) -> str:
        """Line boxes exactly `lh` em tall with the text centred in them, as browsers do."""
        family = self.ruler.heading if heading else self.ruler.body
        top = (lh - natural_height(family)) / 2 + ascent(family)
        return f"top-edge: {top:.4f}em, bottom-edge: {top - lh:.4f}em"

    def run(self, p: Para, t: Text) -> str:
        opts = [f"size: {t.size * p.scale:.2f}pt", self.edges(p.lh, p.heading)]
        opts.append(f"fill: {rgb(p.color or t.color)}")
        if p.heading:
            opts.append(f"font: {self.head_font}")
        if p.bold:
            opts.append('weight: "bold"')
        if p.italic:
            opts.append('style: "italic"')
        text = p.text.upper() if t.caps else p.text
        if p.kind == "equation":
            return self.w.equation(p.text)
        if p.kind == "code":
            return f"#text({', '.join(opts)})[#raw({S(text)})]"
        body = " \\ ".join(self.w.inline(x) for x in text.split("\n"))
        return f"#text({', '.join(opts)})[{body}]"

    def text(self, t: Text) -> str:
        out, i, gap = [], 0, t.gap * t.size
        while i < len(t.paras):
            p = t.paras[i]
            above = (0.0 if i == 0 else gap) if p.space is None else p.space * t.size
            if p.kind in ("bullet", "number"):
                j = i
                while (
                    j < len(t.paras) and t.paras[j].kind == p.kind and (j == i or t.paras[j].n > 1)
                ):
                    j += 1
                items = ", ".join(f"[{self.run(q, t)}]" for q in t.paras[i:j])
                mark = f"size: {t.size:.2f}pt, {self.edges(p.lh, False)}, fill: {rgb(t.marker or t.color)}"
                wide = 1.3 * t.size
                shared = f"tight: false, indent: 0pt, spacing: {gap:.2f}pt"
                if p.kind == "bullet":
                    out.append(
                        f"#block(above: {above:.2f}pt, below: 0pt, list({shared}, body-indent: {wide * 0.6:.2f}pt, "
                        f"marker: box(width: {wide * 0.4:.2f}pt, text({mark})[•]), {items}))"
                    )
                else:
                    out.append(
                        f"#block(above: {above:.2f}pt, below: 0pt, enum({shared}, body-indent: 0pt, start: {p.n}, number-align: start, "
                        f"numbering: n => box(width: {wide:.2f}pt, text({mark})[#n.]), {items}))"
                    )
                i = j
                continue
            out.append(f"#block(above: {above:.2f}pt, below: 0pt)[{self.run(p, t)}]")
            i += 1
        anchor = {"top": "top", "middle": "horizon", "bottom": "bottom"}[t.anchor]
        return (
            f"block(width: {inch(t.w)}, height: {inch(t.h)})[#set par(leading: 0pt, spacing: 0pt)\n"
            f"#set align({t.align} + {anchor})\n{''.join(out)}]"
        )

    # -- shapes, pictures, tables ------------------------------------------------------------------------------------
    def shape(self, x: Shape) -> str:
        fill, line = rgb(x.fill or "#000000", x.alpha), rgb(x.line or "#000000", x.alpha)
        w, h = inch(x.w), inch(x.h)
        if x.kind == "line":
            return f"line(end: ({w}, {h}), stroke: {x.line_w}pt + {line})"
        if x.kind == "scrim":
            return f"rect(width: {w}, height: {h}, fill: gradient.linear({rgb('#000000', 0.05)}, {rgb('#000000', x.alpha)}, angle: 90deg))"
        if (
            x.kind == "quarter"
        ):  # a full disc behind a square window; its centre is the slide's corner
            dx = inch(-x.w) if self.ctx.rtl else "0in"
            return f"box(width: {w}, height: {h}, clip: true, place(top + left, dx: {dx}, circle(radius: {w}, fill: {fill})))"
        if x.kind == "grid":
            step = W / 16
            stroke = f"0.5pt + {fill}"
            lines = [
                f"#place(top + left, dx: {inch(i * step)}, line(length: {inch(H)}, angle: 90deg, stroke: {stroke}))"
                for i in range(1, 16)
            ]
            lines += [
                f"#place(top + left, dy: {inch(j * step)}, line(length: {inch(W)}, stroke: {stroke}))"
                for j in range(1, 9)
            ]
            return f"box(width: {w}, height: {h})[{''.join(lines)}]"
        if x.kind == "dots":
            dots = "".join(
                f"#place(top + left, dx: {inch(i * 0.24)}, dy: {inch(j * 0.24)}, circle(radius: 0.035in, fill: {fill}))"
                for i in range(7)
                for j in range(5)
            )
            return f"box(width: {w}, height: {h})[{dots}]"
        paint = f"fill: {fill if x.fill else 'none'}, stroke: {f'{x.line_w}pt + {line}' if x.line else 'none'}"
        if x.kind == "oval":
            return f"ellipse(width: {w}, height: {h}, {paint})"
        return f"rect(width: {w}, height: {h}, radius: {x.radius}pt, {paint})"

    def picture(self, x: Picture) -> str:
        radius = {
            "rounded": f"{x.radius}pt",
            "circle": "50%",
            "arch": f"(top: {inch(x.w / 2)})",
        }.get(x.shape, "0pt")
        frame = f"box(width: {inch(x.w)}, height: {inch(x.h)}, radius: {radius}, clip: true"
        name = self.w.image_file(x.image)
        if name is None:
            label = (
                x.image.alt if x.image is not None and x.image.alt else self.ctx.strings["image"]
            )
            return f"{frame}, fill: {rgb(x.fill)})[#align(center + horizon)[#text(size: 14pt, fill: {rgb(x.ink)})[▣ {self.w.inline(label)}]]]"
        alt = x.image.alt if x.image is not None else ""
        return (
            f'{frame})[#image({S(name)}, width: 100%, height: 100%, fit: "cover", alt: {S(alt)})]'
        )

    def table(self, x: Table) -> str:
        look, b = self.look, x.block
        edge = self.edges(self.ruler.lh, False)

        def cell(text: str, color: str, bold: bool) -> str:
            weight = ', weight: "bold"' if bold else ""
            return f"[#text(size: {x.size:.1f}pt, fill: {rgb(color)}, {edge}{weight})[#{S(isolate(text) if self.ctx.rtl else text)}]]"

        head = ", ".join(cell(t, look.head_ink, True) for t in b.header)
        rows = ", ".join(cell(t, look.text, False) for row in b.rows for t in row)
        align = ", ".join("end + horizon" if n else "start + horizon" for n in x.numeric)
        return (
            f"block(width: {inch(x.w)})[#set par(leading: 0pt, spacing: 0pt)\n#table(columns: ({', '.join(inch(v) for v in x.cols)},), "
            f"rows: ({', '.join(inch(v) for v in x.rows)},), inset: (x: 0.16in, y: 0pt), align: ({align},), "
            f"stroke: (_, y) => (bottom: 0.75pt + {rgb(look.faint)}), "
            f"fill: (_, y) => if y == 0 {{ {rgb(look.head_bg)} }} else if calc.even(y) {{ {rgb(look.stripe)} }} else {{ none }}, "
            f"table.header({head}), {rows})]"
        )
