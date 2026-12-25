"""Slides are placed once (render/compose.py) and painted by every format and the editor's canvas (D-027)."""

from __future__ import annotations

import io
import re
import subprocess
import sys
from collections.abc import Iterator
from itertools import combinations
from pathlib import Path
from typing import Any

import pymupdf
import pytest
from fastapi.testclient import TestClient
from pptx import Presentation

from scholardesk.api.app import build_context, create_app
from scholardesk.config import Settings
from scholardesk.create.assets import SampleAssets
from scholardesk.docmodel.model import Document, Section
from scholardesk.render import render_context, render_document
from scholardesk.render.charts import value_axis
from scholardesk.render.compose import (
    BOTTOM,
    MIN_PT,
    Chart,
    Composer,
    H,
    Picture,
    Shape,
    Slide,
    Table,
    Text,
    W,
)
from scholardesk.render.layouts import read_slide, split_number
from scholardesk.render.measure import Ruler
from scholardesk.themes import THEMES, contrast_ratio, ensure_themes, get_theme

from .render_fixtures import CHART, blocks

A, TOKEN = "/api/v1", "t0ken"
ensure_themes()
SLIDE_THEMES = [
    k for k in sorted(THEMES.keys()) if "slides" in get_theme(k).kinds or not get_theme(k).kinds
]


def sec(layout: str, title: str, *raw: dict[str, Any], notes: str | None = None) -> Section:
    raw = tuple(
        {"id": f"{re.sub(r'[^a-z]', '', title.lower())}{i}", **b} for i, b in enumerate(raw)
    )
    return Section(
        id=f"s-{layout}-{len(title)}",
        title=title,
        layout=layout,
        status="done",
        notes=notes,
        blocks=blocks(*raw),
    )


def P(text: str) -> dict[str, Any]:
    return {"type": "paragraph", "text": text}


def L(*items: str, ordered: bool = False) -> dict[str, Any]:
    return {"type": "bullets", "ordered": ordered, "items": list(items)}


def pic(name: str) -> dict[str, Any]:
    return {
        "type": "image",
        "assetId": f"sample:{name}",
        "alt": f"Alt {name}",
        "caption": f"Picture of {name}",
    }


TABLE = {"type": "table", "caption": "Observations", "header": ["", "C3", "C4", "CAM"], "rows": [["First product", "3-PGA", "Oxaloacetate", "Malic acid"], ["Separation", "None", "In space", "In time"], ["Loss", "30", "3", "1"]]}  # fmt: skip


def every_layout() -> list[Section]:
    head = {"type": "heading", "level": 2}
    return [
        sec("title", "Photosynthesis", P("Biology 101")),
        sec("title_bullets", "Why it matters", P("In short."), L("It stores energy", "It makes oxygen")),
        sec("title_bullets", "A plain title that is long enough to need two whole lines on a slide of any theme", L("One")),
        sec("table", "Compared", TABLE, notes="Say this aloud."),
        sec("chart", "Heat", {"type": "chart", "caption": "Carbon", "chart": CHART}),
        sec("chart", "Heat and text", L("C3 loses most", "C4 hardly changes"), {"type": "chart", "chart": CHART}),
        sec("two_column", "Two stages", {**head, "text": "Light"}, L("Thylakoid"), {**head, "text": "Dark"}, L("Stroma")),
        sec("section_header", "Part one", P("The start")),
        sec("quote", "In their words", {"type": "quote", "text": "Catch in flight the light.", "source": "Mayer"}, P("Said in 1845.")),
        sec("statement", "The idea", P("Every breath began as sunlight."), P("A second line.")),
        sec("big_number", "How much", {**head, "text": "120 Gt"}, P("of carbon a year"), P("By land plants.")),
        sec("kpis", "Numbers", L("**30%** lost at 35 C", "**2x** the yield")),
        sec("steps", "The cycle", L("**Fixation**: rubisco", "**Reduction**: energy", "**Regeneration**: again", ordered=True)),
        sec("cards", "Strategies", L("**C3**: usual", "**C4**: in space", "**CAM**: in time", "**None**: algae")),
        sec("timeline", "History", L("**1779**: light needed", "**1845**: energy", "**1950**: the cycle")),
        sec("agenda", "Today", L("Why", "Light", "Dark", "Heat", "Crops", "Questions")),
        sec("image_text", "A leaf", pic("leaves"), L("Stomata", "Veins")),
        sec("image_full", "Sunlight", pic("forest"), P("All of it.")),
        sec("gallery", "Three", pic("leaves"), pic("forest"), pic("cells")),
        sec("closing", "Questions?", P("Tuesday 14:00"), L("Room 5")),
    ]  # fmt: skip


def deck(sections: list[Section], theme: str = "atlas", language: str = "en") -> Document:
    return Document(
        id="d",
        kind="slides",
        title="Deck",
        authors=["Ada"],
        language=language,
        themeId=theme,
        sections=sections,
    )


def compose(doc: Document, tmp: Path, *, split: bool = True) -> list[Slide]:
    ctx = render_context(doc, get_theme(doc.themeId), tmp, assets=SampleAssets())
    return Composer(ctx.theme, ctx, split=split).deck()


def words(text: str) -> set[str]:
    return set(re.findall(r"\w+", re.sub(r"[*]", "", text).lower()))


def said(doc: Document) -> set[str]:
    return set().union(
        *(words(s.title) | words(" ".join(b.plain_text() for b in s.blocks)) for s in doc.sections)
    )


def shown(fmt: str, data: bytes) -> str:
    if fmt == "html":
        return re.sub(r"<[^>]+>", " ", data.decode().split("</head>")[1])
    if fmt == "pdf":
        pdf: Any = pymupdf.open(stream=data, filetype="pdf")  # type: ignore[no-untyped-call]
        return " ".join(p.get_text() for p in pdf)
    out = []
    for slide in Presentation(io.BytesIO(data)).slides:
        for sh in slide.shapes:
            if sh.has_text_frame:
                out.append(sh.text_frame.text)
            if sh.has_table:
                out += [c.text for r in sh.table.rows for c in r.cells]
    return " ".join(out)


# -- where things are ---------------------------------------------------------------------------------------------
@pytest.mark.parametrize("language", ["en", "ar"])
@pytest.mark.parametrize("theme", SLIDE_THEMES)
def test_text_stays_on_the_slide_readable_and_apart_in_every_theme(
    theme: str, language: str, tmp_path: Path
) -> None:
    doc = deck(every_layout(), theme, language)
    slides = compose(doc, tmp_path)
    assert len(slides) == len(doc.sections)
    ruler = Ruler(get_theme(theme), language)
    for s in slides:
        assert sum(isinstance(e, Text) and e.role == "title" for e in s.els) == 1, s.layout
        texts = [e for e in s.els if isinstance(e, Text)]
        for e in s.els:
            if isinstance(e, Text | Chart | Table | Picture):
                assert (
                    e.x >= -0.01
                    and e.y >= -0.01
                    and e.x + e.w <= W + 0.01
                    and e.y + e.h <= H + 0.01
                ), (s.layout, e)
        for t in texts:
            size = min(t.size * p.scale for p in t.paras)
            assert size >= (11 if t.role in ("page", "caption") else 12), (s.layout, t)
            tall = sum(
                ruler.lines(p.text.upper() if t.caps else p.text, t.size * p.scale, t.w - (1.3 * t.size / 72 if p.kind in ("bullet", "number") else 0), heading=p.heading, bold=p.bold)
                * t.size * p.scale * p.lh / 72
                for p in t.paras
            )  # fmt: skip
            assert t.role == "mark" or tall <= t.h + 0.03, (s.layout, t.role, tall, t.h)
            on = backdrop(s, t)
            for p in t.paras:
                if on is not None:
                    assert contrast_ratio(p.color or t.color, on) >= 3, (
                        s.layout,
                        t.role,
                        p.color or t.color,
                        on,
                    )
        solid = [
            e
            for e in s.els
            if isinstance(e, Chart | Table) or (isinstance(e, Text) and e.role != "mark")
        ]
        for a, b in combinations(solid, 2):
            ha, hb = (used(x, ruler) for x in (a, b))
            apart = (
                a.x + a.w <= b.x + 0.02
                or b.x + b.w <= a.x + 0.02
                or a.y + ha <= b.y + 0.02
                or b.y + hb <= a.y + 0.02
            )
            assert apart, (s.layout, a, b)


def used(e: Any, ruler: Ruler) -> float:
    """The height an element really covers: a body text box is as tall as its area, not as its text."""
    if not isinstance(e, Text) or e.role != "body" or e.anchor != "top":
        return float(e.h)
    lines = sum(
        ruler.lines(p.text, e.size * p.scale, e.w - 0.5, heading=p.heading, bold=p.bold)
        * p.scale
        * p.lh
        for p in e.paras
    )
    return float((lines + e.gap * (len(e.paras) - 1)) * e.size / 72)


def backdrop(s: Slide, t: Text) -> str | None:
    """The solid colour behind a text box, None when it sits on a picture."""
    on: str | None = s.bg
    for e in s.els:
        if e is t:
            break
        inside = (
            e.x <= t.x + 0.01
            and e.y <= t.y + 0.01
            and e.x + e.w >= t.x + t.w - 0.01
            and e.y + e.h >= t.y + t.h - 0.01
        )
        if inside and isinstance(e, Shape) and e.kind == "rect" and e.fill and e.alpha == 1:
            on = e.fill
        elif inside and (
            isinstance(e, Picture) or (isinstance(e, Shape) and e.kind in ("scrim", "shade"))
        ):
            on = None
    return on


def test_right_to_left_slides_are_the_mirror_image(tmp_path: Path) -> None:
    ltr = compose(deck([every_layout()[16]], "atlas"), tmp_path)[0]
    rtl = compose(deck([every_layout()[16]], "atlas", "he-IL"), tmp_path)[0]
    pic, mirrored = (next(e for e in s.els if isinstance(e, Picture)) for s in (ltr, rtl))
    assert pic.x > W / 2 and mirrored.x == pytest.approx(W - pic.x - pic.w)


def test_measured_widths_match_the_text_in_the_pdf() -> None:
    text = "Plants convert light into chemical energy in two linked stages, and the second depends on the first."
    doc = deck([sec("title_bullets", "Lines", P(text))])
    pdf: Any = pymupdf.open(stream=render_document(doc, "pdf").data, filetype="pdf")  # type: ignore[no-untyped-call]
    ruler, seen = Ruler(get_theme("atlas"), "en"), 0
    for b in pdf[0].get_text("dict")["blocks"]:
        for ln in b["lines"]:
            shown_text, size = "".join(s["text"] for s in ln["spans"]), ln["spans"][0]["size"]
            if len(shown_text) > 20:
                seen += 1
                assert ruler.width(shown_text) * size == pytest.approx(
                    ln["bbox"][2] - ln["bbox"][0], rel=0.01
                )
    assert seen == ruler.lines(text, 28.8, W - 1.6) == 2


def test_little_text_is_set_larger_than_a_lot_of_text(tmp_path: Path) -> None:
    few = compose(deck([sec("title_bullets", "Few", L("One", "Two"))]), tmp_path)[0]
    many = compose(
        deck([sec("title_bullets", "Many", L(*[f"Point {i} about plants" for i in range(11)]))]),
        tmp_path,
    )[0]
    size = {
        s.title: next(e.size for e in s.els if isinstance(e, Text) and e.role == "body")
        for s in (few, many)
    }
    assert size["Few"] > get_theme("atlas").slides.bodySize > size["Many"] >= MIN_PT


def test_a_word_is_never_cut_in_two_and_no_last_line_holds_one_word(tmp_path: Path) -> None:
    items = ["**Swakopmund**: day 1", "**Cape Cross**: day 4", "**Torra Bay**: day 11", "**Uitenhage**: day 19", "**Oranjemund**: day 21", "**Lüderitz**: day 30"]  # fmt: skip
    ruler = Ruler(get_theme("atlas"), "en")
    for s in compose(
        deck([sec("timeline", "Route", L(*items)), sec("cards", "Places", L(*items))]), tmp_path
    ):
        for t in (e for e in s.els if isinstance(e, Text)):
            for p in t.paras:
                word = (
                    ruler.longest_word(p.text, heading=p.heading, bold=p.bold)
                    * t.size
                    * p.scale
                    / 72
                )
                assert word <= t.w, (s.layout, p.text)
    title = "Everybody listens to the people that they like now"
    s = compose(deck([sec("statement", "Idea", P(title))], "riot"), tmp_path)[0]
    t = next(e for e in s.els if isinstance(e, Text) and title in e.paras[0].text)
    lines, last = Ruler(get_theme("riot"), "en").wrap(title, t.size, t.w)
    assert lines == 1 or last > 0.15


# -- nothing is lost ----------------------------------------------------------------------------------------------
@pytest.mark.parametrize("fmt", ["html", "pdf", "pptx"])
def test_every_word_of_every_layout_is_in_every_format(fmt: str) -> None:
    doc = deck(every_layout())
    missing = said(doc) - words(shown(fmt, render_document(doc, fmt, assets=SampleAssets()).data))
    in_chart = words("Sales Quarter Q1 Q2 Q3 North South")  # drawn as shapes or kept as chart data
    pictures = words("Alt leaves forest cells")  # descriptions, not visible text
    assert not missing - in_chart - pictures


@pytest.mark.parametrize("fmt", ["html", "pdf", "pptx"])
def test_what_does_not_fit_continues_and_every_format_has_the_same_slides(
    fmt: str, tmp_path: Path
) -> None:
    doc = deck([
        sec("cards", "Many cards", L(*[f"**Card{i}**: text{i}" for i in range(9)])),
        sec("title_bullets", "Text and chart", L(*[f"Bullet{i} is a sentence about plants, light and the sugar they store for later." for i in range(24)]), {"type": "chart", "chart": CHART}),
        sec("table", "Long table", {"type": "table", "header": ["No", "Word"], "rows": [[str(i), f"row{i}"] for i in range(40)]}),
    ])  # fmt: skip
    res = render_document(doc, fmt)
    text = shown(fmt, res.data)
    assert said(doc) - words(text) <= words("Sales Quarter Q1 Q2 Q3 North South")
    count = {
        "html": lambda: len(re.findall(r'<section class="slide', res.data.decode())),
        "pdf": lambda: pymupdf.open(stream=res.data, filetype="pdf").page_count,  # type: ignore[no-untyped-call]
        "pptx": lambda: len(Presentation(io.BytesIO(res.data)).slides),
    }[fmt]()
    assert count == len(compose(doc, tmp_path)) > 6 and "(continued)" in text
    assert any("continues" in w for w in res.warnings) and any("split" in w for w in res.warnings)


def test_a_chart_is_kept_when_its_text_needs_more_slides(tmp_path: Path) -> None:
    long = L(
        *[
            f"Bullet {i} is a sentence about plants, light and the sugar they store for later."
            for i in range(24)
        ]
    )
    slides = compose(
        deck([sec("chart", "Both", long, {"type": "chart", "chart": CHART})]), tmp_path
    )
    assert len(slides) > 2 and any(isinstance(e, Chart) for e in slides[-1].els)


@pytest.mark.parametrize("layout", ["title", "section_header"])
def test_a_table_or_chart_on_a_title_or_section_slide_is_drawn(layout: str, tmp_path: Path) -> None:
    table = {"type": "table", "header": ["No", "Word"], "rows": [["1", "leaf"]]}
    for raw, kind in ((table, Table), ({"type": "chart", "chart": CHART}, Chart)):
        [slide] = compose(deck([sec(layout, "Start", raw)]), tmp_path)
        assert any(isinstance(e, kind) for e in slide.els), kind


def test_the_canvas_keeps_one_slide_and_says_it_is_crowded(tmp_path: Path) -> None:
    sections = [
        sec("title_bullets", "Too much", L(*[f"Bullet {i} is a sentence about plants, light and the sugar they store for later." for i in range(24)])),
        sec("agenda", "Nine", L(*[f"Item {i}" for i in range(9)])),
        sec("title_bullets", "Fine", L("One")),
    ]  # fmt: skip
    slides = compose(deck(sections), tmp_path, split=False)
    assert [s.crowded for s in slides] == [True, True, False]
    body = next(e for e in slides[0].els if isinstance(e, Text) and e.role == "body")
    assert len(body.paras) == 24 and body.y + body.h <= BOTTOM + 0.01


def test_table_columns_follow_their_content_and_never_break_a_word(tmp_path: Path) -> None:
    s = compose(deck([sec("table", "T", P("A comment."), TABLE)]), tmp_path)[0]
    t = next(e for e in s.els if isinstance(e, Table))
    ruler = Ruler(get_theme("atlas"), "en")
    assert sum(t.cols) == pytest.approx(t.w) and t.numeric == [False, False, False, False]
    for j, width in enumerate(t.cols):
        longest = max(ruler.longest_word(r[j], bold=True) for r in [t.block.header, *t.block.rows])
        assert longest * t.size / 72 <= width - 0.3


# -- what each format draws ---------------------------------------------------------------------------------------
def test_powerpoint_has_real_titles_native_charts_and_the_theme_frame_on_every_slide() -> None:
    doc = deck(every_layout(), "bold-pitch")
    prs = Presentation(io.BytesIO(render_document(doc, "pptx", assets=SampleAssets()).data))
    assert [s.shapes.title.text for s in prs.slides] == [s.title for s in doc.sections]
    chart, table = prs.slides[4], prs.slides[3]
    assert any(sh.has_chart for sh in chart.shapes) and any(sh.has_table for sh in table.shapes)
    axis = next(sh.chart for sh in chart.shapes if sh.has_chart).value_axis
    assert (axis.minimum_scale, axis.maximum_scale) == (0, 25)
    assert table.notes_slide.notes_text_frame.text == "Say this aloud."


def test_the_web_deck_keeps_notes_off_the_slide_and_has_no_editor_marks() -> None:
    html = render_document(deck(every_layout()), "html", assets=SampleAssets()).data.decode()
    slide = html[html.index('id="s-s-table') :]
    assert (
        "Say this aloud." not in slide[: slide.index("</section>")] and "Say this aloud." in slide
    )
    assert "data-ref" not in html and "data-asset" not in html


def test_charts_share_one_scale_and_let_the_slide_show_through() -> None:
    from scholardesk.docmodel.blocks import ChartSpec
    from scholardesk.render.charts import ChartRenderer, ChartStyle

    spec = ChartSpec.model_validate(CHART)
    assert value_axis(spec) == (0, 25, 5)
    line = spec.model_copy(
        update={
            "type": "line",
            "series": [spec.series[0].model_copy(update={"values": [101.0, 104.0, 103.0]})],
        }
    )
    assert value_axis(line) == (101, 104, 1)
    negative = spec.model_copy(
        update={"series": [spec.series[0].model_copy(update={"values": [-4.0, 9.0]})]}
    )
    assert value_axis(negative) == (-5, 10, 5)
    assert value_axis(spec.model_copy(update={"type": "pie"})) is None
    theme = get_theme("meadow")
    svg = (
        ChartRenderer(theme)
        .render(
            spec, "svg", 8, 4, style=ChartStyle("#111111", "#555555", "#dddddd", theme.slides.bg)
        )
        .decode()
    )
    assert theme.slides.bg not in svg and theme.colors.bg not in svg


# -- the canvas ---------------------------------------------------------------------------------------------------
@pytest.fixture()
def api(tmp_path: Path) -> Iterator[TestClient]:
    ctx = build_context(Settings(data_dir=tmp_path / "d", token=TOKEN))
    with TestClient(create_app(ctx=ctx), headers={"Authorization": f"Bearer {TOKEN}"}) as c:
        yield c


def test_slides_are_drawn_as_exported_with_marks_to_edit_and_nothing_is_saved(
    api: TestClient,
) -> None:
    doc = api.post(
        f"{A}/documents", json={"kind": "slides", "title": "Deck", "theme_id": "atlas"}
    ).json()
    url = f"{A}/documents/{doc['id']}/slides"
    screen = [s.model_dump(mode="json") for s in every_layout()]
    r = api.post(url, json={"sections": screen})
    assert r.status_code == 200, r.text
    got = r.json()
    html = {s["id"]: s["html"] for s in got["slides"]}
    assert (
        [s["id"] for s in got["slides"]] == [s["id"] for s in screen]
        and got["theme_id"] == "atlas"
        and not got["rtl"]
    )
    table = html[screen[3]["id"]]
    tid = screen[3]["blocks"][0]["id"]
    assert (
        'data-ref="title"' in table
        and f'data-ref="{tid}.-1.1"' in table
        and f'data-ref="{tid}.0.1"' in table
    )
    cards = html[screen[13]["id"]]
    assert f'data-ref="{screen[13]["blocks"][0]["id"]}.0.head"' in cards
    assert (
        'data-asset="sample:leaves"' in html[screen[16]["id"]]
        and "base64" not in html[screen[16]["id"]]
    )
    assert api.get(f"{A}/documents/{doc['id']}").json()["version"] == doc["version"]
    assert api.post(url, json={}).json()["slides"] == []  # the stored deck is still empty


def test_one_slide_in_another_theme_keeps_its_number(api: TestClient) -> None:
    doc = api.post(f"{A}/documents", json={"kind": "slides", "title": "Deck"}).json()
    part = every_layout()[7]
    screen = [part.model_copy(update={"id": f"p{i}"}).model_dump(mode="json") for i in range(3)]
    got = api.post(
        f"{A}/documents/{doc['id']}/slides",
        json={"sections": screen, "ids": ["p2"], "theme_id": "chalk"},
    ).json()
    assert [s["id"] for s in got["slides"]] == ["p2"] and got["theme_id"] == "chalk"
    assert ">03</" in got["slides"][0]["html"]


def test_slide_fonts_come_from_the_app_and_only_presentations_have_slides(api: TestClient) -> None:
    doc = api.post(
        f"{A}/documents",
        json={"kind": "slides", "title": "D", "language": "ar", "theme_id": "atlas"},
    ).json()
    got = api.post(f"{A}/documents/{doc['id']}/slides", json={}).json()
    assert got["rtl"] and {"Noto Sans", "Noto Serif", "Noto Sans Arabic", "Noto Naskh Arabic"} <= {
        f["family"] for f in got["fonts"]
    }
    for f in got["fonts"]:
        assert api.get(f"{A}/fonts/{f['file']}").status_code == 200
    assert api.get(f"{A}/fonts/LICENSES.md").status_code == 404
    report = api.post(f"{A}/documents", json={"kind": "report", "title": "R"}).json()
    assert api.post(f"{A}/documents/{report['id']}/slides", json={}).status_code == 422
    assert api.post(f"{A}/documents/{'0' * 32}/slides", json={}).status_code == 404


def test_example_slides_show_a_template_or_a_theme_before_anything_is_created(
    api: TestClient,
) -> None:
    def get(**params: object) -> dict[str, Any]:
        r = api.get(f"{A}/example-slides", params=params)  # type: ignore[arg-type]
        assert r.status_code == 200, r.text
        out: dict[str, Any] = r.json()
        return out

    sizes = {t["id"]: len(t["sections"]) for t in api.get(f"{A}/templates").json()}
    story = get(template_id="documentary")
    assert story["theme_id"] == "reel" and len(story["slides"]) == sizes["documentary"]
    html = "".join(s["html"] for s in story["slides"])
    assert "After the Flood" in html and 'src="data:image/jpeg' in html  # nothing left to fetch
    assert "data-ref" not in html and "data-asset" not in html
    # the same slides in another look, only the first one
    one = get(template_id="documentary", theme_id="chalk", first=1)
    assert one["theme_id"] == "chalk" and len(one["slides"]) == 1
    assert "After the Flood" in one["slides"][0]["html"]
    # without a template: an example deck in the look a new deck gets, or in the chosen one
    new = api.post(f"{A}/documents", json={"kind": "slides"}).json()
    assert get(first=1)["theme_id"] == new["themeId"]
    assert get(theme_id="atlas")["theme_id"] == "atlas"
    assert len(api.get(f"{A}/documents").json()) == 1  # only the deck made above
    assert api.get(f"{A}/example-slides?template_id=nope").status_code == 404
    assert api.get(f"{A}/example-slides?template_id=lab_report").status_code == 422
    assert api.get(f"{A}/example-slides?theme_id=nope").status_code in (400, 404, 422)


def test_empty_parts_of_a_slide_can_be_clicked_on_the_canvas_and_are_never_exported(
    api: TestClient,
) -> None:
    doc = api.post(
        f"{A}/documents", json={"kind": "slides", "title": "D", "theme_id": "atlas"}
    ).json()

    def drawn(layout: str, blocks: list[dict[str, object]]) -> str:
        sec = {"id": "s1", "title": "", "layout": layout, "blocks": blocks, "status": "done"}
        r = api.post(f"{A}/documents/{doc['id']}/slides", json={"sections": [sec]})
        assert r.status_code == 200, r.text
        return str(r.json()["slides"][0]["html"])

    empty = drawn("title_bullets", [])
    assert 'data-ref="title"' in empty and 'data-ref="body"' in empty and "--hc:#" in empty
    for layout in ("cards", "steps", "timeline", "agenda", "kpis"):
        assert 'data-ref="new.0' in drawn(layout, []), layout
    assert 'data-ref="number"' in drawn("big_number", [])
    # an item stays in its place while its text is being typed again
    items = {"id": "b1", "type": "bullets", "ordered": False, "items": ["**One**: a", "", "Three"]}
    html = drawn("cards", [items])
    assert 'data-ref="b1.1"' in html and 'data-ref="b1.2"' in html
    line = {"id": "p1", "type": "paragraph", "text": ""}
    for layout in ("statement", "big_number", "cards", "title"):
        assert 'data-ref="p1"' in drawn(layout, [line]), layout
    # exports leave empty items out
    sec = Section.model_validate({"id": "s1", "title": "T", "layout": "cards", "blocks": [items]})
    assert [i.body for i in read_slide(sec).items] == ["a", "Three"]


def test_a_bold_start_is_the_big_part_of_a_key_figure_even_when_it_is_a_word() -> None:
    assert split_number("**Half** of all birds") == ("Half", "of all birds")
    assert split_number("**62%** of birds") == ("62%", "of birds")
    assert split_number("Birds: they fly") == ("", "Birds: they fly")
    assert split_number("120 million people") == ("120", "million people")  # not "120 m"
    assert split_number("5x faster") == ("5x", "faster")


def test_themes_are_loaded_once_when_the_first_requests_come_together() -> None:
    code = """
from concurrent.futures import ThreadPoolExecutor
from scholardesk.themes import get_theme
names = ["atlas", "chalk", "academic", "bold-pitch"] * 4
with ThreadPoolExecutor(16) as pool:
    print([t.id for t in pool.map(get_theme, names)] == names)
"""
    done = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=60)
    assert done.stdout.strip() == "True", done.stderr[-600:]
