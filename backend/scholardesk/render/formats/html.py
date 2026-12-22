from __future__ import annotations

import base64
import html as H
from typing import Any

from scholardesk.docmodel.blocks import (
    BulletsBlock,
    CalloutBlock,
    ChartBlock,
    DiagramBlock,
    EquationBlock,
    HeadingBlock,
    ImageBlock,
    PageBreakBlock,
    ParagraphBlock,
    QuoteBlock,
    TableBlock,
)
from scholardesk.docmodel.model import Document, Section
from scholardesk.render.charts import ChartRenderer
from scholardesk.render.html_slides import SlideHtml, slide_css
from scholardesk.render.registry import RENDERERS, RenderContext
from scholardesk.render.richtext import parse_inline
from scholardesk.render.structure import is_slides, section_numbers
from scholardesk.themes import Theme

# HTML is opened on the reader's computer, so name common system fonts for scripts the theme fonts lack.
SCRIPT_STACK = (
    "'Noto Sans Devanagari', 'Noto Sans CJK SC', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK JP', "
    "'Yu Gothic', 'Noto Sans CJK KR', 'Malgun Gothic'"
)


def e(s: str) -> str:
    return H.escape(s, quote=True)


def inline(text: str, ctx: RenderContext) -> str:
    out = []
    for r in parse_inline(text):
        if r.cite:
            c = ctx.citations.cite(r.cite)
            if c == "[?]":
                ctx.warn(f"A citation refers to an unknown source ({r.cite}).")
            out.append(f'<span class="cite">{e(c)}</span>')
        elif r.code:
            out.append(f"<code>{e(r.text)}</code>")
        else:
            t = e(r.text)
            t = f"<em>{t}</em>" if r.italic else t
            out.append(f"<strong>{t}</strong>" if r.bold else t)
    return "".join(out)


def image_src(b: ImageBlock, ctx: RenderContext) -> str | None:
    """The picture as a data: URI (an HTML export is one self-contained file), or None for a placeholder."""
    asset = ctx.asset(b.assetId)
    if asset is None:
        if b.assetId:
            ctx.warn("A picture could not be found and is shown as a placeholder.")
        return None
    return f"data:{asset.mime};base64,{base64.b64encode(asset.data()).decode('ascii')}"


def photo_html(b: ImageBlock | None, ctx: RenderContext, cls: str = "photo") -> str:
    src = image_src(b, ctx) if b is not None else None
    if src is None:
        label = e(b.alt) if b is not None and b.alt else e(ctx.strings["image"])
        return f'<div class="{cls} ph" role="img" aria-label="{label}"><span>▣ {label}</span></div>'
    return f'<div class="{cls}"><img src="{src}" alt="{e(b.alt) if b else ""}"></div>'


def figure_html(b: ImageBlock, ctx: RenderContext) -> str:
    src = image_src(b, ctx)
    cap = f"<figcaption>{inline(b.caption, ctx)}</figcaption>" if b.caption else ""
    if src is None:
        return f'<figure class="ph" role="img" aria-label="{e(b.alt)}"><div class="ph-box">▣ {e(b.alt or ctx.strings["image"])}</div>{cap}</figure>'
    return f'<figure><img src="{src}" alt="{e(b.alt)}">{cap}</figure>'


def css(theme: Theme, rtl: bool) -> str:
    c, f, s, d, sl = theme.colors, theme.fonts, theme.sizes, theme.doc, theme.slides
    body_font = f"'{f.arabicBody}', '{f.body}'" if rtl else f"'{f.body}', '{f.arabicBody}'"
    head_font = (
        f"'{f.arabicHeading}', '{f.heading}'" if rtl else f"'{f.heading}', '{f.arabicHeading}'"
    )
    h1_style = {
        "rule": f"border-bottom: 2px solid {c.accent}; padding-bottom: .2em;",
        "bar": f"border-inline-start: 8px solid {c.accent}; padding-inline-start: .5em;",
        "plain": "",
    }[d.headingStyle]
    return f"""
:root {{ color-scheme: light dark; }}
* {{ box-sizing: border-box; }}
body {{ margin: 0; background: {c.bg}; color: {c.text}; font-family: {body_font}, {SCRIPT_STACK}, Georgia, serif; font-size: {s.body}pt; line-height: {s.lineHeight}; }}
main {{ max-width: 46rem; margin: 0 auto; padding: {theme.page.margins[0]}mm {theme.page.margins[1]}mm; }}
h1, h2, h3 {{ font-family: {head_font}, {SCRIPT_STACK}, Georgia, serif; color: {c.heading}; line-height: 1.2; }}
header.cover {{ text-align: {d.titleAlign}; margin-bottom: 2.5em; }}
header.cover h1 {{ font-size: {s.h1 * 1.5}pt; margin: .2em 0; border: 0; padding: 0; }}
header.cover .subtitle {{ color: {c.muted}; font-size: {s.h2}pt; }}
h2.sec {{ font-size: {s.h1}pt; margin-top: 1.6em; {h1_style} }}
h3.sec {{ font-size: {s.h2}pt; margin-top: 1.4em; }} h4.sec {{ font-size: {s.h3}pt; margin-top: 1.2em; }}
p {{ margin: 0 0 {s.paragraphSpacing}pt; }}
blockquote {{ margin: 1em 0; padding: .4em 1em; border-inline-start: 4px solid {c.accent}; color: {c.muted}; }}
blockquote cite {{ display: block; font-size: {s.small}pt; }}
table {{ border-collapse: collapse; width: 100%; margin: 1em 0; font-size: {s.body * 0.95}pt; }}
th {{ background: {c.tableHeader}; color: {c.tableHeaderText}; text-align: start; }}
th, td {{ border: 1px solid {c.rule}; padding: .4em .6em; }} tbody tr:nth-child(even) td {{ background: {c.tableStripe}; }}
figure {{ margin: 1.2em 0; text-align: center; }} figure svg, figure img {{ max-width: 100%; height: auto; }}
figure.ph .ph-box {{ background: {c.codeBg}; color: {c.muted}; padding: 3em 1em; border-radius: 6px; }}
figcaption, caption {{ color: {c.muted}; font-size: {s.caption}pt; margin-top: .4em; }}
.callout {{ border-radius: 6px; padding: .6em 1em; margin: 1em 0; border-inline-start: 5px solid {c.accent}; }}
.callout.info {{ background: {c.callout.info}; }} .callout.warning {{ background: {c.callout.warning}; }} .callout.tip {{ background: {c.callout.tip}; }}
code {{ font-family: '{f.mono}', monospace; background: {c.codeBg}; padding: 0 .25em; border-radius: 3px; }}
pre.equation, pre.mermaid {{ background: {c.codeBg}; padding: .8em; overflow-x: auto; direction: ltr; text-align: start; }}
.cite {{ color: {c.accent}; }} nav.toc ol {{ line-height: 1.8; }}
ol.refs {{ padding-inline-start: 1.4em; }} ol.refs .label {{ color: {c.accent}; }} ol.refs li {{ margin-bottom: .5em; }}
.notes {{ color: {c.muted}; font-size: {s.small}pt; border-top: 1px dashed {c.rule}; margin-top: 1em; padding-top: .5em; }}
.deck main {{ max-width: 64rem; padding-top: 1.5rem; }}
.deck header.cover {{ text-align: start; margin-bottom: 1.2rem; }} .deck header.cover h1 {{ font-size: 1.5rem; }}
.slide {{ container-type: inline-size; aspect-ratio: 16 / 9; background: {sl.bg}; color: {sl.text}; padding: 5% 6%; margin: 0 auto 1.5rem; max-width: 60rem; overflow: hidden; position: relative; border: 1px solid {c.rule}; page-break-after: always; break-after: page; }}
.slide h2 {{ color: {sl.title}; font-size: {sl.titleSize / 9.6:.2f}cqw; margin: 0 0 .5em; text-align: {sl.titleAlign}; border: 0; padding: 0; }}
.slide.bar-left {{ border-inline-start: 14px solid {sl.accent}; }} .slide.bar-top {{ border-top: 14px solid {sl.accent}; }}
.slide.block h2 {{ background: {sl.accent}; color: {sl.title}; margin: -5% -6% .8em; padding: 5% 6%; }}
.slide .body {{ font-size: {sl.bodySize / 10.5:.2f}cqw; }} .slide .body table {{ font-size: .9em; }} .slide ul {{ line-height: 1.5; margin: 0; }}
@page {{ size: {theme.page.size}; margin: {theme.page.margins[0]}mm {theme.page.margins[1]}mm; }}
@media print {{ body {{ background: #fff; }} .slide {{ border: 0; }} }}
"""


def blocks_html(
    blocks: list[Any], lvl: int, ctx: RenderContext, charts: ChartRenderer
) -> list[str]:
    """HTML for a list of blocks (shared by documents, slides and slide layouts)."""
    body: list[str] = []
    for b in blocks:
        if isinstance(b, ParagraphBlock):
            body.append(f"<p>{inline(b.text, ctx)}</p>")
        elif isinstance(b, HeadingBlock):
            body.append(
                f"<h{min(6, lvl + int(b.level))}>{inline(b.text, ctx)}</h{min(6, lvl + int(b.level))}>"
            )
        elif isinstance(b, BulletsBlock):
            tag = "ol" if b.ordered else "ul"
            body.append(
                f"<{tag}>" + "".join(f"<li>{inline(x, ctx)}</li>" for x in b.items) + f"</{tag}>"
            )
        elif isinstance(b, QuoteBlock):
            body.append(
                f"<blockquote>{inline(b.text, ctx)}"
                + (f"<cite>— {e(b.source)}</cite>" if b.source else "")
                + "</blockquote>"
            )
        elif isinstance(b, CalloutBlock):
            body.append(
                f'<div class="callout {b.variant}" role="note"><strong>{e(b.variant.capitalize())}:</strong> {inline(b.text, ctx)}</div>'
            )
        elif isinstance(b, TableBlock):
            cap = (
                f"<caption>{e(ctx.strings['table'])}: {e(b.caption)}</caption>" if b.caption else ""
            )
            head = "".join(f'<th scope="col">{e(h)}</th>' for h in b.header)
            rows = "".join(
                "<tr>" + "".join(f"<td>{e(c)}</td>" for c in r) + "</tr>" for r in b.rows
            )
            body.append(f"<table>{cap}<thead><tr>{head}</tr></thead><tbody>{rows}</tbody></table>")
        elif isinstance(b, ChartBlock):
            svg = charts.render(b.chart, "svg").decode("utf-8")
            svg = svg[svg.index("<svg") :]
            alt = e(b.caption or b.chart.title or ctx.strings["chart"])
            body.append(
                f'<figure role="img" aria-label="{alt}">{svg}'
                + (f"<figcaption>{e(b.caption)}</figcaption>" if b.caption else "")
                + "</figure>"
            )
        elif isinstance(b, DiagramBlock):
            body.append(
                f'<figure><pre class="mermaid">{e(b.mermaid)}</pre>'
                + (f"<figcaption>{e(b.caption)}</figcaption>" if b.caption else "")
                + "</figure>"
            )
        elif isinstance(b, ImageBlock):
            body.append(figure_html(b, ctx))
        elif isinstance(b, EquationBlock):
            body.append(f'<pre class="equation" dir="ltr">{e(b.latex)}</pre>')
        elif isinstance(b, PageBreakBlock):
            body.append('<div style="break-after: page"></div>')
    return body


@RENDERERS.register("html", label="HTML", ext=".html", mime="text/html")
class HtmlRenderer:
    def render(self, doc: Document, theme: Theme, ctx: RenderContext) -> bytes:
        rtl = ctx.rtl
        slides = is_slides(doc)
        nums = section_numbers(doc) if theme.doc.numberedHeadings and not slides else None
        parts = [
            f'<!doctype html>\n<html lang="{e(doc.language)}" dir="{"rtl" if rtl else "ltr"}"><head><meta charset="utf-8">',
            '<meta name="viewport" content="width=device-width, initial-scale=1">',
            f"<title>{e(doc.title)}</title>",
            f"<style>{css(theme, rtl)}{slide_css(theme) if slides else ''}</style></head><body{' class=deck' if slides else ''}><main>",
        ]
        parts.append(f'<header class="cover"><h1>{e(doc.title)}</h1>')
        if doc.subtitle:
            parts.append(f'<div class="subtitle">{e(doc.subtitle)}</div>')
        if doc.authors:
            parts.append(
                f'<div class="authors">{e(ctx.strings["by"])} {e(", ".join(doc.authors))}</div>'
            )
        parts.append("</header>")
        if theme.doc.toc and not slides:
            parts.append(
                f'<nav class="toc" aria-label="{e(ctx.strings["contents"])}"><h2>{e(ctx.strings["contents"])}</h2><ol>'
            )
            parts += [
                f'<li><a href="#s-{e(s.id)}">{e((nums[i] + " ") if nums else "")}{e(s.title)}</a></li>'
                for i, s in enumerate(doc.sections)
            ]
            parts.append("</ol></nav>")
        charts = ctx.charts
        layouts = SlideHtml(
            theme, ctx, inline, photo_html, lambda bl: blocks_html(bl, 2, ctx, charts)
        )
        for i, s in enumerate(doc.sections):
            drawn = layouts.render(s, i + 1) if slides else None
            parts.append(drawn or self._section(s, i, nums, slides, theme, ctx, charts))
        refs = ctx.citations.bibliography_html
        if refs:
            parts.append(
                f'<section class="references"><h2 class="sec">{e(ctx.strings["references"])}</h2><ol class="refs">'
            )
            labels = ctx.citations.labels
            parts += [
                f"<li>{f'<span class=label>{e(lab)}</span> ' if lab else ''}{r}</li>"
                for lab, r in zip(labels, refs, strict=True)
            ]
            parts.append("</ol></section>")
        parts.append("</main></body></html>")
        return "\n".join(parts).encode("utf-8")

    def _section(
        self,
        s: Section,
        i: int,
        nums: list[str] | None,
        slides: bool,
        theme: Theme,
        ctx: RenderContext,
        charts: ChartRenderer,
    ) -> str:
        lvl = min(4, 1 + int(s.level))
        title = f"{nums[i]} " if nums else ""
        body = blocks_html(s.blocks, lvl, ctx, charts)
        notes = (
            f'<aside class="notes"><strong>{e(ctx.strings["notes"])}:</strong> {inline(s.notes, ctx)}</aside>'
            if s.notes
            else ""
        )
        if slides:
            cls = "slide " + (
                "block" if theme.slides.titleBlock else f"bar-{theme.slides.accentBar}"
            )
            return f'<section class="{cls}" id="s-{e(s.id)}"><h2>{inline(s.title, ctx)}</h2><div class="body">{"".join(body)}</div>{notes}</section>'
        tag = f"h{lvl}"
        return f'<section id="s-{e(s.id)}"><{tag} class="sec">{e(title)}{inline(s.title, ctx)}</{tag}>{"".join(body)}{notes}</section>'
