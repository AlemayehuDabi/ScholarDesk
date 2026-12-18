from __future__ import annotations

import io
import json
import os
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

import docx
import pymupdf
import pytest
from pptx import Presentation

from scholardesk.docmodel.model import CitationRef, Document, Section
from scholardesk.render import (
    RENDERERS,
    RenderError,
    available_formats,
    formats_for,
    render_document,
)
from scholardesk.render.charts import ChartRenderer, shape
from scholardesk.render.citations import CitationProcessor, cited_ids
from scholardesk.render.latex import LatexError, convert
from scholardesk.render.richtext import parse_inline
from scholardesk.render.structure import section_numbers
from scholardesk.themes import (
    THEMES,
    contrast_ratio,
    ensure_themes,
    get_theme,
    load_theme_file,
    register_theme_dir,
)

from .render_fixtures import REFS, arabic, blocks, report, slides

GOLDEN = Path(__file__).parent / "golden"
ALL_THEMES = [
    "academic",
    "minimal",
    "modern",
    "classic-report",
    "bold-pitch",
    "dark-slides",
    "teacher",
    "resume",
    "editorial",
    "obsidian",
]


# -- themes ---------------------------------------------------------------------------------------------
def test_the_ten_product_themes_exist() -> None:
    ensure_themes()
    assert set(ALL_THEMES) <= set(THEMES.keys())
    assert all(THEMES.get(t).name and THEMES.get(t).bestFor for t in ALL_THEMES)


@pytest.mark.parametrize("theme_id", ALL_THEMES)
def test_theme_colours_meet_wcag_aa_contrast(theme_id: str) -> None:
    t = get_theme(theme_id)
    c, s = t.colors, t.slides
    assert contrast_ratio(c.text, c.bg) >= 7, "body text should be AAA"
    for label, fg, bg in (
        ("accent on page", c.accent, c.bg),
        ("heading", c.heading, c.bg),
        ("table header", c.tableHeaderText, c.tableHeader),
        ("slide text", s.text, s.bg),
        ("muted text", c.muted, c.bg),
        ("slide title", s.title, s.accent if s.titleBlock else s.bg),
    ):
        assert contrast_ratio(fg, bg) >= 4.5, (
            f"{theme_id}: {label} {fg} on {bg} is {contrast_ratio(fg, bg):.1f}:1"
        )
    assert len(set(c.chart)) >= 6, "chart colours must be distinguishable"
    t.validate_colors()


@pytest.mark.parametrize("theme_id", ALL_THEMES)
def test_theme_fonts_are_ones_we_bundle(theme_id: str) -> None:
    bundled = {
        "Noto Sans",
        "Noto Serif",
        "Noto Sans Arabic",
        "Noto Naskh Arabic",
        "DejaVu Sans Mono",
    }
    f = get_theme(theme_id).fonts
    assert {f.body, f.heading, f.arabicBody, f.arabicHeading, f.mono} <= bundled


def test_user_themes_load_from_a_directory_and_override(tmp_path: Path) -> None:
    base = json.loads(
        (
            Path(__file__).parents[1] / "scholardesk" / "themes" / "minimal" / "theme.json"
        ).read_text()
    )
    base.update(id="brand", name="Brand kit")
    base["colors"]["accent"] = "#aa0000"
    d = tmp_path / "brand"
    d.mkdir()
    (d / "theme.json").write_text(json.dumps(base))
    with THEMES.temporary():
        assert register_theme_dir(tmp_path) == ["brand"]
        assert get_theme("brand").colors.accent == "#aa0000"
        out = render_document(report("brand"), "html", user_themes=tmp_path)
        assert b"#aa0000" in out.data  # a user theme works in every renderer with no code
    assert "brand" not in THEMES


def test_invalid_themes_are_rejected(tmp_path: Path) -> None:
    good = json.loads(
        (
            Path(__file__).parents[1] / "scholardesk" / "themes" / "minimal" / "theme.json"
        ).read_text()
    )
    bad_colour = json.loads(json.dumps(good))
    bad_colour["colors"]["accent"] = "red"
    f = tmp_path / "t.json"
    f.write_text(json.dumps(bad_colour))
    with pytest.raises(ValueError, match="invalid colour"):
        load_theme_file(f)
    extra = {**good, "surprise": 1}
    f.write_text(json.dumps(extra))
    with pytest.raises(ValueError):
        load_theme_file(f)


# -- building blocks ---------------------------------------------------------------------------------------
def test_inline_runs() -> None:
    runs = parse_inline("a **b** *c* `d` ***e*** [@cite:r1]!")
    assert [(r.text, r.bold, r.italic, r.code, r.cite) for r in runs] == [
        ("a ", False, False, False, None),
        ("b", True, False, False, None),
        (" ", False, False, False, None),
        ("c", False, True, False, None),
        (" ", False, False, False, None),
        ("d", False, False, True, None),
        (" ", False, False, False, None),
        ("e", True, True, False, None),
        (" ", False, False, False, None),
        ("", False, False, False, "r1"),
        ("!", False, False, False, None),
    ]
    assert parse_inline("2 * 3 * 4") == [
        parse_inline("2 * 3 * 4")[0]
    ]  # stray asterisks are plain text


def test_section_numbering() -> None:
    d = Document(
        sections=[
            Section(title="a", level=1),
            Section(title="b", level=2),
            Section(title="c", level=2),
            Section(title="d", level=3),
            Section(title="e", level=1),
            Section(title="f", level=2),
        ]
    )
    assert section_numbers(d) == ["1", "1.1", "1.2", "1.2.1", "2", "2.1"]


@pytest.mark.parametrize(
    "latex,expect",
    [
        (r"\frac{a}{b}", "(a)/(b)"),
        (r"x^2 + y^{10}", "x^2 + y^(10)"),
        (r"\sqrt{x}", "sqrt(x)"),
        (r"\alpha \to \beta", "alpha -> beta"),
        (r"\sum_{i=1}^{n} i", "sum _(i=1)^n i"),
        (r"\text{rate}", '"rate"'),
        (r"6CO_2 + 6H_2O \rightarrow C_6H_{12}O_6", None),
    ],
)
def test_latex_to_typst(latex: str, expect: str | None) -> None:
    out = convert(latex)
    if expect:
        assert out.replace("  ", " ") == expect
    else:
        assert "->" in out and "C O_2" in out.replace(
            "  ", " "
        )  # multi-letter products are spaced for Typst


def test_unsupported_latex_is_reported() -> None:
    for bad in (r"\unknowncmd{x}", r"\frac{a}", "{unclosed"):
        with pytest.raises(LatexError):
            convert(bad)


# -- citations --------------------------------------------------------------------------------------------
def test_citation_styles_differ_and_only_cited_refs_are_listed() -> None:
    doc = report()
    doc = doc.model_copy(
        update={
            "bibliography": [
                *REFS,
                CitationRef(id="r9", csl={"type": "document", "title": "Never cited"}),
            ]
        }
    )
    apa, ieee = CitationProcessor(doc, "apa"), CitationProcessor(doc, "ieee")
    assert (
        apa.cite("r1") == "(Smith & Doe, 2020)"
        and ieee.cite("r1") == "[1]"
        and ieee.cite("r2") == "[2]"
    )
    assert ieee.numeric and not apa.numeric
    assert len(apa.bibliography) == 2 and all(
        "Never cited" not in b for b in apa.bibliography
    )  # r9 was never cited
    assert apa.bibliography[0].startswith("Smith, J., & Doe, J. (2020)")
    assert (
        CitationProcessor(doc, "mla").cite("r1") == "(Smith and Doe)"
        and CitationProcessor(doc, "harvard").cite("r1") == "(Smith and Doe, 2020)"
    )
    assert cited_ids(doc) == ["r1", "r2"]  # first-citation order
    assert CitationProcessor(doc, "nonsense").style == "apa"


def test_unknown_citations_are_flagged_not_fatal() -> None:
    doc = report().model_copy(update={"bibliography": []})
    p = CitationProcessor(doc, "apa")
    assert p.cite("r1") == "[?]" and p.missing == ["r1", "r2"]
    res = render_document(doc, "md")
    assert (
        any("unknown source" in w for w in res.warnings) and b"\\[?\\]" in res.data
    )  # markdown escapes the brackets


def test_a_malformed_reference_falls_back_instead_of_failing_the_export() -> None:
    doc = report().model_copy(
        update={
            "bibliography": [
                CitationRef(id="r1", csl={"type": "no-such-type", "title": 5, "issued": "x"}),
                REFS[1],
            ]
        }
    )
    res = render_document(doc, "pdf")
    assert res.data.startswith(b"%PDF")


# -- charts -----------------------------------------------------------------------------------------------
@pytest.mark.parametrize("kind", ["bar", "line", "pie", "scatter"])
def test_every_chart_type_renders_in_png_and_svg(kind: str) -> None:
    spec = {
        "type": kind,
        "title": "T",
        "categories": ["a", "b", "c"],
        "series": [{"name": "s1", "values": [1, 2, 3]}, {"name": "s2", "values": [3, 1, 2]}],
    }
    r = ChartRenderer(get_theme("modern"))
    assert r.render(spec, "png").startswith(b"\x89PNG") and b"<svg" in r.render(spec, "svg")


def test_arabic_is_shaped_for_charts() -> None:
    assert shape("hello") == "hello"
    shaped = shape("المبيعات")
    assert shaped != "المبيعات" and all(
        0xFE70 <= ord(ch) <= 0xFEFF or ch == " " for ch in shaped
    )  # presentation forms


# -- the renderer registry -----------------------------------------------------------------------------------
def test_renderers_are_a_registry_with_metadata() -> None:
    assert set(available_formats()) >= {"md", "html", "pdf", "docx", "pptx"}
    assert {f["key"] for f in formats_for("slides")} == {"md", "html", "pdf", "pptx"}
    assert {f["key"] for f in formats_for("report")} == {"md", "html", "pdf", "docx"}
    assert RENDERERS.meta("docx")["ext"] == ".docx"


def test_a_new_format_is_one_registered_class() -> None:
    with RENDERERS.temporary():

        @RENDERERS.register("txt", label="Plain text", ext=".txt", mime="text/plain")
        class TextRenderer:
            def render(self, doc: Document, theme: Any, ctx: Any) -> bytes:
                return "\n".join(s.title for s in doc.sections).encode()

        res = render_document(report(), "txt")
        assert res.filename.endswith(".txt") and res.data.decode().splitlines()[0] == "Introduction"
        assert "txt" in {f["key"] for f in formats_for("report")}
    assert "txt" not in RENDERERS


def test_format_errors_are_friendly() -> None:
    with pytest.raises(RenderError, match="Unknown export format"):
        render_document(report(), "odt")
    with pytest.raises(RenderError, match="only available for slides"):
        render_document(report(), "pptx")
    with pytest.raises(RenderError, match="only available for"):
        render_document(slides(), "docx")


def test_rendering_is_pure_the_same_input_gives_the_same_bytes_for_text_formats() -> None:
    assert render_document(report(), "md").data == render_document(report(), "md").data
    assert render_document(report(), "html").data == render_document(report(), "html").data


# -- matrix: every theme x every applicable format renders and re-opens -------------------------------------------
class _Tags(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.tags: list[str] = []
        self.attrs: dict[str, dict[str, str | None]] = {}

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.tags.append(tag)
        self.attrs.setdefault(tag, dict(attrs))


def reopen(fmt: str, data: bytes) -> Any:
    if fmt == "pdf":
        return pymupdf.open(stream=data, filetype="pdf")
    if fmt == "docx":
        return docx.Document(io.BytesIO(data))
    if fmt == "pptx":
        return Presentation(io.BytesIO(data))
    return data


@pytest.mark.parametrize("theme_id", ALL_THEMES)
@pytest.mark.parametrize("fmt", ["md", "html", "pdf", "docx"])
def test_documents_render_in_every_theme_and_format(theme_id: str, fmt: str) -> None:
    res = render_document(report(theme_id), fmt)
    assert res.data and res.filename.endswith(RENDERERS.meta(fmt)["ext"])
    out = reopen(fmt, res.data)
    if fmt == "pdf":
        assert (
            out.page_count >= (1 if theme_id == "resume" else 2)
            and "Photosynthesis" in out[0].get_text()
        )  # the résumé is two columns on one page
        assert all("+" in f[3] for p in out for f in p.get_fonts()), (
            "every font must be embedded (subset)"
        )
    elif fmt == "docx":
        assert (
            len(out.tables) == 1
            and len(out.inline_shapes) == 1
            and out.core_properties.title == "Photosynthesis: a short report"
        )
    elif fmt == "html":
        tags = _Tags()
        tags.feed(res.data.decode())
        assert {"html", "main", "h2", "table", "svg", "ul"} <= set(tags.tags) and tags.attrs[
            "html"
        ]["lang"] == "en"


@pytest.mark.parametrize("theme_id", ALL_THEMES)
@pytest.mark.parametrize("fmt", ["md", "html", "pdf", "pptx"])
def test_slide_decks_render_in_every_theme_and_format(theme_id: str, fmt: str) -> None:
    res = render_document(slides(theme_id), fmt)
    out = reopen(fmt, res.data)
    if fmt == "pptx":
        assert len(out.slides) == 7  # 4 content + chart + table + references
        assert all(
            s.shapes.title is not None and s.shapes.title.text for s in out.slides
        )  # a real title placeholder everywhere
        assert (
            sum(1 for s in out.slides for sh in s.shapes if sh.has_chart) == 1
        )  # native, editable chart
        assert (
            sum(1 for s in out.slides if s.has_notes_slide and s.notes_slide.notes_text_frame.text)
            == 5
        )
    elif fmt == "pdf":
        assert out.page_count >= 7
        r = out[0].rect
        assert abs(r.width / r.height - 16 / 9) < 0.01


# -- specifics ---------------------------------------------------------------------------------------------------
def test_special_characters_never_break_the_pdf_or_become_markup() -> None:
    res = render_document(report(), "pdf")
    text = "\n".join(p.get_text() for p in pymupdf.open(stream=res.data, filetype="pdf"))
    for literal in ("# $ % & _ { } ~ ^ \\", "<tag>", "@mention", "a | pipe"):
        assert literal in text.replace("\n", " "), literal
    assert "*star*" not in text.replace(
        "\n", " "
    )  # `*star*` is our italic markup: the asterisks are syntax, not text
    html = render_document(report(), "html").data.decode()
    assert "&lt;tag&gt;" in html and "<tag>" not in html  # escaped, not injected


def test_markdown_escapes_and_keeps_structure() -> None:
    md = render_document(report(), "md").data.decode()
    assert "\\<tag\\>" in md and "| Time (min) | Discs floating |" in md and "9 \\| 10" in md
    assert md.count("## ") >= 3 and "## References" in md and "```mermaid" in md and "$$" in md


def test_numbered_headings_follow_the_theme() -> None:
    assert "1 Introduction" in render_document(report("academic"), "md").data.decode()
    assert "## Introduction" in render_document(report("modern"), "md").data.decode()
    html = render_document(report("classic-report"), "html").data.decode()
    assert (
        'class="toc"' in html and "1 Introduction" in html
    )  # classic report: table of contents + numbering


def test_classic_report_has_a_cover_page_and_contents() -> None:
    pdf = pymupdf.open(stream=render_document(report("classic-report"), "pdf").data, filetype="pdf")
    assert (
        "Photosynthesis" in pdf[0].get_text() and "Introduction" not in pdf[0].get_text()
    )  # title alone on the cover
    assert "Contents" in pdf[1].get_text() or "Contents" in pdf[2].get_text()


def test_ieee_numbers_the_bibliography_in_every_format() -> None:
    d = report()
    d = d.model_copy(update={"settings": d.settings.model_copy(update={"citationStyle": "ieee"})})
    md = render_document(d, "md").data.decode()
    assert (
        "- \\[1\\] J. Smith" in md and "- \\[2\\] A. Teacher" in md
    )  # numbered once (brackets are escaped in Markdown)
    assert "1. \\[" not in md and "\\[1\\]\\[1\\]" not in md
    pdf = "\n".join(
        p.get_text() for p in pymupdf.open(stream=render_document(d, "pdf").data, filetype="pdf")
    )
    assert "[2] A. Teacher" in pdf.replace("\n", " ")
    paragraphs = docx.Document(io.BytesIO(render_document(d, "docx").data)).paragraphs
    assert any(p.text.startswith("[1] J. Smith") for p in paragraphs)
    html = render_document(d, "html").data.decode()
    assert "<span class=label>[1]</span>" in html


def test_equations_are_typeset_or_fall_back_with_a_warning() -> None:
    ok = render_document(report(), "pdf")
    assert not any("equations" in w.lower() for w in ok.warnings)
    bad = report().model_copy(
        update={
            "sections": [
                Section(
                    id="e",
                    title="Maths",
                    status="done",
                    blocks=blocks({"id": "q", "type": "equation", "latex": r"\unknowncmd{x}"}),
                )
            ]
        }
    )
    res = render_document(bad, "pdf")
    assert res.data.startswith(b"%PDF") and any("LaTeX source" in w for w in res.warnings)
    assert "unknowncmd" in "\n".join(
        p.get_text() for p in pymupdf.open(stream=res.data, filetype="pdf")
    )


def ink_centroid(page: Any, clip: Any) -> float:
    """Horizontal centre of mass (0 = left edge, 1 = right edge) of the dark pixels inside `clip`."""
    pix = page.get_pixmap(dpi=60, clip=clip, colorspace=pymupdf.csGRAY)
    w, h, data = pix.width, pix.height, pix.samples
    xs = [x for y in range(h) for x in range(w) if data[y * w + x] < 140]
    return sum(xs) / len(xs) / w if xs else 0.5


def test_arabic_documents_are_right_to_left_in_every_format() -> None:
    d = arabic()
    res = render_document(d, "pdf")
    pdf = pymupdf.open(stream=res.data, filetype="pdf")
    page = pdf[0]
    # Visual check (text extraction of Arabic from Typst PDFs is unreliable, see the warning): the title sits at the right
    title_area = pymupdf.Rect(0, 40, page.rect.width, 120)
    assert ink_centroid(page, title_area) > 0.6, "Arabic title should be right-aligned"
    latin = pymupdf.open(stream=render_document(report(), "pdf").data, filetype="pdf")[0]
    assert ink_centroid(latin, pymupdf.Rect(0, 40, latin.rect.width, 120)) < 0.5, (
        "while an English title sits at the left"
    )
    assert sum(1 for ch in page.get_text() if "\u0600" <= ch <= "\u06ff") > 20
    assert any("Arabic text in this PDF" in w for w in res.warnings)
    word = docx.Document(io.BytesIO(render_document(d, "docx").data))
    xml = word.element.xml
    assert xml.count("<w:bidi/>") >= 6 and "w:bidiVisual" in xml
    assert (
        'w:cs="Noto Naskh Arabic"' in word.styles.element.xml
    )  # complex-script font is set on the styles
    assert not any("Arabic text in this PDF" in w for w in render_document(d, "docx").warnings)
    html = render_document(d, "html").data.decode()
    assert 'dir="rtl"' in html and 'lang="ar"' in html and "التمثيل الضوئي" in html
    assert render_document(d, "md").data.decode().startswith("# التمثيل الضوئي")


def test_arabic_pptx_uses_rtl_paragraphs() -> None:
    d = slides("minimal", 3).model_copy(update={"language": "ar", "title": "التمثيل الضوئي"})
    prs = Presentation(io.BytesIO(render_document(d, "pptx").data))
    rtl = [
        p._p.pPr.get("rtl")
        for s in prs.slides
        for sh in s.shapes
        if sh.has_text_frame
        for p in sh.text_frame.paragraphs
        if p._p.pPr is not None
    ]
    assert rtl and "1" in rtl


def test_slide_text_is_shrunk_then_split_never_clipped() -> None:
    many = [
        f"This is bullet number {i} with a fairly long sentence about photosynthesis energy and plants."
        for i in range(26)
    ]
    d = slides("minimal", 2).model_copy(
        update={
            "sections": [
                Section(
                    id="big",
                    title="Too much",
                    layout="title_bullets",
                    status="done",
                    blocks=blocks({"id": "bb", "type": "bullets", "ordered": False, "items": many}),
                )
            ]
        }
    )
    res = render_document(d, "pptx")
    prs = Presentation(io.BytesIO(res.data))
    titles = [s.shapes.title.text for s in prs.slides]
    assert (
        titles[0] == "Too much"
        and "(continued)" in titles[1]
        and any("split" in w for w in res.warnings)
    )
    text = " ".join(
        p.text
        for s in prs.slides
        for sh in s.shapes
        if sh.has_text_frame
        for p in sh.text_frame.paragraphs
    )
    assert all(f"number {i} " in text for i in range(26)), "no bullet may be lost"
    small = slides("minimal", 2).model_copy(
        update={
            "sections": [
                Section(
                    id="m",
                    title="Medium",
                    layout="title_bullets",
                    status="done",
                    blocks=blocks(
                        {"id": "mb", "type": "bullets", "ordered": False, "items": many[:9]}
                    ),
                )
            ]
        }
    )
    medium = render_document(small, "pptx")
    prs2 = Presentation(io.BytesIO(medium.data))
    assert len(prs2.slides) == 1  # fits after shrinking: no split


def test_pdf_slides_shrink_long_content_to_stay_on_the_page() -> None:
    long = " ".join(["Photosynthesis converts light energy into chemical energy."] * 40)
    d = slides("minimal", 2).model_copy(
        update={
            "sections": [
                Section(
                    id="l",
                    title="Long",
                    layout="title_bullets",
                    status="done",
                    blocks=blocks({"id": "lb", "type": "paragraph", "text": long}),
                )
            ]
        }
    )
    res = render_document(d, "pdf")
    assert pymupdf.open(stream=res.data, filetype="pdf").page_count == 1 and any(
        "shrunk" in w for w in res.warnings
    )


# -- golden structure snapshots ------------------------------------------------------------------------------------
def summarize(fmt: str, data: bytes) -> Any:
    out = reopen(fmt, data)
    if fmt in ("md",):
        return data.decode().splitlines()
    if fmt == "html":
        t = _Tags()
        t.feed(data.decode())
        return [
            x
            for x in t.tags
            if x
            not in (
                "path",
                "g",
                "defs",
                "style",
                "clippath",
                "use",
                "rect",
                "circle",
                "line",
                "polyline",
                "metadata",
                "text",
                "tspan",
            )
        ]
    if fmt == "pdf":
        return [
            {
                "lines": [ln for ln in p.get_text().splitlines() if ln.strip()][:12],
                "images": len(p.get_images()),
            }
            for p in out
        ]
    if fmt == "docx":
        return [[p.style.name, p.text[:50]] for p in out.paragraphs if p.text.strip()] + [
            ["TABLES", len(out.tables)],
            ["PICTURES", len(out.inline_shapes)],
        ]
    if fmt == "pptx":
        return [
            {
                "title": s.shapes.title.text,
                "shapes": sorted(
                    {sh.shape_type.name if sh.shape_type else "PLACEHOLDER" for sh in s.shapes}
                ),
                "notes": s.notes_slide.notes_text_frame.text if s.has_notes_slide else "",
            }
            for s in out.slides
        ]
    raise AssertionError(fmt)


GOLDEN_CASES = [
    ("report-academic", lambda: report("academic"), ["md", "html", "pdf", "docx"]),
    ("report-classic", lambda: report("classic-report"), ["md", "pdf", "docx"]),
    ("arabic", arabic, ["md", "pdf", "docx"]),
    ("slides-bold-pitch", lambda: slides("bold-pitch"), ["md", "pdf", "pptx"]),
    ("slides-dark", lambda: slides("dark-slides"), ["pdf", "pptx"]),
]


@pytest.mark.parametrize("name,make,formats", GOLDEN_CASES, ids=[c[0] for c in GOLDEN_CASES])
def test_golden_structure_does_not_regress(name: str, make: Any, formats: list[str]) -> None:
    """A change in rendered structure (headings, pages, slide shapes, styles) must be deliberate:
    run with UPDATE_GOLDEN=1 to accept it, and review the diff."""
    for fmt in formats:
        got = summarize(fmt, render_document(make(), fmt).data)
        path = GOLDEN / f"{name}.{fmt}.json"
        if os.environ.get("UPDATE_GOLDEN") == "1" or not path.exists():
            path.write_text(json.dumps(got, indent=1, ensure_ascii=False) + "\n")
            continue
        assert got == json.loads(path.read_text()), (
            f"{name}.{fmt} changed (UPDATE_GOLDEN=1 to accept)"
        )


def test_html_slides_are_a_wide_deck_with_slides_that_scale() -> None:
    doc = report().model_copy(update={"kind": "slides"})
    html = render_document(doc, "html").data.decode()
    assert "<body class=deck>" in html
    assert (
        "container-type: inline-size" in html and "cqw" in html
    )  # text scales with the slide, so it never overflows
    assert "<body class=deck>" not in render_document(report(), "html").data.decode()
