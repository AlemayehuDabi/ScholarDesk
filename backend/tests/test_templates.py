"""D-024 "a template is everything": the template collection, slide layouts in every format, document pictures
(store, API, embedding, backup) and template-aware generation."""

from __future__ import annotations

import io
import json
import time
import zipfile
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pymupdf
import pytest
from docx import Document as Docx
from evals.layouts.run import CASES, check
from fastapi.testclient import TestClient
from PIL import Image
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE

from scholardesk.api.app import build_context, create_app
from scholardesk.config import Settings
from scholardesk.create.assets import AssetError, SampleAssets, normalise
from scholardesk.create.pipeline import template_slots
from scholardesk.create.schemas import SLIDE_LAYOUTS
from scholardesk.create.templates import TEMPLATES, describe, preview_document, template_to_document
from scholardesk.docmodel.blocks import ImageBlock
from scholardesk.docmodel.model import Document, Section, parse_block
from scholardesk.llm.testing import ScriptedLLM
from scholardesk.render import render_document
from scholardesk.render.layouts import read_slide, split_item
from scholardesk.themes import THEMES, ensure_themes

from .conftest import TOKEN

A = "/api/v1"
CORE = {
    "thesis_defense",
    "lecture_slides",
    "conference_talk",
    "classroom_lesson",
    "project_pitch",
    "journal_club",
}
STUDIO = {
    "visual_story", "architecture_project", "documentary", "swiss_report", "field_report",
    "luxury_brand", "creative_pitch", "data_story", "travel_journal", "lab_meeting",
}  # fmt: skip
NEW_LAYOUTS = {
    "agenda",
    "statement",
    "big_number",
    "kpis",
    "steps",
    "cards",
    "timeline",
    "image_full",
    "gallery",
    "closing",
}


def png(w: int = 64, h: int = 40, color: str = "#336699") -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (w, h), color).save(out, "PNG")
    return out.getvalue()


# -- the collection -----------------------------------------------------------------------------------------
def test_the_collection_is_registered_with_a_look_and_every_sample_is_valid() -> None:
    ensure_themes()
    assert CORE | STUDIO | {"lab_report"} <= set(TEMPLATES.keys())
    for tid in CORE | STUDIO:
        t = TEMPLATES.get(tid)
        assert t.collection == ("core" if tid in CORE else "studio") and t.theme in THEMES, tid
        assert t.kind == "slides" and t.example and all(s.layout and s.sample for s in t.slots), tid
        assert t.slots[0].layout in ("title", "image_full"), tid
    assert TEMPLATES.get("lab_report").theme == "lab"
    used = {s.layout for t in map(TEMPLATES.get, CORE | STUDIO) for s in t.slots}
    assert used >= NEW_LAYOUTS  # every new layout has at least one template that shows it


def test_a_new_document_gets_structure_look_settings_and_sample_pictures_but_no_sample_text() -> (
    None
):
    doc = template_to_document(TEMPLATES.get("field_report"), language="ar")
    assert doc.themeId == "terra" and doc.language == "ar" and doc.settings.slideCount == 12
    assert [s.layout for s in doc.sections] == [
        s.layout for s in TEMPLATES.get("field_report").slots
    ]
    pics = [b for s in doc.sections for b in s.blocks]
    assert pics and all(
        isinstance(b, ImageBlock) and b.assetId.startswith("sample:") and b.alt for b in pics
    )
    assert all(s.status == "outline" for s in doc.sections)


def test_the_preview_fills_sample_content_and_describe_reports_collection_and_layouts() -> None:
    t = TEMPLATES.get("data_story")
    doc = preview_document(t)
    assert doc.title == "Student Wellbeing 2026" and all(s.blocks for s in doc.sections)
    d = describe(t)
    assert d["collection"] == "studio" and d["audience"] == "research"
    assert [s["layout"] for s in d["sections"]][:2] == ["title", "kpis"]


def test_the_classic_templates_are_unchanged() -> None:
    for tid in ("essay", "cv", "thesis_chapter", "meeting_minutes"):
        t = TEMPLATES.get(tid)
        assert t.collection == "classic" and not any(s.sample for s in t.slots)


# -- reading blocks by convention ----------------------------------------------------------------------------
def test_items_and_numbers_are_read_from_ordinary_blocks() -> None:
    assert (
        split_item("**Sampling**: 12 sites").head,
        split_item("**Sampling**: 12 sites").body,
    ) == ("Sampling", "12 sites")
    assert (
        split_item("**71%** feel they belong").head,
        split_item("**71%** feel they belong").body,
    ) == ("71%", "feel they belong")
    assert (split_item("plain").head, split_item("plain").body) == ("", "plain")
    sec = Section(
        id="s",
        title="Since 2021",
        layout="big_number",
        blocks=[
            parse_block({"id": "a", "type": "heading", "level": 1, "text": "62"}),
            parse_block({"id": "b", "type": "paragraph", "text": "bird species"}),
        ],
    )
    sc = read_slide(sec, 3)
    assert sc.number == "62" and sc.caption == "bird species"


def test_layout_eval_expectations_accept_good_answers_and_reject_bad_ones() -> None:
    cases = {c["id"]: c for c in json.loads(CASES.read_text())}
    good = [{"type": "bullets", "items": ["**71%** belong", "**6.4 h** sleep", "**38%** work"]}]
    assert check(cases["kpis"], good)[0]
    assert not check(cases["kpis"], [{"type": "paragraph", "text": "Belonging rose a lot."}])[0]
    assert check(
        cases["big_number"],
        [
            {"type": "heading", "level": 1, "text": "99%"},
            {"type": "paragraph", "text": "of people"},
        ],
    )[0]
    assert not check(cases["big_number"], [{"type": "paragraph", "text": "Most people"}])[0]
    two = [
        {"type": "heading", "level": 1, "text": "Strengths"}, {"type": "bullets", "items": ["a", "b"]},
        {"type": "heading", "level": 1, "text": "Limits"}, {"type": "bullets", "items": ["c"]},
    ]  # fmt: skip
    assert check(cases["two_column"], two)[0]


def test_slide_layouts_are_offered_to_the_model() -> None:
    assert set(SLIDE_LAYOUTS) >= NEW_LAYOUTS


# -- rendering every template in every format ------------------------------------------------------------------
@pytest.mark.parametrize("tid", sorted(CORE | STUDIO))
def test_every_template_renders_in_every_slide_format(tid: str) -> None:
    doc = preview_document(TEMPLATES.get(tid))
    for fmt in ("pptx", "html", "md"):
        res = render_document(doc, fmt, assets=SampleAssets())
        assert res.data
    prs = Presentation(io.BytesIO(render_document(doc, "pptx", assets=SampleAssets()).data))
    assert len(prs.slides) >= len(doc.sections)


@pytest.mark.parametrize("tid", ["field_report", "documentary"])
def test_pdf_slides_are_one_page_each(tid: str) -> None:
    doc = preview_document(TEMPLATES.get(tid))
    pdf: Any = pymupdf.open(  # type: ignore[no-untyped-call]
        stream=render_document(doc, "pdf", assets=SampleAssets()).data, filetype="pdf"
    )
    assert pdf.page_count == len(doc.sections)
    assert any(pdf[i].get_images() for i in range(pdf.page_count))


def test_right_to_left_decks_mirror_the_layout() -> None:
    doc = preview_document(TEMPLATES.get("field_report")).model_copy(update={"language": "ar"})
    prs = Presentation(io.BytesIO(render_document(doc, "pptx", assets=SampleAssets()).data))
    cover = prs.slides[0]
    pic = next(s for s in cover.shapes if s.shape_type == MSO_SHAPE_TYPE.PICTURE)
    assert pic.left < prs.slide_width // 2  # the photograph moves to the left
    html = render_document(doc, "html", assets=SampleAssets()).data.decode()
    assert 'dir="rtl"' in html


# -- pictures --------------------------------------------------------------------------------------------------
def test_pictures_are_checked_and_scaled_down() -> None:
    body, mime, w, h = normalise(png(4000, 2000))
    assert mime == "image/png" and max(w, h) == 3200
    with pytest.raises(AssetError):
        normalise(b"%PDF-1.4 not a picture")


def _deck_with_picture(asset_id: str) -> Document:
    return Document(
        id="d" * 32,
        kind="report",
        title="Report",
        language="en",
        sections=[
            Section(
                id="s1",
                title="Field",
                blocks=[
                    parse_block(
                        {
                            "id": "i",
                            "type": "image",
                            "assetId": asset_id,
                            "alt": "Dunes at dusk",
                            "caption": "Dune sea",
                        }
                    )
                ],
            )
        ],
    )


def test_pictures_are_embedded_in_word_html_and_pdf() -> None:
    doc = _deck_with_picture("sample:dunes")
    d = Docx(io.BytesIO(render_document(doc, "docx", assets=SampleAssets()).data))
    assert d.inline_shapes and d.inline_shapes[0]._inline.docPr.get("descr") == "Dunes at dusk"
    html = render_document(doc, "html", assets=SampleAssets()).data.decode()
    assert "data:image/jpeg;base64," in html and 'alt="Dunes at dusk"' in html
    pdf: Any = pymupdf.open(  # type: ignore[no-untyped-call]
        stream=render_document(doc, "pdf", assets=SampleAssets()).data, filetype="pdf"
    )
    assert pdf[0].get_images()
    md = render_document(doc, "md", assets=SampleAssets())
    assert "![Dunes at dusk](sample:dunes)" in md.data.decode()


def test_a_missing_picture_is_a_placeholder_with_a_warning_never_a_failure() -> None:
    doc = _deck_with_picture("f" * 32)
    for fmt in ("docx", "pdf", "html"):
        res = render_document(doc, fmt, assets=SampleAssets())
        assert res.data and (fmt == "html" or res.warnings), fmt


# -- API ----------------------------------------------------------------------------------------------------------
@pytest.fixture()
def api(tmp_path: Path) -> Iterator[TestClient]:
    ctx = build_context(Settings(data_dir=tmp_path / "d", token=TOKEN))
    with TestClient(create_app(ctx=ctx), headers={"Authorization": f"Bearer {TOKEN}"}) as c:
        c.ctx = ctx  # type: ignore[attr-defined]
        yield c


def wait(c: TestClient, job_id: str, timeout: float = 60) -> dict[str, Any]:
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        j: dict[str, Any] = c.get(f"{A}/jobs/{job_id}").json()
        if j["status"] in {"done", "error", "cancelled"}:
            return j
        time.sleep(0.03)
    raise TimeoutError


def test_templates_list_and_preview_over_http(api: TestClient) -> None:
    listed = {t["id"]: t for t in api.get(f"{A}/templates").json()}
    assert (
        listed["documentary"]["collection"] == "studio" and listed["documentary"]["theme"] == "reel"
    )
    r = api.get(f"{A}/templates/documentary/preview", params={"first": 1})
    assert r.status_code == 200 and "After the Flood" in r.text and "data:image/jpeg" in r.text
    assert "The Night the Water Came" not in r.text  # only the first slide
    assert api.get(f"{A}/templates/nope/preview").status_code == 404


def test_pictures_upload_list_fetch_and_export(api: TestClient) -> None:
    doc = api.post(
        f"{A}/documents", json={"template_id": "visual_story", "title": "Forests"}
    ).json()
    up = api.post(
        f"{A}/documents/{doc['id']}/assets", files={"file": ("p.png", png(), "image/png")}
    )
    assert up.status_code == 200, up.text
    asset = up.json()
    assert asset["width"] == 64 and asset["mime"] == "image/png"
    assert [a["id"] for a in api.get(f"{A}/documents/{doc['id']}/assets").json()] == [asset["id"]]
    got = api.get(f"{A}/documents/{doc['id']}/assets/{asset['id']}")
    assert got.status_code == 200 and got.content[:8] == b"\x89PNG\r\n\x1a\n"
    sample = api.get(f"{A}/documents/{doc['id']}/assets/sample:forest")
    assert sample.status_code == 200 and sample.headers["content-type"] == "image/jpeg"
    bad = api.post(
        f"{A}/documents/{doc['id']}/assets", files={"file": ("x.txt", b"hello there", "text/plain")}
    )
    assert bad.status_code == 415
    assert (
        api.post(
            f"{A}/documents/{'0' * 32}/assets", files={"file": ("p.png", png(), "image/png")}
        ).status_code
        == 404
    )
    # the uploaded picture goes into an image block and comes out in the preview
    full = api.get(f"{A}/documents/{doc['id']}").json()
    block = {"id": "img1", "type": "image", "assetId": asset["id"], "alt": "Blue square"}
    r = api.post(
        f"{A}/documents/{doc['id']}/ops",
        json={
            "base_version": full["version"],
            "ops": [{"op": "insert_block", "sectionId": full["sections"][0]["id"], "block": block}],
        },
    )
    assert r.status_code == 200, r.text
    assert 'alt="Blue square"' in api.get(f"{A}/documents/{doc['id']}/preview").text


def test_pictures_go_with_a_backup_and_come_back(api: TestClient, tmp_path: Path) -> None:
    pid = api.post(f"{A}/projects", json={"name": "Field"}).json()["id"]
    doc = api.post(
        f"{A}/documents", json={"kind": "report", "title": "R", "project_id": pid}
    ).json()
    asset = api.post(
        f"{A}/documents/{doc['id']}/assets", files={"file": ("p.png", png(), "image/png")}
    ).json()
    j = wait(api, api.post(f"{A}/projects/{pid}/backup").json()["jobId"])
    assert j["status"] == "done", j
    path = api.ctx.settings.workspace_dir / "backups" / j["result"]["name"]  # type: ignore[attr-defined]
    with zipfile.ZipFile(path) as z:
        assert any(n.startswith("files/asset-") for n in z.namelist())
        assert asset["id"] in z.read("data/doc_assets.jsonl").decode()
    ctx2 = build_context(Settings(data_dir=tmp_path / "other", token=TOKEN))
    with TestClient(create_app(ctx=ctx2), headers={"Authorization": f"Bearer {TOKEN}"}) as other:
        j = wait(
            other, other.post(f"{A}/projects/restore", json={"path": str(path)}).json()["jobId"]
        )
        assert j["status"] == "done", j
        got = other.get(f"{A}/documents/{doc['id']}/assets/{asset['id']}")
        assert got.status_code == 200 and got.content[:4] == b"\x89PNG"


# -- generation -------------------------------------------------------------------------------------------------
def test_an_outline_from_a_template_keeps_its_slots_layouts_and_pictures(api: TestClient) -> None:
    doc = api.post(
        f"{A}/documents", json={"template_id": "field_report", "title": "Wetlands"}
    ).json()
    slots = TEMPLATES.get("field_report").slots
    reply = {
        "title": "Peatland revival",
        "sections": [
            {"title": f"New {i}", "level": 2, "intent": f"Fit {i}.", "layout": "title_bullets"}
            for i in range(len(slots))
        ],
    }
    llm = ScriptedLLM().when("You plan", reply)
    api.ctx.services["llm"].set(llm, ctx_size=4096)  # type: ignore[attr-defined]
    j = wait(
        api,
        api.post(
            f"{A}/documents/{doc['id']}/outline", json={"request": "Peatland revival in Wales"}
        ).json()["jobId"],
    )
    assert j["status"] == "done", j
    out = api.get(f"{A}/documents/{doc['id']}").json()
    assert [s["layout"] for s in out["sections"]] == [s.layout for s in slots]
    assert [s["title"] for s in out["sections"]][:2] == ["New 0", "New 1"]
    assert out["sections"][0]["blocks"][0]["assetId"] == "sample:leaves"
    system = llm.calls[0]["messages"][0]["content"]
    assert "follows a template" in system and '(layout "big_number")' in system


def test_writing_a_slide_keeps_its_pictures_and_gets_layout_instructions(api: TestClient) -> None:
    doc = api.post(
        f"{A}/documents", json={"template_id": "field_report", "title": "Wetlands"}
    ).json()
    first = doc["sections"][0]

    def reply(ms: Any) -> dict[str, Any]:
        return {
            "blocks": [{"type": "paragraph", "text": "Five years of field data."}],
            "notes": "Welcome.",
        }

    llm = ScriptedLLM().when("You write one part", reply)
    api.ctx.services["llm"].set(llm, ctx_size=4096)  # type: ignore[attr-defined]
    j = wait(
        api,
        api.post(f"{A}/documents/{doc['id']}/generate", json={"section_ids": [first["id"]]}).json()[
            "jobId"
        ],
    )
    assert j["status"] == "done", j
    sec = api.get(f"{A}/documents/{doc['id']}").json()["sections"][0]
    assert [b["type"] for b in sec["blocks"]] == ["paragraph", "image"]
    assert "subtitle of one line" in llm.calls[0]["messages"][0]["content"]


def test_template_slots_only_apply_to_unwritten_template_documents() -> None:
    doc = template_to_document(TEMPLATES.get("lecture_slides"))
    assert len(template_slots(doc)) == len(doc.sections)
    written = doc.model_copy(
        update={
            "sections": [doc.sections[0].model_copy(update={"status": "done"}), *doc.sections[1:]]
        }
    )
    assert template_slots(written) == []
    assert template_slots(template_to_document(TEMPLATES.get("essay"))) == []
