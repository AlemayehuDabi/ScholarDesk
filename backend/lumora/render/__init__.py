"""Rendering entry point: Document + theme -> bytes in any registered format."""

from __future__ import annotations

import tempfile
from pathlib import Path

from lumora.docmodel.model import Document
from lumora.errors import UserError
from lumora.render.charts import ChartRenderer
from lumora.render.citations import CitationProcessor
from lumora.render.registry import RENDERERS, RenderContext, RenderResult, formats_for, slugify
from lumora.render.strings import is_rtl, strings_for
from lumora.themes import Theme, ensure_themes, get_theme

__all__ = ["RENDERERS", "RenderResult", "formats_for", "render_document", "available_formats"]


class RenderError(UserError):
    pass


def available_formats() -> list[str]:
    RENDERERS.autodiscover("lumora.render.formats")
    return RENDERERS.keys()


def render_document(
    doc: Document,
    fmt: str,
    *,
    theme_id: str | None = None,
    theme: Theme | None = None,
    user_themes: Path | None = None,
    citation_style: str | None = None,
) -> RenderResult:
    """Pure function of (document, theme, format): never calls the model, so switching theme is instant and free."""
    RENDERERS.autodiscover("lumora.render.formats")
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
    with tempfile.TemporaryDirectory(prefix="lumora-render-") as tmp:
        ctx = RenderContext(
            doc=doc,
            theme=theme,
            citations=CitationProcessor(doc, citation_style or doc.settings.citationStyle),
            strings=strings_for(doc.language),
            charts=ChartRenderer(theme, doc.language),
            workdir=Path(tmp),
            rtl=is_rtl(doc.language),
        )
        for ref in ctx.citations.missing:
            ctx.warn(f"A citation refers to an unknown source ({ref}).")
        data = entry.obj().render(doc, theme, ctx)
    return RenderResult(
        data, slugify(doc.title) + entry.meta["ext"], entry.meta["mime"], fmt, ctx.warnings
    )
