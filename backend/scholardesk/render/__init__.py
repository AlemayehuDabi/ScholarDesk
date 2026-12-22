"""Rendering entry point: Document + theme -> bytes in any registered format."""

from __future__ import annotations

import tempfile
from pathlib import Path
from typing import TYPE_CHECKING

from scholardesk.docmodel.model import Document
from scholardesk.errors import UserError
from scholardesk.render.charts import ChartRenderer
from scholardesk.render.citations import CitationProcessor
from scholardesk.render.registry import RENDERERS, RenderContext, RenderResult, formats_for, slugify
from scholardesk.render.strings import is_rtl, strings_for
from scholardesk.themes import Theme, ensure_themes, get_theme

if TYPE_CHECKING:
    from scholardesk.create.assets import AssetResolver

__all__ = [
    "RENDERERS",
    "RenderResult",
    "available_formats",
    "formats_for",
    "render_context",
    "render_document",
]


class RenderError(UserError):
    pass


def available_formats() -> list[str]:
    RENDERERS.autodiscover("scholardesk.render.formats")
    return RENDERERS.keys()


def render_context(
    doc: Document,
    theme: Theme,
    workdir: Path,
    citation_style: str | None = None,
    assets: AssetResolver | None = None,
) -> RenderContext:
    return RenderContext(
        doc=doc,
        theme=theme,
        citations=CitationProcessor(doc, citation_style or doc.settings.citationStyle),
        strings=strings_for(doc.language),
        charts=ChartRenderer(theme, doc.language),
        workdir=workdir,
        rtl=is_rtl(doc.language),
        assets=assets,
    )


def render_document(
    doc: Document,
    fmt: str,
    *,
    theme_id: str | None = None,
    theme: Theme | None = None,
    user_themes: Path | None = None,
    citation_style: str | None = None,
    assets: AssetResolver | None = None,
) -> RenderResult:
    """Pure function of (document, theme, format): never calls the model, so switching theme is instant and free."""
    RENDERERS.autodiscover("scholardesk.render.formats")
    if fmt not in RENDERERS:
        raise RenderError(
            f"Unknown export format {fmt!r}. Available: {', '.join(RENDERERS.keys())}."
        )
    entry = RENDERERS.entry(fmt)
    kinds = entry.meta.get("kinds", "all")
    if kinds != "all" and doc.kind not in kinds:
        raise RenderError(f"{entry.label} export is only available for {', '.join(kinds)}.")
    ensure_themes(user_themes)
    theme = theme or get_theme(theme_id or doc.themeId, user_themes)
    with tempfile.TemporaryDirectory(prefix="scholardesk-render-") as tmp:
        ctx = render_context(doc, theme, Path(tmp), citation_style, assets)
        for ref in ctx.citations.missing:
            ctx.warn(f"A citation refers to an unknown source ({ref}).")
        data = entry.obj().render(doc, theme, ctx)
    return RenderResult(
        data, slugify(doc.title) + entry.meta["ext"], entry.meta["mime"], fmt, ctx.warnings
    )
