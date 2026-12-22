"""Slides as HTML (D-027): paints what `compose.py` placed. The editor's canvas is this same markup.

Positions are percentages and sizes are container units (cqw), so a slide scales to any width. The stylesheet has
no theme in it: colours and fonts travel with each slide, so slides of different themes can share a page."""

from __future__ import annotations

import html as H
from collections.abc import Callable
from typing import Any

from scholardesk.render.charts import ChartStyle
from scholardesk.render.compose import (
    Chart,
    Composer,
    El,
    Look,
    Para,
    Picture,
    Shape,
    Slide,
    Table,
    Text,
)
from scholardesk.render.compose import H as SH
from scholardesk.render.compose import W as SW
from scholardesk.render.registry import RenderContext
from scholardesk.themes import Theme

SLIDE_CSS = """
.slide.t { position: relative; container-type: inline-size; aspect-ratio: 16 / 9; width: 100%; padding: 0; border: 0; overflow: hidden; text-align: start; font-weight: 400; font-family: var(--fb); }
.slide.t *, .slide.t *::before { box-sizing: border-box; }
.slide.t .el { position: absolute; margin: 0; }
.slide.t .tx { display: flex; flex-direction: column; overflow-wrap: break-word; }
.slide.t .tx.middle { justify-content: center; } .slide.t .tx.bottom { justify-content: flex-end; }
.slide.t .tx.a-center { text-align: center; } .slide.t .tx.a-end { text-align: end; } .slide.t .tx.caps { text-transform: uppercase; }
.slide.t :is(h2, h3, p, ul, ol, li, blockquote, pre) { margin: 0; padding: 0; border: 0; color: inherit; font-size: inherit; font-weight: inherit; line-height: inherit; font-family: inherit; text-align: inherit; background: none; }
.slide.t :is(h2, h3) { font-weight: 700; } .slide.t .hd { font-family: var(--fh); } .slide.t strong { font-weight: 700; }
.slide.t .tx > * + *, .slide.t .tx li + li { margin-block-start: var(--gap); }
.slide.t :is(ul, ol) { list-style: none; } .slide.t li { position: relative; padding-inline-start: 1.3em; }
.slide.t li::before { content: "\\2022"; position: absolute; inset-inline-start: 0; color: var(--mk, currentColor); }
.slide.t ol > li { counter-increment: n; } .slide.t ol > li::before { content: counter(n) "."; }
.slide.t code, .slide.t pre { font-family: var(--fm); background: none; padding: 0; white-space: pre-wrap; } .slide.t .cite { color: inherit; }
.slide.t .pic { overflow: hidden; } .slide.t .pic img { width: 100%; height: 100%; max-width: none; object-fit: cover; display: block; }
.slide.t .pic.ph { display: grid; place-items: center; text-align: center; font-size: 1.46cqw; padding: 1cqw; }
.slide.t .chart svg { width: 100%; height: 100%; max-width: none; display: block; }
.slide.t table { border-collapse: collapse; table-layout: fixed; line-height: var(--lh); background: none; }
.slide.t :is(th, td) { border: 0; border-block-end: 1px solid var(--rl); padding: 0 1.2cqw; text-align: start; vertical-align: middle; background: none; overflow-wrap: break-word; }
.slide.t th { font-weight: 700; } .slide.t :is(th, td).num { text-align: end; font-variant-numeric: tabular-nums; }
"""


def e(s: str) -> str:
    return H.escape(s, quote=True)


def cq(inches: float) -> str:
    return f"{inches / SW * 100:.3f}cqw"


def pt(points: float) -> str:
    return cq(points / 72)


def box(el: El) -> str:
    return (
        f"left:{el.x / SW * 100:.3f}%;top:{el.y / SH * 100:.3f}%;"
        f"width:{el.w / SW * 100:.3f}%;height:{el.h / SH * 100:.3f}%"
    )


def rgba(color: str, alpha: float) -> str:
    return color if alpha >= 1 else f"{color}{round(alpha * 255):02x}"


class SlideHtml:
    """`edit=True` adds `data-ref` to everything a click can edit (the canvas); exports leave it out."""

    def __init__(
        self, theme: Theme, ctx: RenderContext, inline: Callable[[str, RenderContext], str],
        image_src: Callable[..., str | None], fonts: tuple[str, str], *, edit: bool = False,
    ) -> None:  # fmt: skip
        self.ctx, self.inline, self.image_src, self.edit = ctx, inline, image_src, edit
        self.look = Look(theme)
        self.composer = Composer(theme, ctx, split=not edit)
        body, head = fonts
        self.vars = e(f"--fb:{body};--fh:{head};--fm:'{theme.fonts.mono}',monospace")
        if edit:  # colour and line height of a heading typed into text that has none yet
            self.vars += f";--hc:{self.look.title};--hl:{self.composer.ruler.lh_head:g}"
        self.style = ChartStyle(self.look.text, self.look.soft, self.look.faint, self.look.bg)

    def ref(self, ref: str) -> str:
        return f' data-ref="{e(ref)}"' if self.edit and ref else ""

    def slide(self, s: Slide, k: int = 0) -> str:
        els = "".join(self.element(x) for x in s.els)
        sid = f"s-{e(s.id)}" + (f"-{k + 1}" if k else "")
        return (
            f'<section class="slide t L-{s.layout}" id="{sid}" style="{self.vars};background:{s.bg};color:{self.look.text}">'
            f"{els}</section>"
        )

    def notes(self, s: Slide) -> str:
        if not s.notes:
            return ""
        return f'<aside class="notes"><strong>{e(self.ctx.strings["notes"])}:</strong> {self.inline(s.notes, self.ctx)}</aside>'

    # -- elements -------------------------------------------------------------------------------------------------
    def element(self, x: El) -> str:
        if isinstance(x, Text):
            return self.text(x)
        if isinstance(x, Shape):
            return self.shape(x)
        if isinstance(x, Picture):
            return self.picture(x)
        if isinstance(x, Chart):
            svg = self.ctx.charts.render(x.block.chart, "svg", x.w, x.h, style=self.style).decode()
            label = e(x.block.caption or x.block.chart.title or self.ctx.strings["chart"])
            return f'<figure class="el chart" role="img" aria-label="{label}" style="{box(x)}"{self.ref(x.block.id)}>{svg[svg.index("<svg") :]}</figure>'
        assert isinstance(x, Table)
        return self.table(x)

    def para(self, t: Text, p: Para, tag: str) -> str:
        css = [f"line-height:{p.lh:g}"] if p.lh != t.lh else []
        if p.scale != 1:
            css.append(f"font-size:{p.scale:.3g}em")
        if p.color and p.color != t.color:
            css.append(f"color:{p.color}")
        if p.bold and tag not in ("h2", "h3"):
            css.append("font-weight:700")
        if p.italic:
            css.append("font-style:italic")
        if p.space is not None:
            css.append(f"margin-block-start:{p.space / p.scale:.3g}em")
        elif p.scale != 1 and p is not t.paras[0]:
            css.append(f"margin-block-start:{t.gap / p.scale:.3g}em")
        style = f' style="{";".join(css)}"' if css else ""
        cls = ' class="hd"' if p.heading else ""
        body = (
            f'<code dir="ltr">{e(p.text)}</code>'
            if p.kind in ("code", "equation")
            else self.inline(p.text, self.ctx)
        ).replace("\n", "<br>")
        return f"<{tag}{cls}{style}{self.ref(p.ref)}>{body}</{tag}>"

    def text(self, t: Text) -> str:
        cls = f"el tx r-{t.role}" + (f" a-{t.align}" if t.align != "start" else "")
        cls += (f" {t.anchor}" if t.anchor != "top" else "") + (" caps" if t.caps else "")
        css = f"{box(t)};font-size:{pt(t.size)};color:{t.color};line-height:{t.lh:g};--gap:{t.gap:.3f}em"
        if t.marker:
            css += f";--mk:{t.marker}"
        out, i = [], 0
        while i < len(t.paras):
            p = t.paras[i]
            if p.kind in ("bullet", "number"):
                j = i
                while (
                    j < len(t.paras) and t.paras[j].kind == p.kind and (j == i or t.paras[j].n > 1)
                ):
                    j += 1
                items = "".join(self.para(t, q, "li") for q in t.paras[i:j])
                if p.kind == "bullet":
                    out.append(f"<ul>{items}</ul>")
                else:
                    start = f' start="{p.n}"' if p.n > 1 else ""
                    out.append(f'<ol{start} style="counter-reset:n {p.n - 1}">{items}</ol>')
                i = j
                continue
            tag = (
                "h2"
                if t.role == "title"
                else {"head": "h3", "quote": "blockquote"}.get(p.kind, "p")
            )
            out.append(self.para(t, p, tag))
            i += 1
        extra = (
            ' aria-hidden="true"'
            if t.role in ("page", "mark")
            else self.ref("body" if t.role == "body" else "")
        )
        return f'<div class="{cls}" style="{css}"{extra}>{"".join(out)}</div>'

    def shape(self, x: Shape) -> str:
        css = box(x)
        if x.kind == "line":
            side = "border-block-start" if x.h == 0 else "border-inline-start"
            css += f";{side}:{pt(x.line_w)} solid {rgba(x.line or '#000000', x.alpha)};transform:translateY(-50%)"
        elif x.kind == "grid":
            c = rgba(x.fill or "#000000", x.alpha)
            css += f";background-image:linear-gradient({c} 1px,transparent 1px),linear-gradient(90deg,{c} 1px,transparent 1px);background-size:6.25cqw 6.25cqw"
        elif x.kind == "dots":
            c = rgba(x.fill or "#000000", x.alpha)
            css += f";background-image:radial-gradient(circle at .26cqw .26cqw,{c} .26cqw,transparent .29cqw);background-size:1.8cqw 1.8cqw"
        elif x.kind == "scrim":
            css += f";background:linear-gradient(to bottom,rgba(0,0,0,.05),rgba(0,0,0,{x.alpha:g}))"
        else:
            if x.fill:
                css += f";background:{rgba(x.fill, x.alpha)}"
            if x.line:
                css += f";border:{pt(x.line_w)} solid {x.line}"
            if x.kind == "oval":
                css += ";border-radius:50%"
            elif x.kind == "quarter":
                css += ";border-start-start-radius:100%"
            elif x.radius:
                css += f";border-radius:{pt(x.radius)}"
        return f'<i class="el" aria-hidden="true" style="{css}"></i>'

    def picture(self, x: Picture) -> str:
        radius = {"circle": "50%", "arch": "999cqw 999cqw 0 0", "rounded": pt(x.radius)}.get(
            x.shape, "0"
        )
        src = None
        if (
            x.image is not None and self.edit
        ):  # the canvas loads each picture once instead of with every redraw
            src = "" if self.ctx.asset(x.image.assetId) is not None else None
        elif x.image is not None:
            src = self.image_src(x.image, self.ctx)
        alt = e(x.image.alt) if x.image is not None else ""
        css = f"{box(x)};border-radius:{radius}"
        ref = self.ref(x.image.id if x.image is not None else "picture")
        if src is None:
            label = alt or e(self.ctx.strings["image"])
            return f'<div class="el pic ph" role="img" aria-label="{label}" style="{css};background:{x.fill};color:{x.ink}"{ref}><span>▣ {label}</span></div>'
        where = f'src="{src}"' if src or x.image is None else f'data-asset="{e(x.image.assetId)}"'
        return f'<div class="el pic" style="{css}"{ref}><img {where} alt="{alt}"></div>'

    def table(self, x: Table) -> str:
        look, b = self.look, x.block

        def cell(tag: str, text: str, i: int, j: int) -> str:
            num = ' class="num"' if x.numeric[j] else ""
            scope = ' scope="col"' if tag == "th" else ""
            return f"<{tag}{scope}{num}{self.ref(f'{b.id}.{i}.{j}')}>{f'<bdi>{e(text)}</bdi>' if self.ctx.rtl else e(text)}</{tag}>"

        cols = "".join(f'<col style="width:{v / x.w * 100:.2f}%">' for v in x.cols)
        head = "".join(cell("th", t, -1, j) for j, t in enumerate(b.header))
        rows = "".join(
            f'<tr style="height:{cq(x.rows[i + 1])}{f";background:{look.stripe}" if i % 2 else ""}">'
            + "".join(cell("td", t, x.first + i, j) for j, t in enumerate(row))
            + "</tr>"
            for i, row in enumerate(b.rows)
        )
        css = f"{box(x)};font-size:{pt(x.size)};--rl:{look.faint};--lh:{self.composer.ruler.lh:g}"
        return (
            f'<table class="el" style="{css}"{self.ref(b.id)}><colgroup>{cols}</colgroup>'
            f'<thead><tr style="height:{cq(x.rows[0])};background:{look.head_bg};color:{look.head_ink}">{head}</tr></thead><tbody>{rows}</tbody></table>'
        )


def slide_fonts(theme: Theme, rtl: bool, extra: str) -> tuple[str, str]:
    """CSS font stacks (body, headings) for a slide: the document's script first, then system fonts."""
    f = theme.fonts
    pairs: list[Any] = [(f.body, f.arabicBody), (f.heading, f.arabicHeading)]
    first, second = (f"'{b}','{a}'" if rtl else f"'{a}','{b}'" for a, b in pairs)
    return f"{first},{extra},sans-serif", f"{second},{extra},sans-serif"
