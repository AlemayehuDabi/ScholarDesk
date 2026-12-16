from __future__ import annotations

import io
import json
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import docx
import pymupdf
import pytest
from fastapi.testclient import TestClient
from pptx import Presentation

from scholardesk.api.app import build_context, create_app
from scholardesk.config import Settings
from scholardesk.docmodel.store import DocumentStore
from scholardesk.llm.testing import ScriptedLLM

from .conftest import TOKEN
from .render_fixtures import arabic, report, slides

A = "/api/v1"


@pytest.fixture()
def api(tmp_path: Path) -> Iterator[TestClient]:
    ctx = build_context(Settings(data_dir=tmp_path / "d", token=TOKEN))
    with TestClient(create_app(ctx=ctx), headers={"Authorization": f"Bearer {TOKEN}"}) as c:
        c.ctx, c.tmp = ctx, tmp_path  # type: ignore[attr-defined]
        yield c


def store(api: TestClient) -> DocumentStore:
    return DocumentStore(api.ctx.db)  # type: ignore[attr-defined]


def wait(c: TestClient, job_id: str) -> dict[str, Any]:
    end = time.monotonic() + 90
    while time.monotonic() < end:
        j: dict[str, Any] = c.get(f"{A}/jobs/{job_id}").json()
        if j["status"] in {"done", "error", "cancelled"}:
            return j
        time.sleep(0.05)
    raise TimeoutError


def export(api: TestClient, doc_id: str, **body: Any) -> dict[str, Any]:
    return wait(api, api.post(f"{A}/documents/{doc_id}/export", json=body).json()["jobId"])


def test_themes_endpoint_lists_the_ten_themes_with_swatches(api: TestClient) -> None:
    themes = {t["id"]: t for t in api.get(f"{A}/themes").json()}
    assert {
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
    } <= set(themes)
    t = themes["dark-slides"]
    assert (
        t["colors"]["bg"] == "#0f172a"
        and len(t["colors"]["chart"]) >= 6
        and t["slides"]["accent"]
        and t["fonts"]["body"] == "Noto Sans"
    )


def test_user_themes_in_the_data_dir_are_offered_and_usable(api: TestClient) -> None:
    base = json.loads(
        (
            Path(__file__).parents[1] / "scholardesk" / "themes" / "minimal" / "theme.json"
        ).read_text()
    )
    base.update(id="brand-kit", name="Brand kit")
    d = api.ctx.settings.data_dir / "themes" / "brand-kit"  # type: ignore[attr-defined]
    d.mkdir(parents=True)
    (d / "theme.json").write_text(json.dumps(base))
    from scholardesk.themes import THEMES

    try:
        assert "brand-kit" in {t["id"] for t in api.get(f"{A}/themes").json()}
        doc = store(api).create(report("brand-kit"))
        assert export(api, doc.id, format="html")["status"] == "done"
    finally:
        THEMES.unregister("brand-kit")


def test_formats_depend_on_the_document_kind(api: TestClient) -> None:
    assert {f["key"] for f in api.get(f"{A}/export/formats", params={"kind": "slides"}).json()} == {
        "md",
        "html",
        "pdf",
        "pptx",
    }
    docs = api.get(f"{A}/export/formats", params={"kind": "report"}).json()
    assert {f["key"] for f in docs} == {"md", "html", "pdf", "docx"} and next(
        f for f in docs if f["key"] == "pdf"
    )["ext"] == ".pdf"


@pytest.mark.parametrize(
    "fmt,mime,magic",
    [
        ("pdf", "application/pdf", b"%PDF"),
        ("docx", "wordprocessingml", b"PK"),
        ("md", "text/markdown", b"# "),
        ("html", "text/html", b"<!doctype"),
    ],
)
def test_export_job_writes_a_file_that_can_be_downloaded(
    api: TestClient, fmt: str, mime: str, magic: bytes
) -> None:
    doc = store(api).create(report())
    j = export(api, doc.id, format=fmt, theme_id="modern")
    assert j["status"] == "done", j
    r = j["result"]
    assert (
        r["file"] == f"Photosynthesis-a-short-report-v1-modern.{fmt}"
        and r["bytes"] > 100
        and r["format"] == fmt
    )
    got = api.get(f"{A}/exports/{r['file']}")
    assert (
        got.status_code == 200
        and mime in got.headers["content-type"]
        and got.content.startswith(magic)
        and len(got.content) == r["bytes"]
    )
    assert (api.ctx.settings.workspace_dir / "exports" / r["file"]).exists()  # type: ignore[attr-defined]


def test_slides_export_to_pptx_and_report_warnings_are_returned(api: TestClient) -> None:
    doc = store(api).create(slides("dark-slides"))
    j = export(api, doc.id, format="pptx")
    assert j["status"] == "done" and j["result"]["file"].endswith("-dark-slides.pptx")
    prs = Presentation(io.BytesIO(api.get(f"{A}/exports/{j['result']['file']}").content))
    assert len(prs.slides) == 7
    arabic_doc = store(api).create(arabic())
    pdf = export(api, arabic_doc.id, format="pdf")
    assert any("Arabic text in this PDF" in w for w in pdf["result"]["warnings"])


def test_citation_style_can_be_chosen_at_export_time(api: TestClient) -> None:
    doc = store(api).create(report())
    apa = api.get(f"{A}/exports/{export(api, doc.id, format='md')['result']['file']}").text
    ieee = api.get(
        f"{A}/exports/{export(api, doc.id, format='md', citation_style='ieee', theme_id='minimal')['result']['file']}"
    ).text
    assert "(Smith & Doe, 2020)" in apa and "\\[1\\]" in ieee and "(Smith" not in ieee


def test_export_errors_are_readable_job_errors(api: TestClient) -> None:
    doc = store(api).create(report())
    bad = export(api, doc.id, format="pptx")
    assert bad["status"] == "error" and "only available for slides" in bad["error"]
    assert "Unknown export format" in export(api, doc.id, format="odt")["error"]
    assert api.post(f"{A}/documents/nope/export", json={"format": "pdf"}).status_code == 404
    assert (
        api.post(
            f"{A}/documents/{doc.id}/export", json={"format": "pdf", "citation_style": "chicago"}
        ).status_code
        == 422
    )


def test_an_older_version_or_branch_can_be_exported(api: TestClient) -> None:
    s = store(api)
    doc = s.create(report())
    s.apply(doc.id, [{"op": "set_meta", "patch": {"title": "Second title"}}])
    s.create_branch(doc.id, "alt")
    s.apply(doc.id, [{"op": "set_meta", "patch": {"title": "Branch title"}}], branch="alt")
    old = export(api, doc.id, format="md", version=1)["result"]["file"]
    assert api.get(f"{A}/exports/{old}").text.startswith("# Photosynthesis: a short report")
    main = export(api, doc.id, format="md")["result"]["file"]
    assert api.get(f"{A}/exports/{main}").text.startswith("# Second title")
    branch = export(api, doc.id, format="md", branch="alt")["result"]["file"]
    assert api.get(f"{A}/exports/{branch}").text.startswith("# Branch title")


def test_downloads_reject_path_tricks_and_missing_files(api: TestClient) -> None:
    for bad in ("..%2F..%2Fetc%2Fpasswd", "..", "a/b.pdf", ".hidden", "x" * 300):
        assert api.get(f"{A}/exports/{bad}").status_code in (400, 404, 422), bad
    assert api.get(f"{A}/exports/missing.pdf").status_code == 404
    assert api.post(f"{A}/exports/missing.pdf/copy", json={"dest": "/tmp/x.pdf"}).status_code == 404


def test_save_as_copies_to_the_chosen_path(api: TestClient) -> None:
    doc = store(api).create(report())
    name = export(api, doc.id, format="docx")["result"]["file"]
    dest = api.tmp / "My report.docx"  # type: ignore[attr-defined]
    assert api.post(f"{A}/exports/{name}/copy", json={"dest": str(dest)}).json() == {
        "saved": str(dest)
    }
    assert docx.Document(str(dest)).core_properties.title == "Photosynthesis: a short report"
    assert api.post(f"{A}/exports/{name}/copy", json={"dest": "relative.docx"}).status_code == 422
    assert api.post(f"{A}/exports/{name}/copy", json={"dest": str(api.tmp)}).status_code == 422  # type: ignore[attr-defined]
    assert (
        api.post(
            f"{A}/exports/{name}/copy", json={"dest": str(api.tmp / "nope" / "x.docx")}
        ).status_code
        == 422
    )  # type: ignore[attr-defined]


def test_preview_is_html_in_the_requested_theme(api: TestClient) -> None:
    doc = store(api).create(report("academic"))
    default = api.get(f"{A}/documents/{doc.id}/preview")
    dark = api.get(f"{A}/documents/{doc.id}/preview", params={"theme_id": "dark-slides"})
    assert (
        default.status_code == 200
        and "text/html" in default.headers["content-type"]
        and "<h2" in default.text
    )
    assert (
        "#0f172a" in dark.text and "#0f172a" not in default.text
    )  # the theme changes the look, not the content
    assert api.get(f"{A}/documents/{doc.id}/preview", params={"theme_id": "nope"}).status_code in (
        404,
        422,
    )
    assert api.get(f"{A}/documents/nope/preview").status_code == 404


def test_switching_theme_never_calls_the_model(api: TestClient) -> None:
    """PRODUCT 4.1: 'Switching theme never calls the AI again'."""
    llm = ScriptedLLM()
    api.ctx.services["llm"].set(llm)  # type: ignore[attr-defined]
    doc = store(api).create(report())
    for theme in ("academic", "modern", "dark-slides", "teacher"):
        assert (
            api.get(f"{A}/documents/{doc.id}/preview", params={"theme_id": theme}).status_code
            == 200
        )
        assert export(api, doc.id, format="pdf", theme_id=theme)["status"] == "done"
    assert llm.calls == []


def test_the_exported_pdf_really_uses_the_chosen_theme(api: TestClient) -> None:
    doc = store(api).create(report("academic"))
    plain = export(api, doc.id, format="pdf", theme_id="minimal")["result"]["file"]
    cover = export(api, doc.id, format="pdf", theme_id="classic-report")["result"]["file"]
    a = pymupdf.open(stream=api.get(f"{A}/exports/{plain}").content, filetype="pdf")
    b = pymupdf.open(stream=api.get(f"{A}/exports/{cover}").content, filetype="pdf")
    assert b.page_count > a.page_count  # the classic report adds a cover page and a contents page
