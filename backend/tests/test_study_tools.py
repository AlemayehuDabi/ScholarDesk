from __future__ import annotations

import time
from collections.abc import Iterator
from pathlib import Path

import pytest
from evals.citations.build import build_pdf
from fastapi.testclient import TestClient

from scholardesk.api.app import build_context, create_app
from scholardesk.config import Settings
from scholardesk.llm.testing import ScriptedLLM

from .conftest import TOKEN

A = "/api/v1"


@pytest.fixture()
def api(tmp_path: Path) -> Iterator[TestClient]:
    ctx = build_context(Settings(data_dir=tmp_path / "d", token=TOKEN))
    with TestClient(create_app(ctx=ctx), headers={"Authorization": f"Bearer {TOKEN}"}) as c:
        c.tmp, c.ctx = tmp_path, ctx  # type: ignore[attr-defined]
        pdf = build_pdf(tmp_path / "b.pdf")
        with pdf.open("rb") as f:
            ref = c.post(f"{A}/library/upload", files={"file": ("b.pdf", f)}).json()
        wait(c, ref["jobId"])
        c.doc = ref["docId"]  # type: ignore[attr-defined]
        yield c


def wait(c: TestClient, job_id: str) -> dict:  # type: ignore[type-arg]
    end = time.monotonic() + 60
    while time.monotonic() < end:
        j = c.get(f"{A}/jobs/{job_id}").json()
        if j["status"] in {"done", "error", "cancelled"}:
            return j  # type: ignore[no-any-return]
        time.sleep(0.05)
    raise TimeoutError


def use(api: TestClient, llm: ScriptedLLM) -> ScriptedLLM:
    api.ctx.services["llm"].set(llm)  # type: ignore[attr-defined]
    return llm


def test_summarize_selection_streams_and_uses_style_prompt(api: TestClient) -> None:
    llm = use(api, ScriptedLLM().when("summarize", "Cells make energy."))
    j = wait(
        api,
        api.post(
            f"{A}/study/summarize", json={"text": "Mitochondria make ATP.", "style": "bullets"}
        ).json()["jobId"],
    )
    assert j["status"] == "done" and j["result"]["summary"] == "Cells make energy."
    system = llm.calls[0]["messages"][0]["content"]
    assert "bullet points" in system and "Always" not in system and "English" in system


def test_summarize_a_page_range_only_sends_those_pages(api: TestClient) -> None:
    llm = use(api, ScriptedLLM().when("summarize", "ok"))
    j = wait(
        api,
        api.post(
            f"{A}/study/summarize", json={"doc_id": api.doc, "page_from": 3, "page_to": 3}
        ).json()["jobId"],
    )  # type: ignore[attr-defined]
    assert j["status"] == "done"
    sent = llm.calls[0]["messages"][-1]["content"]
    assert "PEP carboxylase" in sent and "RuBisCO" not in sent


def test_summarize_a_whole_document_is_map_reduce_and_capped(api: TestClient) -> None:
    use(api, ScriptedLLM().when("Combine these", "FINAL").when("summarize", "partial"))
    api.ctx.services["llm"].ctx_size = 700  # type: ignore[attr-defined]  # tiny context forces many batches
    j = wait(
        api,
        api.post(f"{A}/study/summarize", json={"doc_id": api.doc, "style": "short"}).json()[
            "jobId"
        ],
    )  # type: ignore[attr-defined]
    assert j["status"] == "done", j
    assert j["result"]["summary"] == "FINAL" and j["result"]["parts"] > 1


def test_summarize_errors_are_friendly(api: TestClient) -> None:
    j = wait(api, api.post(f"{A}/study/summarize", json={"doc_id": api.doc}).json()["jobId"])  # type: ignore[attr-defined]
    assert j["status"] == "error" and j["error"].startswith("No model is active")
    use(api, ScriptedLLM())
    assert (
        "Choose a document"
        in wait(api, api.post(f"{A}/study/summarize", json={}).json()["jobId"])["error"]
    )
    assert (
        "no longer exists"
        in wait(api, api.post(f"{A}/study/summarize", json={"doc_id": "nope"}).json()["jobId"])[
            "error"
        ]
    )


@pytest.mark.parametrize(
    "mode,needle",
    [("simpler", "high-school"), ("example", "concrete example"), ("analogy", "analogy")],
)
def test_explain_modes_use_different_prompts(api: TestClient, mode: str, needle: str) -> None:
    llm = use(api, ScriptedLLM().when("tutor", "Think of it like a kitchen."))
    j = wait(
        api,
        api.post(
            f"{A}/study/explain", json={"text": "Osmosis is the diffusion of water.", "mode": mode}
        ).json()["jobId"],
    )
    assert j["result"]["explanation"] == "Think of it like a kitchen."
    assert needle in llm.calls[0]["messages"][0]["content"]


def test_explain_rejects_unknown_modes_and_empty_text(api: TestClient) -> None:
    assert api.post(f"{A}/study/explain", json={"text": "x", "mode": "poetry"}).status_code == 422
    assert api.post(f"{A}/study/explain", json={"text": ""}).status_code == 422


def test_glossary_is_generated_deduplicated_sorted_and_cached(api: TestClient) -> None:
    out = {
        "terms": [
            {"term": "Enzyme", "definition": "A catalyst."},
            {"term": "enzyme", "definition": "dup"},
            {"term": "ATP", "definition": "Energy currency."},
        ]
    }
    use(api, ScriptedLLM().when("Extract the most important", out))
    j = wait(api, api.post(f"{A}/study/glossary", json={"doc_id": api.doc}).json()["jobId"])  # type: ignore[attr-defined]
    assert [t["term"] for t in j["result"]["terms"]] == ["atp", "enzyme"]
    assert j["result"]["terms"][1]["definition"] == "A catalyst."
    cached = api.get(f"{A}/study/glossary/{api.doc}").json()["terms"]  # type: ignore[attr-defined]
    assert cached == j["result"]["terms"]
    assert api.get(f"{A}/study/glossary/unknown").json() == {"terms": []}
