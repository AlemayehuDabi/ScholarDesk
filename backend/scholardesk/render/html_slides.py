"""HTML for template slide layouts (D-024): the same reading of the blocks as PowerPoint (render/layouts.py),
drawn with CSS. Sizes are in container units (cqw) so a slide scales to any width, and every horizontal
position uses logical properties, so right-to-left documents mirror without separate rules."""

from __future__ import annotations

import html as H
from typing import Any

from scholardesk.docmodel.blocks import ImageBlock
from scholardesk.docmodel.model import Section
from scholardesk.render.layouts import Item, SlideContent, ink_on, read_slide
from scholardesk.render.registry import RenderContext
from scholardesk.themes import Theme, contrast_ratio

PT = 0.1042  # 1pt on a 13.333-inch-wide slide, in cqw


def e(s: str) -> str:
    return H.escape(s, quote=True)


def pt(x: float) -> str:
    return f"{x * PT:.2f}cqw"


def mix(a: str, b: str, t: float) -> str:
    pa = [int(a[i : i + 2], 16) for i in (1, 3, 5)]
    pb = [int(b[i : i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{round(x + (y - x) * t):02x}" for x, y in zip(pa, pb, strict=True))


def styled(theme: Theme) -> bool:
    sl = theme.slides
    return sl.kicker or sl.titleRule or sl.decor != "none"


def slide_css(theme: Theme) -> str:
    """Rules for template layouts, scoped to `.slide.t` so the older slide styles are untouched."""
    sl, c, f = theme.slides, theme.colors, theme.fonts
    surface = sl.surface or c.tableStripe
    deco = sl.decorColor or c.accent2
    soft = mix(sl.text, sl.bg, 0.28)
    card_ink = ink_on(surface, sl.text, c.text)
    acc_bg = sl.accent if contrast_ratio(sl.accent, sl.bg) >= 3 else sl.text
    acc_card = sl.accent if contrast_ratio(sl.accent, surface) >= 3 else card_ink
    r = pt(sl.radius)
    card = {
        "fill": f"background: {surface}; color: {card_ink}; border-radius: {r}; padding: 2.2cqw;",
        "outline": f"border: 1px solid {mix(sl.bg, sl.text, 0.3)}; border-radius: {r}; padding: 2.2cqw;",
        "line": f"border-top: {pt(3.6)} solid {sl.accent}; padding: 1.6cqw 0.2cqw 0;",
    }[sl.cardStyle]
    upper = "text-transform: uppercase;" if sl.titleCase == "upper" else ""
    return f"""
.slide.t {{ padding: 0; border: 0; display: block; color: {sl.text}; font-size: {pt(sl.bodySize)}; line-height: 1.25; }}
.slide.t > .in {{ position: absolute; inset: 0; padding: 5.7cqw 6cqw 5.6cqw; display: flex; flex-direction: column; z-index: 1; }}
.slide.t h2 {{ font-size: {pt(sl.titleSize)}; color: {sl.title}; line-height: 1.05; margin: 0; text-align: start; {upper} }}
.slide.t.center h2, .slide.t.center .kicker, .slide.t.center .lead {{ text-align: center; }}
.slide.t.center .rule {{ margin-inline: auto; }} .slide.t.center .cover > * {{ text-align: center; }}
.slide.t .kicker {{ font-size: {pt(14)}; font-weight: 700; color: {acc_bg}; letter-spacing: .06em; margin-bottom: .6cqw; }}
.slide.t .rule {{ width: 6.75cqw; height: {pt(4)}; background: {sl.accent}; margin-top: 1cqw; }}
.slide.t .lead {{ color: {soft}; font-size: {pt(18)}; margin: 1.2cqw 0 0; }}
.slide.t .content {{ flex: 1; min-height: 0; margin-top: 2.6cqw; display: flex; flex-direction: column; }}
.slide.t .rest {{ color: {soft}; font-size: {pt(15)}; margin-top: 1.4cqw; }} .slide.t .rest p {{ margin: 0; }}
.slide.t .pg {{ position: absolute; inset-inline-end: 2.4cqw; bottom: 1.6cqw; font-size: {pt(11)}; color: {c.muted}; z-index: 2; }}
.slide.t .items {{ display: grid; gap: 2.25cqw; flex: 1; min-height: 0; }}
.slide.t .card {{ {card} min-width: 0; overflow: hidden; }}
.slide.t .card h3 {{ margin: 0 0 .6cqw; font-size: {pt(22)}; color: inherit; line-height: 1.15; }}
.slide.t .items:not(.filled) .card h3 {{ color: {acc_bg}; }}
.slide.t .card p {{ margin: 0; font-size: {pt(19)}; }}
.slide.t .num {{ font-family: '{f.heading}', serif; font-weight: 700; font-size: {pt(40)}; color: {acc_card if sl.cardStyle == "fill" else acc_bg}; line-height: 1; margin-bottom: 1.2cqw; }}
.slide.t .kpi .num {{ font-size: {pt(52)}; }}
.slide.t .big {{ font-family: '{f.heading}', serif; font-weight: 700; font-size: {pt(132)}; color: {sl.accent}; line-height: 1; margin: 1cqw 0; }}
.slide.t .cap {{ font-size: {pt(24)}; }}
.slide.t .say {{ font-family: '{f.heading}', serif; font-size: {pt(36)}; color: {sl.title}; line-height: 1.2; margin: auto 0; }}
.slide.t .say .q {{ color: {sl.accent}; font-size: {pt(96)}; line-height: .5; display: block; height: .45em; }}
.slide.t .src {{ color: {soft}; font-size: {pt(16)}; }}
.slide.t .tl {{ position: relative; display: grid; flex: 1; }}
.slide.t .tl::before {{ content: ""; position: absolute; inset-inline: 0; top: 10.1cqw; border-top: {pt(2.25)} solid {sl.accent}; }}
.slide.t .tl .stop {{ text-align: center; padding: 0 .8cqw; }}
.slide.t .tl .when {{ height: 8.4cqw; display: flex; align-items: flex-end; justify-content: center; font-weight: 700; font-size: {pt(22)}; color: {acc_bg}; font-family: '{f.heading}', serif; }}
.slide.t .tl .dot {{ width: 1.95cqw; height: 1.95cqw; border-radius: 50%; background: {sl.accent}; border: {pt(2)} solid {sl.bg}; margin: .7cqw auto 1.4cqw; position: relative; }}
.slide.t .tl p {{ margin: 0; font-size: {pt(19)}; }}
.slide.t .agenda {{ display: grid; grid-auto-flow: column; column-gap: 3.75cqw; }}
.slide.t .agenda .row {{ display: flex; gap: 1.4cqw; align-items: baseline; padding: .9cqw 0; {f"border-bottom: 1px solid {mix(sl.bg, sl.text, 0.25)};" if sl.cardStyle == "line" else ""} }}
.slide.t .agenda .n {{ font-weight: 700; font-size: {pt(30)}; color: {acc_bg}; min-width: 5.5cqw; font-family: '{f.heading}', serif; }}
.slide.t .agenda p {{ margin: 0; font-size: {pt(23)}; }}
.slide.t .photo {{ position: relative; overflow: hidden; background: {mix(surface, sl.text, 0.08)}; }}
.slide.t .photo img {{ width: 100%; height: 100%; object-fit: cover; display: block; }}
.slide.t .photo.ph {{ display: grid; place-items: center; color: {mix(sl.text, surface, 0.35)}; font-size: {pt(14)}; background-image: repeating-linear-gradient(45deg, transparent 0 1.2cqw, {mix(surface, sl.text, 0.05)} 1.2cqw 2.4cqw); }}
.slide.t .shape-rounded {{ border-radius: {r}; }} .slide.t .shape-circle {{ border-radius: 50%; }}
.slide.t .shape-arch {{ border-radius: 999px 999px 0 0; }}
.slide.t .bleed {{ position: absolute; inset-block: 0; inset-inline-end: 0; width: 48%; z-index: 1; }}
.slide.t .inset {{ position: absolute; inset-inline-end: 6cqw; top: 6.4cqw; bottom: 6.4cqw; width: 37%; z-index: 1; }}
.slide.t.split > .in {{ padding-inline-end: 52%; }} .slide.t.split.shaped > .in {{ padding-inline-end: 45%; }}
.slide.t .full {{ position: absolute; inset: 0; z-index: 0; }}
.slide.t .scrim {{ position: absolute; inset: 0; z-index: 0; background: linear-gradient(to bottom, rgba(0,0,0,.05), rgba(0,0,0,{sl.scrim})); }}
.slide.t .scrim.flat {{ background: rgba(0,0,0,{max(0.45, sl.scrim)}); }}
.slide.t.dark h2, .slide.t.dark .lead, .slide.t.dark .kicker, .slide.t.dark .pg, .slide.t.dark .big, .slide.t.dark .rest {{ color: #fbfaf7; }}
.slide.t.dark .rule {{ background: #fbfaf7; }}
.slide.t .figcap {{ position: absolute; inset-inline: 0; bottom: 0; background: rgba(0,0,0,.5); color: #fbfaf7; font-size: {pt(12)}; padding: .6cqw 1.5cqw; z-index: 2; }}
.slide.t .gal {{ display: grid; gap: 2.25cqw; flex: 1; min-height: 0; }}
.slide.t .gal figure {{ margin: 0; display: flex; flex-direction: column; min-height: 0; }}
.slide.t .gal .photo {{ flex: 1; min-height: 0; }} .slide.t .gal figcaption {{ font-size: {pt(13)}; color: {soft}; text-align: start; margin-top: .8cqw; }}
.slide.t .cols {{ display: grid; grid-template-columns: 1fr 1fr; gap: 3cqw; flex: 1; min-height: 0; }}
.slide.t .cols > div {{ min-width: 0; }} .slide.t .cols h3, .slide.t .cols h4 {{ margin: 0 0 .6cqw; font-size: {pt(22)}; }}
.slide.t .cols.boxed > div {{ {card} }}
.slide.t .body ul, .slide.t .body ol {{ margin: .4cqw 0; padding-inline-start: 1.2em; }} .slide.t .body p {{ margin: 0 0 .8cqw; }}
.slide.t .cover-title {{ font-size: {pt(sl.titleSize * 1.45)}; }}
.slide.t .cover {{ margin: auto 0; }} .slide.t .cover .lead {{ font-size: {pt(sl.bodySize * 0.8)}; margin-top: 2cqw; }}
.slide.t .by {{ font-weight: 700; font-size: {pt(15)}; color: {soft}; margin-top: 2cqw; }}
.slide.t .partno {{ font-family: '{f.heading}', serif; font-weight: 700; font-size: {pt(96)}; color: {sl.accent}; line-height: 1; }}
.dk {{ position: absolute; z-index: 0; pointer-events: none; }}
.dk.circle {{ width: 33cqw; height: 33cqw; border-radius: 50%; background: {deco}; opacity: .18; inset-inline-end: -10cqw; top: -12cqw; }}
.dk.orb1 {{ width: 27cqw; height: 27cqw; border-radius: 50%; background: {deco}; opacity: .32; inset-inline-end: -9cqw; top: -9.75cqw; }}
.dk.orb2 {{ width: 19.5cqw; height: 19.5cqw; border-radius: 50%; background: {sl.accent}; opacity: .22; inset-inline-start: -7.5cqw; bottom: -6.75cqw; }}
.dk.quarter {{ width: 15.75cqw; height: 15.75cqw; background: {deco}; inset-inline-end: 0; bottom: 0; border-start-start-radius: 100%; }}
.dk.band {{ inset-inline: 0; height: 1.05cqw; background: {sl.accent}; }} .dk.band.top {{ top: 0; }} .dk.band.bottom {{ bottom: 0; }}
.dk.frame {{ inset: 2.4cqw; border: {pt(0.75)} solid {sl.accent}; }}
.dk.grid {{ inset: 0; background-image: linear-gradient({sl.text}14 1px, transparent 1px), linear-gradient(90deg, {sl.text}14 1px, transparent 1px); background-size: 6.25cqw 6.25cqw; }}
.dk.dots {{ width: 15cqw; height: 9cqw; top: 3.15cqw; inset-inline-end: 2.4cqw; background-image: radial-gradient({deco}8c 28%, transparent 30%); background-size: 1.8cqw 1.8cqw; }}
.dk.rules {{ inset-inline: 6cqw; top: 2.55cqw; bottom: 2.55cqw; border-block: {pt(0.75)} solid {sl.text}66; }}
"""


def _decor(theme: Theme) -> str:
    d = theme.slides.decor
    return {
        "none": "",
        "circle": '<i class="dk circle"></i>',
        "orbs": '<i class="dk orb1"></i><i class="dk orb2"></i>',
        "quarter": '<i class="dk quarter"></i>',
        "band": '<i class="dk band top"></i><i class="dk band bottom"></i>',
        "frame": '<i class="dk frame"></i>',
        "grid": '<i class="dk grid"></i>',
        "dots": '<i class="dk dots"></i>',
        "rules": '<i class="dk rules"></i>',
    }[d]


class SlideHtml:
    def __init__(
        self, theme: Theme, ctx: RenderContext, inline: Any, photo: Any, blocks: Any
    ) -> None:
        self.theme, self.ctx, self.inline, self.photo, self.blocks = (
            theme,
            ctx,
            inline,
            photo,
            blocks,
        )
        self.parts = 0

    # -- pieces -----------------------------------------------------------------------------------------------
    def wrap(
        self,
        sec: Section,
        n: int,
        cls: str,
        inner: str,
        *,
        decor: bool = True,
        under: str = "",
        over: str = "",
    ) -> str:
        center = (
            " center" if self.theme.slides.titleAlign == "center" and "nocenter" not in cls else ""
        )
        notes = (
            f'<aside class="notes"><strong>{e(self.ctx.strings["notes"])}:</strong> {self.inline(sec.notes, self.ctx)}</aside>'
            if sec.notes
            else ""
        )
        return (
            f'<section class="slide t L-{sec.layout}{center} {cls}" id="s-{e(sec.id)}">'
            f'{_decor(self.theme) if decor else ""}{under}<div class="in">{inner}</div>{over}'
            f'<span class="pg" aria-hidden="true">{n}</span></section>{notes}'
        )

    def head(self, sc: SlideContent, lead: str = "") -> str:
        sl = self.theme.slides
        out = f'<div class="kicker">{e(sc.kicker)}</div>' if sl.kicker else ""
        out += f"<h2>{self.inline(sc.title, self.ctx)}</h2>"
        if sl.titleRule:
            out += '<div class="rule"></div>'
        if lead:
            out += f'<p class="lead">{self.inline(lead, self.ctx)}</p>'
        return out

    def lead_rest(self, sc: SlideContent) -> tuple[str, str]:
        lead = sc.lead
        rest = [
            b
            for b in sc.text
            if not (lead and getattr(b, "text", None) == lead and b.type == "paragraph")
        ]
        html = "".join(self.blocks(rest))
        return lead, (f'<div class="rest">{html}</div>' if html else "")

    def item(self, it: Item) -> str:
        h = f"<h3>{self.inline(it.head, self.ctx)}</h3>" if it.head else ""
        return h + (f"<p>{self.inline(it.body, self.ctx)}</p>" if it.body else "")

    def pic(self, img: ImageBlock | None, cls: str) -> str:
        return str(self.photo(img, self.ctx, f"photo {cls}"))

    # -- layouts ------------------------------------------------------------------------------------------------
    def render(self, sec: Section, n: int) -> str | None:
        """HTML for one slide, or None when the older slide markup should be used."""
        layout = sec.layout or "title_bullets"
        sc = read_slide(sec, n)
        if layout == "section_header":
            self.parts += 1
            sc.kicker = f"{self.parts:02d}"
        visual = sc.chart is not None or sc.table is not None
        fancy = styled(self.theme)
        if visual and layout not in ("title", "section_header"):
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
        if fn is not None:
            return fn(sec, sc, n)
        if layout == "title" and (sc.images or fancy):
            return self.cover(sec, sc, n)
        if layout == "section_header" and (sc.images or fancy):
            return self.section(sec, sc, n)
        if layout == "quote" and fancy:
            return self.statement(sec, sc, n)
        if fancy and layout in ("title_bullets", "chart", "table") and not visual:
            lead, rest = self.lead_rest(sc)
            body = "".join(self.blocks(sec.blocks))
            imgs = sc.images
            if imgs:
                return self.image_text(sec, sc, n)
            return self.wrap(sec, n, "", self.head(sc) + f'<div class="content body">{body}</div>')
        return None

    def cover(self, sec: Section, sc: SlideContent, n: int) -> str:
        sl = self.theme.slides
        lead, rest = self.lead_rest(sc)
        img = sc.images[0] if sc.images else None
        over, cls = "", ""
        if img is not None:
            shaped = sl.imageShape != "rect"
            over = self.pic(img, f"inset shape-{sl.imageShape}" if shaped else "bleed")
            cls = "split shaped" if shaped else "split"
        rule = (
            '<div class="rule" style="margin-block:0 1.6cqw"></div>'
            if (sl.titleRule or sl.kicker)
            else ""
        )
        authors = ", ".join(self.ctx.doc.authors or [])
        inner = (
            f'<div class="cover">{rule}<h2 class="cover-title">{self.inline(sc.title, self.ctx)}</h2>'
            + (f'<p class="lead">{self.inline(lead, self.ctx)}</p>' if lead else "")
            + rest
            + (f'<div class="by">{e(authors)}</div>' if authors else "")
            + "</div>"
        )
        if img is not None:
            cls += " nocenter"
        return self.wrap(sec, n, cls, inner, over=over)

    def section(self, sec: Section, sc: SlideContent, n: int) -> str:
        lead, rest = self.lead_rest(sc)
        under, cls = "", ""
        if sc.images:
            under = self.pic(sc.images[0], "full") + '<i class="scrim flat"></i>'
            cls = "dark"
        inner = (
            f'<div class="cover"><div class="partno">{e(sc.kicker)}</div><h2>{self.inline(sc.title, self.ctx)}</h2>'
            + (f'<p class="lead">{self.inline(lead, self.ctx)}</p>' if lead else "")
            + rest
            + "</div>"
        )
        return self.wrap(sec, n, cls, inner, decor=not sc.images, under=under)

    def image_full(self, sec: Section, sc: SlideContent, n: int) -> str:
        sl = self.theme.slides
        lead, rest = self.lead_rest(sc)
        img = sc.images[0] if sc.images else None
        under = self.pic(img, "full") + '<i class="scrim"></i>'
        cap = (
            f'<span class="figcap" style="background:none;text-align:end">{e(img.caption)}</span>'
            if img is not None and img.caption
            else ""
        )
        inner = (
            '<div style="margin-top:auto;max-width:70%">'
            + (f'<div class="kicker">{e(sc.kicker)}</div>' if sl.kicker else "")
            + f'<h2 style="font-size:{pt(sl.titleSize * 1.2)}">{self.inline(sc.title, self.ctx)}</h2>'
            + (f'<p class="lead">{self.inline(lead, self.ctx)}</p>' if lead else "")
            + rest
            + "</div>"
        )
        return self.wrap(sec, n, "dark nocenter", inner, decor=False, under=under, over=cap)

    def closing(self, sec: Section, sc: SlideContent, n: int) -> str:
        sl = self.theme.slides
        lead, rest = self.lead_rest(sc)
        under, cls = "", ""
        if sc.images:
            under = self.pic(sc.images[0], "full") + '<i class="scrim flat"></i>'
            cls = "dark"
        lines = "".join(
            f"<p>{self.inline((it.head + ' ' + it.body).strip(), self.ctx)}</p>" for it in sc.items
        )
        inner = (
            f'<div class="cover"><div class="rule" style="margin:0 0 1.6cqw{";margin-inline:auto" if sl.titleAlign == "center" else ""}"></div>'
            f'<h2 style="font-size:{pt(sl.titleSize * 1.3)}">{self.inline(sc.title, self.ctx)}</h2>'
            + (
                f'<p class="lead" style="color:inherit;font-size:{pt(22)}">{self.inline(lead, self.ctx)}</p>'
                if lead
                else ""
            )
            + (f'<div class="rest">{lines}</div>' if lines else "")
            + rest
            + "</div>"
        )
        return self.wrap(sec, n, cls, inner, decor=not sc.images, under=under)

    def statement(self, sec: Section, sc: SlideContent, n: int) -> str:
        big = sc.quote.text if sc.quote else sc.lead
        lead, rest = self.lead_rest(sc)
        if not big:
            inner = f'<h2 class="say" style="font-size:{pt(self.theme.slides.titleSize * 1.15)}">{self.inline(sc.title, self.ctx)}</h2>{rest}'
            return self.wrap(sec, n, "", inner)
        q = '<span class="q" aria-hidden="true">“</span>' if sc.quote else ""
        src = f'<p class="src">— {e(sc.quote.source)}</p>' if sc.quote and sc.quote.source else ""
        inner = (
            f'<h2 class="kicker" style="font-size:{pt(18)}">{self.inline(sc.title, self.ctx)}</h2>'
            f'<p class="say">{q}{self.inline(big, self.ctx)}</p>{src}{rest}'
        )
        return self.wrap(sec, n, "", inner)

    def big_number(self, sec: Section, sc: SlideContent, n: int) -> str:
        sl = self.theme.slides
        _, rest = self.lead_rest(sc)
        img = sc.images[0] if sc.images else None
        over, cls = "", ""
        if img is not None:
            over = self.pic(
                img, f"inset shape-{sl.imageShape if sl.imageShape != 'rect' else 'rounded'}"
            )
            cls = "split shaped"
        inner = (
            self.head(sc)
            + f'<div class="content" style="justify-content:center"><div class="big">{e(sc.number or "—")}</div>'
            + (f'<p class="cap">{self.inline(sc.caption, self.ctx)}</p>' if sc.caption else "")
            + rest
            + "</div>"
        )
        return self.wrap(sec, n, cls, inner, over=over)

    def _grid(
        self,
        sec: Section,
        sc: SlideContent,
        n: int,
        cells: list[str],
        cols: int,
        extra_cls: str = "",
    ) -> str:
        lead, rest = self.lead_rest(sc)
        filled = " filled" if self.theme.slides.cardStyle == "fill" else ""
        grid = f'<div class="items{filled} {extra_cls}" style="grid-template-columns:repeat({cols},1fr)">{"".join(cells)}</div>'
        return self.wrap(
            sec, n, "", self.head(sc, lead) + f'<div class="content">{grid}{rest}</div>'
        )

    def kpis(self, sec: Section, sc: SlideContent, n: int) -> str:
        items = sc.items or [Item("—", "")]
        cells = [
            f'<div class="card kpi"><div class="num">{e(it.head or "—")}</div><p>{self.inline(it.body, self.ctx)}</p></div>'
            for it in items
        ]
        return self._grid(sec, sc, n, cells, len(items))

    def steps(self, sec: Section, sc: SlideContent, n: int) -> str:
        items = sc.items or [Item("", "")]
        cells = [
            f'<div class="card"><div class="num">{i + 1:02d}</div>{self.item(it)}</div>'
            for i, it in enumerate(items)
        ]
        return self._grid(sec, sc, n, cells, len(items))

    def cards(self, sec: Section, sc: SlideContent, n: int) -> str:
        items = sc.items or [Item("", "")]
        k = len(items)
        cols = k if k <= 3 else (2 if k == 4 else 3)
        return self._grid(
            sec, sc, n, [f'<div class="card">{self.item(it)}</div>' for it in items], cols
        )

    def timeline(self, sec: Section, sc: SlideContent, n: int) -> str:
        lead, rest = self.lead_rest(sc)
        items = sc.items or [Item("", "")]
        stops = "".join(
            f'<div class="stop"><div class="when">{self.inline(it.head, self.ctx)}</div><div class="dot"></div><p>{self.inline(it.body, self.ctx)}</p></div>'
            for it in items
        )
        tl = f'<div class="tl" style="grid-template-columns:repeat({len(items)},1fr)">{stops}</div>'
        return self.wrap(sec, n, "", self.head(sc, lead) + f'<div class="content">{tl}{rest}</div>')

    def agenda(self, sec: Section, sc: SlideContent, n: int) -> str:
        lead, rest = self.lead_rest(sc)
        items = sc.items or [Item("", "")]
        per = len(items) if len(items) <= 4 else -(-len(items) // 2)
        rows = "".join(
            f'<div class="row"><span class="n">{(f"{i + 1:02d}" if sc.ordered else "•")}</span>'
            f"<p>{self.inline(f'**{it.head}** — {it.body}' if it.head and it.body else (it.head or it.body), self.ctx)}</p></div>"
            for i, it in enumerate(items)
        )
        grid = f'<div class="agenda" style="grid-template-rows:repeat({per},auto)">{rows}</div>'
        return self.wrap(
            sec, n, "", self.head(sc, lead) + f'<div class="content">{grid}{rest}</div>'
        )

    def image_text(self, sec: Section, sc: SlideContent, n: int) -> str:
        sl = self.theme.slides
        img = sc.images[0] if sc.images else None
        shaped = sl.imageShape != "rect"
        cap = (
            f'<span class="figcap">{e(img.caption)}</span>'
            if img is not None and img.caption
            else ""
        )
        photo = self.photo(
            img, self.ctx, f"photo {'inset shape-' + sl.imageShape if shaped else 'bleed'}"
        )
        if cap:
            photo = photo.replace("</div>", cap + "</div>", 1) if "<img" in photo else photo
        body = "".join(self.blocks([b for b in sec.blocks if not isinstance(b, ImageBlock)]))
        inner = self.head(sc) + f'<div class="content body">{body}</div>'
        return self.wrap(
            sec, n, "split shaped nocenter" if shaped else "split nocenter", inner, over=photo
        )

    def gallery(self, sec: Section, sc: SlideContent, n: int) -> str:
        sl = self.theme.slides
        lead, rest = self.lead_rest(sc)
        imgs: list[ImageBlock | None] = list(sc.images[:4]) or [None, None, None]
        figs = "".join(
            f"<figure>{self.pic(img, 'shape-rounded' if sl.radius > 0 else '')}"
            + (
                f"<figcaption>{i + 1:02d}  {e(img.caption or img.alt)}</figcaption>"
                if img is not None and (img.caption or img.alt)
                else ""
            )
            + "</figure>"
            for i, img in enumerate(imgs)
        )
        gal = f'<div class="gal" style="grid-template-columns:repeat({len(imgs)},1fr)">{figs}</div>'
        return self.wrap(
            sec, n, "", self.head(sc, lead) + f'<div class="content">{gal}{rest}</div>'
        )

    def two_column(self, sec: Section, sc: SlideContent, n: int) -> str:
        from scholardesk.docmodel.blocks import BulletsBlock, HeadingBlock

        blocks = [b for b in sec.blocks if not isinstance(b, ImageBlock)]
        heads = [i for i, x in enumerate(blocks) if isinstance(x, HeadingBlock)]
        lists = [i for i, x in enumerate(blocks) if isinstance(x, BulletsBlock)]
        cut = heads[1] if len(heads) >= 2 else (lists[1] if len(lists) >= 2 else -1)
        if cut > 0:
            cols = [blocks[:cut], blocks[cut:]]
        elif (
            len(lists) == 1
            and isinstance(lb := blocks[lists[0]], BulletsBlock)
            and len(lb.items) > 1
        ):  # one list: split it in half
            half = -(-len(lb.items) // 2)
            cols = [
                blocks[: lists[0]] + [lb.model_copy(update={"items": lb.items[:half]})],
                [lb.model_copy(update={"items": lb.items[half:]})] + blocks[lists[0] + 1 :],
            ]
        else:
            half = -(-len(blocks) // 2)
            cols = [blocks[:half], blocks[half:]]
        boxed = " boxed" if self.theme.slides.cardStyle in ("fill", "outline") else ""
        html = "".join(f'<div class="body">{"".join(self.blocks(c))}</div>' for c in cols)
        return self.wrap(
            sec,
            n,
            "",
            self.head(sc) + f'<div class="content"><div class="cols{boxed}">{html}</div></div>',
        )
