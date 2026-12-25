"""Word (.docx) with python-docx. Styles come from the theme tokens (Heading 1-3, Normal, Caption, Quote…),
so the file stays editable in Word/LibreOffice. Arabic documents get real bidi paragraphs and runs."""

from __future__ import annotations

import io
from typing import Any

import docx
from docx.document import Document as DocxDocument
from docx.enum.section import WD_ORIENT
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Mm, Pt, RGBColor
from docx.text.paragraph import Paragraph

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
from scholardesk.docmodel.model import Document
from scholardesk.render.registry import RENDERERS, RenderContext
from scholardesk.render.richtext import parse_inline
from scholardesk.render.structure import section_numbers
from scholardesk.themes import Theme

PAGE_MM = {"a4": (210, 297), "us-letter": (215.9, 279.4)}


def rgb(h: str) -> RGBColor:
    return RGBColor(int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16))


def hex6(h: str) -> str:
    return h.lstrip("#").upper()


def set_fonts(rpr: Any, latin: str, cs: str) -> None:
    f = rpr.find(qn("w:rFonts"))
    if f is None:
        f = OxmlElement("w:rFonts")
        rpr.insert(0, f)
    for a in ("w:ascii", "w:hAnsi", "w:eastAsia"):
        f.set(qn(a), latin)
    f.set(qn("w:cs"), cs)


def shade(el: Any, fill: str) -> None:
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), hex6(fill))
    el.append(shd)


def para_border(p: Paragraph, side: str, color: str, size: int = 24, space: int = 6) -> None:
    ppr = p._p.get_or_add_pPr()
    bdr = ppr.find(qn("w:pBdr"))
    if bdr is None:
        bdr = OxmlElement("w:pBdr")
        ppr.append(bdr)
    b = OxmlElement(f"w:{side}")
    b.set(qn("w:val"), "single")
    b.set(qn("w:sz"), str(size))
    b.set(qn("w:space"), str(space))
    b.set(qn("w:color"), hex6(color))
    bdr.append(b)


def add_field(run: Any, instr: str) -> None:
    for kind, text in (
        ("begin", None),
        (None, instr),
        ("separate", None),
        (None, "1"),
        ("end", None),
    ):
        if kind:
            el = OxmlElement("w:fldChar")
            el.set(qn("w:fldCharType"), kind)
        elif text == instr:
            el = OxmlElement("w:instrText")
            el.set(qn("xml:space"), "preserve")
            el.text = instr
        else:
            el = OxmlElement("w:t")
            el.text = text
        run._r.append(el)


class DocxBuilder:
    def __init__(self, doc: Document, theme: Theme, ctx: RenderContext) -> None:
        self.src, self.theme, self.ctx = doc, theme, ctx
        self.d: DocxDocument = docx.Document()
        self.rtl = ctx.rtl
        self.fig = self.tab = 0
        self._setup()

    # -- styles --------------------------------------------------------------------------------------------
    @property
    def body_font(self) -> tuple[str, str]:
        f = self.theme.fonts
        return (f.body, f.arabicBody)

    @property
    def head_font(self) -> tuple[str, str]:
        f = self.theme.fonts
        return (f.heading, f.arabicHeading)

    def _style_font(
        self,
        style: Any,
        fonts: tuple[str, str],
        size: float,
        color: str,
        bold: bool | None = None,
        italic: bool | None = None,
    ) -> None:
        style.font.size = Pt(size)
        style.font.color.rgb = rgb(color)
        if bold is not None:
            style.font.bold = bold
        if italic is not None:
            style.font.italic = italic
        rpr = style.element.get_or_add_rPr()
        set_fonts(rpr, fonts[0], fonts[1])
        cs = OxmlElement("w:szCs")
        cs.set(qn("w:val"), str(int(size * 2)))
        rpr.append(cs)
        lang = OxmlElement("w:lang")
        lang.set(qn("w:val"), "en-US")
        lang.set(qn("w:bidi"), "ar-SA")
        rpr.append(lang)

    def _setup(self) -> None:
        t, s, c = self.theme, self.theme.sizes, self.theme.colors
        sec = self.d.sections[0]
        w, h = PAGE_MM[t.page.size]
        sec.page_width, sec.page_height, sec.orientation = Mm(w), Mm(h), WD_ORIENT.PORTRAIT
        sec.top_margin, sec.right_margin, sec.bottom_margin, sec.left_margin = (
            Mm(x) for x in t.page.margins
        )
        if self.rtl:
            sec._sectPr.append(OxmlElement("w:bidi"))
        if t.page.columns == 2:
            cols = OxmlElement("w:cols")
            cols.set(qn("w:num"), "2")
            cols.set(qn("w:space"), "567")
            sec._sectPr.append(cols)
        st = self.d.styles
        normal = st["Normal"]
        self._style_font(normal, self.body_font, s.body, c.text)
        normal.paragraph_format.space_after = Pt(s.paragraphSpacing)
        normal.paragraph_format.line_spacing = s.lineHeight
        for name, size in (("Heading 1", s.h1), ("Heading 2", s.h2), ("Heading 3", s.h3)):
            hs = st[name]
            self._style_font(hs, self.head_font, size, c.heading, bold=True)
            hs.paragraph_format.space_before = Pt(size * 0.9)
            hs.paragraph_format.space_after = Pt(size * 0.35)
            hs.paragraph_format.keep_with_next = True
        self._style_font(st["Title"], self.head_font, s.h1 * 1.6, c.heading, bold=True)
        self._style_font(st["Subtitle"], self.head_font, s.h2, c.muted, bold=False)
        self._style_font(
            st["Caption"], self.body_font, s.caption, c.muted, bold=False, italic=False
        )
        self._style_font(st["Quote"], self.body_font, s.body, c.muted, italic=True)
        for name in ("List Bullet", "List Number"):
            self._style_font(st[name], self.body_font, s.body, c.text)
        # Word's Title style carries a blue rule; recolour it with the theme accent
        for old in st["Title"].element.get_or_add_pPr().findall(qn("w:pBdr")):
            for side in old:
                side.set(qn("w:color"), hex6(c.accent))
        # heading 1 decoration from the theme
        h1 = st["Heading 1"].element.get_or_add_pPr()
        style = t.doc.headingStyle
        if style in ("rule", "bar"):
            bdr = OxmlElement("w:pBdr")
            side = OxmlElement("w:bottom" if style == "rule" else "w:left")
            side.set(qn("w:val"), "single")
            side.set(qn("w:sz"), "12" if style == "rule" else "48")
            side.set(qn("w:space"), "4")
            side.set(qn("w:color"), hex6(c.accent))
            bdr.append(side)
            h1.append(bdr)
        # document properties
        cp = self.d.core_properties
        cp.title, cp.language = self.src.title, self.src.language
        cp.author = ", ".join(self.src.authors or []) or "ScholarDesk"
        # footer: page number
        if t.doc.headerFooter:
            p = sec.footer.paragraphs[0]
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            r = p.add_run(f"{self.ctx.strings['page']} ")
            r.font.size = Pt(s.small)
            r.font.color.rgb = rgb(c.muted)
            r2 = p.add_run()
            r2.font.size = Pt(s.small)
            r2.font.color.rgb = rgb(c.muted)
            add_field(r2, "PAGE")
            if self.rtl:
                p._p.get_or_add_pPr().append(OxmlElement("w:bidi"))

    # -- inline & paragraphs ---------------------------------------------------------------------------
    def bidi(self, p: Paragraph) -> Paragraph:
        if self.rtl:
            ppr = p._p.get_or_add_pPr()
            ppr.insert(0, OxmlElement("w:bidi"))
            p.alignment = (
                WD_ALIGN_PARAGRAPH.LEFT
            )  # in a bidi paragraph, "left" means start (the right edge)
        return p

    def runs(
        self,
        p: Paragraph,
        text: str,
        *,
        size: float | None = None,
        color: str | None = None,
        bold: bool = False,
        italic: bool = False,
    ) -> None:
        for r in parse_inline(text):
            if r.cite:
                shown = self.ctx.citations.cite(r.cite)
                if shown == "[?]":
                    self.ctx.warn(f"A citation refers to an unknown source ({r.cite}).")
                run = p.add_run(shown)
            else:
                run = p.add_run(r.text)
            run.bold = bold or r.bold or None
            run.italic = italic or r.italic or None
            if r.code:
                set_fonts(run._r.get_or_add_rPr(), self.theme.fonts.mono, self.theme.fonts.mono)
                run.font.size = Pt((size or self.theme.sizes.body) * 0.92)
            elif size:
                run.font.size = Pt(size)
            if color:
                run.font.color.rgb = rgb(color)
            if self.rtl:
                run._r.get_or_add_rPr().append(OxmlElement("w:rtl"))

    def paragraph(self, text: str, style: str | None = None, **kw: Any) -> Paragraph:
        p = self.d.add_paragraph(style=style)
        self.bidi(p)
        self.runs(p, text, **kw)
        return p

    # -- blocks -------------------------------------------------------------------------------------------
    def block(self, b: Any) -> None:
        c, s = self.theme.colors, self.theme.sizes
        if isinstance(b, ParagraphBlock):
            self.paragraph(b.text)
        elif isinstance(b, HeadingBlock):
            self.paragraph(b.text, style=f"Heading {min(3, int(b.level) + 1)}")
        elif isinstance(b, BulletsBlock):
            for item in b.items:
                self.paragraph(item, style="List Number" if b.ordered else "List Bullet")
        elif isinstance(b, QuoteBlock):
            p = self.paragraph(b.text, style="Quote")
            para_border(p, "left" if not self.rtl else "right", c.accent, 18, 8)
            if b.source:
                self.paragraph("— " + b.source, size=s.small, color=c.muted)
        elif isinstance(b, CalloutBlock):
            p = self.d.add_paragraph()
            self.bidi(p)
            ppr = p._p.get_or_add_pPr()
            shade(ppr, getattr(c.callout, b.variant))
            para_border(p, "left" if not self.rtl else "right", c.accent, 24, 8)
            p.paragraph_format.left_indent = Mm(2)
            p.paragraph_format.right_indent = Mm(2)
            self.runs(p, f"{b.variant.capitalize()}: ", bold=True)
            self.runs(p, b.text)
        elif isinstance(b, TableBlock):
            self.table(b)
        elif isinstance(b, ChartBlock):
            self.picture(b)
        elif isinstance(b, DiagramBlock):
            self.ctx.warn("Diagrams are shown as source in Word exports.")
            p = self.d.add_paragraph()
            shade(p._p.get_or_add_pPr(), c.codeBg)
            run = p.add_run(b.mermaid)
            set_fonts(run._r.get_or_add_rPr(), self.theme.fonts.mono, self.theme.fonts.mono)
            run.font.size = Pt(s.body * 0.85)
            if b.caption:
                self.caption(b.caption, "figure")
        elif isinstance(b, ImageBlock):
            self.image(b)
        elif isinstance(b, EquationBlock):
            self.ctx.warn("Equations are shown as LaTeX text in Word exports.")
            p = self.d.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            run = p.add_run(b.latex)
            run.italic = True
            set_fonts(run._r.get_or_add_rPr(), self.theme.fonts.mono, self.theme.fonts.mono)
        elif isinstance(b, PageBreakBlock):
            self.d.add_paragraph().add_run().add_break(WD_BREAK.PAGE)

    def caption(self, text: str, kind: str) -> None:
        if kind == "table":
            self.tab += 1
            label = f"{self.ctx.strings['table']} {self.tab}: "
        else:
            self.fig += 1
            label = f"{self.ctx.strings['figure']} {self.fig}: "
        p = self.d.add_paragraph(style="Caption")
        self.bidi(p)
        if kind != "table":
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.add_run(label + text)

    def table(self, b: TableBlock) -> None:
        c = self.theme.colors
        if b.caption:
            self.caption(b.caption, "table")
        cols = max(len(b.header), 1)
        t = self.d.add_table(rows=1 + len(b.rows), cols=cols)
        t.style = "Table Grid"
        t.alignment = WD_TABLE_ALIGNMENT.CENTER
        if self.rtl:
            t._tbl.tblPr.append(OxmlElement("w:bidiVisual"))
        borders = OxmlElement("w:tblBorders")
        for side in ("top", "left", "bottom", "right", "insideH", "insideV"):
            e = OxmlElement(f"w:{side}")
            e.set(qn("w:val"), "single")
            e.set(qn("w:sz"), "4")
            e.set(qn("w:color"), hex6(c.rule))
            borders.append(e)
        t._tbl.tblPr.append(borders)
        for j in range(cols):
            cell = t.rows[0].cells[j]
            cell.text = ""
            p = cell.paragraphs[0]
            self.bidi(p)
            run = p.add_run(b.header[j] if j < len(b.header) else "")
            run.bold = True
            run.font.color.rgb = rgb(c.tableHeaderText)
            shade(cell._tc.get_or_add_tcPr(), c.tableHeader)
        for i, row in enumerate(b.rows, 1):
            for j in range(cols):
                cell = t.rows[i].cells[j]
                cell.text = ""
                self.bidi(cell.paragraphs[0])
                cell.paragraphs[0].add_run(row[j] if j < len(row) else "")
                if i % 2 == 0:
                    shade(cell._tc.get_or_add_tcPr(), c.tableStripe)
        trpr = t.rows[0]._tr.get_or_add_trPr()
        trpr.append(OxmlElement("w:tblHeader"))  # repeat the header row on every page
        self.d.add_paragraph()

    def picture(self, b: ChartBlock) -> None:
        png = self.ctx.charts.render(b.chart, "png", dpi=200)
        p = self.d.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        pic = p.add_run().add_picture(io.BytesIO(png), width=Inches(6))
        alt = b.caption or b.chart.title or self.ctx.strings["chart"]
        pic._inline.docPr.set("descr", alt)
        pic._inline.docPr.set("title", b.chart.title or "")
        if b.caption:
            self.caption(b.caption, "figure")

    def image(self, b: ImageBlock) -> None:
        """A picture at the text width (smaller pictures keep their size), with alt text and a numbered caption."""
        asset = self.ctx.asset(b.assetId)
        if asset is None:
            if b.assetId:
                self.ctx.warn("A picture could not be found and is shown as a placeholder.")
            self.paragraph(
                f"[{b.alt or self.ctx.strings['image']}]",
                italic=True,
                color=self.theme.colors.muted,
            )
        else:
            m = self.theme.page.margins
            page_w = (210 if self.theme.page.size == "a4" else 215.9) - m[1] - m[3]
            width_in = min(page_w / 25.4 / max(1, self.theme.page.columns), asset.width / 150)
            p = self.d.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            pic = p.add_run().add_picture(str(asset.path), width=Inches(width_in))
            pic._inline.docPr.set("descr", b.alt or b.caption or "")
        if b.caption:
            self.caption(b.caption, "figure")

    # -- whole document ------------------------------------------------------------------------------------
    def build(self) -> bytes:
        t, doc, ctx = self.theme, self.src, self.ctx
        nums = section_numbers(doc) if t.doc.numberedHeadings else None
        title_p = self.d.add_paragraph(style="Title")
        if t.doc.coverPage:
            title_p.paragraph_format.space_before = Pt(
                230
            )  # sit the title in the upper-middle of the cover page
        self.bidi(title_p)
        title_p.add_run(doc.title)
        if t.doc.titleAlign == "center":
            title_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        if doc.subtitle:
            sp = self.d.add_paragraph(style="Subtitle")
            self.bidi(sp)
            sp.add_run(doc.subtitle)
            if t.doc.titleAlign == "center":
                sp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        if doc.authors:
            self.paragraph(f"{ctx.strings['by']} {', '.join(doc.authors)}")
        if t.doc.coverPage:
            self.d.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
        if t.doc.toc:
            self.d.add_paragraph(ctx.strings["contents"], style="Heading 1")
            for i, s in enumerate(doc.sections):
                p = self.d.add_paragraph()
                self.bidi(p)
                p.paragraph_format.left_indent = Mm(6 * (int(s.level) - 1))
                p.add_run(f"{nums[i] + '  ' if nums else ''}{s.title}")
            self.d.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
        for i, s in enumerate(doc.sections):
            hp = self.d.add_paragraph(style=f"Heading {min(3, int(s.level))}")
            self.bidi(hp)
            hp.add_run((nums[i] + "  " if nums else "") + s.title)
            for b in s.blocks:
                self.block(b)
        refs = ctx.citations.bibliography
        if refs:
            self.d.add_paragraph(ctx.strings["references"], style="Heading 1")
            for lab, r in zip(ctx.citations.labels, refs, strict=True):
                p = self.d.add_paragraph()
                self.bidi(p)
                p.paragraph_format.left_indent = Mm(8)
                p.paragraph_format.first_line_indent = Mm(-8)
                p.add_run(f"{lab} {r}" if lab else r)
        out = io.BytesIO()
        self.d.save(out)
        return out.getvalue()


@RENDERERS.register(
    "docx",
    label="Word (.docx)",
    ext=".docx",
    mime="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    kinds=(
        "report",
        "essay",
        "cv",
        "letter",
        "notes",
        "lesson_plan",
        "proposal",
        "minutes",
        "custom",
    ),
)
class DocxRenderer:
    def render(self, doc: Document, theme: Theme, ctx: RenderContext) -> bytes:
        return DocxBuilder(doc, theme, ctx).build()
