"""Builds the synthetic test corpus (a textbook PDF plus other formats) and evaluates retrieval/citations.

Run:  python -m evals.citations.run   (retrieval-only, no model needed)
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pymupdf

CORPUS = json.loads((Path(__file__).parent / "corpus.json").read_text())


def build_pdf(path: Path, *, outline: bool = True) -> Path:
    """One topic per page, with a heading and a PDF outline (so heading paths exist)."""
    doc = pymupdf.open()
    toc = []
    for i, p in enumerate(CORPUS["pages"], start=1):
        page = doc.new_page(width=595, height=842)
        page.insert_text((72, 80), p["heading"], fontsize=18)
        page.insert_textbox(pymupdf.Rect(72, 110, 523, 700), p["text"], fontsize=11)
        toc.append([1, p["heading"], i])
    if outline:
        doc.set_toc(toc)
    doc.set_metadata({"title": CORPUS["title"], "author": "A. Teacher", "creationDate": "D:20240101000000"})
    doc.save(str(path))
    doc.close()
    return path


def build_scanned_pdf(path: Path, text: str, dpi: int = 150) -> Path:
    """A PDF whose only content is an image of text: no text layer, so it needs OCR."""
    from PIL import Image, ImageDraw, ImageFont

    img = Image.new("RGB", (1240, 700), "white")
    d = ImageDraw.Draw(img)
    font = None
    for cand in ("DejaVuSans.ttf", "/usr/share/fonts/dejavu-sans-fonts/DejaVuSans.ttf", "/usr/share/fonts/TTF/DejaVuSans.ttf"):
        try:
            font = ImageFont.truetype(cand, 44)
            break
        except OSError:
            continue
    font = font or ImageFont.load_default(size=44)
    y = 40
    for line in text.split("\n"):
        d.text((50, y), line, fill="black", font=font)
        y += 70
    png = path.with_suffix(".png")
    img.save(png)
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=340)
    page.insert_image(page.rect, filename=str(png))
    doc.save(str(path))
    doc.close()
    return path


def evaluate(search: Any, questions: list[dict[str, Any]] | None = None, k: int = 3) -> dict[str, Any]:
    """`search(question) -> list of page numbers in rank order`. Reports hit@1 and hit@k."""
    qs = questions or CORPUS["questions"]
    h1 = hk = 0
    misses = []
    for item in qs:
        ranked = search(item["q"])
        gold = set(item["pages"])
        h1 += bool(ranked and ranked[0] in gold)
        ok = any(p in gold for p in ranked[:k])
        hk += ok
        if not ok:
            misses.append({"q": item["q"], "gold": sorted(gold), "got": ranked[:k]})
    n = len(qs)
    return {"n": n, "hit@1": h1 / n, f"hit@{k}": hk / n, "misses": misses}
