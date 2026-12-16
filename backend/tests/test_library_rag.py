from __future__ import annotations

import json
import time
from collections.abc import Iterator
from pathlib import Path

import pytest
from evals.citations.build import CORPUS, build_pdf, build_scanned_pdf, evaluate
from fastapi.testclient import TestClient

from scholardesk.api.app import build_context, create_app
from scholardesk.config import Settings
from scholardesk.ingest.ocr import RapidOcrEngine
from scholardesk.llm.testing import ScriptedLLM
from scholardesk.rag.cite import locator_label, map_citations
from scholardesk.rag.qa import NO_DOCUMENTS, NOT_COVERED
from scholardesk.rag.retrieve import Hit, Scope, hybrid_search

from .conftest import TOKEN
from .docs import make_docx, make_epub, make_md, make_pptx

A = "/api/v1"


@pytest.fixture()
def api(tmp_path: Path) -> Iterator[TestClient]:
    ctx = build_context(Settings(data_dir=tmp_path / "data", token=TOKEN))
    with TestClient(create_app(ctx=ctx), headers={"Authorization": f"Bearer {TOKEN}"}) as c:
        c.tmp = tmp_path  # type: ignore[attr-defined]
        c.ctx = ctx  # type: ignore[attr-defined]
        yield c


def wait(c: TestClient, job_id: str, timeout: float = 60) -> dict:  # type: ignore[type-arg]
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        j = c.get(f"{A}/jobs/{job_id}").json()
        if j["status"] in {"done", "error", "cancelled"}:
            return j  # type: ignore[no-any-return]
        time.sleep(0.05)
    raise TimeoutError


def upload(c: TestClient, path: Path, collection_id: str | None = None) -> dict:  # type: ignore[type-arg]
    with path.open("rb") as f:
        r = c.post(
            f"{A}/library/upload",
            files={"file": (path.name, f)},
            data={"collection_id": collection_id} if collection_id else {},
        )
    assert r.status_code == 200, r.text
    return r.json()  # type: ignore[no-any-return]


def ingest(c: TestClient, path: Path, collection_id: str | None = None) -> str:
    r = upload(c, path, collection_id)
    if r["jobId"]:
        j = wait(c, r["jobId"])
        assert j["status"] == "done", j
    return r["docId"]  # type: ignore[no-any-return]


@pytest.fixture()
def biology(api: TestClient) -> str:
    return ingest(api, build_pdf(api.tmp / "biology.pdf"))  # type: ignore[attr-defined]


# -- pipeline ----------------------------------------------------------------------------------------
def test_upload_ingests_pdf_to_ready_with_chunks_vectors_and_metadata(
    api: TestClient, biology: str
) -> None:
    doc = api.get(f"{A}/library/{biology}").json()
    assert (
        doc["status"] == "ready" and doc["pages"] == 10 and doc["title"] == "Introductory Biology"
    )
    assert doc["csl"]["author"] == [{"literal": "A. Teacher"}] and doc["csl"]["issued"][
        "date-parts"
    ] == [[2024]]
    ctx = api.ctx  # type: ignore[attr-defined]
    n_chunks = ctx.db.one("SELECT COUNT(*) AS n FROM chunks WHERE doc_id=?", (biology,))["n"]
    assert n_chunks == 10 and ctx.db.one("SELECT COUNT(*) AS n FROM chunk_vecs")["n"] == 10


def test_progress_stages_are_reported(api: TestClient) -> None:
    r = upload(api, build_pdf(api.tmp / "b.pdf"))  # type: ignore[attr-defined]
    wait(api, r["jobId"])
    msgs = [
        e.data.get("message", "")
        for e in api.ctx.jobs.get(r["jobId"]).events
        if e.kind == "progress"
    ]  # type: ignore[attr-defined]
    assert (
        any("Reading page" in m for m in msgs)
        and any("Indexing" in m for m in msgs)
        and msgs[-1] == "Ready"
    )


def test_duplicate_upload_is_deduplicated_but_joins_collection(
    api: TestClient, biology: str
) -> None:
    col = api.post(f"{A}/collections", json={"name": "Biology 101"}).json()
    again = upload(api, api.tmp / "biology.pdf", col["id"])  # type: ignore[attr-defined]
    assert again["duplicate"] is True and again["docId"] == biology and again["jobId"] is None
    assert len(api.get(f"{A}/library").json()) == 1
    assert [
        d["id"] for d in api.get(f"{A}/library", params={"collection_id": col["id"]}).json()
    ] == [biology]


@pytest.mark.parametrize(
    "maker,name,needle",
    [
        (make_docx, "s.docx", "Clay"),
        (make_pptx, "t.pptx", "Subduction"),
        (make_epub, "a.epub", "27 days"),
        (make_md, "n.md", "linear equation"),
    ],
)
def test_every_format_ingests_and_is_searchable(
    api: TestClient, maker, name: str, needle: str
) -> None:  # type: ignore[no-untyped-def]
    doc_id = ingest(api, maker(api.tmp / name))  # type: ignore[attr-defined]
    chunks = api.get(f"{A}/library/{doc_id}/chunks").json()
    assert any(needle in c["text"] for c in chunks)
    hits = api.get(f"{A}/library/search", params={"q": needle, "doc_id": doc_id}).json()["hits"]
    assert hits and needle in hits[0]["text"]


def test_pptx_chunks_carry_slide_numbers(api: TestClient) -> None:
    doc_id = ingest(api, make_pptx(api.tmp / "t.pptx"))  # type: ignore[attr-defined]
    chunks = api.get(f"{A}/library/{doc_id}/chunks").json()
    assert all(c["slide"] is not None for c in chunks)
    assert next(c for c in chunks if "Subduction" in c["text"])["slide"] == 2


def test_unsupported_and_corrupt_files_give_clear_errors(api: TestClient) -> None:
    bad = api.tmp / "x.xyz"  # type: ignore[attr-defined]
    bad.write_text("hi")
    with bad.open("rb") as f:
        r = api.post(f"{A}/library/upload", files={"file": ("x.xyz", f)})
    assert r.status_code == 415 and "not supported" in r.json()["detail"]
    corrupt = api.tmp / "broken.pdf"  # type: ignore[attr-defined]
    corrupt.write_bytes(b"%PDF-1.4 not really a pdf")
    r2 = upload(api, corrupt)
    j = wait(api, r2["jobId"])
    assert j["status"] == "error" and "could not be read" in j["error"]
    assert api.get(f"{A}/library/{r2['docId']}").json()["status"] == "error"
    empty = api.tmp / "empty.md"  # type: ignore[attr-defined]
    empty.write_text("   \n")
    j2 = wait(api, upload(api, empty)["jobId"])
    assert j2["status"] == "error" and "No readable text" in j2["error"]


def test_scan_without_ocr_explains_what_to_install(
    api: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(RapidOcrEngine, "available", staticmethod(lambda: False))
    pdf = build_scanned_pdf(api.tmp / "scan.pdf", "Some scanned text")  # type: ignore[attr-defined]
    j = wait(api, upload(api, pdf)["jobId"])
    assert j["status"] == "error" and "needs OCR" in j["error"]
    assert api.get(f"{A}/library/supported").json()["ocr"]["available"] is False


@pytest.mark.skipif(not RapidOcrEngine.available(), reason="OCR component not installed")
def test_scanned_pdf_becomes_searchable(api: TestClient) -> None:
    pdf = build_scanned_pdf(api.tmp / "scan.pdf", "Photosynthesis happens\nin the chloroplast")  # type: ignore[attr-defined]
    doc_id = ingest(api, pdf)
    hits = api.get(
        f"{A}/library/search", params={"q": "where does photosynthesis happen", "doc_id": doc_id}
    ).json()["hits"]
    assert hits and "chloroplast" in hits[0]["text"].lower()
    assert api.get(f"{A}/library/{doc_id}").json()["status"] == "ready"


def test_delete_removes_chunks_vectors_files(api: TestClient, biology: str) -> None:
    ctx = api.ctx  # type: ignore[attr-defined]
    path = Path(
        ctx.db.one("SELECT file_path FROM library_docs WHERE id=?", (biology,))["file_path"]
    )
    assert path.exists()
    api.get(f"{A}/library/{biology}/pages/1")  # creates a derived image
    assert api.delete(f"{A}/library/{biology}").status_code == 200
    assert not path.exists()
    assert (
        ctx.db.one("SELECT COUNT(*) AS n FROM chunks")["n"] == 0
        and ctx.db.one("SELECT COUNT(*) AS n FROM chunk_vecs")["n"] == 0
    )
    assert not (ctx.settings.workspace_dir / "files" / "derived" / biology).exists()
    assert api.get(f"{A}/library/{biology}").status_code == 404


def test_reingest_replaces_chunks(api: TestClient, biology: str) -> None:
    wait(api, api.post(f"{A}/library/{biology}/reingest").json()["jobId"])
    ctx = api.ctx  # type: ignore[attr-defined]
    assert (
        ctx.db.one("SELECT COUNT(*) AS n FROM chunks")["n"] == 10
        and ctx.db.one("SELECT COUNT(*) AS n FROM chunk_vecs")["n"] == 10
    )


def test_embedding_model_change_triggers_reindex(api: TestClient, biology: str) -> None:
    from scholardesk.embeddings import HashingEmbedder
    from scholardesk.ingest.pipeline import reindex_all
    from scholardesk.jobs.manager import JobManager

    ctx = api.ctx  # type: ignore[attr-defined]
    ctx.services["embedder"] = HashingEmbedder(64)  # a different model/dim
    assert ctx.db.ensure_vec_table("hashing-v1-64", 64) is True
    assert ctx.db.one("SELECT COUNT(*) AS n FROM chunk_vecs")["n"] == 0
    jm = JobManager()
    assert jm.wait(jm.submit("r", lambda jc: reindex_all(ctx, jc)).id).result == {"chunks": 10}
    assert ctx.db.one("SELECT COUNT(*) AS n FROM chunk_vecs")["n"] == 10
    assert api.get(f"{A}/library/search", params={"q": "mitochondria ATP"}).json()["hits"]


# -- retrieval ---------------------------------------------------------------------------------------
def test_citation_eval_meets_the_target_with_the_fallback_embedder(
    api: TestClient, biology: str
) -> None:
    ctx = api.ctx  # type: ignore[attr-defined]

    def search(q: str) -> list[int]:
        return [
            p
            for h in hybrid_search(ctx, q).hits
            if h.page_start
            for p in range(h.page_start, (h.page_end or h.page_start) + 1)
        ]

    res = evaluate(search)
    assert res["hit@3"] >= 0.95, res[
        "misses"
    ]  # PRODUCT success metric: cited pages contain the answer


def test_grounding_guard_refuses_off_topic_questions(api: TestClient, biology: str) -> None:
    ctx = api.ctx  # type: ignore[attr-defined]
    assert all(not hybrid_search(ctx, q).grounded for q in CORPUS["off_topic"])
    assert all(hybrid_search(ctx, q["q"]).grounded for q in CORPUS["questions"][:10])


def test_scope_filters_doc_collection_project(api: TestClient, biology: str) -> None:
    ctx = api.ctx  # type: ignore[attr-defined]
    soil = ingest(api, make_docx(api.tmp / "s.docx"))  # type: ignore[attr-defined]
    proj = api.post(f"{A}/projects", json={"name": "P"}).json()
    col = api.post(f"{A}/collections", json={"name": "Earth", "project_id": proj["id"]}).json()
    api.post(f"{A}/collections/{col['id']}/docs", json={"doc_id": soil})
    q = "particles minerals clay"
    assert {h.doc_id for h in hybrid_search(ctx, q, Scope(doc_ids=[soil])).hits} == {soil}
    assert {h.doc_id for h in hybrid_search(ctx, q, Scope(collection_id=col["id"])).hits} == {soil}
    assert {h.doc_id for h in hybrid_search(ctx, q, Scope(project_id=proj["id"])).hits} == {soil}
    assert hybrid_search(
        ctx, q, Scope(doc_ids=[biology])
    ).hits  # other doc: still returns its best, scoped
    assert hybrid_search(ctx, q, Scope(doc_ids=["nope"])).hits == []
    # documents still indexing are never searched
    ctx.db.execute("UPDATE library_docs SET status='parsing' WHERE id=?", (soil,))
    assert hybrid_search(ctx, q, Scope(doc_ids=[soil])).hits == []


# -- citations -----------------------------------------------------------------------------------------
def hit(
    n: int,
    page: int | None = None,
    end: int | None = None,
    slide: int | None = None,
    heading: str = "",
) -> Hit:
    return Hit(
        f"c{n}",
        f"d{n}",
        f"Doc {n}",
        f"text {n}",
        page,
        end or page,
        slide,
        heading,
        [{"page": page, "box": [0, 0, 1, 1]}] if page else [],
    )


def test_map_citations_keeps_valid_markers_and_drops_invented_ones() -> None:
    hits = [hit(1, 42), hit(2, 7, 8), hit(3, slide=4)]
    text, cites = map_citations(
        "Plants fix carbon [2]. C4 differs [1][3]. Invented [9] and [0] and [2, 7].", hits
    )
    assert text == "Plants fix carbon [2]. C4 differs [1][3]. Invented and and [2]."
    assert [c["n"] for c in cites] == [2, 1, 3]
    assert (
        cites[0]["docId"] == "d2"
        and cites[0]["page"] == 7
        and cites[0]["pageEnd"] == 8
        and cites[0]["boxes"]
    )


def test_map_citations_handles_ranges_and_no_markers() -> None:
    hits = [hit(i, i) for i in range(1, 5)]
    text, cites = map_citations("See [1-3].", hits)
    assert text == "See [1][2][3]." and [c["n"] for c in cites] == [1, 2, 3]
    assert map_citations("No sources here.", hits) == ("No sources here.", [])


def test_locator_labels() -> None:
    assert locator_label(hit(1, 42)) == "p. 42"
    assert locator_label(hit(1, 3, 4)) == "pp. 3–4"
    assert locator_label(hit(1, slide=5)) == "slide 5"
    assert locator_label(hit(1, heading="Ch 1 > Intro")) == "Intro"


# -- grounded Q&A chat mode -----------------------------------------------------------------------------
def qa_chat(api: TestClient, scope: dict | None = None) -> str:  # type: ignore[type-arg]
    return api.post(f"{A}/chats", json={"mode": "qa", "scope": scope or {}}).json()["id"]  # type: ignore[no-any-return]


def ask(api: TestClient, chat_id: str, text: str) -> dict:  # type: ignore[type-arg]
    ref = api.post(f"{A}/chats/{chat_id}/messages", json={"text": text}).json()
    return wait(api, ref["jobId"])


def test_qa_answers_with_valid_citations_and_saves_them(api: TestClient, biology: str) -> None:
    llm = ScriptedLLM().when(
        "Passages:",
        lambda ms: "C3 plants use RuBisCO in the Calvin cycle [1]. A made-up claim [9].",
    )
    api.ctx.services["llm"].set(llm)  # type: ignore[attr-defined]
    cid = qa_chat(api, {"doc_id": biology})
    j = ask(api, cid, "Which enzyme do C3 plants use to fix carbon dioxide?")
    assert j["status"] == "done", j
    res = j["result"]
    assert "[9]" not in res["content"] and "[1]" in res["content"]
    c = res["citations"][0]
    assert (
        c["docId"] == biology
        and c["title"] == "Introductory Biology"
        and c["page"]
        and c["label"].startswith("p.")
    )
    saved = api.get(f"{A}/chats/{cid}").json()["messages"][-1]
    assert saved["citations"][0]["page"] == c["page"]
    prompt = llm.calls[-1]["messages"]
    assert (
        "ONLY the numbered passages" in prompt[0]["content"] and "RuBisCO" in prompt[-1]["content"]
    )


def test_qa_streams_citations_op_and_progress(api: TestClient, biology: str) -> None:
    api.ctx.services["llm"].set(ScriptedLLM().when("Passages:", "It is the Calvin cycle [1]."))  # type: ignore[attr-defined]
    j = ask(api, qa_chat(api, {"doc_id": biology}), "What is the Calvin cycle used for?")
    kinds = [e.kind for e in api.ctx.jobs.get(j["id"]).events]  # type: ignore[attr-defined]
    assert "token" in kinds and "op" in kinds
    msgs = [e.data["message"] for e in api.ctx.jobs.get(j["id"]).events if e.kind == "progress"]  # type: ignore[attr-defined]
    assert "Searching your documents" in msgs and any(m.startswith("Reading pages") for m in msgs)


def test_qa_refuses_without_calling_the_model_when_not_covered(
    api: TestClient, biology: str
) -> None:
    llm = ScriptedLLM()
    api.ctx.services["llm"].set(llm)  # type: ignore[attr-defined]
    j = ask(api, qa_chat(api), "What is the capital of Australia?")
    assert (
        j["result"]["content"] == NOT_COVERED["en"]
        and j["result"]["citations"] == []
        and llm.calls == []
    )


def test_qa_with_empty_library_says_so(api: TestClient) -> None:
    api.ctx.services["llm"].set(ScriptedLLM())  # type: ignore[attr-defined]
    assert (
        ask(api, qa_chat(api), "anything about biology")["result"]["content"] == NO_DOCUMENTS["en"]
    )


def test_qa_follow_up_gets_conversation_context(api: TestClient, biology: str) -> None:
    llm = ScriptedLLM().when(
        "Passages:", ["The Calvin cycle fixes carbon [1].", "It happens in the stroma [1]."]
    )
    api.ctx.services["llm"].set(llm)  # type: ignore[attr-defined]
    cid = qa_chat(api, {"doc_id": biology})
    ask(api, cid, "What does the Calvin cycle do with carbon dioxide?")
    ask(api, cid, "Where in the chloroplast does the Calvin cycle happen?")
    second = llm.calls[-1]["messages"]
    assert any(m["role"] == "assistant" and "fixes carbon" in m["content"] for m in second)


def test_qa_localized_refusal(api: TestClient, biology: str) -> None:
    s = api.get(f"{A}/settings").json()
    api.put(f"{A}/settings", json={**s, "language": "fr"})
    api.ctx.services["llm"].set(ScriptedLLM())  # type: ignore[attr-defined]
    assert (
        ask(api, qa_chat(api), "Qui a gagné la coupe du monde 2010 ?")["result"]["content"]
        == NOT_COVERED["fr"]
    )


# -- library extras ------------------------------------------------------------------------------------
def test_reader_endpoints_file_page_image_chunks(api: TestClient, biology: str) -> None:
    f = api.get(f"{A}/library/{biology}/file")
    assert f.status_code == 200 and f.content[:4] == b"%PDF"
    img = api.get(f"{A}/library/{biology}/pages/2")
    assert img.status_code == 200 and img.content[:4] == b"\x89PNG"
    assert api.get(f"{A}/library/{biology}/pages/99").status_code == 404
    first = api.get(f"{A}/library/{biology}/chunks").json()[0]
    assert first["page"] == 1 and first["boxes"][0]["box"]


def test_collections_crud_keeps_documents(api: TestClient, biology: str) -> None:
    col = api.post(f"{A}/collections", json={"name": "Course"}).json()
    api.post(f"{A}/collections/{col['id']}/docs", json={"doc_id": biology})
    assert api.get(f"{A}/collections").json()[0]["doc_count"] == 1
    api.put(f"{A}/collections/{col['id']}", json={"name": "Renamed"})
    assert api.get(f"{A}/collections").json()[0]["name"] == "Renamed"
    api.delete(f"{A}/collections/{col['id']}/docs/{biology}")
    assert api.get(f"{A}/collections").json()[0]["doc_count"] == 0
    api.delete(f"{A}/collections/{col['id']}")
    assert api.get(f"{A}/collections").json() == [] and len(api.get(f"{A}/library").json()) == 1


def test_annotations_and_highlights_to_notes(api: TestClient, biology: str) -> None:
    a = api.post(
        f"{A}/library/{biology}/annotations",
        json={
            "page": 3,
            "rects": [[0.1, 0.2, 0.5, 0.25]],
            "quote": "PEP carboxylase",
            "color": "green",
        },
    ).json()
    api.post(
        f"{A}/library/{biology}/annotations",
        json={"page": 1, "quote": "Photosynthesis converts light", "note": "Key definition"},
    )
    assert [x["page"] for x in api.get(f"{A}/library/{biology}/annotations").json()] == [1, 3]
    assert (
        api.put(f"{A}/annotations/{a['id']}", json={"note": "Maize!", "color": "blue"}).json()[
            "note"
        ]
        == "Maize!"
    )
    md = api.post(f"{A}/annotations/to-notes", json={}).json()["markdown"]
    assert md.startswith("# Study notes") and "## Introductory Biology" in md and "**Page 1**" in md
    assert (
        "> Photosynthesis converts light" in md
        and "Key definition" in md
        and md.index("Page 1") < md.index("Page 3")
    )
    api.delete(f"{A}/annotations/{a['id']}")
    assert len(api.get(f"{A}/library/{biology}/annotations").json()) == 1
    assert (
        api.post(f"{A}/annotations/to-notes", json={"doc_ids": ["nope"]}).json()["markdown"] == ""
    )
    assert api.put(f"{A}/annotations/zzz", json={}).status_code == 404


def test_supported_types_endpoint(api: TestClient) -> None:
    s = api.get(f"{A}/library/supported").json()
    assert ".pdf" in s["extensions"] and ".epub" in s["extensions"] and "ocr" in s
    assert json.dumps(s)


def test_qa_without_markers_attaches_the_best_passage_flagged_as_inferred(
    api: TestClient, biology: str
) -> None:
    api.ctx.services["llm"].set(ScriptedLLM().when("Passages:", "RuBisCO is the enzyme."))  # type: ignore[attr-defined]
    q = "Which enzyme do C3 plants use to fix carbon dioxide?"
    top = hybrid_search(api.ctx, q, Scope(doc_ids=[biology])).hits[0]  # type: ignore[attr-defined]
    j = ask(api, qa_chat(api, {"doc_id": biology}), q)
    cites = j["result"]["citations"]
    assert len(cites) == 1 and cites[0]["inferred"] is True
    assert cites[0]["chunkId"] == top.chunk_id and cites[0]["page"] == top.page_start
    assert "[" not in j["result"]["content"]  # the text itself makes no false claim of quoting


def test_file_without_an_embedded_title_is_named_after_the_uploaded_file(api: TestClient) -> None:
    """Parsers fall back to the stored copy's stem, which is a content hash: the user's file name wins."""
    src = api.tmp / "my-field-notes.md"  # type: ignore[attr-defined]
    src.write_text("Stomata open at night in CAM plants.\n\nThey store carbon as malic acid.\n")
    doc_id = ingest(api, src)
    row = next(d for d in api.get(f"{A}/library").json() if d["id"] == doc_id)
    assert row["title"] == "my-field-notes"
