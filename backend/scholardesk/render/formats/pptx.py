"""PowerPoint (.pptx) with python-pptx: 16:9, a real title placeholder on every slide (so the outline view and
screen readers work), native editable charts and tables, speaker notes, and text that is fitted to the slide:
shrunk first, split onto a continuation slide if it still does not fit."""

from __future__ import annotations

import io
from typing import Any

from lxml import etree
from pptx import Presentation
from pptx.chart.data import CategoryChartData, XyChartData
from pptx.dml.color import RGBColor
from pptx.enum.chart import XL_CHART_TYPE, XL_LEGEND_POSITION
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Inches, Pt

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
from scholardesk.docmodel.model import Document, Section
from scholardesk.render.layouts import read_slide
from scholardesk.render.pptx_layouts import Layouts
from scholardesk.render.registry import RENDERERS, RenderContext
from scholardesk.render.richtext import parse_inline
from scholardesk.themes import Theme

W, H = 13.333, 7.5  # inches
MIN_PT = 16
LINE = 1.28


def rgb(h: str) -> RGBColor:
    return RGBColor(int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16))


def estimate_height(lines: list[tuple[str, float]], width_in: float) -> float:
    """Inches needed for (text, size_pt) paragraphs: a conservative wrap estimate (0.55 em average glyph)."""
    total = 0.0
    for text, size in lines:
        per_line = max(8, int(width_in * 72 / (size * 0.55)))
        n = max(1, -(-len(text) // per_line))
        total += n * size * LINE / 72 + size * 0.45 / 72
    return total


class PptxBuilder:
    rgb = staticmethod(rgb)

    def __init__(self, doc: Document, theme: Theme, ctx: RenderContext) -> None:
        self.src, self.theme, self.ctx = doc, theme, ctx
        self.prs = Presentation()
        self.prs.slide_width, self.prs.slide_height = Inches(W), Inches(H)
        self.rtl = ctx.rtl
        self.count = 0
        self.parts = 0  # section dividers so far, for their "01", "02" numbers
        self.draw = Layouts(self)

    @property
    def styled(self) -> bool:
        """Template looks (D-024) add a kicker, a title rule or decoration; the older themes keep their slides."""
        sl = self.theme.slides
        return sl.kicker or sl.titleRule or sl.decor != "none"

    # -- low-level text helpers ------------------------------------------------------------------------------
    def font(
        self,
        run: Any,
        size: float,
        color: str,
        bold: bool = False,
        italic: bool = False,
        heading: bool = False,
        mono: bool = False,
    ) -> None:
        f = self.theme.fonts
        name = f.mono if mono else (f.heading if heading else f.body)
        cs = f.arabicHeading if heading else f.arabicBody
        run.font.size, run.font.bold, run.font.italic = Pt(size), bold, italic
        run.font.color.rgb = rgb(color)
        run.font.name = name
        rpr = run._r.get_or_add_rPr()
        for tag in ("a:cs",):
            el = rpr.find(qn(tag))
            if el is None:
                el = etree.SubElement(rpr, qn(tag))
            el.set("typeface", cs)

    def add_runs(self, p: Any, text: str, size: float, color: str, **kw: Any) -> None:
        for r in parse_inline(text):
            run = p.add_run()
            if r.cite:
                shown = self.ctx.citations.cite(r.cite)
                if shown == "[?]":
                    self.ctx.warn(f"A citation refers to an unknown source ({r.cite}).")
                run.text = shown
            else:
                run.text = r.text
            self.font(
                run,
                size,
                color,
                bold=kw.get("bold", False) or r.bold,
                italic=kw.get("italic", False) or r.italic,
                heading=kw.get("heading", False),
                mono=r.code,
            )

    def para_dir(self, p: Any) -> None:
        if self.rtl:
            ppr = p._p.get_or_add_pPr()
            ppr.set("rtl", "1")
            ppr.set("algn", "r")

    def bullet(self, p: Any, ordered: bool) -> None:
        ppr = p._p.get_or_add_pPr()
        ppr.set("marL", "380000")
        ppr.set("indent", "-380000")
        for tag in ("a:buNone", "a:buChar", "a:buAutoNum"):
            for old in ppr.findall(qn(tag)):
                ppr.remove(old)
        if ordered:
            bu = etree.SubElement(ppr, qn("a:buAutoNum"))
            bu.set("type", "arabicPeriod")
        else:
            bf = etree.SubElement(ppr, qn("a:buFont"))
            bf.set("typeface", "Arial")
            bu = etree.SubElement(ppr, qn("a:buChar"))
            bu.set("char", "•")

    # -- slide scaffolding ------------------------------------------------------------------------------------
    def new_slide(self, title: str, notes: str | None, layout: str) -> Any:
        sl = self.theme.slides
        slide = self.prs.slides.add_slide(self.prs.slide_layouts[0 if layout == "title" else 5])
        slide.background.fill.solid()
        slide.background.fill.fore_color.rgb = rgb(sl.bg)
        for ph in list(
            slide.placeholders
        ):  # keep only the title placeholder; we position our own content
            if ph.placeholder_format.idx not in (0,):
                ph._element.getparent().remove(ph._element)
        self.count += 1
        if self.styled:
            self.draw.decor(slide)
        if sl.accentBar == "left":
            self.rect(slide, 0, 0, 0.35, H, sl.accent)
        elif sl.accentBar == "top":
            self.rect(slide, 0, 0, W, 0.3, sl.accent)
        tp = slide.shapes.title
        if self.styled and layout not in ("title", "section_header") and not sl.titleBlock:
            from scholardesk.render.layouts import SlideContent

            self.draw.header(slide, SlideContent(layout, title, kicker=f"{self.count:02d}"))
        elif layout in ("title", "section_header"):
            tp.left, tp.top, tp.width, tp.height = (
                Inches(1),
                Inches(2.4),
                Inches(W - 2),
                Inches(1.8),
            )
            self.set_title(
                tp,
                title,
                sl.titleSize * 1.45,
                sl.accent if sl.titleBlock else sl.title,
                center=True,
            )
        elif sl.titleBlock:
            self.rect(slide, 0, 0, W, 1.35, sl.accent)
            tp.left, tp.top, tp.width, tp.height = (
                Inches(0.7),
                Inches(0.2),
                Inches(W - 1.4),
                Inches(1.0),
            )
            self.set_title(tp, title, sl.titleSize, sl.title)
        else:
            tp.left, tp.top, tp.width, tp.height = (
                Inches(0.8),
                Inches(0.45),
                Inches(W - 1.6),
                Inches(1.0),
            )
            self.set_title(tp, title, sl.titleSize, sl.title, center=(sl.titleAlign == "center"))
        if notes:
            slide.notes_slide.notes_text_frame.text = notes
        self.footer(slide)
        return slide

    def set_title(
        self, shape: Any, text: str, size: float, color: str, center: bool = False
    ) -> None:
        tf = shape.text_frame
        tf.clear()
        tf.word_wrap = True
        tf.vertical_anchor = MSO_ANCHOR.MIDDLE
        p = tf.paragraphs[0]
        p.alignment = PP_ALIGN.CENTER if center else (PP_ALIGN.RIGHT if self.rtl else PP_ALIGN.LEFT)
        self.add_runs(p, text, size, color, bold=True, heading=True)
        if not center:
            self.para_dir(p)

    def rect(self, slide: Any, x: float, y: float, w: float, h: float, color: str) -> Any:
        r = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(x), Inches(y), Inches(w), Inches(h))
        r.fill.solid()
        r.fill.fore_color.rgb = rgb(color)
        r.line.fill.background()
        r.shadow.inherit = False
        tree = slide.shapes._spTree
        tree.remove(r._element)
        tree.insert(2, r._element)  # behind everything else (index 0/1 are the group properties)
        return r

    def footer(self, slide: Any, color: str | None = None) -> None:
        x = 0.4 if self.rtl and self.styled else W - 1.6
        tb = slide.shapes.add_textbox(Inches(x), Inches(H - 0.55), Inches(1.2), Inches(0.35))
        p = tb.text_frame.paragraphs[0]
        p.alignment = PP_ALIGN.LEFT if self.rtl and self.styled else PP_ALIGN.RIGHT
        run = p.add_run()
        run.text = str(self.count)
        self.font(run, 11, color or self.theme.colors.muted)

    def blank(self, notes: str | None, decor: bool = True) -> Any:
        """A slide with only its title placeholder, the background and the theme's decoration. Layouts place the
        title themselves (it stays the real title, for the outline view and screen readers)."""
        slide = self.prs.slides.add_slide(self.prs.slide_layouts[5])
        slide.background.fill.solid()
        slide.background.fill.fore_color.rgb = rgb(self.theme.slides.bg)
        for ph in list(slide.placeholders):
            if ph.placeholder_format.idx != 0:
                ph._element.getparent().remove(ph._element)
        self.count += 1
        if decor:
            self.draw.decor(slide)
        if notes:
            slide.notes_slide.notes_text_frame.text = notes
        return slide

    # -- content -----------------------------------------------------------------------------------------------
    def text_items(self, blocks: list[Any]) -> list[tuple[str, str, bool, bool]]:
        """(kind, text, ordered, is_item) for the text-like blocks, flattened so they can be fitted and split."""
        out: list[tuple[str, str, bool, bool]] = []
        for b in blocks:
            if isinstance(b, BulletsBlock):
                out += [("bullet", i, b.ordered, True) for i in b.items]
            elif isinstance(b, (ParagraphBlock,)):
                out.append(("para", b.text, False, False))
            elif isinstance(b, HeadingBlock):
                out.append(("head", b.text, False, False))
            elif isinstance(b, QuoteBlock):
                out.append(("quote", b.text + (f" — {b.source}" if b.source else ""), False, False))
            elif isinstance(b, CalloutBlock):
                out.append(("para", f"{b.variant.capitalize()}: {b.text}", False, False))
            elif isinstance(b, EquationBlock):
                self.ctx.warn("Equations are shown as LaTeX text in PowerPoint exports.")
                out.append(("code", b.latex, False, False))
            elif isinstance(b, DiagramBlock):
                self.ctx.warn("Diagrams are shown as source in PowerPoint exports.")
                out.append(("code", b.mermaid, False, False))
            # pictures are placed by the layout (D-024), never flattened into text
        return out

    def fit(
        self, items: list[tuple[str, str, bool, bool]], width: float, height: float
    ) -> float | None:
        size = float(self.theme.slides.bodySize)
        while size >= MIN_PT:
            if estimate_height([(t, size) for _, t, _, _ in items], width - 0.5) <= height:
                return size
            size -= 2
        return None

    def add_text(
        self,
        slide: Any,
        items: list[tuple[str, str, bool, bool]],
        x: float,
        y: float,
        w: float,
        h: float,
        size: float,
        color: str | None = None,
    ) -> None:
        sl = self.theme.slides
        ink = color or sl.text
        tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
        tf = tb.text_frame
        tf.word_wrap = True
        first = True
        for kind, text, ordered, is_item in items:
            p = tf.paragraphs[0] if first else tf.add_paragraph()
            first = False
            p.space_after = Pt(size * 0.45)
            p.line_spacing = 1.05
            self.para_dir(p)
            if is_item:
                self.bullet(p, ordered)
            if kind == "head":
                self.add_runs(
                    p,
                    text,
                    size * 1.1,
                    color or (sl.title if not self.theme.slides.titleBlock else sl.text),
                    bold=True,
                    heading=True,
                )
            elif kind == "quote":
                self.add_runs(p, text, size * 1.1, ink, italic=True)
            elif kind == "code":
                run = p.add_run()
                run.text = text
                self.font(run, size * 0.8, ink, mono=True)
            else:
                self.add_runs(p, text, size, ink)

    def add_table(self, slide: Any, b: TableBlock, x: float, y: float, w: float, h: float) -> None:
        c = self.theme.colors
        rows, cols = 1 + len(b.rows), max(len(b.header), 1)
        shape = slide.shapes.add_table(
            rows, cols, Inches(x), Inches(y), Inches(w), Inches(min(h, 0.55 * rows))
        )
        tbl = shape.table
        size = max(MIN_PT, min(22, 380 // (rows + 6)))
        for j in range(cols):
            cell = tbl.cell(0, j)
            cell.fill.solid()
            cell.fill.fore_color.rgb = rgb(c.tableHeader)
            cell.text_frame.paragraphs[0].text = ""
            run = cell.text_frame.paragraphs[0].add_run()
            run.text = b.header[j] if j < len(b.header) else ""
            self.font(run, size, c.tableHeaderText, bold=True)
            self.para_dir(cell.text_frame.paragraphs[0])
        for i, row in enumerate(b.rows, 1):
            for j in range(cols):
                cell = tbl.cell(i, j)
                cell.fill.solid()
                cell.fill.fore_color.rgb = rgb(
                    c.tableStripe if i % 2 == 0 else self.theme.slides.bg
                )
                run = cell.text_frame.paragraphs[0].add_run()
                run.text = row[j] if j < len(row) else ""
                self.font(run, size, self.theme.slides.text)
                self.para_dir(cell.text_frame.paragraphs[0])

    def add_chart(self, slide: Any, b: ChartBlock, x: float, y: float, w: float, h: float) -> None:
        spec = b.chart
        palette = self.theme.colors.chart
        kind = {
            "bar": XL_CHART_TYPE.COLUMN_CLUSTERED,
            "line": XL_CHART_TYPE.LINE_MARKERS,
            "pie": XL_CHART_TYPE.PIE,
            "scatter": XL_CHART_TYPE.XY_SCATTER,
        }[spec.type]
        if spec.type == "scatter":
            data: Any = XyChartData()
            for s in spec.series:
                ser = data.add_series(s.name)
                for i, v in enumerate(s.values):
                    ser.add_data_point(i + 1, v)
        else:
            data = CategoryChartData()
            data.categories = spec.categories
            for s in spec.series[:1] if spec.type == "pie" else spec.series:
                data.add_series(s.name, s.values)
        gf = slide.shapes.add_chart(kind, Inches(x), Inches(y), Inches(w), Inches(h), data)
        ch = gf.chart
        text = self.theme.slides.text
        ch.font.size, ch.font.color.rgb, ch.font.name = Pt(14), rgb(text), self.theme.fonts.body
        ch.has_legend = len(spec.series) > 1 or spec.type == "pie"
        if ch.has_legend:
            ch.legend.position = XL_LEGEND_POSITION.BOTTOM
            ch.legend.include_in_layout = False
        if spec.title:
            ch.has_title = True
            ch.chart_title.text_frame.text = spec.title
            for r in ch.chart_title.text_frame.paragraphs[0].runs:
                self.font(r, 16, text, bold=True)
        else:
            ch.has_title = False
        plot = ch.plots[0]
        if spec.type == "pie":
            for i, pt in enumerate(plot.series[0].points):
                pt.format.fill.solid()
                pt.format.fill.fore_color.rgb = rgb(palette[i % len(palette)])
        else:
            for i, ser in enumerate(plot.series):
                col = rgb(palette[i % len(palette)])
                if spec.type == "bar":
                    ser.format.fill.solid()
                    ser.format.fill.fore_color.rgb = col
                else:
                    ser.format.line.color.rgb = col
                    ser.format.line.width = Pt(2.5)

    # -- one section -> one or more slides ------------------------------------------------------------------------
    def section(self, sec: Section, n: int, total: int) -> None:
        layout = sec.layout or "title_bullets"
        blocks = list(sec.blocks)
        sc = read_slide(sec, self.count + 1)
        d = self.draw
        has_visual = sc.chart is not None or sc.table is not None
        simple = {
            "image_full": d.image_full,
            "closing": d.closing,
            "statement": d.statement,
            "big_number": d.big_number,
            "kpis": d.kpis,
            "steps": d.steps,
            "cards": d.cards,
            "timeline": d.timeline,
            "agenda": d.agenda,
            "gallery": d.gallery,
        }
        if layout in simple and not has_visual:
            simple[layout](sc, sec.notes)
            if sc.overflow:
                self.ctx.warn(f"Slide {n} had more items than fit and continues on the next slide.")
                cont = read_slide(sec, self.count + 1)
                cont.title = f"{sec.title} {self.ctx.strings['continued']}"
                cont.items, cont.overflow, cont.text = sc.overflow[: len(sc.items) or 1], [], []
                simple[layout](cont, None)
            return
        if layout == "title" and (sc.images or self.styled):
            d.cover(sc, sec.notes)
            return
        if layout == "section_header":
            self.parts += 1
            sc.kicker = f"{self.parts:02d}"
        if layout == "section_header" and (sc.images or self.styled):
            d.section(sc, sec.notes)
            return
        if layout in ("quote",) and self.styled and not has_visual:
            d.statement(sc, sec.notes)
            return
        if layout == "image_text" and not has_visual:
            d.image_text(sc, sec.notes, blocks)
            return
        if layout == "two_column" and not has_visual:
            d.two_column(sc, sec.notes, blocks)
            return
        charts = [b for b in blocks if isinstance(b, ChartBlock)]
        tables = [b for b in blocks if isinstance(b, TableBlock)]
        items = self.text_items(blocks)
        self.emit(sec.title, items, charts, tables, sec.notes, layout, n, sc.images)

    def emit(
        self,
        title: str,
        items: list[tuple[str, str, bool, bool]],
        charts: list[ChartBlock],
        tables: list[TableBlock],
        notes: str | None,
        layout: str,
        n: int,
        images: list[ImageBlock] | None = None,
    ) -> None:
        slide = self.new_slide(title, notes, layout)
        top, bottom, left, right = 1.75, H - 0.7, 0.8, W - 0.8
        if layout in ("title", "section_header"):
            if items:
                self.add_text(slide, items, 1, 4.3, W - 2, 2.2, 22)
            return
        visual = bool(charts or tables or images)
        total_w = right - left
        text_w = (
            (total_w * 0.46 if visual else total_w) if items else 0.0
        )  # no text: the visual gets the whole width
        height = bottom - top
        if items:
            size = self.fit(items, text_w, height)
            if (
                size is None
            ):  # too much even at the minimum size: split the list across a continuation slide
                half = max(1, len(items) // 2)
                self.ctx.warn(f"Slide {n} had too much text and was split into two slides.")
                self.add_text(slide, items[:half], left, top, text_w, height, MIN_PT)
                cont = f"{title} {self.ctx.strings['continued']}"
                self.emit(cont, items[half:], [], [], None, layout, n)
                return
            if size < self.theme.slides.bodySize:
                self.ctx.warn(f"Slide {n} had a lot of text and was shrunk to fit.")
            self.add_text(slide, items, left, top, text_w, height, size)
        vx = left + text_w + (0.4 if items else 0)
        vw = right - vx
        if visual and vw < 1:
            vx, vw = left, total_w
        if charts:
            self.add_chart(slide, charts[0], vx, top, vw, height)
        elif tables:
            self.add_table(slide, tables[0], vx, top + 0.1, vw, height)
        elif images:
            self.draw.picture(
                slide,
                images[0],
                vx,
                top,
                vw,
                height,
                shape="rounded" if self.theme.slides.radius > 0 else "rect",
            )

    def build(self) -> bytes:
        doc, ctx = self.src, self.ctx
        total = len(doc.sections)
        for i, sec in enumerate(doc.sections, 1):
            self.section(sec, i, total)
        refs = ctx.citations.bibliography
        if refs:
            slide = self.new_slide(ctx.strings["references"], None, "title_bullets")
            self.add_text(
                slide,
                [
                    ("para", (lab + " " if lab else "") + r, False, False)
                    for lab, r in zip(ctx.citations.labels, refs, strict=True)
                ],
                0.8,
                1.75,
                W - 1.6,
                H - 2.4,
                max(MIN_PT, 14),
            )
        cp = self.prs.core_properties
        cp.title, cp.author, cp.language = (
            doc.title,
            ", ".join(doc.authors or []) or "ScholarDesk",
            doc.language,
        )
        out = io.BytesIO()
        self.prs.save(out)
        return out.getvalue()


@RENDERERS.register(
    "pptx",
    label="PowerPoint (.pptx)",
    ext=".pptx",
    mime="application/vnd.openxmlformats-officedocument.presentationml.presentation",
    kinds=("slides",),
)
class PptxRenderer:
    def render(self, doc: Document, theme: Theme, ctx: RenderContext) -> bytes:
        return PptxBuilder(doc, theme, ctx).build()
