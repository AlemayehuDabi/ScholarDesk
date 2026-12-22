"""PowerPoint (.pptx) with python-pptx: 16:9 slides of editable objects (see render/pptx_slides.py)."""

from __future__ import annotations

import io

from scholardesk.docmodel.model import Document
from scholardesk.render.pptx_slides import PptxSlides
from scholardesk.render.registry import RENDERERS, RenderContext
from scholardesk.themes import Theme


@RENDERERS.register(
    "pptx",
    label="PowerPoint (.pptx)",
    ext=".pptx",
    mime="application/vnd.openxmlformats-officedocument.presentationml.presentation",
    kinds=("slides",),
)
class PptxRenderer:
    def render(self, doc: Document, theme: Theme, ctx: RenderContext) -> bytes:
        prs = PptxSlides(theme, ctx).deck()
        cp = prs.core_properties
        cp.title, cp.language = doc.title, doc.language
        cp.author = ", ".join(doc.authors or []) or "ScholarDesk"
        out = io.BytesIO()
        prs.save(out)
        return out.getvalue()
