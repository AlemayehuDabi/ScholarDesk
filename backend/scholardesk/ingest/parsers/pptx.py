from __future__ import annotations

from pathlib import Path

from pptx import Presentation

from scholardesk.ingest.registry import PARSERS
from scholardesk.ingest.types import Block, ParseContext, ParsedDoc


@PARSERS.register(
    "pptx",
    label="PowerPoint",
    exts=(".pptx",),
    mimes=("application/vnd.openxmlformats-officedocument.presentationml.presentation",),
)
class PptxParser:
    """One 'page' per slide: title, text frames, tables and speaker notes."""

    def parse(self, path: Path, ctx: ParseContext) -> ParsedDoc:
        prs = Presentation(str(path))
        out = ParsedDoc(title=path.stem, paginated=True, unit="slide", pages=len(prs.slides))
        for n, slide in enumerate(prs.slides, start=1):
            ctx.report(n / max(len(prs.slides), 1), f"Reading slide {n}")
            title = (
                slide.shapes.title.text.strip()
                if slide.shapes.title is not None and slide.shapes.title.has_text_frame
                else ""
            )
            if n == 1 and title:
                out.title = title
            heading = title or f"Slide {n}"
            for shape in slide.shapes:
                if shape.has_text_frame and shape != slide.shapes.title:
                    text = "\n".join(
                        p.text.strip() for p in shape.text_frame.paragraphs if p.text.strip()
                    )
                    if text:
                        out.blocks.append(Block(text, n, None, heading))
                if getattr(shape, "has_table", False) and shape.has_table:
                    rows = [" | ".join(c.text.strip() for c in r.cells) for r in shape.table.rows]
                    out.blocks.append(Block("\n".join(rows), n, None, heading, "table"))
            if title:
                out.blocks.insert(
                    next((i for i, b in enumerate(out.blocks) if b.page == n), len(out.blocks)),
                    Block(title, n, None, heading, "heading"),
                )
            if slide.has_notes_slide and slide.notes_slide.notes_text_frame is not None:
                notes = slide.notes_slide.notes_text_frame.text.strip()
                if notes:
                    out.blocks.append(Block("Speaker notes: " + notes, n, None, heading, "notes"))
        return out
