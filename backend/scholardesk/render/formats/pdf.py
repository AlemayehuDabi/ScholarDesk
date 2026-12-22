"""PDF through Typst (offline, fast, embeds fonts). The document becomes Typst markup built from the theme's
tokens. All user text is emitted as Typst string literals, so no character in a document can be read as markup."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import typst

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
from scholardesk.errors import UserError
from scholardesk.render.fonts import script_fonts
from scholardesk.render.latex import LatexError, convert
from scholardesk.render.registry import RENDERERS, RenderContext
from scholardesk.render.richtext import parse_inline
from scholardesk.render.structure import is_slides
from scholardesk.themes import Theme

FONT_DIR = Path(__file__).resolve().parent.parent.parent / "fonts"
PAPER = {"a4": "a4", "us-letter": "us-letter"}


class PdfError(UserError):
    pass


def S(text: str) -> str:
    """A Typst string literal (usable in markup as #S(...) or inside code)."""
    return json.dumps(text, ensure_ascii=False)


def T(text: str) -> str:
    """Plain text as content: `#"..."` is never parsed as markup."""
    return f"#{S(text)}"


def rgb(hex_: str) -> str:
    return f'rgb("{hex_}")'


def compile_typst(source: str, root: Path) -> bytes:
    """Compile Typst source with only the bundled fonts (same output on every computer)."""
    main = root / "main.typ"
    main.write_text(source, encoding="utf-8")
    try:
        # typst's type stubs leave the generic `Input` unresolved, so mypy cannot infer it
        data = typst.compile(  # type: ignore[misc]
            main, root=str(root), font_paths=[str(FONT_DIR)], ignore_system_fonts=True
        )
    except Exception as exc:  # noqa: BLE001 - typst raises TypstError carrying the diagnostics
        raise PdfError(f"The PDF could not be produced: {str(exc)[:400]}") from exc
    return bytes(data)


class TypstWriter:
    def __init__(self, doc: Document, theme: Theme, ctx: RenderContext) -> None:
        self.doc, self.theme, self.ctx = doc, theme, ctx
        self.charts = 0
        self.images: dict[str, str] = {}
        self.eq_ok: dict[str, str | None] = {}

    # -- inline --------------------------------------------------------------------------------------------
    def inline(self, text: str) -> str:
        out = []
        for r in parse_inline(text):
            if r.cite:
                c = self.ctx.citations.cite(r.cite)
                if c == "[?]":
                    self.ctx.warn(f"A citation refers to an unknown source ({r.cite}).")
                out.append(T(c))
            elif r.code:
                out.append(f"#raw({S(r.text)})")
            else:
                t = T(r.text)
                if r.italic:
                    t = f"#emph[{t}]"
                if r.bold:
                    t = f"#strong[{t}]"
                out.append(t)
        return "".join(out)

    # -- pictures -------------------------------------------------------------------------------------------
    def image_file(self, b: ImageBlock | None) -> str | None:
        """Copy the block's picture into the Typst work folder; the file name to use, or None (placeholder)."""
        if b is None:
            return None
        asset = self.ctx.asset(b.assetId)
        if asset is None:
            if b.assetId:
                self.ctx.warn("A picture could not be found and is shown as a placeholder.")
            return None
        name = f"img-{len(self.images) + 1}{asset.ext}"
        if asset.id in self.images:
            return self.images[asset.id]
        (self.ctx.workdir / name).write_bytes(asset.data())
        self.images[asset.id] = name
        return name

    # -- equations ----------------------------------------------------------------------------------------
    def equation(self, latex: str) -> str:
        if latex not in self.eq_ok:
            try:
                expr = convert(latex)
                compile_typst(
                    f"#set page(width: 10cm, height: auto, margin: 1mm)\n$ {expr} $",
                    self.ctx.workdir,
                )  # validate before use
                self.eq_ok[latex] = expr
            except (LatexError, PdfError):
                self.eq_ok[latex] = None
                self.ctx.warn("Some equations could not be typeset and are shown as LaTeX source.")
        cached = self.eq_ok[latex]
        if cached is None:
            return f"#align(center, block(fill: {rgb(self.theme.colors.codeBg)}, inset: 8pt, radius: 3pt)[#raw({S(latex)})])"
        return f"$ {cached} $"

    # -- blocks -------------------------------------------------------------------------------------------
    def block(self, b: Any, size_scale: float = 1.0) -> str:
        c = self.theme.colors
        if isinstance(b, ParagraphBlock):
            return self.inline(b.text) + "\n\n"
        if isinstance(b, HeadingBlock):
            return f"#heading(level: {min(6, 1 + int(b.level))}, outlined: false, numbering: none)[{self.inline(b.text)}]\n\n"
        if isinstance(b, BulletsBlock):
            items = ", ".join(f"[{self.inline(i)}]" for i in b.items) or "[]"
            return f"#{'enum' if b.ordered else 'list'}({items})\n\n"
        if isinstance(b, QuoteBlock):
            attr = f", attribution: [{T(b.source)}]" if b.source else ""
            return f"#quote(block: true{attr})[{self.inline(b.text)}]\n\n"
        if isinstance(b, CalloutBlock):
            col = getattr(c.callout, b.variant)
            return (
                f"#block(width: 100%, fill: {rgb(col)}, inset: 9pt, radius: 3pt, stroke: (left: 3pt + {rgb(c.accent)}), breakable: false)"
                f"[#strong[{T(b.variant.capitalize())}: ] {self.inline(b.text)}]\n\n"
            )
        if isinstance(b, TableBlock):
            w = max(len(b.header), 1)
            cells = ", ".join(f"[{T(cell)}]" for r in b.rows for cell in (r + [""] * w)[:w])
            tbl = (
                f"table(columns: {w}, inset: 6pt, stroke: 0.5pt + {rgb(c.rule)}, "
                f"fill: (_, y) => if y == 0 {{ {rgb(c.tableHeader)} }} else if calc.odd(y) {{ {rgb(c.tableStripe)} }} else {{ none }}, "
                f"table.header({', '.join(f'[#text(fill: {rgb(c.tableHeaderText)})[#strong[{T(h)}]]]' for h in b.header)}), {cells})"
            )
            cap = f", caption: [{T(b.caption)}]" if b.caption else ""
            return f"#figure({tbl}{cap}, kind: table)\n\n"
        if isinstance(b, ChartBlock):
            self.charts += 1
            name = f"chart{self.charts}.svg"
            (self.ctx.workdir / name).write_bytes(self.ctx.charts.render(b.chart, "svg"))
            cap = f", caption: [{T(b.caption)}]" if b.caption else ""
            return f"#figure(image({S(name)}, width: 90%){cap})\n\n"
        if isinstance(b, DiagramBlock):
            self.ctx.warn("Diagrams are shown as source in PDF exports.")
            cap = f", caption: [{T(b.caption)}]" if b.caption else ""
            return f"#figure(block(fill: {rgb(c.codeBg)}, inset: 8pt, width: 100%)[#raw({S(b.mermaid)})]{cap})\n\n"
        if isinstance(b, ImageBlock):
            pic = self.image_file(b)
            cap = f", caption: [{T(b.caption)}]" if b.caption else ""
            if pic is None:
                return f"#figure(block(fill: {rgb(c.codeBg)}, inset: 10pt, width: 100%)[#align(center)[{T(b.alt or self.ctx.strings['image'])}]]{cap})\n\n"
            return f"#figure(image({S(pic)}, width: 90%, alt: {S(b.alt or '')}){cap})\n\n"
        if isinstance(b, EquationBlock):
            return self.equation(b.latex) + "\n\n"
        if isinstance(b, PageBreakBlock):
            return (
                "#colbreak()\n\n"
                if self.theme.page.columns == 2 and not is_slides(self.doc)
                else "#pagebreak()\n\n"
            )
        return ""

    # -- preamble -----------------------------------------------------------------------------------------
    def preamble(self, slides: bool) -> str:
        t, c, f, s = self.theme, self.theme.colors, self.theme.fonts, self.theme.sizes
        lang = self.doc.language.split("-")[0]
        rtl = self.ctx.rtl
        extra = "".join(f', "{name}"' for name in script_fonts(self.doc.language))
        body = (
            f'("{f.arabicBody}", "{f.body}"{extra})'
            if rtl
            else f'("{f.body}", "{f.arabicBody}"{extra})'
        )
        head = (
            f'("{f.arabicHeading}", "{f.heading}"{extra})'
            if rtl
            else f'("{f.heading}", "{f.arabicHeading}"{extra})'
        )
        m = t.page.margins
        direction = "rtl" if rtl else "ltr"
        if slides:
            page = f"#set page(width: 33.867cm, height: 19.05cm, margin: (x: 1.6cm, y: 1.3cm), fill: {rgb(t.slides.bg)})\n"
            text = f'#set text(font: {body}, size: {t.slides.bodySize}pt, fill: {rgb(t.slides.text)}, lang: "{lang}", dir: {direction})\n'
        else:
            footer = ""
            if t.doc.headerFooter:
                footer = (
                    f", header: context {{ if counter(page).get().first() > 1 [#text(size: {s.small}pt, fill: {rgb(c.muted)})[#{S(self.doc.title)} #h(1fr)]] }}"
                    f", footer: context [#text(size: {s.small}pt, fill: {rgb(c.muted)})[#h(1fr) {self.ctx.strings['page']} #counter(page).display() #h(1fr)]]"
                )
            page = f'#set page(paper: "{PAPER[t.page.size]}", margin: (top: {m[0]}mm, right: {m[1]}mm, bottom: {m[2]}mm, left: {m[3]}mm), fill: {rgb(c.bg)}{footer})\n'
            text = f'#set text(font: {body}, size: {s.body}pt, fill: {rgb(c.text)}, lang: "{lang}", dir: {direction})\n'
        out = page + text
        if slides:  # large text needs generous spacing; sizes are in em so they scale with the shrink-to-fit
            out += "#set par(leading: 0.55em, spacing: 0.9em, justify: false)\n#set list(spacing: 0.75em)\n#set enum(spacing: 0.75em)\n"
        else:
            out += f"#set par(leading: {round((s.lineHeight - 1) * s.body * 0.9, 2)}pt, spacing: {s.paragraphSpacing * 1.6}pt, justify: false)\n"
        out += f"#show raw: set text(font: ({S(f.mono)}, {S(f.body)}), size: 1em)\n"
        out += f"#show figure.caption: set text(size: {s.caption}pt, fill: {rgb(c.muted)})\n"
        out += f"#show quote.where(block: true): it => block(inset: (left: 12pt, y: 4pt), stroke: (left: 2pt + {rgb(c.accent)}))[#text(fill: {rgb(c.muted)}, it)]\n"
        out += f"#show heading: set text(font: {head}, fill: {rgb(c.heading)})\n"
        if t.doc.numberedHeadings and not slides:
            out += '#set heading(numbering: "1.1")\n'
        sizes = {1: s.h1, 2: s.h2, 3: s.h3}
        for lvl in (1, 2, 3):
            deco = ""
            if lvl == 1 and t.doc.headingStyle == "rule":
                deco = f"v(2pt); line(length: 100%, stroke: 1.2pt + {rgb(c.accent)}); "
            if lvl == 1 and t.doc.headingStyle == "bar":
                out += f'#show heading.where(level: 1): it => block(width: 100%, inset: (left: 10pt, y: 3pt), stroke: (left: 6pt + {rgb(c.accent)}), above: 1.4em, below: 0.8em)[#set text(size: {sizes[lvl]}pt, weight: "bold"); #it.body]\n'
            else:
                out += f'#show heading.where(level: {lvl}): it => {{ set text(size: {sizes[lvl]}pt, weight: "bold"); block(above: 1.3em, below: 0.7em)[#it]{"; " + deco if deco else ""} }}\n'
        out += f"#show link: set text(fill: {rgb(c.accent)})\n"
        return out


@RENDERERS.register("pdf", label="PDF", ext=".pdf", mime="application/pdf")
class PdfRenderer:
    def render(self, doc: Document, theme: Theme, ctx: RenderContext) -> bytes:
        w = TypstWriter(doc, theme, ctx)
        if ctx.rtl:
            ctx.warn(
                "Arabic text in this PDF displays correctly, but copying or searching it can be unreliable. Use Word or HTML to reuse the text."
            )
        src = _slides(w) if is_slides(doc) else _document(w)
        return compile_typst(src, ctx.workdir)


def _document(w: TypstWriter) -> str:
    doc, theme, ctx = w.doc, w.theme, w.ctx
    s = theme.sizes
    out = [w.preamble(False)]
    title_align = "center" if theme.doc.titleAlign == "center" else "start"
    head = (
        f'#align({title_align})[#text(size: {s.h1 * 1.6}pt, weight: "bold", fill: {rgb(theme.colors.heading)})[{T(doc.title)}]'
        + (
            f"\\ #v(4pt) #text(size: {s.h2}pt, fill: {rgb(theme.colors.muted)})[{T(doc.subtitle)}]"
            if doc.subtitle
            else ""
        )
        + (
            f"\\ #v(6pt) #text(size: {s.body}pt)[{T(ctx.strings['by'] + ' ' + ', '.join(doc.authors))}]"
            if doc.authors
            else ""
        )
        + "]\n\n"
    )
    if theme.doc.coverPage:
        out.append(f"#v(1fr)\n{head}#v(2fr)\n#pagebreak()\n")
    else:
        out.append(head)
    if theme.doc.toc:
        out.append(f"#outline(title: [{T(ctx.strings['contents'])}], depth: 3)\n#pagebreak()\n")
    two = theme.page.columns == 2
    if two:
        out.append("#columns(2, gutter: 12mm)[\n")
    for sec in doc.sections:
        out.append(f"#heading(level: {int(sec.level)})[{w.inline(sec.title)}]\n\n")
        for b in sec.blocks:
            out.append(w.block(b))
    refs = ctx.citations.bibliography
    if refs:
        out.append(f"#heading(level: 1, numbering: none)[{T(ctx.strings['references'])}]\n\n")
        for lab, r in zip(ctx.citations.labels, refs, strict=True):
            out.append(f"#par(hanging-indent: 1.5em)[{T((lab + ' ' if lab else '') + r)}]\n\n")
    if two:
        out.append("]\n")
    return "".join(out)


def _slide(w: TypstWriter, sec: Section, n: int, total: int) -> str:
    sl, c = w.theme.slides, w.theme.colors
    ctx = w.ctx
    layout = sec.layout or "title_bullets"
    chars = sum(len(b.plain_text()) for b in sec.blocks)
    scale = 1.0 if chars < 380 else max(0.6, 380 / chars) ** 0.8
    if chars > 900:
        ctx.warn(f"Slide {n} has a lot of text and was shrunk to fit.")
    body = "".join(w.block(b) for b in sec.blocks)
    title_color = rgb(sl.title)
    size = sl.titleSize
    bar = ""
    if sl.accentBar == "left":
        bar = f"#place(left + top, dx: -1.6cm, dy: -1.3cm, rect(width: 0.5cm, height: 19.05cm, fill: {rgb(sl.accent)}))\n"
    elif sl.accentBar == "top":
        bar = f"#place(left + top, dx: -1.6cm, dy: -1.3cm, rect(width: 100% + 3.2cm, height: 0.45cm, fill: {rgb(sl.accent)}))\n"
    footer = f"#place(right + bottom, dx: 1.2cm, dy: 0.9cm, text(size: 11pt, fill: {rgb(c.muted)})[{n} / {total}])\n"
    if layout in ("title", "section_header"):
        return (
            f"{bar}#align(horizon + {'center' if sl.titleAlign == 'center' or layout == 'title' else 'start'})[\n"
            f'  #text(size: {size * 1.5}pt, weight: "bold", fill: {rgb(sl.accent if sl.titleBlock else sl.title) if False else title_color if not sl.titleBlock else rgb(sl.accent)})[{w.inline(sec.title)}]\n'
            f"  #v(0.6cm)\n  #text(size: {sl.bodySize}pt, fill: {rgb(c.muted)})[{body}]\n]\n{footer}"
        )
    head = (
        f'#block(width: 100%, fill: {rgb(sl.accent)}, inset: (x: 1.6cm, y: 0.5cm), outset: (x: 1.6cm), above: 0pt)[#text(size: {size}pt, weight: "bold", fill: {title_color})[{w.inline(sec.title)}]]\n#v(0.5cm)\n'
        if sl.titleBlock
        else f'#text(size: {size}pt, weight: "bold", fill: {title_color})[{w.inline(sec.title)}]\n#v(0.35cm)\n'
    )
    inner = body
    if layout == "two_column":
        inner = f"#columns(2, gutter: 1cm)[{body}]"
    elif layout == "quote":
        inner = f'#align(horizon)[#set text(size: {sl.bodySize * 1.15}pt, style: "italic")\n{body}]'
    return f"{bar}{head}#block(width: 100%, height: 1fr, clip: true)[#set text(size: {sl.bodySize * scale}pt)\n{inner}]\n{footer}"


def _slides(w: TypstWriter) -> str:
    from scholardesk.render.typst_slides import TypstSlides

    doc = w.doc
    out = [w.preamble(True)]
    total = len(doc.sections)
    layouts = TypstSlides(w)
    for i, sec in enumerate(doc.sections, 1):
        if i > 1:
            out.append("#pagebreak()\n")
        out.append(layouts.render(sec, i, total) or _slide(w, sec, i, total))
    refs = w.ctx.citations.bibliography
    if refs:
        out.append(
            f'#pagebreak()\n#text(size: {w.theme.slides.titleSize}pt, weight: "bold", fill: {rgb(w.theme.slides.title)})[{T(w.ctx.strings["references"])}]\n#v(0.4cm)\n'
        )
        out.append(
            f"#set text(size: {w.theme.slides.bodySize * 0.55}pt)\n"
            + "".join(f"#par(hanging-indent: 1.2em)[{T(r)}]\n\n" for r in refs)
        )
    return "".join(out)
