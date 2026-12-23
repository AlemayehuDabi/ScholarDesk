"""Slides for the editor's canvas (D-027): the export renderer's own drawing, one slide at a time.

Nothing is stored. The editor sends the deck as it is on screen, so unsaved typing, a suggested change or another
theme can be drawn without a new version of the document."""

from __future__ import annotations

import tempfile
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from scholardesk.api.deps import Ctx
from scholardesk.api.registry import ROUTES, RouterSpec
from scholardesk.api.routes.export import user_themes_dir
from scholardesk.create.assets import AssetResolver, DocAssets, SampleAssets
from scholardesk.create.templates import TEMPLATES, preview_document
from scholardesk.docmodel.model import Document, Section
from scholardesk.docmodel.store import DocumentStore
from scholardesk.render import render_context
from scholardesk.render.compose import Text
from scholardesk.render.formats.html import SCRIPT_STACK, image_src, inline
from scholardesk.render.html_slides import SLIDE_CSS, SlideHtml, slide_fonts
from scholardesk.render.measure import FONT_DIR, font_files
from scholardesk.themes import get_theme

router = APIRouter(tags=["export"])
ROUTES.register("slides", RouterSpec(router), priority=31)


class SlidesBody(BaseModel):
    sections: list[Section] | None = Field(
        default=None, max_length=500
    )  # as on screen; None = as stored
    ids: list[str] | None = None  # draw only these slides; None = all of them
    theme_id: str | None = None
    version: int | None = None
    branch: str = "main"


class SlideFont(BaseModel):
    family: str
    file: str  # for GET /fonts/{file}
    italic: bool = False


class DrawnSlide(BaseModel):
    id: str
    html: str
    size: float | None = None  # points of the main text, None when the slide has none
    crowded: bool = (
        False  # too much for one slide: an export makes it smaller or continues on another slide
    )


class DrawnSlides(BaseModel):
    theme_id: str
    rtl: bool
    css: str  # the same for every theme and deck
    fonts: list[SlideFont]
    slides: list[DrawnSlide]
    warnings: list[str]


def _draw(
    doc: Document,
    theme_id: str,
    ctx: Ctx,
    assets: AssetResolver,
    *,
    ids: set[str] | None = None,
    edit: bool = False,
) -> DrawnSlides:
    theme = get_theme(theme_id, user_themes_dir(ctx))
    with tempfile.TemporaryDirectory(prefix="scholardesk-render-") as tmp:
        rc = render_context(doc, theme, Path(tmp), assets=assets)
        fonts = slide_fonts(theme, rc.rtl, SCRIPT_STACK)
        painter = SlideHtml(theme, rc, inline, image_src, fonts, edit=edit)
        out = []
        for i, sec in enumerate(doc.sections):
            if ids is not None and sec.id not in ids:
                painter.composer.skip(sec)
                continue
            page = painter.composer.section(sec, i + 1, i + 1)[0]
            size = next(
                (e.size for e in page.els if isinstance(e, Text) and e.role in ("body", "item")),
                None,
            )
            out.append(
                DrawnSlide(id=sec.id, html=painter.slide(page), size=size, crowded=page.crowded)
            )
    return DrawnSlides(
        theme_id=theme.id,
        rtl=rc.rtl,
        css=SLIDE_CSS,
        fonts=[
            SlideFont(family=a, file=b, italic=c) for a, b, c in font_files(theme, doc.language)
        ],
        slides=out,
        warnings=rc.warnings,
    )


@router.post("/documents/{doc_id}/slides", response_model=DrawnSlides)
def draw_slides(doc_id: str, body: SlidesBody, ctx: Ctx) -> DrawnSlides:
    """Draw a deck's slides as HTML exactly as they are exported, with `data-ref` on every part that can be edited:
    `title`, `body`, a block id, `<block id>.<item>` (cards: `.head`, `.body`), `<table id>.<row>.<column>` (row -1
    is the header) or `<block id>.caption`. Pictures come as `<img data-asset="...">` without a source."""
    doc = DocumentStore(ctx.db).get(doc_id, body.version, body.branch)
    if doc.kind != "slides":
        raise HTTPException(422, "Only presentations have slides")
    if body.sections is not None:
        doc = doc.model_copy(update={"sections": body.sections})
    ids = None if body.ids is None else set(body.ids)
    return _draw(doc, body.theme_id or doc.themeId, ctx, DocAssets(ctx, doc_id), ids=ids, edit=True)


EXAMPLE = "lecture_slides"  # the deck a theme is shown on when no template is chosen


@router.get("/example-slides", response_model=DrawnSlides)
def example_slides(
    ctx: Ctx,
    template_id: str | None = None,
    theme_id: str | None = None,
    first: Annotated[int | None, Query(ge=1, le=50)] = None,
) -> DrawnSlides:
    """What a new presentation can look like (D-030): a template with its sample text and pictures, or without one an
    example deck, in its own look or in `theme_id`. `first` draws only the first slides. Nothing is stored; pictures
    are inside the HTML."""
    if template_id is not None and template_id not in TEMPLATES:
        raise HTTPException(404, "Unknown template")
    doc = preview_document(TEMPLATES.get(template_id or EXAMPLE))
    if doc.kind != "slides":
        raise HTTPException(422, "Only presentations have slides")
    own = doc.themeId if template_id else Document(kind="slides", title="").default_theme()
    if first:
        doc = doc.model_copy(update={"sections": doc.sections[:first]})
    return _draw(doc, theme_id or own, ctx, SampleAssets())


@router.get("/fonts/{name}")
def font(name: str) -> FileResponse:
    """A bundled slide font."""
    known = {p.name: p for p in FONT_DIR.iterdir() if p.suffix in (".ttf", ".otf")}
    if name not in known:
        raise HTTPException(404, "That font does not exist")
    return FileResponse(
        known[name],
        media_type=f"font/{known[name].suffix[1:]}",
        headers={"Cache-Control": "private, max-age=604800"},
    )
