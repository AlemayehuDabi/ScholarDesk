from __future__ import annotations

import re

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
from scholardesk.render.registry import RENDERERS, RenderContext
from scholardesk.render.richtext import parse_inline
from scholardesk.render.structure import is_slides, section_numbers
from scholardesk.themes import Theme

_SPECIAL = re.compile(r"([\\`*_{}\[\]<>#|])")


def esc(text: str) -> str:
    return _SPECIAL.sub(r"\\\1", text)


def inline(text: str, ctx: RenderContext) -> str:
    out = []
    for r in parse_inline(text):
        if r.cite:
            c = ctx.citations.cite(r.cite)
            if c == "[?]":
                ctx.warn(f"A citation refers to an unknown source ({r.cite}).")
            out.append(esc(c))
        elif r.code:
            out.append(f"`{r.text}`")
        elif r.bold and r.italic:
            out.append(f"***{esc(r.text)}***")
        elif r.bold:
            out.append(f"**{esc(r.text)}**")
        elif r.italic:
            out.append(f"*{esc(r.text)}*")
        else:
            out.append(esc(r.text))
    return "".join(out)


def _cell(s: str) -> str:
    return esc(s).replace("\n", " ")


@RENDERERS.register("md", label="Markdown", ext=".md", mime="text/markdown")
class MarkdownRenderer:
    def render(self, doc: Document, theme: Theme, ctx: RenderContext) -> bytes:
        lines: list[str] = [f"# {esc(doc.title)}", ""]
        if doc.subtitle:
            lines += [f"*{esc(doc.subtitle)}*", ""]
        if doc.authors:
            lines += [f"{ctx.strings['by']} {esc(', '.join(doc.authors))}", ""]
        nums = section_numbers(doc) if theme.doc.numberedHeadings and not is_slides(doc) else None
        for i, s in enumerate(doc.sections):
            lines += self._section(s, i, nums, doc, ctx)
        refs = ctx.citations.bibliography
        if refs:
            lines += [f"## {ctx.strings['references']}", ""]
            lines += [
                f"- {esc(lab + ' ' if lab else '')}{esc(r)}"
                for lab, r in zip(ctx.citations.labels, refs, strict=True)
            ]
            lines.append("")
        return ("\n".join(lines).rstrip() + "\n").encode("utf-8")

    def _section(
        self, s: Section, i: int, nums: list[str] | None, doc: Document, ctx: RenderContext
    ) -> list[str]:
        base = min(6, 1 + int(s.level))
        out: list[str] = []
        if is_slides(doc) and i > 0:
            out += ["---", ""]
        prefix = f"{nums[i]} " if nums else ""
        out += [f"{'#' * base} {prefix}{inline(s.title, ctx)}", ""]
        for b in s.blocks:
            if isinstance(b, ParagraphBlock):
                out += [inline(b.text, ctx), ""]
            elif isinstance(b, HeadingBlock):
                out += [f"{'#' * min(6, base + int(b.level))} {inline(b.text, ctx)}", ""]
            elif isinstance(b, BulletsBlock):
                out += [
                    (f"{n}. " if b.ordered else "- ") + inline(item, ctx)
                    for n, item in enumerate(b.items, 1)
                ] + [""]
            elif isinstance(b, QuoteBlock):
                out += ["> " + inline(b.text, ctx).replace("\n", "\n> ")]
                if b.source:
                    out += [f"> — {esc(b.source)}"]
                out.append("")
            elif isinstance(b, CalloutBlock):
                out += [f"> **{b.variant.capitalize()}:** {inline(b.text, ctx)}", ""]
            elif isinstance(b, TableBlock):
                if b.caption:
                    out += [f"*{ctx.strings['table']}: {esc(b.caption)}*", ""]
                w = max(len(b.header), 1)
                out += ["| " + " | ".join(_cell(h) for h in b.header) + " |", "|" + " --- |" * w]
                out += [
                    "| " + " | ".join(_cell(c) for c in (r + [""] * w)[:w]) + " |" for r in b.rows
                ] + [""]
            elif isinstance(b, ChartBlock):
                ch = b.chart
                out += [f"*{ctx.strings['chart']}: {esc(b.caption or ch.title or ch.type)}*", ""]
                out += [
                    "| "
                    + " | ".join([_cell(ch.xLabel or "")] + [_cell(x.name) for x in ch.series])
                    + " |",
                    "|" + " --- |" * (1 + len(ch.series)),
                ]
                out += [
                    "| "
                    + " | ".join(
                        [_cell(c)]
                        + [f"{x.values[k]:g}" if k < len(x.values) else "" for x in ch.series]
                    )
                    + " |"
                    for k, c in enumerate(ch.categories)
                ] + [""]
            elif isinstance(b, DiagramBlock):
                out += ["```mermaid", b.mermaid.strip(), "```", ""]
                if b.caption:
                    out += [f"*{esc(b.caption)}*", ""]
            elif isinstance(b, ImageBlock):
                # Markdown is one text file: pictures go in by reference. Export to HTML, Word or PDF to embed them.
                if b.assetId:
                    ctx.warn(
                        "Pictures are not inside Markdown files; export to HTML, Word or PDF to include them."
                    )
                out += [f"![{esc(b.alt)}]({esc(b.assetId)})", ""]
                if b.caption:
                    out += [f"*{esc(b.caption)}*", ""]
            elif isinstance(b, EquationBlock):
                out += ["$$", b.latex, "$$", ""]
            elif isinstance(b, PageBreakBlock):
                out += ["<!-- page break -->", ""]
        if s.notes:
            out += [f"> **{ctx.strings['notes']}:** {inline(s.notes, ctx)}", ""]
        return out
