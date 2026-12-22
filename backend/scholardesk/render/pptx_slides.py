"""Slides in PowerPoint (D-027): paints what `compose.py` placed with real, editable PowerPoint objects. The title is
the slide's title placeholder (outline view, screen readers), charts and tables are native, pictures are cropped and
never stretched."""

from __future__ import annotations

import math
from typing import Any

from lxml import etree
from pptx import Presentation
from pptx.chart.data import CategoryChartData, XyChartData
from pptx.dml.color import RGBColor
from pptx.enum.chart import XL_CHART_TYPE, XL_LEGEND_POSITION, XL_TICK_MARK
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Inches, Pt

from scholardesk.docmodel.blocks import ChartBlock, ChartSpec
from scholardesk.render.charts import value_axis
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
from scholardesk.render.measure import ascent, isolate, natural_height
from scholardesk.render.registry import RenderContext
from scholardesk.render.richtext import parse_inline
from scholardesk.themes import Theme

ANCHOR = {"top": MSO_ANCHOR.TOP, "middle": MSO_ANCHOR.MIDDLE, "bottom": MSO_ANCHOR.BOTTOM}


def rgb(h: str) -> RGBColor:
    return RGBColor(int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16))


def _rgb_el(parent: Any, color: str, alpha: float | None = None) -> Any:
    clr = etree.SubElement(parent, qn("a:srgbClr"))
    clr.set("val", color.lstrip("#").upper())
    if alpha is not None and alpha < 1:
        a = etree.SubElement(clr, qn("a:alpha"))
        a.set("val", str(int(alpha * 100000)))
    return clr


def _plain(shape: Any) -> None:
    """Drop the shape's link to the Office theme's style, which adds a shadow in some programs."""
    style = shape._element.find(qn("p:style"))
    if style is not None:
        shape._element.remove(style)


def _set_adj(pic: Any, name: str, val: int) -> None:
    geom = pic._element.spPr.find(qn("a:prstGeom"))
    av = geom.find(qn("a:avLst"))
    if av is None:
        av = etree.SubElement(geom, qn("a:avLst"))
    for old in av.findall(qn("a:gd")):
        av.remove(old)
    gd = etree.SubElement(av, qn("a:gd"))
    gd.set("name", name)
    gd.set("fmla", f"val {val}")


class PptxSlides:
    def __init__(self, theme: Theme, ctx: RenderContext) -> None:
        self.theme, self.ctx, self.rtl = theme, ctx, ctx.rtl
        self.look = Look(theme)
        self.composer = Composer(theme, ctx)
        self.ruler = self.composer.ruler
        self.prs = Presentation()
        self.prs.slide_width, self.prs.slide_height = Inches(W), Inches(H)

    def deck(self) -> Any:
        for s in self.composer.deck():
            self.add(s)
        return self.prs

    def add(self, s: Slide) -> None:
        slide = self.prs.slides.add_slide(self.prs.slide_layouts[5])
        slide.background.fill.solid()
        slide.background.fill.fore_color.rgb = rgb(s.bg)
        for ph in list(
            slide.placeholders
        ):  # keep only the title; everything else is placed by the composer
            if ph.placeholder_format.idx != 0:
                ph._element.getparent().remove(ph._element)
        for x in s.els:
            self.element(slide, x)
        if s.notes:
            slide.notes_slide.notes_text_frame.text = s.notes

    def element(self, slide: Any, x: El) -> None:
        if isinstance(x, Text):
            self.text(slide, x)
        elif isinstance(x, Shape):
            self.draw(slide, x)
        elif isinstance(x, Picture):
            self.picture(slide, x)
        elif isinstance(x, Chart):
            self.add_chart(slide, x.block, x.x, x.y, x.w, x.h)
        elif isinstance(x, Table):
            self.table(slide, x)

    # -- text -----------------------------------------------------------------------------------------------------
    def font(
        self, run: Any, size: float, color: str, *, bold: bool = False, italic: bool = False,
        heading: bool = False, mono: bool = False,
    ) -> None:  # fmt: skip
        f = self.theme.fonts
        run.font.size, run.font.bold, run.font.italic = Pt(size), bold, italic
        run.font.color.rgb = rgb(color)
        run.font.name = f.mono if mono else (f.heading if heading else f.body)
        rpr = run._r.get_or_add_rPr()
        cs = rpr.find(qn("a:cs"))
        if cs is None:
            cs = etree.SubElement(rpr, qn("a:cs"))
        cs.set("typeface", f.arabicHeading if heading else f.arabicBody)

    def runs(self, par: Any, p: Para, size: float, color: str) -> None:
        if p.kind in ("code", "equation"):
            what = (
                "Equations are shown as LaTeX text"
                if p.kind == "equation"
                else "Diagrams are shown as source"
            )
            self.ctx.warn(f"{what} in PowerPoint exports.")
            run = par.add_run()
            run.text = p.text
            self.font(run, size, color, mono=True)
            return
        for r in parse_inline(p.text):
            run = par.add_run()
            run.text = r.text
            if r.cite:
                run.text = self.ctx.citations.cite(r.cite)
                if run.text == "[?]":
                    self.ctx.warn(f"A citation refers to an unknown source ({r.cite}).")
            self.font(
                run,
                size,
                color,
                bold=p.bold or r.bold,
                italic=p.italic or r.italic,
                heading=p.heading,
                mono=r.code,
            )

    def align(self, par: Any, align: str) -> None:
        if align == "center":
            par.alignment = PP_ALIGN.CENTER
        else:
            par.alignment = PP_ALIGN.RIGHT if (align == "end") != self.rtl else PP_ALIGN.LEFT
        if self.rtl:
            par._p.get_or_add_pPr().set("rtl", "1")

    def marker(self, par: Any, p: Para, size: float, color: str) -> None:
        ppr = par._p.get_or_add_pPr()
        indent = int(1.3 * size * 12700)
        ppr.set("marL", str(indent))
        ppr.set("indent", str(-indent))
        _rgb_el(etree.SubElement(ppr, qn("a:buClr")), color)
        if p.kind == "number":
            bu = etree.SubElement(ppr, qn("a:buAutoNum"))
            bu.set("type", "arabicPeriod")
            if p.n > 1:
                bu.set("startAt", str(p.n))
        else:
            etree.SubElement(ppr, qn("a:buFont")).set("typeface", "Arial")
            etree.SubElement(ppr, qn("a:buChar")).set("char", "•")

    def text(self, slide: Any, t: Text) -> None:
        if t.role == "title":
            box = slide.shapes.title
            tree = slide.shapes._spTree
            tree.remove(box._element)
            tree.append(box._element)  # in front of the pictures and shapes drawn before it
            box.left, box.top, box.width, box.height = (Inches(v) for v in (t.x, t.y, t.w, t.h))
        else:
            box = slide.shapes.add_textbox(*(Inches(v) for v in (t.x, t.y, t.w, t.h)))
        if t.anchor == "top" and t.paras and self.ruler.lh == 1.25:
            # tight line spacing pulls PowerPoint's first line up; the other formats centre it in its line
            p = t.paras[0]
            family = self.ruler.heading if p.heading else self.ruler.body
            own = natural_height(family)
            lift = (p.lh - own) / 2 + ascent(family) - ascent(family) * p.lh / own
            box.top = Inches(t.y + max(0.0, lift) * t.size * p.scale / 72)
        tf = box.text_frame
        tf.clear()
        tf.word_wrap = True
        tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
        tf.vertical_anchor = ANCHOR[t.anchor]
        self.fill(tf, t.paras, t.size, t.color, t.align, t.gap, t.marker)
        if t.caps:
            for par in tf.paragraphs:
                for run in par.runs:
                    run._r.get_or_add_rPr().set("cap", "all")

    def spacing(self, lh: float, size: float, heading: bool) -> Any:
        """Line height as a share of the font's own, which follows when someone changes the size in PowerPoint.
        Arabic, Hindi and CJK lines mix fonts of very different heights, so they get a fixed height instead."""
        if self.ruler.lh != 1.25:
            return Pt(round(lh * size, 1))
        return round(lh / natural_height(self.ruler.heading if heading else self.ruler.body), 3)

    def fill(
        self,
        tf: Any,
        paras: list[Para],
        size: float,
        color: str,
        align: str,
        gap: float,
        marker: str | None,
    ) -> None:
        for i, p in enumerate(paras):
            par = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
            self.align(par, align)
            par.line_spacing = self.spacing(p.lh, size * p.scale, p.heading)
            par.space_after = Pt(0)
            par.space_before = Pt(
                0 if i == 0 else round((gap if p.space is None else p.space) * size, 1)
            )
            if p.kind in ("bullet", "number"):
                self.marker(par, p, size, marker or color)
            self.runs(par, p, round(size * p.scale, 1), p.color or color)

    # -- shapes and pictures ------------------------------------------------------------------------------------------
    def draw(self, slide: Any, x: Shape) -> None:
        fill = x.fill or "#000000"
        if x.kind == "line":
            self.line(slide, x.x, x.y, x.x + x.w, x.y + x.h, x.line or "#000000", x.line_w, x.alpha)
        elif x.kind == "scrim":
            self.gradient(
                self.shape(slide, MSO_SHAPE.RECTANGLE, x.x, x.y, x.w, x.h, fill),
                fill,
                0.05,
                x.alpha,
            )
        elif x.kind == "quarter":
            self.quarter(slide, W, H, x.w, fill, 180)
        elif x.kind == "grid":
            step = W / 16
            for i in range(1, 16):
                self.line(slide, i * step, 0, i * step, H, fill, 0.5, x.alpha)
            for j in range(1, 9):
                self.line(slide, 0, j * step, W, j * step, fill, 0.5, x.alpha)
        elif x.kind == "dots":
            for i in range(7):
                for j in range(5):
                    self.shape(
                        slide,
                        MSO_SHAPE.OVAL,
                        x.x + i * 0.24,
                        x.y + j * 0.24,
                        0.07,
                        0.07,
                        fill,
                        alpha=x.alpha,
                    )
        else:
            kind = MSO_SHAPE.OVAL if x.kind == "oval" else MSO_SHAPE.RECTANGLE
            self.shape(
                slide,
                kind,
                x.x,
                x.y,
                x.w,
                x.h,
                x.fill,
                line=x.line,
                line_w=x.line_w,
                alpha=x.alpha,
                radius=x.radius,
            )

    def shape(
        self,
        slide: Any,
        kind: Any,
        x: float,
        y: float,
        w: float,
        h: float,
        fill: str | None,
        *,
        line: str | None = None,
        line_w: float = 1.0,
        alpha: float | None = None,
        radius: float = 0,
    ) -> Any:
        if kind == MSO_SHAPE.RECTANGLE and radius > 0:
            kind = MSO_SHAPE.ROUNDED_RECTANGLE
        sp = slide.shapes.add_shape(kind, Inches(x), Inches(y), Inches(w), Inches(h))
        if kind == MSO_SHAPE.ROUNDED_RECTANGLE:
            sp.adjustments[0] = min(0.5, (radius / 72) / max(0.01, min(w, h)))
        sp.shadow.inherit = False
        if fill is None:
            sp.fill.background()
        else:
            self.solid(sp, fill, alpha)
        if line is None:
            sp.line.fill.background()
        else:
            sp.line.color.rgb = rgb(line)
            sp.line.width = Pt(line_w)
        if sp.has_text_frame:
            sp.text_frame.text = ""
        _plain(sp)
        return sp

    def solid(self, sp: Any, color: str, alpha: float | None = None) -> None:
        sp.fill.solid()
        sp.fill.fore_color.rgb = rgb(color)
        if alpha is not None and alpha < 1:
            clr = sp.fill._xPr.find(qn("a:solidFill")).find(qn("a:srgbClr"))
            a = etree.SubElement(clr, qn("a:alpha"))
            a.set("val", str(int(alpha * 100000)))

    def gradient(self, sp: Any, color: str, a0: float, a1: float, angle: int = 90) -> None:
        """Replace a shape's fill with a two-stop gradient of one colour from alpha a0 to a1."""
        sppr = sp._element.spPr
        for tag in ("a:noFill", "a:solidFill", "a:gradFill"):
            for el in sppr.findall(qn(tag)):
                sppr.remove(el)
        grad = etree.Element(qn("a:gradFill"))
        grad.set("rotWithShape", "1")
        lst = etree.SubElement(grad, qn("a:gsLst"))
        for pos, a in ((0, a0), (100000, a1)):
            gs = etree.SubElement(lst, qn("a:gs"))
            gs.set("pos", str(pos))
            _rgb_el(gs, color, a)
        lin = etree.SubElement(grad, qn("a:lin"))
        lin.set("ang", str(angle * 60000))
        lin.set("scaled", "0")
        geom = sppr.find(qn("a:prstGeom"))
        (geom.addnext(grad) if geom is not None else sppr.insert(0, grad))

    def line(
        self,
        slide: Any,
        x1: float,
        y1: float,
        x2: float,
        y2: float,
        color: str,
        width: float = 1.0,
        alpha: float | None = None,
    ) -> Any:
        conn = slide.shapes.add_connector(1, Inches(x1), Inches(y1), Inches(x2), Inches(y2))
        conn.line.color.rgb = rgb(color)
        conn.line.width = Pt(width)
        if alpha is not None and alpha < 1:
            ln = conn.line._get_or_add_ln()
            clr = ln.find(qn("a:solidFill")).find(qn("a:srgbClr"))
            a = etree.SubElement(clr, qn("a:alpha"))
            a.set("val", str(int(alpha * 100000)))
        _plain(conn)
        return conn

    def quarter(self, slide: Any, cx: float, cy: float, r: float, color: str, start: float) -> Any:
        """A quarter disc centred on (cx, cy), drawn as a freeform (start angle in degrees)."""
        pts = [(cx, cy)] + [
            (
                cx + r * math.cos(math.radians(start + 90 * i / 24)),
                cy + r * math.sin(math.radians(start + 90 * i / 24)),
            )
            for i in range(25)
        ]
        if self.rtl:
            pts = [(W - x, y) for x, y in pts]
        scale = 914400
        fb = slide.shapes.build_freeform(int(pts[0][0] * scale), int(pts[0][1] * scale), scale=1.0)
        fb.add_line_segments([(int(x * scale), int(y * scale)) for x, y in pts[1:]], close=True)
        sp = fb.convert_to_shape()
        self.solid(sp, color)
        sp.line.fill.background()
        _plain(sp)
        return sp

    def picture(self, slide: Any, x: Picture) -> None:
        img = x.image
        asset = self.ctx.asset(img.assetId) if img is not None else None
        if asset is None:
            if img is not None and img.assetId:
                self.ctx.warn("A picture could not be found and is shown as a placeholder.")
            ph = self.shape(slide, MSO_SHAPE.RECTANGLE, x.x, x.y, x.w, x.h, x.fill, radius=x.radius)
            tf = ph.text_frame
            tf.word_wrap = True
            tf.vertical_anchor = MSO_ANCHOR.MIDDLE
            label = img.alt if img is not None and img.alt else self.ctx.strings["image"]
            self.fill(tf, [Para(f"▣  {label}")], 14, x.ink, "center", 0, None)
            return
        pic = slide.shapes.add_picture(str(asset.path), *(Inches(v) for v in (x.x, x.y, x.w, x.h)))
        have, want = asset.width / max(1, asset.height), x.w / max(0.01, x.h)
        if have > want:
            pic.crop_left = pic.crop_right = (1 - want / have) / 2
        elif have < want:
            pic.crop_top = pic.crop_bottom = (1 - have / want) / 2
        if x.shape == "circle":
            pic.auto_shape_type = MSO_SHAPE.OVAL
        elif x.shape == "arch":
            pic.auto_shape_type = MSO_SHAPE.ROUND_2_SAME_RECTANGLE
            _set_adj(pic, "adj1", 50000)
        elif x.shape == "rounded" and x.radius > 0:
            pic.auto_shape_type = MSO_SHAPE.ROUNDED_RECTANGLE
            _set_adj(pic, "adj", int(min(0.5, (x.radius / 72) / max(0.01, min(x.w, x.h))) * 100000))
        pic._element.nvPicPr.cNvPr.set("descr", (img.alt or img.caption or "") if img else "")

    # -- tables and charts ----------------------------------------------------------------------------------------------
    def table(self, slide: Any, x: Table) -> None:
        look, b = self.look, x.block
        frame = slide.shapes.add_table(
            len(x.rows), len(x.cols), Inches(x.x), Inches(x.y), Inches(x.w), Inches(x.h)
        )
        tbl = frame.table
        tbl.horz_banding = False
        if self.rtl:
            tbl._tbl.tblPr.set("rtl", "1")
        for j, v in enumerate(x.cols):
            tbl.columns[j].width = Inches(v)
        for i, v in enumerate(x.rows):
            tbl.rows[i].height = Inches(v)
        for i, row in enumerate([b.header, *b.rows]):
            for j, text in enumerate(row):
                cell = tbl.cell(i, j)
                cell.margin_left = cell.margin_right = Inches(0.16)
                cell.margin_top = cell.margin_bottom = 0
                cell.vertical_anchor = MSO_ANCHOR.MIDDLE
                cell.fill.solid()
                cell.fill.fore_color.rgb = rgb(
                    look.head_bg if i == 0 else look.stripe if i % 2 == 0 else look.bg
                )
                _cell_lines(cell, look.faint)
                par = cell.text_frame.paragraphs[0]
                self.align(par, "end" if x.numeric[j] else "start")
                par.line_spacing = self.spacing(self.ruler.lh, x.size, False)
                run = par.add_run()
                run.text = isolate(text) if self.rtl else text
                self.font(run, x.size, look.head_ink if i == 0 else look.text, bold=i == 0)

    def axes(self, ch: Any, spec: ChartSpec) -> None:
        """Hairline grid, quiet labels and the same scale as the other formats."""
        value, category = ch.value_axis, ch.category_axis
        value.has_major_gridlines = True
        value.major_gridlines.format.line.color.rgb = rgb(self.look.faint)
        value.major_gridlines.format.line.width = Pt(0.6)
        value.format.line.fill.background()
        category.format.line.color.rgb = rgb(self.look.faint)
        for axis in (value, category):
            axis.major_tick_mark = XL_TICK_MARK.NONE
            axis.tick_labels.font.size, axis.tick_labels.font.color.rgb = (
                Pt(16),
                rgb(self.look.soft),
            )
        if scale := value_axis(spec):
            value.minimum_scale, value.maximum_scale, value.major_unit = scale
        for axis, label in ((value, spec.yLabel), (category, spec.xLabel)):
            axis.has_title = bool(label)
            if label:
                axis.axis_title.text_frame.text = label
                for r in axis.axis_title.text_frame.paragraphs[0].runs:
                    self.font(r, 16, self.look.text)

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
        text = self.look.text
        ch.font.size, ch.font.color.rgb, ch.font.name = Pt(16), rgb(text), self.theme.fonts.body
        ch.has_legend = len(spec.series) > 1 or spec.type == "pie"
        if ch.has_legend:
            ch.legend.position = XL_LEGEND_POSITION.TOP
            ch.legend.include_in_layout = False
            ch.legend.font.size, ch.legend.font.color.rgb = Pt(16), rgb(text)
        if spec.title:
            ch.has_title = True
            ch.chart_title.text_frame.text = spec.title
            for r in ch.chart_title.text_frame.paragraphs[0].runs:
                self.font(r, 17.5, text)
        else:
            ch.has_title = False
        plot = ch.plots[0]
        if spec.type != "pie":
            self.axes(ch, spec)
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


def _cell_lines(cell: Any, color: str) -> None:
    """Only a hairline under each row (PowerPoint's table style would draw a full grid)."""
    pr = cell._tc.get_or_add_tcPr()
    for at, tag in enumerate(("a:lnL", "a:lnR", "a:lnT", "a:lnB")):
        ln = etree.Element(qn(tag))
        ln.set("w", "9525" if tag == "a:lnB" else "0")
        if tag == "a:lnB":
            _rgb_el(etree.SubElement(ln, qn("a:solidFill")), color)
        else:
            etree.SubElement(ln, qn("a:noFill"))
        pr.insert(at, ln)  # borders come before the fill in the schema
