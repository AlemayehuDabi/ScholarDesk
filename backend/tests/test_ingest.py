from __future__ import annotations

from pathlib import Path

import pytest
from evals.citations.build import CORPUS, build_pdf, build_scanned_pdf

from scholardesk.ingest.chunker import chunk_document
from scholardesk.ingest.ocr import RapidOcrEngine, get_ocr_engine
from scholardesk.ingest.registry import PARSERS, find_parser, supported_extensions
from scholardesk.ingest.types import Block, ParseContext, ParsedDoc
from scholardesk.registry import RegistryError

from .docs import make_docx, make_epub, make_md, make_pptx


def parse(path: Path, ocr: object | None = None) -> ParsedDoc:
    found = find_parser(path)
    assert found, path
    return found[1]().parse(path, ParseContext(ocr=ocr))


def test_parsers_are_a_registry_and_cover_all_formats() -> None:
    assert set(supported_extensions()) == {
        ".pdf",
        ".docx",
        ".pptx",
        ".epub",
        ".txt",
        ".md",
        ".jpg",
        ".jpeg",
        ".png",
    }
    assert find_parser(Path("x.xyz")) is None
    assert {e.key for e in PARSERS.entries()} >= {"pdf", "docx", "pptx", "epub", "text", "image"}


def test_new_format_is_one_decorated_class(tmp_path: Path) -> None:
    with PARSERS.temporary():

        @PARSERS.register("csvish", exts=(".csvish",))
        class P:
            def parse(self, path: Path, ctx: ParseContext) -> ParsedDoc:
                return ParsedDoc(title="t", blocks=[Block(path.read_text())])

        f = tmp_path / "a.csvish"
        f.write_text("a,b")
        assert parse(f).blocks[0].text == "a,b"
    assert find_parser(Path("a.csvish")) is None


def test_pdf_blocks_pages_headings_boxes_metadata(tmp_path: Path) -> None:
    doc = parse(build_pdf(tmp_path / "b.pdf"))
    assert doc.pages == 10 and doc.paginated and doc.unit == "page"
    assert (
        doc.title == "Introductory Biology"
        and doc.meta["author"] == "A. Teacher"
        and doc.meta["year"] == 2024
    )
    p2 = [b for b in doc.blocks if b.page == 2]
    assert any("RuBisCO" in b.text for b in p2)
    assert all(b.heading_path == "C3 plants" for b in p2)  # from the PDF outline
    for b in doc.blocks:
        x0, y0, x1, y1 = b.bbox  # type: ignore[misc]
        assert 0 <= x0 < x1 <= 1 and 0 <= y0 < y1 <= 1


def test_pdf_doi_is_extracted(tmp_path: Path) -> None:
    import pymupdf

    d = pymupdf.open()
    d.new_page().insert_textbox(
        pymupdf.Rect(50, 50, 500, 300),
        "A study of things. https://doi.org/10.1234/abcd.5678. Results follow with enough words to be text.",
        fontsize=11,
    )
    d.save(str(tmp_path / "p.pdf"))
    assert parse(tmp_path / "p.pdf").meta["doi"] == "10.1234/abcd.5678"


def test_docx_heading_path_and_tables(tmp_path: Path) -> None:
    doc = parse(make_docx(tmp_path / "s.docx"))
    assert doc.title == "Soil Science" and not doc.paginated
    para = next(b for b in doc.blocks if "Clay" in b.text)
    assert para.heading_path == "Soil Science > Composition"
    assert (
        next(b for b in doc.blocks if "humus" in b.text).heading_path == "Soil Science > Horizons"
    )
    assert any(b.kind == "table" and "Sand | Coarse" in b.text for b in doc.blocks)


def test_pptx_one_page_per_slide_with_notes(tmp_path: Path) -> None:
    doc = parse(make_pptx(tmp_path / "t.pptx"))
    assert doc.unit == "slide" and doc.pages == 2 and doc.paginated
    assert doc.title == "Plate Tectonics"
    s2 = [b for b in doc.blocks if b.page == 2]
    assert any("Subduction" in b.text for b in s2)
    assert any(b.kind == "notes" and "Mariana" in b.text for b in s2)


def test_epub_chapters(tmp_path: Path) -> None:
    doc = parse(make_epub(tmp_path / "a.epub"))
    assert doc.title == "Astronomy Basics" and doc.meta["author"] == "S. Sagan"
    assert {b.heading_path for b in doc.blocks} >= {"The Sun", "The Moon"}
    assert any("27 days" in b.text for b in doc.blocks)


def test_markdown_headings(tmp_path: Path) -> None:
    doc = parse(make_md(tmp_path / "n.md"))
    assert doc.title == "Study Notes"
    assert (
        next(b for b in doc.blocks if "linear equation" in b.text).heading_path
        == "Study Notes > Algebra"
    )


def test_text_encodings_including_arabic_cp1256(tmp_path: Path) -> None:
    f = tmp_path / "ar.txt"
    f.write_bytes("مرحبا بالعالم".encode("cp1256"))
    assert parse(f).blocks[0].text == "مرحبا بالعالم"


# -- chunker ----------------------------------------------------------------------------------------
def test_each_page_is_its_own_chunk_and_never_straddles(tmp_path: Path) -> None:
    doc = parse(build_pdf(tmp_path / "b.pdf"))
    chunks = chunk_document(doc)
    assert [c.page_start for c in chunks] == list(range(1, 11))
    assert all(c.page_start == c.page_end for c in chunks)
    assert all(c.boxes and all(b["page"] == c.page_start for b in c.boxes) for c in chunks)


def test_long_page_splits_with_overlap_on_the_same_page() -> None:
    sentences = [
        f"Sentence number {i} explains a separate idea about topic {i % 7} in some detail."
        for i in range(160)
    ]
    doc = ParsedDoc(
        blocks=[Block(" ".join(sentences), 5, (0, 0, 1, 1), "H")], paginated=True, unit="page"
    )
    chunks = chunk_document(doc)
    assert len(chunks) >= 3 and all(c.page_start == 5 == c.page_end for c in chunks)
    assert all(c.token_count <= 650 for c in chunks)
    a, b = chunks[0].text.split(". "), chunks[1].text.split(". ")
    assert set(a) & set(b), "consecutive chunks of one page share overlap"


def test_slides_are_never_merged_even_when_nearly_empty() -> None:
    doc = ParsedDoc(
        blocks=[Block("Title", 1), Block("Real content " * 20, 2), Block("More " * 30, 3)],
        paginated=True,
        unit="slide",
    )
    chunks = chunk_document(doc)
    assert [(c.page_start, c.page_end, c.slide) for c in chunks] == [
        (1, 1, 1),
        (2, 2, 2),
        (3, 3, 3),
    ]


def test_unpaginated_chunks_do_not_cross_headings() -> None:
    doc = ParsedDoc(
        blocks=[Block("alpha " * 40, None, None, "A"), Block("beta " * 40, None, None, "B")],
        paginated=False,
    )
    chunks = chunk_document(doc)
    assert [c.heading_path for c in chunks] == ["A", "B"]


def test_empty_document_has_no_chunks() -> None:
    assert chunk_document(ParsedDoc(blocks=[Block("   ")])) == []


# -- OCR ---------------------------------------------------------------------------------------------
def test_scanned_pdf_without_ocr_warns(tmp_path: Path) -> None:
    pdf = build_scanned_pdf(tmp_path / "scan.pdf", "Hello scanned world")
    doc = parse(pdf, ocr=None)
    assert not doc.blocks and "needs OCR" in doc.warnings[0]


@pytest.mark.skipif(not RapidOcrEngine.available(), reason="OCR component not installed")
def test_scanned_pdf_becomes_searchable_with_ocr(tmp_path: Path) -> None:
    pdf = build_scanned_pdf(tmp_path / "scan.pdf", "Photosynthesis happens\nin the chloroplast")
    doc = parse(pdf, ocr=get_ocr_engine())
    text = " ".join(b.text for b in doc.blocks).lower()
    assert "photosynthesis" in text and "chloroplast" in text
    assert doc.meta["ocr_pages"] == 1 and all(b.page == 1 and b.bbox for b in doc.blocks)


def test_ocr_engine_registry_reports_status() -> None:
    from scholardesk.ingest.registry import OCR_ENGINES

    assert "rapidocr" in OCR_ENGINES
    with pytest.raises(RegistryError):
        OCR_ENGINES.get("nope")
    assert CORPUS["pages"]
