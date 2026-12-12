from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import pymupdf

from scholardesk.ingest.registry import PARSERS
from scholardesk.ingest.types import Block, Box, ParseContext, ParsedDoc

MIN_TEXT_CHARS = 50  # a page with fewer characters is treated as a scan and sent to OCR
_DOI = re.compile(r"\b(10\.\d{4,9}/[^\s\"<>]+)", re.I)


def _norm(rect: tuple[float, float, float, float], w: float, h: float) -> Box:
    x0, y0, x1, y1 = rect
    return (max(0.0, x0 / w), max(0.0, y0 / h), min(1.0, x1 / w), min(1.0, y1 / h))


def _heading_paths(doc: pymupdf.Document) -> dict[int, str]:
    """Page -> heading path from the PDF outline (the last entries at or before that page)."""
    toc = doc.get_toc(simple=True)
    paths: dict[int, str] = {}
    stack: list[tuple[int, str]] = []
    idx = 0
    for page in range(1, doc.page_count + 1):
        while idx < len(toc) and toc[idx][2] <= page:
            level, title, _ = toc[idx]
            stack = [s for s in stack if s[0] < level] + [(level, title.strip())]
            idx += 1
        paths[page] = " > ".join(t for _, t in stack)
    return paths


@PARSERS.register("pdf", label="PDF", exts=(".pdf",), mimes=("application/pdf",))
class PdfParser:
    def parse(self, path: Path, ctx: ParseContext) -> ParsedDoc:
        doc = pymupdf.open(path)
        try:
            return self._parse(doc, path, ctx)
        finally:
            doc.close()

    def _parse(self, doc: pymupdf.Document, path: Path, ctx: ParseContext) -> ParsedDoc:
        out = ParsedDoc(pages=doc.page_count, paginated=True, unit="page")
        meta = doc.metadata or {}
        out.title = (meta.get("title") or "").strip() or path.stem
        if meta.get("author"):
            out.meta["author"] = meta["author"].strip()
        if m := re.search(r"(19|20)\d{2}", meta.get("creationDate", "") or ""):
            out.meta["year"] = int(m.group(0))
        heads = _heading_paths(doc)
        ocr_pages = 0
        for i in range(1, doc.page_count + 1):
            page: Any = doc.load_page(i - 1)
            ctx.report(0.9 * i / max(doc.page_count, 1), f"Reading page {i} of {doc.page_count}")
            w, h = page.rect.width, page.rect.height
            texts = [b for b in page.get_text("blocks") if b[6] == 0 and b[4].strip()]
            chars = sum(len(b[4].strip()) for b in texts)
            if chars < MIN_TEXT_CHARS:
                ocr_pages += self._ocr_page(page, i, heads.get(i, ""), ctx, out)
                continue
            for x0, y0, x1, y1, text, *_ in texts:
                out.blocks.append(
                    Block(
                        " ".join(text.split()), i, _norm((x0, y0, x1, y1), w, h), heads.get(i, "")
                    )
                )
            if i <= 2 and "doi" not in out.meta and (m := _DOI.search(page.get_text())):
                out.meta["doi"] = m.group(1).rstrip(".,;)")
        if ocr_pages:
            out.meta["ocr_pages"] = ocr_pages
        return out

    def _ocr_page(
        self, page: pymupdf.Page, number: int, heading: str, ctx: ParseContext, out: ParsedDoc
    ) -> int:
        if ctx.ocr is None:
            out.warnings.append(
                f"page {number} has no text and needs OCR (install the OCR component)"
            )
            return 0
        ctx.report(0, f"Running OCR on page {number}")
        png: bytes = page.get_pixmap(dpi=200).tobytes("png")
        for line in ctx.ocr.ocr_image(png):
            if line.text.strip():
                out.blocks.append(Block(line.text.strip(), number, line.box, heading))
        return 1


def render_page_png(path: Path, number: int, dpi: int, out: Path) -> bool:
    """Render one PDF page to `out`. Returns False when the page does not exist."""
    doc = pymupdf.open(path)
    try:
        if not 1 <= number <= doc.page_count:
            return False
        out.parent.mkdir(parents=True, exist_ok=True)
        doc.load_page(number - 1).get_pixmap(dpi=max(50, min(dpi, 200))).save(str(out))
        return True
    finally:
        doc.close()
