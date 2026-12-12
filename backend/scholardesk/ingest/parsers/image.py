from __future__ import annotations

from pathlib import Path

from scholardesk.ingest.registry import PARSERS
from scholardesk.ingest.types import Block, OcrUnavailable, ParseContext, ParsedDoc


@PARSERS.register(
    "image",
    label="Photo / scan",
    exts=(".jpg", ".jpeg", ".png"),
    mimes=("image/jpeg", "image/png"),
    needs_ocr=True,
)
class ImageParser:
    """A photo of a handout or whiteboard becomes searchable text (needs the OCR component)."""

    def parse(self, path: Path, ctx: ParseContext) -> ParsedDoc:
        if ctx.ocr is None:
            raise OcrUnavailable(
                "Reading text from photos needs the OCR component, which is not installed."
            )
        out = ParsedDoc(title=path.stem, paginated=True, unit="page", pages=1)
        ctx.report(0.2, "Running OCR")
        for line in ctx.ocr.ocr_image(
            path.read_bytes() if path.suffix.lower() == ".png" else _as_png(path)
        ):
            if line.text.strip():
                out.blocks.append(Block(line.text.strip(), 1, line.box, ""))
        if not out.blocks:
            out.warnings.append("No text was found in this image.")
        return out


def _as_png(path: Path) -> bytes:
    import io

    from PIL import Image

    buf = io.BytesIO()
    Image.open(path).convert("RGB").save(buf, "PNG")
    return buf.getvalue()
