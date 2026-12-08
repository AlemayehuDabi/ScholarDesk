"""Spike 3: template fidelity. Typst PDF (incl. Arabic RTL) and python-pptx named layouts."""
from __future__ import annotations

import sys
import tempfile
from pathlib import Path

import typst
from pptx import Presentation

OUT = Path(tempfile.mkdtemp())

TYP = """#set page(paper: "a4", margin: 2cm)
#set text(lang: "ar", dir: rtl)
= مرحبا بالعالم
هذا اختبار للنص العربي من اليمين إلى اليسار.
#set text(lang: "en", dir: ltr)
= Hello world
This is an English paragraph. $ E = m c^2 $
"""


def main() -> None:
    pdf = typst.compile(TYP.encode()) if hasattr(typst, "compile") else b""
    (OUT / "spike.pdf").write_bytes(pdf)
    assert pdf[:4] == b"%PDF", "typst did not produce a PDF"
    print(f"OK typst pdf: {len(pdf)} bytes")
    prs = Presentation()
    names = [l.name for l in prs.slide_layouts]
    print("default master layouts:", names)
    layout = next(l for l in prs.slide_layouts if l.name == "Title and Content")
    s = prs.slides.add_slide(layout)
    s.shapes.title.text = "Spike"
    s.placeholders[1].text = "bullet"
    prs.save(OUT / "spike.pptx")
    print("OK pptx named-layout slide:", OUT / "spike.pptx")


if __name__ == "__main__":
    main()
    sys.exit(0)
