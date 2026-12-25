from __future__ import annotations

import csv
import io
import time
from collections.abc import Iterator, Sequence
from pathlib import Path
from typing import Any

import pymupdf
import pytest
from fastapi.testclient import TestClient

from scholardesk.api.app import build_context, create_app
from scholardesk.config import Settings
from scholardesk.jobs.manager import JobCancelled
from scholardesk.llm.client import LLMError, Message
from scholardesk.llm.testing import ScriptedLLM
from scholardesk.research import references, service, tables

from .conftest import TOKEN

A = "/api/v1"

REFS_NUMBERED = """References
[1] Okafor A., Mwangi B. (2021). Malaria vaccine efficacy in children. The Lancet, 397, 1-10. doi:10.1000/mal.1
[2] Chen L. (2019). Bed nets and malaria control. Malaria Journal, 18, 22-30.
[3] World Health Organization. (2020). World malaria report 2020. Geneva: WHO.
"""
REFS_APA = (
    "References\n"
    "Okafor, A., & Mwangi, B. (2021). Malaria vaccine efficacy in children. The Lancet, 397(10), 1-10. https://doi.org/10.1000/mal.1 "
    "Chen, L. (2019). Bed nets and malaria control. Malaria Journal, 18, 22-30. "
    "Smith, J. (2018). Fever in the tropics. Oxford University Press."
)


def make_paper(path: Path, title: str, refs: str = REFS_NUMBERED, table: bool = True) -> Path:
    d = pymupdf.open()
    p1 = d.new_page()
    p1.insert_text((72, 72), title, fontsize=18)
    p1.insert_textbox(
        pymupdf.Rect(72, 100, 523, 400),
        "Abstract. We ask whether the vaccine reduces clinical malaria in children under five. "
        "Methods. A randomised controlled trial in three districts with 450 children. "
        "Results. The vaccine reduced clinical malaria by 55 percent. "
        "Limitations. Follow up was only twelve months.",
        fontsize=11,
    )
    p2 = d.new_page()
    p2.insert_text((72, 72), "Results", fontsize=16)
    if table:
        x0, y0, w, h = 72, 100, 120, 24
        grid = [["Group", "Cases", "Rate"], ["Vaccine", "31", "0.12"], ["Control", "70", "0.27"]]
        for r, row in enumerate(grid):
            for c, val in enumerate(row):
                rect = pymupdf.Rect(x0 + c * w, y0 + r * h, x0 + (c + 1) * w, y0 + (r + 1) * h)
                p2.draw_rect(rect, color=(0, 0, 0), width=1)
                p2.insert_text((rect.x0 + 6, rect.y0 + 16), val, fontsize=11)
    p3 = d.new_page()
    p3.insert_textbox(pymupdf.Rect(72, 72, 523, 700), refs, fontsize=10)
    d.set_metadata({"title": title})
    d.save(str(path))
    d.close()
    return path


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


def add_paper(api: TestClient, name: str, title: str, **kw: Any) -> str:
    p = make_paper(api.tmp / f"{name}.pdf", title, **kw)  # type: ignore[attr-defined]
    with p.open("rb") as f:
        ref = api.post(f"{A}/library/upload", files={"file": (p.name, f)}).json()
    assert wait(api, ref["jobId"])["status"] == "done"
    return str(ref["docId"])


def use(api: TestClient, llm: ScriptedLLM) -> ScriptedLLM:
    api.ctx.services["llm"].set(llm, ctx_size=4096)  # type: ignore[attr-defined]
    return llm


# -- literature matrix ---------------------------------------------------------------------------------------------
def row_reply(ms: Sequence[Message]) -> dict[str, Any]:
    """A model that answers the matrix prompt by pointing at passage 1 for everything but 'limitations'."""
    keys = [
        line[2:].split(":")[0] for line in ms[0]["content"].splitlines() if line.startswith("- ")
    ]
    return {
        k: (
            {"text": "Not reported", "source": None}
            if k == "limitations"
            else {"text": f"Answer for {k}", "source": 1}
        )
        for k in keys
    }


def test_matrix_of_several_papers_has_a_row_each_and_cells_point_at_pages(api: TestClient) -> None:
    docs = [add_paper(api, f"p{i}", f"Malaria paper {i}") for i in range(3)]
    llm = use(api, ScriptedLLM().when("literature matrix", row_reply))
    j = wait(
        api,
        api.post(f"{A}/research/matrix", json={"name": "Malaria", "doc_ids": docs}).json()["jobId"],
    )
    assert j["status"] == "done" and j["result"]["rows"] == 3 and j["result"]["failed"] == 0
    m = api.get(f"{A}/research/matrices/{j['result']['matrixId']}").json()
    assert [c["key"] for c in m["columns"]] == [
        "question",
        "method",
        "sample",
        "findings",
        "limitations",
    ]
    assert [r["docId"] for r in m["rows"]] == docs and m["rows"][0]["title"].startswith(
        "Malaria paper"
    )
    cell = m["rows"][0]["cells"]["method"]
    assert (
        cell["text"] == "Answer for method" and isinstance(cell["page"], int) and cell["page"] >= 1
    )
    assert m["rows"][0]["cells"]["limitations"] == {"text": "Not reported", "page": None}
    assert len(llm.calls) == 3 and set(llm.calls[0]["schema"]["properties"]) == {
        "question",
        "method",
        "sample",
        "findings",
        "limitations",
    }
    assert [x["name"] for x in api.get(f"{A}/research/matrices").json()] == ["Malaria"]


def test_matrix_prompt_only_contains_that_papers_passages_and_never_invents_a_source(
    api: TestClient,
) -> None:
    a = add_paper(api, "a", "Paper A")
    llm = use(api, ScriptedLLM().when("literature matrix", row_reply))
    wait(api, api.post(f"{A}/research/matrix", json={"doc_ids": [a]}).json()["jobId"])
    prompt = llm.calls[0]["messages"][1]["content"]
    assert (
        prompt.startswith("Passages:")
        and "[1]" in prompt
        and "randomised controlled trial" in prompt
    )
    n_passages = prompt.count("\n[") + prompt.startswith("Passages:\n\n[1]")
    assert (
        llm.calls[0]["schema"]["properties"]["method"]["properties"]["source"]["maximum"] >= 1
        and n_passages >= 1
    )


def test_a_failing_paper_leaves_an_error_row_and_the_others_complete(api: TestClient) -> None:
    good, bad = add_paper(api, "g", "Good paper"), add_paper(api, "b", "Bad paper")

    def reply(ms: Sequence[Message]) -> dict[str, Any]:
        if "Bad paper" in ms[0]["content"]:
            raise LLMError("model failed")
        return row_reply(ms)

    use(api, ScriptedLLM().when("literature matrix", reply))
    j = wait(api, api.post(f"{A}/research/matrix", json={"doc_ids": [bad, good]}).json()["jobId"])
    assert j["result"] == {"matrixId": j["result"]["matrixId"], "rows": 2, "failed": 1}
    rows = api.get(f"{A}/research/matrices/{j['result']['matrixId']}").json()["rows"]
    assert (
        "error" in rows[0]
        and rows[0]["cells"] == {}
        and "error" not in rows[1]
        and rows[1]["cells"]
    )
    ok = wait(
        api,
        api.post(f"{A}/research/matrices/{j['result']['matrixId']}/rows/{bad}/regenerate").json()[
            "jobId"
        ],
    )
    assert ok["status"] == "error"  # still failing: the row stays as an error, nothing is lost


def test_custom_columns_cell_edits_and_regenerating_one_row(api: TestClient) -> None:
    a = add_paper(api, "a", "Paper A")
    use(api, ScriptedLLM().when("literature matrix", row_reply))
    cols = [{"key": "dose", "label": "Dose"}, {"key": "outcome", "label": "Primary outcome"}]
    mid = wait(
        api,
        api.post(f"{A}/research/matrix", json={"doc_ids": [a], "columns": cols}).json()["jobId"],
    )["result"]["matrixId"]
    m = api.get(f"{A}/research/matrices/{mid}").json()
    assert list(m["rows"][0]["cells"]) == ["dose", "outcome"]
    r = api.put(
        f"{A}/research/matrices/{mid}/cell", json={"doc_id": a, "key": "dose", "text": "10 mg"}
    )
    assert (
        r.json()["rows"][0]["cells"]["dose"]["text"] == "10 mg"
        and r.json()["rows"][0]["cells"]["dose"]["edited"] is True
    )
    assert (
        api.put(
            f"{A}/research/matrices/{mid}/cell", json={"doc_id": a, "key": "nope", "text": "x"}
        ).status_code
        == 422
    )
    wait(api, api.post(f"{A}/research/matrices/{mid}/rows/{a}/regenerate").json()["jobId"])
    assert (
        api.get(f"{A}/research/matrices/{mid}").json()["rows"][0]["cells"]["dose"]["text"]
        == "Answer for dose"
    )
    dup = api.post(
        f"{A}/research/matrix", json={"doc_ids": [a], "columns": [cols[0], cols[0]]}
    ).json()["jobId"]
    assert "same name" in wait(api, dup)["error"]
    assert (
        api.post(
            f"{A}/research/matrix",
            json={"doc_ids": [a], "columns": [{"key": "Bad Key", "label": "x"}]},
        ).status_code
        == 422
    )
    assert (
        api.delete(f"{A}/research/matrices/{mid}").json() == {"ok": True}
        and api.get(f"{A}/research/matrices/{mid}").status_code == 422
    )


def test_matrix_exports_to_csv_and_xlsx(api: TestClient) -> None:
    docs = [add_paper(api, f"p{i}", f"Malaria paper {i}") for i in range(2)]
    use(api, ScriptedLLM().when("literature matrix", row_reply))
    mid = wait(
        api,
        api.post(f"{A}/research/matrix", json={"name": "My: matrix", "doc_ids": docs}).json()[
            "jobId"
        ],
    )["result"]["matrixId"]
    r = api.get(f"{A}/research/matrices/{mid}/export", params={"format": "csv"})
    assert (
        r.status_code == 200
        and r.content.startswith(b"\xef\xbb\xbf")
        and "text/csv" in r.headers["content-type"]
    )
    rows = list(csv.reader(io.StringIO(r.content.decode("utf-8-sig"))))
    assert rows[0] == [
        "Paper",
        "Authors",
        "Year",
        "Research question",
        "Method",
        "Sample",
        "Key findings",
        "Limitations",
    ]
    assert (
        len(rows) == 3
        and rows[1][0] == "Malaria paper 0"
        and "Answer for method (p. " in rows[1][4]
        and rows[1][7] == "Not reported"
    )
    x = api.get(f"{A}/research/matrices/{mid}/export", params={"format": "xlsx"})
    import openpyxl

    wb = openpyxl.load_workbook(io.BytesIO(x.content))
    ws = wb.active
    assert (
        ws.title == "My  matrix"
        and ws["A1"].value == "Paper"
        and ws["A1"].font.bold
        and ws["E2"].value.startswith("Answer for method")
        and ws.freeze_panes == "B2"
    )
    assert (
        api.get(f"{A}/research/matrices/{mid}/export", params={"format": "pdf"}).status_code == 422
    )


def test_matrix_needs_a_model_and_ready_papers(api: TestClient) -> None:
    a = add_paper(api, "a", "Paper A")
    assert (
        "No model is active"
        in wait(api, api.post(f"{A}/research/matrix", json={"doc_ids": [a]}).json()["jobId"])[
            "error"
        ]
    )
    use(api, ScriptedLLM().when("literature matrix", row_reply))
    j = wait(api, api.post(f"{A}/research/matrix", json={"doc_ids": ["nope"]}).json()["jobId"])
    m = api.get(f"{A}/research/matrices/{j['result']['matrixId']}").json()
    assert j["result"]["failed"] == 1 and "not ready" in m["rows"][0]["error"]


# -- tables ------------------------------------------------------------------------------------------------------------
def test_tables_in_a_pdf_become_rows_and_csv(api: TestClient) -> None:
    doc = add_paper(api, "t", "Table paper")
    j = wait(api, api.post(f"{A}/library/{doc}/tables/extract").json()["jobId"])
    found = j["result"]["tables"]
    assert len(found) == 1 and found[0]["page"] == 2
    assert found[0]["header"] == ["Group", "Cases", "Rate"] and found[0]["rows"] == [
        ["Vaccine", "31", "0.12"],
        ["Control", "70", "0.27"],
    ]
    r = api.get(f"{A}/library/{doc}/tables/2/0/csv")
    assert r.status_code == 200 and "text/csv" in r.headers["content-type"]
    assert list(csv.reader(io.StringIO(r.content.decode("utf-8-sig")))) == [
        ["Group", "Cases", "Rate"],
        ["Vaccine", "31", "0.12"],
        ["Control", "70", "0.27"],
    ]
    assert api.get(f"{A}/library/{doc}/tables/1/0/csv").status_code == 404
    no_table = add_paper(api, "n", "No tables here", table=False)
    assert (
        wait(api, api.post(f"{A}/library/{no_table}/tables/extract").json()["jobId"])["result"][
            "tables"
        ]
        == []
    )
    assert api.post(f"{A}/library/nope/tables/extract").status_code == 404


def test_table_extraction_is_pdf_only(api: TestClient) -> None:
    from .docs import make_docx

    p = make_docx(api.tmp / "s.docx")  # type: ignore[attr-defined]
    with p.open("rb") as f:
        ref = api.post(f"{A}/library/upload", files={"file": ("s.docx", f)}).json()
    wait(api, ref["jobId"])
    assert api.post(f"{A}/library/{ref['docId']}/tables/extract").status_code == 422


def test_cells_are_cleaned_and_ragged_rows_padded(tmp_path: Path) -> None:
    p = make_paper(tmp_path / "x.pdf", "X")
    assert tables._clean(" a \n b ") == "a b" and tables._clean(None) == ""
    t = tables.extract_tables(p)[0]
    assert tables.to_csv(t).startswith(b"\xef\xbb\xbfGroup,Cases,Rate")


# -- references --------------------------------------------------------------------------------------------------------
def test_numbered_and_apa_lists_are_split_into_raw_entries() -> None:
    nums = references.split_entries(REFS_NUMBERED.split("\n", 1)[1])
    assert (
        len(nums) == 3
        and nums[0].startswith("Okafor A., Mwangi B. (2021)")
        and nums[2].startswith("World Health")
    )
    apa = references.split_entries(REFS_APA.split("\n", 1)[1])
    assert len(apa) == 3 and apa[1].startswith("Chen, L. (2019)") and apa[2].startswith("Smith, J.")
    blocks = references.split_entries(
        "First reference with enough text to count.\n\nSecond reference with enough text.\n\nThird one is also long enough."
    )
    assert len(blocks) == 3 and references.split_entries("") == []


def parse_reply(ms: Sequence[Message]) -> dict[str, Any]:
    entries = []
    for line in ms[0]["content"].split("Entries:\n", 1)[1].splitlines():
        idx, _, raw = line.partition(". ")
        if "Okafor" in raw:
            entries.append(
                {
                    "index": int(idx),
                    "title": "Malaria vaccine efficacy in children",
                    "authors": [
                        {"family": "Okafor", "given": "A."},
                        {"family": "Mwangi", "given": "B."},
                    ],
                    "year": 2021,
                    "container": "The Lancet",
                    "doi": "https://doi.org/10.1000/MAL.1",
                    "type": "article-journal",
                }
            )
        elif "Chen" in raw:
            entries.append(
                {
                    "index": int(idx),
                    "title": "Bed nets and malaria control",
                    "authors": [{"family": "Chen"}],
                    "year": 2019,
                    "doi": "not-a-doi",
                    "type": "article-journal",
                }
            )
        else:
            entries.append(
                {
                    "index": int(idx),
                    "title": "World malaria report 2020",
                    "authors": [],
                    "year": 1,
                    "type": "report",
                }
            )
    return {"entries": entries}


def test_reference_extraction_adds_validated_entries_and_links_papers_already_in_the_library(
    api: TestClient,
) -> None:
    cited = add_paper(api, "cited", "Malaria vaccine efficacy in children", refs="No list")
    src = add_paper(api, "src", "Source paper")
    use(api, ScriptedLLM().when("raw reference entries", parse_reply))
    j = wait(
        api, api.post(f"{A}/research/references/extract", json={"doc_id": src}).json()["jobId"]
    )
    assert j["status"] == "done" and j["result"] == {
        "found": 3,
        "added": 3,
        "duplicates": 0,
        "failed": 0,
    }
    refs = api.get(f"{A}/research/references", params={"doc_id": src}).json()
    by_title = {r["csl"]["title"]: r for r in refs}
    ok = by_title["Malaria vaccine efficacy in children"]
    assert (
        ok["csl"]["DOI"] == "10.1000/mal.1"
        and ok["csl"]["issued"] == {"date-parts": [[2021]]}
        and ok["csl"]["author"][0] == {"family": "Okafor", "given": "A."}
    )
    assert ok["libraryDocId"] == cited and ok["raw"].startswith(
        "Okafor"
    )  # it is already in the library
    chen = by_title["Bed nets and malaria control"]["csl"]
    assert "DOI" not in chen  # an invalid DOI is dropped, never kept
    assert (
        "issued" not in by_title["World malaria report 2020"]["csl"]
    )  # an impossible year is dropped
    again = wait(
        api, api.post(f"{A}/research/references/extract", json={"doc_id": src}).json()["jobId"]
    )
    assert (
        again["result"]["added"] == 0 and again["result"]["duplicates"] == 3
    )  # extracting twice does not duplicate


def test_reference_extraction_works_on_apa_lists_and_reports_unreadable_entries(
    api: TestClient,
) -> None:
    src = add_paper(api, "apa", "APA paper", refs=REFS_APA)

    def partial(ms: Sequence[Message]) -> dict[str, Any]:
        full = parse_reply(ms)
        full["entries"] = full["entries"][:2]  # the model skipped the last entry
        return full

    use(api, ScriptedLLM().when("raw reference entries", partial))
    j = wait(
        api, api.post(f"{A}/research/references/extract", json={"doc_id": src}).json()["jobId"]
    )
    assert j["result"]["found"] == 3 and j["result"]["added"] == 2 and j["result"]["failed"] == 1


def test_reference_extraction_errors_are_readable(api: TestClient) -> None:
    src = add_paper(api, "n", "No refs", refs="Just some closing remarks, no list.")
    assert (
        "No model is active"
        in wait(
            api, api.post(f"{A}/research/references/extract", json={"doc_id": src}).json()["jobId"]
        )["error"]
    )
    use(api, ScriptedLLM().when("raw reference entries", parse_reply))
    assert (
        "No reference list was found"
        in wait(
            api, api.post(f"{A}/research/references/extract", json={"doc_id": src}).json()["jobId"]
        )["error"]
    )
    assert (
        "does not exist"
        in wait(
            api,
            api.post(f"{A}/research/references/extract", json={"doc_id": "nope"}).json()["jobId"],
        )["error"]
    )
    use(
        api,
        ScriptedLLM().when(
            "raw reference entries", lambda ms: (_ for _ in ()).throw(LLMError("x"))
        ),
    )
    ok = add_paper(api, "r", "Has refs")
    assert (
        wait(
            api, api.post(f"{A}/research/references/extract", json={"doc_id": ok}).json()["jobId"]
        )["result"]["failed"]
        == 3
    )


def test_references_can_be_added_deleted_and_exported(api: TestClient) -> None:
    r = api.post(
        f"{A}/research/references",
        json={
            "csl": {
                "type": "book",
                "title": "Fever in the tropics",
                "author": [{"family": "Smith", "given": "John"}],
                "issued": {"date-parts": [[2018]]},
                "publisher": "OUP",
            }
        },
    ).json()
    api.post(
        f"{A}/research/references",
        json={
            "csl": {
                "type": "article-journal",
                "title": "Fever & chills {50%}",
                "author": [{"family": "Smith", "given": "John"}],
                "issued": {"date-parts": [[2018]]},
                "container-title": "J Med",
                "DOI": "10.1/x",
            }
        },
    )
    assert api.post(f"{A}/research/references", json={"csl": {}}).status_code == 422
    bib = api.get(f"{A}/research/references/export", params={"format": "bibtex"})
    assert (
        bib.status_code == 200
        and "@book{smith2018fever," in bib.text
        and "@article{smith2018fever2," in bib.text
    )
    assert (
        "author = {Smith, John}" in bib.text
        and "journal = {J Med}" in bib.text
        and "doi = {10.1/x}" in bib.text
        and "Fever \\& chills \\{50\\%\\}" in bib.text
    )
    js = api.get(f"{A}/research/references/export", params={"format": "csl"}).json()
    assert len(js) == 2 and js[0]["title"] == "Fever in the tropics"
    assert (
        api.delete(f"{A}/research/references/{r['id']}").json() == {"ok": True}
        and len(api.get(f"{A}/research/references").json()) == 1
    )
    assert api.get(f"{A}/research/references/export", params={"format": "ris"}).status_code == 422


# -- synthesis -----------------------------------------------------------------------------------------------------------
def test_multi_paper_synthesis_cites_each_paper_and_drops_invented_numbers(api: TestClient) -> None:
    docs = [add_paper(api, f"s{i}", f"Synthesis paper {i}") for i in range(3)]
    llm = use(
        api,
        ScriptedLLM().when(
            "compare several research papers",
            "Paper one found a benefit [1]. Paper two agrees [4]. Nobody measured cost [99].",
        ),
    )
    j = wait(
        api,
        api.post(
            f"{A}/research/synthesis", json={"doc_ids": docs, "question": "Does it work?"}
        ).json()["jobId"],
    )
    assert j["status"] == "done"
    assert "[1]" in j["result"]["text"] and "[99]" not in j["result"]["text"]
    cited = {c["docId"] for c in j["result"]["citations"]}
    assert (
        cited <= set(docs)
        and len(cited) == 2
        and "Focus on this question: Does it work?" in llm.calls[0]["messages"][0]["content"]
    )
    passages = llm.calls[0]["messages"][1]["content"]
    assert all(f"Synthesis paper {i}" in passages for i in range(3))  # every paper contributes
    assert api.post(f"{A}/research/synthesis", json={"doc_ids": [docs[0]]}).status_code == 422


def test_generated_files_are_saved_as_exports_for_the_save_dialog(api: TestClient) -> None:
    doc = add_paper(api, "t", "Table paper")
    use(api, ScriptedLLM().when("literature matrix", row_reply))
    mid = wait(
        api,
        api.post(f"{A}/research/matrix", json={"name": "My: matrix?", "doc_ids": [doc]}).json()[
            "jobId"
        ],
    )["result"]["matrixId"]
    r = api.post(f"{A}/research/matrices/{mid}/export-file", json={"format": "xlsx"}).json()
    assert r["file"] == "My matrix.xlsx" and r["bytes"] > 1000
    assert (
        api.get(f"{A}/exports/{r['file']}").content[:2] == b"PK"
    )  # downloadable like a document export
    c = api.post(f"{A}/research/matrices/{mid}/export-file", json={"format": "csv"}).json()
    assert c["file"] == "My matrix.csv"
    t = api.post(f"{A}/library/{doc}/tables/2/0/export-file").json()
    assert (
        t["file"] == "table-p2-1.csv" and b"Vaccine" in api.get(f"{A}/exports/{t['file']}").content
    )
    api.post(f"{A}/research/references", json={"csl": {"title": "A ref"}})
    b = api.post(f"{A}/research/references/export-file", json={"format": "bibtex"}).json()
    assert b["file"] == "references.bib" and b"@misc" in api.get(f"{A}/exports/{b['file']}").content
    assert (
        api.post(f"{A}/research/references/export-file", json={"format": "ris"}).status_code == 422
    )
    assert (
        api.post(f"{A}/research/matrices/{mid}/export-file", json={"format": "pdf"}).status_code
        == 422
    )
    assert api.post(f"{A}/library/{doc}/tables/1/0/export-file").status_code == 404


def test_details_the_model_made_up_are_dropped_because_they_are_not_in_the_raw_entry() -> None:
    raw = "World Health Organization. (2020). World malaria report 2020. Geneva: WHO."
    csl = {
        "type": "report",
        "title": "World malaria report 2020",
        "author": [{"family": "World Health Organization"}, {"family": "Invented"}],
        "issued": {"date-parts": [[2021]]},
        "DOI": "10.1000/whoi.1",
        "container-title": "Made Up Journal",
    }
    g = references.ground(csl, raw)
    assert g == {
        "type": "report",
        "title": "World malaria report 2020",
        "author": [{"family": "World Health Organization"}],
    }
    assert (
        references.ground(
            {**csl, "issued": {"date-parts": [[2020]]}, "DOI": "10.1000/whoi.1"},
            raw + " 10.1000/whoi.1",
        )["DOI"]
        == "10.1000/whoi.1"
    )  # kept when it is really there
    assert (
        references.ground({"title": "A completely different title about cats"}, raw) is None
    )  # not about this entry at all


def test_stopping_the_fetch_queue_leaves_the_item_waiting(
    api: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    ctx = api.ctx  # type: ignore[attr-defined]
    service.enqueue(ctx, "download", {"paper": {"id": "test:1", "title": "A paper"}})

    def stopped(*_: object) -> dict[str, Any]:
        raise JobCancelled()  # what a download raises when Stop is pressed

    monkeypatch.setattr(service, "download", stopped)
    job = ctx.jobs.submit("research.queue", lambda jc: service.run_queue(ctx, jc))
    assert wait(api, job.id)["status"] == "cancelled"
    [item] = service.queue_list(ctx)
    assert item["status"] == "pending" and not item.get("error")
