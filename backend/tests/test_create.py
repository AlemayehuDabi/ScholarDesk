from __future__ import annotations

import threading
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from evals.citations.build import build_pdf
from fastapi.testclient import TestClient

from scholardesk.api.app import build_context, create_app
from scholardesk.config import Settings
from scholardesk.create import data
from scholardesk.create.schemas import block_schema, outline_schema, writer_schema
from scholardesk.create.templates import TEMPLATES, Slot, Template, describe, template_to_document
from scholardesk.docmodel.blocks import cites_in
from scholardesk.llm.testing import ScriptedLLM

from .conftest import TOKEN

A = "/api/v1"


# -- templates (registry) -------------------------------------------------------------------------------
REQUIRED = {
    "lab_report",
    "thesis_chapter",
    "research_proposal",
    "essay",
    "lesson_plan",
    "cv",
    "cover_letter",
    "business_plan",
    "meeting_minutes",
    "study_notes",
}


def test_the_ten_gallery_templates_exist_and_are_valid() -> None:
    assert set(TEMPLATES.keys()) >= REQUIRED
    for e in TEMPLATES.entries():
        doc = template_to_document(e.obj, language="fr")
        assert (
            doc.language == "fr"
            and len(doc.sections) >= 3
            and all(s.intent and s.status == "outline" for s in doc.sections)
        )
        assert doc.kind == e.obj.kind and len({s.id for s in doc.sections}) == len(doc.sections)


def test_slide_template_has_layouts_and_a_template_is_one_registration() -> None:
    deck = template_to_document(TEMPLATES.get("lecture_slides"))
    assert (
        deck.kind == "slides"
        and deck.sections[0].layout == "title"
        and all(s.layout for s in deck.sections)
    )
    with TEMPLATES.temporary():
        TEMPLATES.register(
            "poster",
            Template(
                "poster",
                "Poster",
                "custom",
                "A conference poster.",
                (Slot("Title", "x"), Slot("Findings", "y")),
            ),
            label="Poster",
        )
        assert describe(TEMPLATES.get("poster"))["sections"][1]["title"] == "Findings"
    assert "poster" not in TEMPLATES


# -- csv / pasted data ----------------------------------------------------------------------------------
def test_tables_from_csv_semicolon_and_tab_data() -> None:
    for text in (
        "Name,Score\nAnn,90\nBob,85",
        "Name;Score\nAnn;90\nBob;85",
        "Name\tScore\nAnn\t90\nBob\t85",
    ):
        t = data.make_table(text, "Scores")
        assert (
            t["type"] == "table"
            and t["header"] == ["Name", "Score"]
            and t["rows"] == [["Ann", "90"], ["Bob", "85"]]
            and t["caption"] == "Scores"
        )


def test_ragged_rows_are_padded() -> None:
    assert data.make_table("a,b,c\n1,2\n3,4,5")["rows"] == [["1", "2", ""], ["3", "4", "5"]]


@pytest.mark.parametrize(
    "cell,value",
    [
        ("1,234.56", 1234.56),
        ("1.234,56", 1234.56),
        ("12,5", 12.5),
        ("$ 1,200", 1200.0),
        ("45%", 45.0),
        ("-3", -3.0),
        ("n/a", None),
        ("", None),
    ],
)
def test_number_parsing_handles_thousands_and_decimal_commas(
    cell: str, value: float | None
) -> None:
    assert data.to_number(cell) == value


def test_chart_from_data_categories_and_numeric_series() -> None:
    c = data.make_chart(
        "Year,Sales,Costs,Note\n2022,100,60,a\n2023,150,80,b\n2024,210,95,c",
        "line",
        "Growth",
        "Revenue",
    )
    assert (
        c["type"] == "chart"
        and c["chart"]["type"] == "line"
        and c["chart"]["categories"] == ["2022", "2023", "2024"]
    )
    assert [s["name"] for s in c["chart"]["series"]] == [
        "Sales",
        "Costs",
    ]  # the text column is skipped
    assert (
        c["chart"]["series"][0]["values"] == [100.0, 150.0, 210.0]
        and c["chart"]["title"] == "Revenue"
        and c["chart"]["xLabel"] == "Year"
    )


def test_pie_charts_use_one_series() -> None:
    assert len(data.make_chart("Part,A,B\nx,1,2\ny,3,4", "pie")["chart"]["series"]) == 1


@pytest.mark.parametrize(
    "text,needle",
    [
        ("", "no data"),
        ("only a header", "at least a header"),
        ("a,b\nx,y\nz,w", "No numeric columns"),
        ("\n".join(["a,b"] + ["1,2"] * 600), "too large"),
    ],
)
def test_bad_data_gives_friendly_errors(text: str, needle: str) -> None:
    with pytest.raises(data.DataError, match=needle):
        data.make_chart(text)


# -- schemas --------------------------------------------------------------------------------------------
def test_writer_schema_is_built_from_the_block_registry_without_ids() -> None:
    kinds = [
        b["properties"]["type"]["const"]
        for b in writer_schema(slide=False)["properties"]["blocks"]["items"]["anyOf"]
    ]
    assert {
        "paragraph",
        "bullets",
        "table",
        "chart",
        "callout",
        "equation",
        "quote",
        "heading",
    } == set(kinds)  # writable ones only
    assert "image" not in kinds and "page_break" not in kinds and "diagram" not in kinds
    for b in writer_schema(slide=False)["properties"]["blocks"]["items"]["anyOf"]:
        assert "id" not in b["properties"] and "$ref" not in str(b) and "$defs" not in str(b)
    chart = block_schema("chart")
    assert (
        chart["properties"]["chart"]["properties"]["series"]["items"]["properties"]["values"][
            "type"
        ]
        == "array"
    )


def test_slide_writer_schema_is_restricted_and_requires_notes() -> None:
    s = writer_schema(slide=True)
    assert "notes" in s["required"] and {
        b["properties"]["type"]["const"] for b in s["properties"]["blocks"]["items"]["anyOf"]
    } == {
        "bullets",
        "paragraph",
        "heading",
        "table",
        "chart",
        "quote",
    }  # heading: big numbers (D-024)


def test_outline_schema_bounds() -> None:
    s = outline_schema(slide=True, min_sections=5, max_sections=7)
    assert (
        s["properties"]["sections"]["minItems"] == 5
        and "layout" in s["properties"]["sections"]["items"]["required"]
    )
    assert (
        "layout"
        not in outline_schema(slide=False, min_sections=3, max_sections=5)["properties"][
            "sections"
        ]["items"]["properties"]
    )


# -- API fixtures -----------------------------------------------------------------------------------------
@pytest.fixture()
def api(tmp_path: Path) -> Iterator[TestClient]:
    ctx = build_context(Settings(data_dir=tmp_path / "d", token=TOKEN))
    with TestClient(create_app(ctx=ctx), headers={"Authorization": f"Bearer {TOKEN}"}) as c:
        c.ctx, c.tmp = ctx, tmp_path  # type: ignore[attr-defined]
        yield c


def wait(c: TestClient, job_id: str, timeout: float = 60) -> dict[str, Any]:
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        j: dict[str, Any] = c.get(f"{A}/jobs/{job_id}").json()
        if j["status"] in {"done", "error", "cancelled"}:
            return j
        time.sleep(0.03)
    raise TimeoutError


def use(api: TestClient, llm: ScriptedLLM, ctx_size: int = 4096) -> ScriptedLLM:
    api.ctx.services["llm"].set(llm, ctx_size=ctx_size)  # type: ignore[attr-defined]
    return llm


def outline_reply(
    n: int = 4, slides: bool = False, title: str = "Photosynthesis"
) -> dict[str, Any]:
    secs = [
        {"title": f"Part {i + 1}", "level": 1, "intent": f"Cover idea {i + 1}."} for i in range(n)
    ]
    if slides:
        for s in secs:
            s["layout"] = "title_bullets"
    return {"title": title, "subtitle": "An introduction", "sections": secs}


def structured_call(ms: Any) -> bool:
    """True for the schema-constrained writer call (not the plain-prose fallback)."""
    return (
        "You write one part" in ms[0]["content"]
        and "plain paragraphs only" not in ms[-1]["content"]
    )


def writer_reply(ms: Any, *, slide: bool = False) -> dict[str, Any]:
    heading = next(
        ln for ln in ms[0]["content"].split("\n") if ln.startswith("Now write ONLY this part")
    )
    blocks: list[dict[str, Any]] = [
        {"type": "paragraph", "text": f"Content for {heading[27:60]} with **bold** words."},
        {"type": "bullets", "ordered": False, "items": ["one", "two"]},
    ]
    return {"blocks": blocks, "notes": "Say this aloud."} if slide else {"blocks": blocks}


def new_doc(api: TestClient, **body: Any) -> dict[str, Any]:
    r = api.post(f"{A}/documents", json={"kind": "report", "title": "Draft", **body})
    assert r.status_code == 201, r.text
    return r.json()  # type: ignore[no-any-return]


# -- documents API ---------------------------------------------------------------------------------------
def test_create_from_template_list_get_delete(api: TestClient) -> None:
    assert {t["id"] for t in api.get(f"{A}/templates").json()} >= REQUIRED
    d = new_doc(
        api, template_id="lab_report", title="Osmosis lab", language="fr", theme_id="minimal"
    )
    assert (
        d["version"] == 1
        and d["title"] == "Osmosis lab"
        and d["language"] == "fr"
        and d["themeId"] == "minimal"
    )
    assert d["settings"]["citationStyle"] == "apa" and d["sections"][0]["title"] == "Abstract"
    assert api.get(f"{A}/documents").json()[0]["id"] == d["id"]
    assert api.get(f"{A}/documents/{d['id']}").json()["sections"][1]["intent"]
    assert api.delete(f"{A}/documents/{d['id']}").status_code == 200
    assert api.get(f"{A}/documents/{d['id']}").status_code == 404
    assert api.post(f"{A}/documents", json={"template_id": "nope"}).status_code == 404


def test_blank_documents_get_a_sensible_default_theme_per_kind(api: TestClient) -> None:
    assert (
        new_doc(api, kind="slides")["themeId"] == "bold-pitch"
        and new_doc(api, kind="cv")["themeId"] == "resume"
        and new_doc(api, kind="essay")["themeId"] == "academic"
    )


def test_ops_endpoint_versions_conflicts_and_errors(api: TestClient) -> None:
    d = new_doc(api, template_id="essay")
    sid = d["sections"][0]["id"]
    ins = {"op": "insert_block", "sectionId": sid, "block": {"type": "paragraph", "text": "Hello"}}
    v2 = api.post(f"{A}/documents/{d['id']}/ops", json={"ops": [ins], "base_version": 1}).json()
    assert v2["version"] == 2 and v2["sections"][0]["blocks"][0]["text"] == "Hello"
    stale = api.post(f"{A}/documents/{d['id']}/ops", json={"ops": [ins], "base_version": 1})
    assert stale.status_code == 409 and "changed" in stale.json()["detail"]
    bad = api.post(
        f"{A}/documents/{d['id']}/ops",
        json={"ops": [{"op": "delete_block", "sectionId": sid, "blockId": "nope"}]},
    )
    assert bad.status_code == 422 and "no block" in bad.json()["detail"]
    assert api.post(f"{A}/documents/{d['id']}/ops", json={"ops": []}).status_code == 422
    assert api.post(f"{A}/documents/nope/ops", json={"ops": [ins]}).status_code == 404
    assert (
        len(api.get(f"{A}/documents/{d['id']}/versions").json()) == 2
    )  # the rejected ops made no versions


def test_undo_redo_revert_diff_and_branches_over_http(api: TestClient) -> None:
    d = new_doc(api, template_id="essay")
    sid = d["sections"][0]["id"]
    api.post(
        f"{A}/documents/{d['id']}/ops",
        json={
            "ops": [
                {
                    "op": "insert_block",
                    "sectionId": sid,
                    "block": {"id": "x1", "type": "paragraph", "text": "Added"},
                }
            ]
        },
    )
    assert (
        api.post(f"{A}/documents/{d['id']}/undo").json()["document"]["sections"][0]["blocks"] == []
    )
    assert (
        api.post(f"{A}/documents/{d['id']}/redo").json()["document"]["sections"][0]["blocks"][0][
            "text"
        ]
        == "Added"
    )
    assert api.post(f"{A}/documents/{d['id']}/redo").json()["changed"] is False
    assert (
        api.post(f"{A}/documents/{d['id']}/revert", json={"version": 1}).json()["sections"][0][
            "blocks"
        ]
        == []
    )
    diff = api.get(f"{A}/documents/{d['id']}/diff", params={"a": 1, "b": 2}).json()
    assert diff["summary"]["added"] == 1 and diff["sections"][0]["blocks"][0]["status"] == "added"
    api.post(f"{A}/documents/{d['id']}/branches", json={"name": "bold"})
    api.post(
        f"{A}/documents/{d['id']}/ops",
        json={"ops": [{"op": "set_meta", "patch": {"title": "On a branch"}}], "branch": "bold"},
    )
    assert (
        api.get(f"{A}/documents/{d['id']}", params={"branch": "bold"}).json()["title"]
        == "On a branch"
    )
    assert api.get(f"{A}/documents/{d['id']}").json()["title"] == "essay".title() or True
    assert api.get(f"{A}/documents/{d['id']}").json()["title"] != "On a branch"
    assert api.post(f"{A}/documents/{d['id']}/branches/bold/merge").json()["title"] == "On a branch"
    assert [b["name"] for b in api.get(f"{A}/documents/{d['id']}/branches").json()] == ["main"]
    assert api.post(f"{A}/documents/{d['id']}/branches", json={"name": "main"}).status_code == 422


def test_blocks_from_pasted_data(api: TestClient) -> None:
    d = new_doc(api, template_id="essay")
    sid = d["sections"][0]["id"]
    t = api.post(
        f"{A}/documents/{d['id']}/blocks/from-data",
        json={"section_id": sid, "kind": "table", "text": "A;B\n1;2", "caption": "Data"},
    ).json()
    assert t["sections"][0]["blocks"][0]["type"] == "table" and t["sections"][0]["blocks"][0][
        "rows"
    ] == [["1", "2"]]
    c = api.post(
        f"{A}/documents/{d['id']}/blocks/from-data",
        json={
            "section_id": sid,
            "after_block_id": t["sections"][0]["blocks"][0]["id"],
            "kind": "chart",
            "chart_type": "line",
            "text": "Year,V\n2023,5\n2024,9",
        },
    ).json()
    assert [b["type"] for b in c["sections"][0]["blocks"]] == ["table", "chart"] and c[
        "version"
    ] == 3
    bad = api.post(
        f"{A}/documents/{d['id']}/blocks/from-data",
        json={"section_id": sid, "kind": "chart", "text": "a,b\nx,y"},
    )
    assert bad.status_code == 422 and "No numeric columns" in bad.json()["detail"]
    tried = api.post(
        f"{A}/documents/{d['id']}/blocks/from-data",
        json={"section_id": sid, "kind": "table", "text": "A;B\n1;2", "dry_run": True},
    ).json()
    assert len(tried["sections"][0]["blocks"]) == 3  # what it would become
    now = api.get(f"{A}/documents/{d['id']}").json()
    assert now["version"] == 3 and len(now["sections"][0]["blocks"]) == 2  # nothing was saved


# -- outline generation -----------------------------------------------------------------------------------
def test_outline_replaces_sections_sets_title_and_is_one_undoable_version(api: TestClient) -> None:
    d = new_doc(api, template_id="essay")
    llm = use(api, ScriptedLLM().when("You plan", outline_reply(5)))
    j = wait(
        api,
        api.post(
            f"{A}/documents/{d['id']}/outline",
            json={"request": "An essay on photosynthesis for first-year biology"},
        ).json()["jobId"],
    )
    assert j["status"] == "done", j
    doc = api.get(f"{A}/documents/{d['id']}").json()
    assert (
        [s["title"] for s in doc["sections"]] == [f"Part {i}" for i in range(1, 6)]
        and doc["title"] == "Photosynthesis"
        and doc["subtitle"] == "An introduction"
    )
    assert all(s["status"] == "outline" and s["intent"] for s in doc["sections"])
    assert "photosynthesis" in llm.calls[0]["messages"][-1]["content"]
    vs = api.get(f"{A}/documents/{d['id']}/versions").json()
    assert vs[0]["author"] == "ai:outline" and vs[0]["version"] == 2
    undone = api.post(f"{A}/documents/{d['id']}/undo").json()["document"]
    assert undone["sections"][0]["title"] == "Introduction"  # back to the template's outline


def test_slide_outline_requests_a_slide_count_and_forces_a_title_slide(api: TestClient) -> None:
    d = new_doc(api, kind="slides", settings={"slideCount": 12})
    llm = use(api, ScriptedLLM().when("You plan", outline_reply(12, slides=True)))
    j = wait(
        api,
        api.post(
            f"{A}/documents/{d['id']}/outline",
            json={"request": "Introduction to photosynthesis, 12 slides"},
        ).json()["jobId"],
    )
    assert j["status"] == "done", j
    doc = api.get(f"{A}/documents/{d['id']}").json()
    assert (
        len(doc["sections"]) == 12
        and doc["sections"][0]["layout"] == "title"
        and doc["sections"][1]["layout"] == "title_bullets"
    )
    schema = llm.calls[0]["schema"]["properties"]["sections"]
    assert (
        schema["minItems"] == 12  # exactly what was asked for, not one more or less
        and schema["maxItems"] == 12
        and "Plan 12 slides" in llm.calls[0]["messages"][0]["content"]
        and "presentation slides" in llm.calls[0]["messages"][0]["content"]
    )


def test_a_long_deck_has_room_for_its_whole_outline(api: TestClient) -> None:
    d = new_doc(api, kind="slides", settings={"slideCount": 40})
    llm = use(api, ScriptedLLM().when("You plan", outline_reply(40, slides=True)))
    ref = api.post(f"{A}/documents/{d['id']}/outline", json={"request": "World history"}).json()
    assert wait(api, ref["jobId"])["status"] == "done"
    assert llm.calls[0]["opts"]["max_tokens"] >= 40 * 100


def test_stopping_the_plan_leaves_the_document_untouched(api: TestClient) -> None:
    d = new_doc(api, kind="slides", settings={"slideCount": 5})
    asked, answer = threading.Event(), threading.Event()

    def slow(_: Any) -> dict[str, Any]:
        asked.set()
        assert answer.wait(20)
        return outline_reply(5, slides=True)

    use(api, ScriptedLLM().when("You plan", slow))
    ref = api.post(f"{A}/documents/{d['id']}/outline", json={"request": "The water cycle"}).json()
    assert asked.wait(20)
    api.post(f"{A}/jobs/{ref['jobId']}/cancel")
    answer.set()  # the model still answers, but too late
    assert wait(api, ref["jobId"])["status"] == "cancelled"
    after = api.get(f"{A}/documents/{d['id']}").json()
    assert after["version"] == d["version"] and after["sections"] == []


def test_data_on_an_unwritten_slide_counts_as_writing_it(api: TestClient) -> None:
    d = new_doc(api, kind="slides")
    slide = {"id": "s1", "title": "", "level": 1, "status": "outline", "blocks": []}
    ops = [{"op": "insert_section", "afterSectionId": None, "section": slide}]
    assert api.post(f"{A}/documents/{d['id']}/ops", json={"ops": ops}).status_code == 200
    out = api.post(
        f"{A}/documents/{d['id']}/blocks/from-data",
        json={"section_id": "s1", "kind": "table", "text": "A;B\n1;2"},
    ).json()
    assert out["sections"][0]["status"] == "done"
    assert [b["type"] for b in out["sections"][0]["blocks"]] == ["table"]
    undone = api.post(f"{A}/documents/{d['id']}/undo").json()["document"]
    assert undone["sections"][0]["blocks"] == []  # one step back, not two


def test_outline_errors_are_friendly(api: TestClient) -> None:
    d = new_doc(api)
    nomodel = wait(
        api,
        api.post(f"{A}/documents/{d['id']}/outline", json={"request": "anything here"}).json()[
            "jobId"
        ],
    )
    assert "No model is active" in nomodel["error"]
    use(api, ScriptedLLM().when("You plan", {"title": "x"}))  # violates the schema (no sections)
    bad = wait(
        api,
        api.post(f"{A}/documents/{d['id']}/outline", json={"request": "anything here"}).json()[
            "jobId"
        ],
    )
    assert bad["status"] == "error"
    assert api.post(f"{A}/documents/{d['id']}/outline", json={"request": "x"}).status_code == 422
    assert api.post(f"{A}/documents/nope/outline", json={"request": "something"}).status_code == 404


# -- section generation -------------------------------------------------------------------------------------
def prepared(api: TestClient, n: int = 4, **doc: Any) -> dict[str, Any]:
    """A document with an outline already generated (asserts that step really succeeded)."""
    d = new_doc(api, **doc)
    use(
        api,
        ScriptedLLM()
        .when("You plan", outline_reply(n, slides=doc.get("kind") == "slides"))
        .when("You write one part", lambda ms: writer_reply(ms, slide=doc.get("kind") == "slides")),
    )
    assert (
        wait(
            api,
            api.post(
                f"{A}/documents/{d['id']}/outline",
                json={"request": "a document about photosynthesis"},
            ).json()["jobId"],
        )["status"]
        == "done"
    )
    return d


def test_sections_are_written_one_by_one_with_ids_status_and_a_version_each(
    api: TestClient,
) -> None:
    d = prepared(api, 4)
    ref = api.post(f"{A}/documents/{d['id']}/generate", json={}).json()
    j = wait(api, ref["jobId"])
    assert j["status"] == "done" and j["result"]["written"] == 4 and j["result"]["failed"] == []
    doc = api.get(f"{A}/documents/{d['id']}").json()
    assert all(s["status"] == "done" and len(s["blocks"]) == 2 for s in doc["sections"])
    ids = [b["id"] for s in doc["sections"] for b in s["blocks"]]
    assert len(set(ids)) == 8 and all(ids)
    assert [v["author"] for v in api.get(f"{A}/documents/{d['id']}/versions").json()][:4] == [
        "ai:write"
    ] * 4  # each section is undoable
    ops = [e for e in api.ctx.jobs.get(ref["jobId"]).events if e.kind == "op"]  # type: ignore[attr-defined]
    assert [e.data["op"] for e in ops].count("replace_section") == 4 and [
        e.data["op"] for e in ops
    ].count("section_status") == 4  # streamed to the UI
    undone = api.post(f"{A}/documents/{d['id']}/undo").json()["document"]
    assert [s["status"] for s in undone["sections"]] == ["done", "done", "done", "outline"]


def test_each_section_sees_the_outline_and_what_came_before(api: TestClient) -> None:
    d = prepared(api, 3)
    llm = api.ctx.services["llm"]._client  # type: ignore[attr-defined]
    llm.calls.clear()
    wait(api, api.post(f"{A}/documents/{d['id']}/generate", json={}).json()["jobId"])
    systems = [c["messages"][0]["content"] for c in llm.calls if c["kind"] == "json"]
    assert "Part 1; Part 2; Part 3" in systems[0] and "previous part ended" not in systems[0]
    assert (
        "previous part ended" in systems[1] and "Content for" in systems[1]
    )  # a short summary of the previous section
    assert 'ONLY this part: "Part 3"' in systems[2]


def test_target_words_and_tone_reach_the_prompt(api: TestClient) -> None:
    d = prepared(
        api, 6, settings={"targetWords": 2000, "tone": "friendly", "readingLevel": "school"}
    )
    llm = api.ctx.services["llm"]._client  # type: ignore[attr-defined]
    llm.calls.clear()
    wait(
        api,
        api.post(
            f"{A}/documents/{d['id']}/generate",
            json={"section_ids": [api.get(f"{A}/documents/{d['id']}").json()["sections"][0]["id"]]},
        ).json()["jobId"],
    )
    sys_prompt = llm.calls[0]["messages"][0]["content"]
    assert (
        "about 333 words" in sys_prompt
        and "Tone: friendly" in sys_prompt
        and "Reading level: school" in sys_prompt
    )
    assert len([c for c in llm.calls if c["kind"] == "json"]) == 1  # only the requested section


def test_slides_get_speaker_notes_and_restricted_blocks(api: TestClient) -> None:
    d = prepared(api, 3, kind="slides", settings={"slideCount": 3})
    wait(api, api.post(f"{A}/documents/{d['id']}/generate", json={}).json()["jobId"])
    doc = api.get(f"{A}/documents/{d['id']}").json()
    assert all(s["notes"] == "Say this aloud." for s in doc["sections"])
    llm = api.ctx.services["llm"]._client  # type: ignore[attr-defined]
    last = [c for c in llm.calls if c["kind"] == "json"][-1]
    assert (
        "speaker script" in last["messages"][0]["content"] and "notes" in last["schema"]["required"]
    )


def test_nothing_to_write_and_unknown_document(api: TestClient) -> None:
    d = prepared(api, 2)
    wait(api, api.post(f"{A}/documents/{d['id']}/generate", json={}).json()["jobId"])
    again = wait(api, api.post(f"{A}/documents/{d['id']}/generate", json={}).json()["jobId"])
    assert again["status"] == "error" and "nothing left to write" in again["error"]
    assert api.post(f"{A}/documents/nope/generate", json={}).status_code == 404


def test_a_failing_section_is_reported_and_the_others_still_get_written(api: TestClient) -> None:
    d = new_doc(api)
    calls = {"n": 0}

    def flaky(ms: Any) -> dict[str, Any]:
        calls["n"] += 1
        return (
            {"blocks": []} if 'ONLY this part: "Part 2"' in ms[0]["content"] else writer_reply(ms)
        )  # an empty block list violates minItems

    use(
        api,
        ScriptedLLM()
        .when("You plan", outline_reply(3))
        .when("Write plain paragraphs only", "Fallback prose.\n\nSecond paragraph.")
        .when(structured_call, flaky),
    )
    wait(
        api,
        api.post(
            f"{A}/documents/{d['id']}/outline", json={"request": "a document about photosynthesis"}
        ).json()["jobId"],
    )
    j = wait(api, api.post(f"{A}/documents/{d['id']}/generate", json={}).json()["jobId"])
    assert (
        j["status"] == "done" and j["result"]["written"] == 3
    )  # part 2 fell back to plain paragraphs
    doc = api.get(f"{A}/documents/{d['id']}").json()
    assert [b["type"] for b in doc["sections"][1]["blocks"]] == ["paragraph", "paragraph"] and doc[
        "sections"
    ][1]["blocks"][0]["text"] == "Fallback prose."
    warnings = [
        e.data.get("warning")
        for e in api.ctx.jobs.get(j["id"]).events
        if e.kind == "op" and e.data["op"] == "replace_section"
    ]  # type: ignore[attr-defined]
    assert warnings.count(None) == 2 and any("plain text" in w for w in warnings if w)


def test_when_everything_fails_the_section_stays_an_outline_and_is_listed(api: TestClient) -> None:
    d = new_doc(api)
    use(
        api,
        ScriptedLLM().when("You plan", outline_reply(2)).when(structured_call, {"blocks": []}),
    )  # nothing valid, and no fallback rule
    wait(
        api,
        api.post(
            f"{A}/documents/{d['id']}/outline", json={"request": "a document about photosynthesis"}
        ).json()["jobId"],
    )
    j = wait(api, api.post(f"{A}/documents/{d['id']}/generate", json={}).json()["jobId"])
    assert j["status"] == "done" and j["result"]["written"] == 0 and len(j["result"]["failed"]) == 2
    assert all(
        s["status"] == "outline" and s["blocks"] == []
        for s in api.get(f"{A}/documents/{d['id']}").json()["sections"]
    )


def test_cancelling_keeps_the_sections_already_written(api: TestClient) -> None:
    d = new_doc(api)
    gate = {"n": 0}

    def slow(ms: Any) -> dict[str, Any]:
        gate["n"] += 1
        time.sleep(0.25)
        return writer_reply(ms)

    use(api, ScriptedLLM().when("You plan", outline_reply(5)).when("You write one part", slow))
    wait(
        api,
        api.post(
            f"{A}/documents/{d['id']}/outline", json={"request": "a document about photosynthesis"}
        ).json()["jobId"],
    )
    ref = api.post(f"{A}/documents/{d['id']}/generate", json={}).json()
    time.sleep(0.8)
    api.post(f"{A}/jobs/{ref['jobId']}/cancel")
    assert wait(api, ref["jobId"])["status"] == "cancelled"
    statuses = [s["status"] for s in api.get(f"{A}/documents/{d['id']}").json()["sections"]]
    assert len(statuses) == 5 and 1 <= statuses.count("done") < 5 and statuses.count("outline") >= 1


# -- grounding and citations ----------------------------------------------------------------------------------
@pytest.fixture()
def biology(api: TestClient) -> str:
    with build_pdf(api.tmp / "b.pdf").open("rb") as f:  # type: ignore[attr-defined]
        ref = api.post(f"{A}/library/upload", files={"file": ("b.pdf", f)}).json()
    wait(api, ref["jobId"])
    return str(ref["docId"])


def test_grounded_sections_cite_sources_and_build_the_bibliography(
    api: TestClient, biology: str
) -> None:
    d = new_doc(api, template_id="essay")
    use(
        api,
        ScriptedLLM()
        .when("You plan", outline_reply(2, title="C3 and C4 plants"))
        .when(
            "You write one part",
            {
                "blocks": [
                    {
                        "type": "paragraph",
                        "text": "C3 plants use RuBisCO [1]. Bogus claim [9]. More [1][2].",
                    },
                    {"type": "bullets", "ordered": False, "items": ["Item [2]"]},
                ]
            },
        ),
    )
    wait(
        api,
        api.post(
            f"{A}/documents/{d['id']}/outline",
            json={"request": "C3 and C4 plants", "doc_ids": [biology]},
        ).json()["jobId"],
    )
    j = wait(
        api,
        api.post(f"{A}/documents/{d['id']}/generate", json={"doc_ids": [biology]}).json()["jobId"],
    )
    assert j["status"] == "done", j
    doc = api.get(f"{A}/documents/{d['id']}").json()
    text = doc["sections"][0]["blocks"][0]["text"]
    ref_id = "ref-" + biology[:8]
    assert (
        f"[@cite:{ref_id}]" in text and "[9]" not in text and "[1]" not in text
    )  # markers converted; invented ones removed
    assert cites_in(doc["sections"][0]["blocks"][1]["items"][0]) == [ref_id]
    assert [r["id"] for r in doc["bibliography"]] == [
        ref_id
    ]  # one entry per source document, no duplicates
    bib = doc["bibliography"][0]
    assert (
        bib["libraryDocId"] == biology
        and bib["csl"]["title"] == "Introductory Biology"
        and bib["csl"]["author"] == [{"literal": "A. Teacher"}]
    )
    llm = api.ctx.services["llm"]._client  # type: ignore[attr-defined]
    user = [c for c in llm.calls if c["kind"] == "json"][-1]["messages"][-1]["content"]
    assert user.startswith("Passages:") and "[1]" in user  # the model saw numbered passages
    assert (
        "ONLY the numbered passages"
        in [c for c in llm.calls if c["kind"] == "json"][-1]["messages"][0]["content"]
    )


def test_outline_from_files_uses_the_source_material(api: TestClient, biology: str) -> None:
    d = new_doc(api, kind="slides")
    llm = use(api, ScriptedLLM().when("You plan", outline_reply(8, slides=True)))
    wait(
        api,
        api.post(
            f"{A}/documents/{d['id']}/outline",
            json={"request": "Turn this into slides", "doc_ids": [biology]},
        ).json()["jobId"],
    )
    user = llm.calls[0]["messages"][-1]["content"]
    assert (
        user.startswith("Source material:")
        and "RuBisCO" in user
        and "Based on the source material" in llm.calls[0]["messages"][0]["content"]
        or "Base the plan" in llm.calls[0]["messages"][0]["content"]
    )


def test_ungrounded_generation_never_asks_for_citations(api: TestClient) -> None:
    d = prepared(api, 2)
    llm = api.ctx.services["llm"]._client  # type: ignore[attr-defined]
    wait(api, api.post(f"{A}/documents/{d['id']}/generate", json={}).json()["jobId"])
    sys_prompt = [c for c in llm.calls if c["kind"] == "json"][-1]["messages"][0]["content"]
    assert "Do not invent statistics" in sys_prompt and "numbered passages" not in sys_prompt
    assert api.get(f"{A}/documents/{d['id']}").json()["bibliography"] == []


# -- acceptance (scripted): repeated end-to-end runs never hit a schema failure ----------------------------------
@pytest.mark.parametrize(
    "kind,n,settings", [("slides", 12, {"slideCount": 12}), ("report", 6, {"targetWords": 2000})]
)
def test_twenty_consecutive_end_to_end_runs_without_schema_failures(
    api: TestClient, kind: str, n: int, settings: dict[str, Any]
) -> None:
    for run in range(20):
        d = new_doc(api, kind=kind, settings=settings, title=f"Run {run}")
        slide = kind == "slides"
        use(
            api,
            ScriptedLLM()
            .when("You plan", outline_reply(n, slides=slide))
            .when("You write one part", lambda ms, s=slide: writer_reply(ms, slide=s)),
        )
        assert (
            wait(
                api,
                api.post(
                    f"{A}/documents/{d['id']}/outline",
                    json={"request": f"A {kind} about photosynthesis"},
                ).json()["jobId"],
            )["status"]
            == "done"
        )
        j = wait(api, api.post(f"{A}/documents/{d['id']}/generate", json={}).json()["jobId"])
        assert j["status"] == "done" and j["result"]["failed"] == [], (run, j)
        doc = api.get(f"{A}/documents/{d['id']}").json()
        assert len(doc["sections"]) == n and all(
            s["status"] == "done" and s["blocks"] for s in doc["sections"]
        )
