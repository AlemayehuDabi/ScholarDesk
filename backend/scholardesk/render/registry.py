"""Renderer registry (IMPLEMENTATION §9.1): one renderer per format, each a function of (document, theme).
A new export format is one module in scholardesk/render/formats/ with @RENDERERS.register("key", ext=..., mime=...)."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING, Any, Protocol, runtime_checkable

from scholardesk.docmodel.model import Document
from scholardesk.registry import Registry, registry
from scholardesk.themes import Theme

if TYPE_CHECKING:
    from scholardesk.create.assets import Asset, AssetResolver


@runtime_checkable
class Renderer(Protocol):
    def render(self, doc: Document, theme: Theme, ctx: RenderContext) -> bytes: ...


RENDERERS: Registry[type] = registry("renderers", protocol=Renderer)


@dataclass
class RenderContext:
    doc: Document
    theme: Theme
    citations: Any  # CitationProcessor (kept loose to avoid an import cycle)
    strings: dict[str, str]
    charts: Any  # ChartRenderer
    workdir: Path
    warnings: list[str] = field(default_factory=list)
    rtl: bool = False
    assets: AssetResolver | None = None  # pictures for image blocks (D-024); None = placeholders

    def asset(self, asset_id: str) -> Asset | None:
        """The picture behind an image block, or None (then renderers draw a labelled placeholder)."""
        if not asset_id or self.assets is None:
            return None
        return self.assets.get(asset_id)

    def warn(self, message: str) -> None:
        if message not in self.warnings:
            self.warnings.append(message)


@dataclass
class RenderResult:
    data: bytes
    filename: str
    mime: str
    format: str
    warnings: list[str]


def slugify(title: str, fallback: str = "document") -> str:
    s = re.sub(r"[^\w\- ]+", "", title, flags=re.UNICODE).strip().replace(" ", "-")
    return (s or fallback)[:60]


def formats_for(kind: str) -> list[dict[str, Any]]:
    """Export formats offered for a document kind (slides: PPTX; documents: DOCX), with labels and extensions."""
    out = []
    for e in RENDERERS.entries():
        kinds = e.meta.get("kinds", "all")
        if kinds == "all" or kind in kinds:
            out.append(
                {"key": e.key, "label": e.label, "ext": e.meta["ext"], "mime": e.meta["mime"]}
            )
    return out
