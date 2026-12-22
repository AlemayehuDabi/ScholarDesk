"""PowerPoint drawing for template layouts and theme decorations (D-024).

Everything here is a real, editable PowerPoint object: text boxes, preset shapes, pictures cropped to fill
(picture cropping, not a stretched image) and masked with preset shapes (rounded, circle, arch), gradient
scrims with transparency. Nothing is flattened into an image, so a slide made from a template can be edited
like any other. Positions are in inches on a 13.333 x 7.5 slide and are mirrored for right-to-left documents."""

from __future__ import annotations

import math
from typing import TYPE_CHECKING, Any

from lxml import etree
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Inches, Pt

from scholardesk.docmodel.blocks import ImageBlock
from scholardesk.render.layouts import Item, SlideContent, ink_on, plain_lines

if TYPE_CHECKING:
    from scholardesk.render.formats.pptx import PptxBuilder

W, H = 13.333, 7.5
MARGIN = 0.8
TOP = 1.85  # where content starts under a standard title
BOTTOM = H - 0.75


def mix(a: str, b: str, t: float) -> str:
    pa = [int(a[i : i + 2], 16) for i in (1, 3, 5)]
    pb = [int(b[i : i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{round(x + (y - x) * t):02x}" for x, y in zip(pa, pb, strict=True))


def _rgb_el(parent: Any, color: str, alpha: float | None = None) -> Any:
    clr = etree.SubElement(parent, qn("a:srgbClr"))
    clr.set("val", color.lstrip("#").upper())
    if alpha is not None and alpha < 1:
        a = etree.SubElement(clr, qn("a:alpha"))
        a.set("val", str(int(alpha * 100000)))
    return clr


class Draw:
    """Shape helpers bound to one builder (theme, direction, fonts)."""

    def __init__(self, b: PptxBuilder) -> None:
        self.b = b
        self.t = b.theme
        self.sl = b.theme.slides
        self.c = b.theme.colors
        self.rtl = b.rtl

    # -- geometry -----------------------------------------------------------------------------------------
    def mx(self, x: float, w: float) -> float:
        """Mirror a box horizontally in right-to-left documents."""
        return W - x - w if self.rtl else x

    @property
    def surface(self) -> str:
        return self.sl.surface or self.c.tableStripe

    @property
    def decor_color(self) -> str:
        return self.sl.decorColor or self.c.accent2

    # -- shapes -------------------------------------------------------------------------------------------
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
        back: bool = False,
        mirror: bool = True,
    ) -> Any:
        if mirror:
            x = self.mx(x, w)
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
            sp.line.color.rgb = self.b.rgb(line)
            sp.line.width = Pt(line_w)
        if sp.has_text_frame:
            sp.text_frame.text = ""
        if back:
            tree = slide.shapes._spTree
            tree.remove(sp._element)
            tree.insert(2, sp._element)
        return sp

    def solid(self, sp: Any, color: str, alpha: float | None = None) -> None:
        sp.fill.solid()
        sp.fill.fore_color.rgb = self.b.rgb(color)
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
        if self.rtl:
            x1, x2 = W - x1, W - x2
        conn = slide.shapes.add_connector(1, Inches(x1), Inches(y1), Inches(x2), Inches(y2))
        conn.line.color.rgb = self.b.rgb(color)
        conn.line.width = Pt(width)
        if alpha is not None and alpha < 1:
            ln = conn.line._get_or_add_ln()
            clr = ln.find(qn("a:solidFill")).find(qn("a:srgbClr"))
            a = etree.SubElement(clr, qn("a:alpha"))
            a.set("val", str(int(alpha * 100000)))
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
        sp.shadow.inherit = False
        return sp

    # -- text ---------------------------------------------------------------------------------------------
    def text(
        self,
        slide: Any,
        x: float,
        y: float,
        w: float,
        h: float,
        text: str,
        size: float,
        color: str,
        *,
        bold: bool = False,
        italic: bool = False,
        heading: bool = False,
        align: str = "start",
        anchor: str = "top",
        caps: bool = False,
        fit: bool = True,
        mirror: bool = True,
    ) -> Any:
        if mirror:
            x = self.mx(x, w)
        if fit:
            size = self.fit(text, size, w, h)
        tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
        tf = tb.text_frame
        tf.word_wrap = True
        tf.margin_left = tf.margin_right = Inches(0.04)
        tf.vertical_anchor = {
            "top": MSO_ANCHOR.TOP,
            "middle": MSO_ANCHOR.MIDDLE,
            "bottom": MSO_ANCHOR.BOTTOM,
        }[anchor]
        for i, para in enumerate(text.split("\n")):
            p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
            self.align(p, align)
            p.line_spacing = 1.0 if size > 30 else 1.08
            self.b.add_runs(p, para, size, color, bold=bold, italic=italic, heading=heading)
            if caps:
                for r in p.runs:
                    r._r.get_or_add_rPr().set("cap", "all")
        return tb

    def align(self, p: Any, align: str) -> None:
        if align == "center":
            p.alignment = PP_ALIGN.CENTER
        else:
            end = (align == "end") != self.rtl
            p.alignment = PP_ALIGN.RIGHT if end else PP_ALIGN.LEFT
        if self.rtl:
            p._p.get_or_add_pPr().set("rtl", "1")

    def fit(self, text: str, size: float, w: float, h: float, floor: float = 12) -> float:
        from scholardesk.render.formats.pptx import estimate_height

        while (
            size > floor
            and estimate_height([(ln, size) for ln in text.split("\n")], max(0.5, w - 0.1)) > h
        ):
            size -= 1
        return size

    def title(
        self,
        slide: Any,
        text: str,
        x: float,
        y: float,
        w: float,
        h: float,
        size: float,
        color: str,
        *,
        align: str = "start",
        anchor: str = "middle",
    ) -> None:
        """Put the slide's real title placeholder (outline view, screen readers) where the layout wants it."""
        tp = slide.shapes.title
        tree = slide.shapes._spTree
        tree.remove(tp._element)
        tree.append(tp._element)  # in front of pictures and scrims drawn before it
        x = self.mx(x, w)
        tp.left, tp.top, tp.width, tp.height = Inches(x), Inches(y), Inches(w), Inches(h)
        size = self.fit(text, size, w, h, floor=18)
        tf = tp.text_frame
        tf.clear()
        tf.word_wrap = True
        tf.vertical_anchor = {
            "top": MSO_ANCHOR.TOP,
            "middle": MSO_ANCHOR.MIDDLE,
            "bottom": MSO_ANCHOR.BOTTOM,
        }[anchor]
        p = tf.paragraphs[0]
        self.align(p, align)
        p.line_spacing = 0.95
        self.b.add_runs(p, text, size, color, bold=True, heading=True)
        if self.sl.titleCase == "upper":
            for r in p.runs:
                r._r.get_or_add_rPr().set("cap", "all")

    # -- pictures -----------------------------------------------------------------------------------------
    def picture(
        self,
        slide: Any,
        img: ImageBlock | None,
        x: float,
        y: float,
        w: float,
        h: float,
        *,
        shape: str = "rect",
        mirror: bool = True,
    ) -> Any:
        """The image block's picture cropped to fill the box (never stretched), or a labelled placeholder."""
        if mirror:
            x = self.mx(x, w)
        asset = self.b.ctx.asset(img.assetId) if img is not None else None
        radius = self.sl.radius
        if asset is None:
            if img is not None and img.assetId:
                self.b.ctx.warn("A picture could not be found and is shown as a placeholder.")
            ph = self.shape(
                slide,
                MSO_SHAPE.RECTANGLE,
                x,
                y,
                w,
                h,
                mix(self.surface, self.sl.text, 0.08),
                radius=radius if shape != "rect" else 0,
                mirror=False,
            )
            label = img.alt if img is not None and img.alt else self.b.ctx.strings["image"]
            tf = ph.text_frame
            tf.word_wrap = True
            tf.vertical_anchor = MSO_ANCHOR.MIDDLE
            p = tf.paragraphs[0]
            p.alignment = PP_ALIGN.CENTER
            self.b.add_runs(p, f"▣  {label}", 14, mix(self.sl.text, self.surface, 0.35))
            return ph
        pic = slide.shapes.add_picture(str(asset.path), Inches(x), Inches(y), Inches(w), Inches(h))
        ar_img, ar_box = asset.width / max(1, asset.height), w / max(0.01, h)
        if ar_img > ar_box:
            c = (1 - ar_box / ar_img) / 2
            pic.crop_left = pic.crop_right = c
        elif ar_img < ar_box:
            c = (1 - ar_img / ar_box) / 2
            pic.crop_top = pic.crop_bottom = c
        if shape == "circle":
            pic.auto_shape_type = MSO_SHAPE.OVAL
        elif shape == "arch":
            pic.auto_shape_type = MSO_SHAPE.ROUND_2_SAME_RECTANGLE
            _set_adj(pic, "adj1", 50000)
        elif shape == "rounded" and radius > 0:
            pic.auto_shape_type = MSO_SHAPE.ROUNDED_RECTANGLE
            _set_adj(pic, "adj", int(min(0.5, (radius / 72) / max(0.01, min(w, h))) * 100000))
        pic._element.nvPicPr.cNvPr.set("descr", (img.alt or img.caption or "") if img else "")
        return pic

    # -- decoration ---------------------------------------------------------------------------------------
    def decor(self, slide: Any) -> None:
        """The theme's background shapes, drawn first so content sits on top."""
        d, col, text = self.sl.decor, self.decor_color, self.sl.text
        if d == "circle":
            self.shape(slide, MSO_SHAPE.OVAL, W - 3.0, -1.6, 4.4, 4.4, col, alpha=0.18)
        elif d == "orbs":
            self.shape(slide, MSO_SHAPE.OVAL, W - 2.4, -1.3, 3.6, 3.6, col, alpha=0.32)
            self.shape(slide, MSO_SHAPE.OVAL, -1.0, H - 1.7, 2.6, 2.6, self.sl.accent, alpha=0.22)
        elif d == "quarter":
            self.quarter(slide, W, H, 2.1, col, 180)
        elif d == "band":
            self.shape(slide, MSO_SHAPE.RECTANGLE, 0, 0, W, 0.14, self.sl.accent, mirror=False)
            self.shape(
                slide, MSO_SHAPE.RECTANGLE, 0, H - 0.14, W, 0.14, self.sl.accent, mirror=False
            )
        elif d == "frame":
            self.shape(
                slide,
                MSO_SHAPE.RECTANGLE,
                0.32,
                0.32,
                W - 0.64,
                H - 0.64,
                None,
                line=self.sl.accent,
                line_w=0.75,
                mirror=False,
            )
        elif d == "grid":
            step = 0.8333
            for i in range(1, int(W / step) + 1):
                self.line(slide, i * step, 0, i * step, H, text, 0.5, alpha=0.08)
            for j in range(1, int(H / step) + 1):
                self.line(slide, 0, j * step, W, j * step, text, 0.5, alpha=0.08)
        elif d == "dots":
            for i in range(7):
                for j in range(5):
                    self.shape(
                        slide,
                        MSO_SHAPE.OVAL,
                        W - 2.05 + i * 0.24,
                        0.42 + j * 0.24,
                        0.07,
                        0.07,
                        col,
                        alpha=0.55,
                    )
        elif d == "rules":
            self.line(slide, MARGIN, 0.34, W - MARGIN, 0.34, text, 0.75, alpha=0.4)
            self.line(slide, MARGIN, H - 0.34, W - MARGIN, H - 0.34, text, 0.75, alpha=0.4)

    # -- standard header (kicker, title, rule) ---------------------------------------------------------------
    def header(
        self, slide: Any, sc: SlideContent, *, w: float | None = None, x: float = MARGIN
    ) -> float:
        """Title at the top with the theme's kicker and rule. Returns where content may start."""
        sl = self.sl
        w = w if w is not None else W - 2 * MARGIN
        y = 0.45
        center = sl.titleAlign == "center"
        if sl.kicker:
            self.text(
                slide,
                x,
                0.38,
                w,
                0.35,
                sc.kicker,
                13,
                sl.accent,
                bold=True,
                align="center" if center else "start",
                fit=False,
            )
            y = 0.68
        self.title(
            slide,
            sc.title,
            x,
            y,
            w,
            1.0,
            sl.titleSize,
            sl.title,
            align="center" if center else "start",
        )
        top = y + 1.12
        if sl.titleRule:
            rx = x + (w - 0.9) / 2 if center else x
            self.shape(slide, MSO_SHAPE.RECTANGLE, rx, y + 1.02, 0.9, 0.055, sl.accent)
            top += 0.1
        return max(TOP, top)

    def lead_and_rest(self, sc: SlideContent) -> tuple[str, list[tuple[str, str]]]:
        lines = plain_lines(sc.text)
        lead = sc.lead
        rest = [ln for ln in lines if not (ln[0] == "para" and ln[1] == lead)] if lead else lines
        return lead, rest

    # -- cards ----------------------------------------------------------------------------------------------
    def card(self, slide: Any, x: float, y: float, w: float, h: float) -> str:
        """Draw a card in the theme's style and return the text colour to use on it."""
        sl = self.sl
        if sl.cardStyle == "fill":
            self.shape(slide, MSO_SHAPE.RECTANGLE, x, y, w, h, self.surface, radius=sl.radius)
            return ink_on(self.surface, sl.text, self.c.text)
        if sl.cardStyle == "outline":
            self.shape(
                slide,
                MSO_SHAPE.RECTANGLE,
                x,
                y,
                w,
                h,
                None,
                line=mix(sl.bg, sl.text, 0.3),
                radius=sl.radius,
            )
            return sl.text
        self.shape(slide, MSO_SHAPE.RECTANGLE, x, y, w, 0.05, sl.accent)
        return sl.text

    def item_text(
        self,
        slide: Any,
        it: Item,
        x: float,
        y: float,
        w: float,
        h: float,
        color: str,
        head_color: str,
        size: float = 20,
    ) -> None:
        if it.head:
            self.text(slide, x, y, w, 0.5, it.head, size, head_color, bold=True, heading=True)
            y, h = y + 0.52, h - 0.52
        if it.body:
            self.text(slide, x, y, w, max(0.4, h), it.body, size * 0.8, color)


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


LIGHT = "#fbfaf7"


class Layouts(Draw):
    """One method per template layout. Each draws a complete slide (or more, when items overflow)."""

    def accent_on(self, bg: str) -> str:
        from scholardesk.themes import contrast_ratio

        return (
            self.sl.accent if contrast_ratio(self.sl.accent, bg) >= 3 else ink_on(bg, self.sl.text)
        )

    @property
    def soft(self) -> str:
        return mix(self.sl.text, self.sl.bg, 0.28)

    def rest_strip(self, slide: Any, rest: list[tuple[str, str]], y: float) -> None:
        if rest:
            self.text(
                slide,
                MARGIN,
                y,
                W - 2 * MARGIN,
                BOTTOM - y + 0.2,
                "\n".join(t for _, t in rest),
                15,
                self.soft,
            )

    def body_top(
        self, slide: Any, sc: SlideContent, lead: str, w: float | None = None, x: float = MARGIN
    ) -> float:
        y = self.header(slide, sc, w=w, x=x)
        if lead:
            self.text(slide, x, y - 0.12, w or W - 2 * MARGIN, 0.6, lead, 18, self.soft)
            y += 0.62
        return y

    def scrim(self, slide: Any, strength: float, full: bool = False) -> None:
        sp = self.shape(slide, MSO_SHAPE.RECTANGLE, 0, 0, W, H, "#000000", mirror=False)
        if full:
            self.solid(sp, "#000000", strength)
        else:
            self.gradient(sp, "#000000", 0.05, strength, 90)

    # -- covers and dividers ------------------------------------------------------------------------------
    def cover(self, sc: SlideContent, notes: str | None) -> Any:
        sl, b = self.sl, self.b
        s = b.blank(notes)
        img = sc.images[0] if sc.images else None
        lead, rest = self.lead_and_rest(sc)
        sub = "\n".join(x for x in [lead, *[t for _, t in rest]] if x)
        if img is not None:
            if sl.imageShape == "rect":
                self.picture(s, img, W * 0.5, 0, W * 0.5, H)
            else:
                self.picture(s, img, W * 0.55, 0.85, W * 0.37, H - 1.7, shape=sl.imageShape)
            x, w, al = MARGIN, W * 0.5 - MARGIN - 0.45, "start"
        else:
            x, w = 1.0, W - 2.0
            al = "center" if sl.titleAlign == "center" else "start"
        if sl.titleRule or sl.kicker:
            rx = x + (w - 1.1) / 2 if al == "center" else x
            self.shape(s, MSO_SHAPE.RECTANGLE, rx, 1.75, 1.1, 0.07, sl.accent)
        self.title(
            s, sc.title, x, 1.95, w, 2.45, sl.titleSize * 1.45, sl.title, align=al, anchor="bottom"
        )
        if sub:
            self.text(s, x, 4.55, w, 1.4, sub, sl.bodySize * 0.8, self.soft, align=al)
        authors = ", ".join(b.src.authors or [])
        if authors:
            self.text(s, x, 6.05, w, 0.5, authors, 15, self.soft, align=al, bold=True)
        b.footer(s)
        return s

    def section(self, sc: SlideContent, notes: str | None) -> Any:
        sl, b = self.sl, self.b
        s = b.blank(notes, decor=not sc.images)
        lead, rest = self.lead_and_rest(sc)
        ink, num = sl.title, sl.accent
        if sc.images:
            self.picture(s, sc.images[0], 0, 0, W, H, mirror=False)
            self.scrim(s, max(0.45, sl.scrim), full=True)
            ink = num = LIGHT
        self.text(
            s,
            MARGIN,
            1.2,
            W - 2 * MARGIN,
            1.9,
            sc.kicker,
            96,
            num,
            bold=True,
            heading=True,
            fit=False,
            anchor="bottom",
        )
        self.title(
            s, sc.title, MARGIN, 3.15, W - 2 * MARGIN, 1.5, sl.titleSize * 1.25, ink, anchor="top"
        )
        sub = "\n".join(x for x in [lead, *[t for _, t in rest]] if x)
        if sub:
            self.text(
                s, MARGIN, 4.75, W - 2 * MARGIN, 1.4, sub, 20, LIGHT if sc.images else self.soft
            )
        b.footer(s, LIGHT if sc.images else None)
        return s

    def image_full(self, sc: SlideContent, notes: str | None) -> Any:
        sl, b = self.sl, self.b
        s = b.blank(notes, decor=False)
        self.picture(s, sc.images[0] if sc.images else None, 0, 0, W, H, mirror=False)
        self.scrim(s, sl.scrim)
        lead, rest = self.lead_and_rest(sc)
        if sl.kicker:
            self.text(
                s, MARGIN, H - 3.25, W - 2 * MARGIN, 0.4, sc.kicker, 13, LIGHT, bold=True, fit=False
            )
        self.title(
            s, sc.title, MARGIN, H - 2.9, W * 0.7, 1.55, sl.titleSize * 1.2, LIGHT, anchor="bottom"
        )
        sub = "\n".join(x for x in [lead, *[t for _, t in rest]] if x)
        if sub:
            self.text(s, MARGIN, H - 1.3, W * 0.7, 0.75, sub, 18, LIGHT)
        if sc.images and sc.images[0].caption:
            self.text(
                s,
                W - MARGIN - 3.5,
                H - 0.75,
                3.5,
                0.35,
                sc.images[0].caption,
                11,
                LIGHT,
                align="end",
                fit=False,
            )
        b.footer(s, LIGHT)
        return s

    def closing(self, sc: SlideContent, notes: str | None) -> Any:
        sl, b = self.sl, self.b
        s = b.blank(notes, decor=not sc.images)
        ink, soft = sl.title, self.soft
        if sc.images:
            self.picture(s, sc.images[0], 0, 0, W, H, mirror=False)
            self.scrim(s, max(0.5, sl.scrim), full=True)
            ink = soft = LIGHT
        al = "center" if sl.titleAlign == "center" else "start"
        lead, rest = self.lead_and_rest(sc)
        lines = [t for _, t in rest] + [f"{it.head} {it.body}".strip() for it in sc.items]
        x, w = 1.0, W - 2.0
        rx = x + (w - 1.1) / 2 if al == "center" else x
        self.shape(
            s, MSO_SHAPE.RECTANGLE, rx, 1.95, 1.1, 0.07, sl.accent if not sc.images else LIGHT
        )
        self.title(s, sc.title, x, 2.15, w, 1.9, sl.titleSize * 1.3, ink, align=al, anchor="top")
        if lead:
            self.text(s, x, 4.15, w, 0.8, lead, 22, ink, align=al)
        if lines:
            self.text(s, x, 5.0, w, 1.4, "\n".join(lines), 16, soft, align=al)
        b.footer(s, LIGHT if sc.images else None)
        return s

    # -- one big thing ----------------------------------------------------------------------------------------
    def statement(self, sc: SlideContent, notes: str | None) -> Any:
        sl, b = self.sl, self.b
        s = b.blank(notes)
        al = "center" if sl.titleAlign == "center" else "start"
        big = sc.quote.text if sc.quote else sc.lead
        lead, rest = self.lead_and_rest(sc)
        if not big:  # nothing to state: the title is the statement
            self.title(s, sc.title, 1.0, 1.6, W - 2.0, 3.6, sl.titleSize * 1.15, sl.title, align=al)
        else:
            self.title(s, sc.title, 1.0, 1.0, W - 2.0, 0.6, 18, sl.accent, align=al)
            if sc.quote:
                self.text(
                    s, 0.9, 1.35, 1.2, 1.2, "“", 96, sl.accent, heading=True, fit=False, align=al
                )
            self.text(
                s,
                1.0,
                1.9,
                W - 2.0,
                3.4,
                big,
                36,
                sl.title,
                heading=True,
                align=al,
                anchor="middle",
            )
            if sc.quote and sc.quote.source:
                self.text(
                    s, 1.0, 5.35, W - 2.0, 0.5, f"— {sc.quote.source}", 16, self.soft, align=al
                )
        extra = [t for k, t in rest if t != big]
        if extra:
            self.text(s, 1.0, 5.9, W - 2.0, 0.9, "\n".join(extra), 15, self.soft, align=al)
        b.footer(s)
        return s

    def big_number(self, sc: SlideContent, notes: str | None) -> Any:
        sl, b = self.sl, self.b
        s = b.blank(notes)
        img = sc.images[0] if sc.images else None
        w = W * 0.5 - MARGIN - 0.3 if img is not None else W - 2 * MARGIN
        y = self.header(s, sc, w=w)
        if img is not None:
            self.picture(
                s,
                img,
                W * 0.52,
                0.85,
                W * 0.48 - MARGIN,
                H - 1.7,
                shape=sl.imageShape if sl.imageShape != "rect" else "rounded",
            )
        self.text(
            s,
            MARGIN,
            y,
            w,
            2.6,
            sc.number or "—",
            132 if img is None else 104,
            sl.accent,
            bold=True,
            heading=True,
            anchor="middle",
        )
        if sc.caption:
            self.text(s, MARGIN, y + 2.65, w, 1.1, sc.caption, 24, sl.text)
        _, rest = self.lead_and_rest(sc)
        if rest:
            self.text(
                s,
                MARGIN,
                y + 3.8,
                w,
                BOTTOM - y - 3.6,
                "\n".join(t for _, t in rest),
                15,
                self.soft,
            )
        b.footer(s)
        return s

    # -- items in shapes ------------------------------------------------------------------------------------
    def _items_frame(
        self, sc: SlideContent, notes: str | None
    ) -> tuple[Any, float, float, list[tuple[str, str]]]:
        s = self.b.blank(notes)
        lead, rest = self.lead_and_rest(sc)
        top = self.body_top(s, sc, lead)
        bottom = BOTTOM - (0.75 if rest else 0)
        return s, top, bottom, rest

    def kpis(self, sc: SlideContent, notes: str | None) -> Any:
        s, top, bottom, rest = self._items_frame(sc, notes)
        items = sc.items or [Item("—", "")]
        n, gap = len(items), 0.3
        cw = (W - 2 * MARGIN - gap * (n - 1)) / n
        ch = min(2.9, bottom - top)
        y = top + max(0.0, (bottom - top - ch) / 2)
        for i, it in enumerate(items):
            x = MARGIN + i * (cw + gap)
            ink = self.card(s, x, y, cw, ch)
            bg = self.surface if self.sl.cardStyle == "fill" else self.sl.bg
            self.text(
                s,
                x + 0.25,
                y + 0.3,
                cw - 0.5,
                1.25,
                it.head or "—",
                54 if n < 4 else 46,
                self.accent_on(bg),
                bold=True,
                heading=True,
            )
            self.text(s, x + 0.25, y + 1.6, cw - 0.5, ch - 1.8, it.body, 20, ink)
        self.rest_strip(s, rest, bottom + 0.15)
        self.b.footer(s)
        return s

    def steps(self, sc: SlideContent, notes: str | None) -> Any:
        s, top, bottom, rest = self._items_frame(sc, notes)
        items = sc.items or [Item("", "")]
        n, gap = len(items), 0.3
        cw = (W - 2 * MARGIN - gap * (n - 1)) / n
        for i, it in enumerate(items):
            x = MARGIN + i * (cw + gap)
            ink = self.card(s, x, top, cw, bottom - top)
            bg = self.surface if self.sl.cardStyle == "fill" else self.sl.bg
            self.text(
                s,
                x + 0.25,
                top + 0.25,
                cw - 0.5,
                0.85,
                f"{i + 1:02d}",
                40,
                self.accent_on(bg),
                bold=True,
                heading=True,
                fit=False,
            )
            self.item_text(
                s,
                it,
                x + 0.25,
                top + 1.15,
                cw - 0.5,
                bottom - top - 1.35,
                ink,
                ink,
                22 if n < 5 else 19,
            )
        self.rest_strip(s, rest, bottom + 0.15)
        self.b.footer(s)
        return s

    def cards(self, sc: SlideContent, notes: str | None) -> Any:
        s, top, bottom, rest = self._items_frame(sc, notes)
        items = sc.items or [Item("", "")]
        n = len(items)
        cols = n if n <= 3 else (2 if n == 4 else 3)
        rows = math.ceil(n / cols)
        gap = 0.3
        cw = (W - 2 * MARGIN - gap * (cols - 1)) / cols
        chh = (bottom - top - gap * (rows - 1)) / rows
        for i, it in enumerate(items):
            r, c = divmod(i, cols)
            x, y = MARGIN + c * (cw + gap), top + r * (chh + gap)
            ink = self.card(s, x, y, cw, chh)
            bg = self.surface if self.sl.cardStyle == "fill" else self.sl.bg
            self.item_text(
                s,
                it,
                x + 0.3,
                y + 0.25,
                cw - 0.6,
                chh - 0.45,
                ink,
                self.accent_on(bg) if self.sl.cardStyle != "fill" else ink,
                23 if rows == 1 else 21,
            )
        self.rest_strip(s, rest, bottom + 0.15)
        self.b.footer(s)
        return s

    def timeline(self, sc: SlideContent, notes: str | None) -> Any:
        s, top, bottom, rest = self._items_frame(sc, notes)
        sl = self.sl
        items = sc.items or [Item("", "")]
        n = len(items)
        cw = (W - 2 * MARGIN) / n
        ly = top + 1.35
        self.line(s, MARGIN, ly, W - MARGIN, ly, sl.accent, 2.25)
        for i, it in enumerate(items):
            x = MARGIN + i * cw
            self.shape(
                s,
                MSO_SHAPE.OVAL,
                x + cw / 2 - 0.13,
                ly - 0.13,
                0.26,
                0.26,
                sl.accent,
                line=sl.bg,
                line_w=2,
            )
            self.text(
                s,
                x + 0.1,
                top + 0.2,
                cw - 0.2,
                0.95,
                it.head,
                22,
                self.accent_on(sl.bg),
                bold=True,
                heading=True,
                align="center",
                anchor="bottom",
            )
            self.text(
                s,
                x + 0.1,
                ly + 0.35,
                cw - 0.2,
                bottom - ly - 0.4,
                it.body,
                19,
                sl.text,
                align="center",
            )
        self.rest_strip(s, rest, bottom + 0.15)
        self.b.footer(s)
        return s

    def agenda(self, sc: SlideContent, notes: str | None) -> Any:
        s, top, bottom, rest = self._items_frame(sc, notes)
        sl = self.sl
        items = sc.items or [Item("", "")]
        n = len(items)
        cols = 1 if n <= 4 else 2
        per = math.ceil(n / cols)
        gap = 0.5
        cw = (W - 2 * MARGIN - gap * (cols - 1)) / cols
        rh = min(1.15, (bottom - top) / per)
        for i, it in enumerate(items):
            c, r = divmod(i, per)
            x, y = MARGIN + c * (cw + gap), top + r * rh
            self.text(
                s,
                x,
                y,
                0.9,
                rh,
                f"{i + 1:02d}" if sc.ordered else "•",
                30,
                self.accent_on(sl.bg),
                bold=True,
                heading=True,
                fit=False,
            )
            body = f"**{it.head}** — {it.body}" if it.head and it.body else (it.head or it.body)
            self.text(
                s, x + 0.95, y + 0.08, cw - 0.95, rh - 0.1, body, 23 if cols == 1 else 20, sl.text
            )
            if sl.cardStyle == "line" and r < per - 1 and i < n - 1:
                self.line(s, x, y + rh - 0.04, x + cw, y + rh - 0.04, sl.text, 0.75, alpha=0.25)
        self.rest_strip(s, rest, bottom + 0.15)
        self.b.footer(s)
        return s

    # -- pictures and text ------------------------------------------------------------------------------------
    def image_text(self, sc: SlideContent, notes: str | None, blocks: list[Any]) -> Any:
        sl, b = self.sl, self.b
        s = b.blank(notes)
        img = sc.images[0] if sc.images else None
        bleed = sl.imageShape == "rect"
        if bleed:
            self.picture(s, img, W * 0.52, 0, W * 0.48, H)
            ix, iw = W * 0.52, W * 0.48
        else:
            ix, iw = W * 0.55, W * 0.37
            self.picture(s, img, ix, 0.85, iw, H - 1.7, shape=sl.imageShape)
        if img is not None and img.caption:
            cy = H - 0.62 if bleed else H - 1.3
            self.shape(
                s, MSO_SHAPE.RECTANGLE, ix, cy, iw, 0.62 if bleed else 0.45, "#000000", alpha=0.5
            )
            self.text(s, ix + 0.2, cy + 0.08, iw - 0.4, 0.4, img.caption, 12, LIGHT, fit=False)
        tw = W * 0.52 - MARGIN - 0.45
        y = self.header(s, sc, w=tw)
        items = b.text_items([x for x in blocks if not isinstance(x, ImageBlock)])
        if items:
            size = b.fit(items, tw, BOTTOM - y) or 14.0
            b.add_text(
                s, items, self.mx(MARGIN, tw), y, tw, BOTTOM - y, min(size, sl.bodySize * 0.85)
            )
        b.footer(s, LIGHT if bleed and not self.rtl else None)
        return s

    def gallery(self, sc: SlideContent, notes: str | None) -> Any:
        sl, b = self.sl, self.b
        s = b.blank(notes)
        lead, rest = self.lead_and_rest(sc)
        top = self.body_top(s, sc, lead)
        imgs: list[ImageBlock | None] = list(sc.images[:4]) or [None, None, None]
        if len(sc.images) > 4:
            b.ctx.warn(
                "A gallery slide shows at most four pictures; the others were left out of PowerPoint."
            )
        n, gap = len(imgs), 0.3
        cw = (W - 2 * MARGIN - gap * (n - 1)) / n
        has_cap = any(i is not None and (i.caption or i.alt) for i in imgs)
        ih = BOTTOM - top - (0.6 if has_cap else 0) - (0.6 if rest else 0)
        for i, img in enumerate(imgs):
            x = MARGIN + i * (cw + gap)
            self.picture(s, img, x, top, cw, ih, shape="rounded" if sl.radius > 0 else "rect")
            if img is not None and (img.caption or img.alt):
                self.text(
                    s,
                    x,
                    top + ih + 0.1,
                    cw,
                    0.5,
                    f"{i + 1:02d}  {img.caption or img.alt}",
                    13,
                    self.soft,
                    fit=False,
                )
        self.rest_strip(s, rest, BOTTOM - 0.45)
        b.footer(s)
        return s

    def two_column(self, sc: SlideContent, notes: str | None, blocks: list[Any]) -> Any:
        from scholardesk.docmodel.blocks import BulletsBlock, HeadingBlock

        sl, b = self.sl, self.b
        s = b.blank(notes)
        top = self.header(s, sc)
        heads = [i for i, x in enumerate(blocks) if isinstance(x, HeadingBlock)]
        lists = [i for i, x in enumerate(blocks) if isinstance(x, BulletsBlock)]
        cut = heads[1] if len(heads) >= 2 else (lists[1] if len(lists) >= 2 else -1)
        if cut > 0:
            cols = [blocks[:cut], blocks[cut:]]
            col_items = [b.text_items(c) for c in cols]
        else:
            allit = b.text_items(blocks)
            half = max(1, math.ceil(len(allit) / 2))
            col_items = [allit[:half], allit[half:]]
        gap = 0.4
        cw = (W - 2 * MARGIN - gap) / 2
        boxed = sl.cardStyle in ("fill", "outline")
        for i, items in enumerate(col_items):
            if not items:
                continue
            x = MARGIN + i * (cw + gap)
            ink = self.card(s, x, top, cw, BOTTOM - top) if boxed else sl.text
            pad = 0.3 if boxed else 0
            size = b.fit(items, cw - 2 * pad, BOTTOM - top - 2 * pad) or 14.0
            b.add_text(
                s,
                items,
                self.mx(x + pad, cw - 2 * pad),
                top + pad,
                cw - 2 * pad,
                BOTTOM - top - 2 * pad,
                min(size, sl.bodySize * 0.9),
                color=ink,
            )
        b.footer(s)
        return s
