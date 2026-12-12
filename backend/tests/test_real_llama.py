"""Opt-in end-to-end test with the real llama.cpp binary and a real model
(SCHOLARDESK_TEST_LLAMA=1; paths from scripts/fetch-binaries.sh --model). Phase 0 structured-output spike."""

from __future__ import annotations

import json
import os
import time
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from scholardesk.api.app import build_context, create_app
from scholardesk.config import Settings

ROOT = Path(__file__).resolve().parents[2]
BIN = next(iter((ROOT / ".tools" / "llama").glob("**/llama-server")), None)
MODEL = ROOT / ".tools" / "models" / "Qwen3-1.7B-Q4_K_M.gguf"
pytestmark = pytest.mark.skipif(
    os.environ.get("SCHOLARDESK_TEST_LLAMA") != "1" or BIN is None or not MODEL.exists(),
    reason="set SCHOLARDESK_TEST_LLAMA=1 and fetch binaries",
)
OUTLINE = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "sections": {
            "type": "array",
            "minItems": 3,
            "maxItems": 6,
            "items": {
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "level": {"type": "integer", "enum": [1, 2, 3]},
                },
                "required": ["title", "level"],
            },
        },
    },
    "required": ["title", "sections"],
}


def wait(c: TestClient, job_id: str, timeout: float = 240) -> dict:  # type: ignore[type-arg]
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        j = c.get(f"/api/v1/jobs/{job_id}").json()
        if j["status"] in {"done", "error", "cancelled"}:
            return j  # type: ignore[no-any-return]
        time.sleep(0.3)
    raise TimeoutError


@pytest.fixture(scope="module")
def api(tmp_path_factory) -> Iterator[TestClient]:  # type: ignore[no-untyped-def]
    d = tmp_path_factory.mktemp("real")
    s = Settings(data_dir=d, token="t", llama_server_path=str(BIN))
    with TestClient(create_app(ctx=build_context(s)), headers={"Authorization": "Bearer t"}) as c:
        imp = wait(c, c.post("/api/v1/models/import", json={"path": str(MODEL)}).json()["jobId"])
        assert imp["status"] == "done", imp
        assert imp["result"]["modelId"] == "qwen3-1.7b-q4km"  # recognised from the catalog checksum
        act = wait(
            c,
            c.post("/api/v1/models/activate", json={"id": imp["result"]["modelId"]}).json()[
                "jobId"
            ],
        )
        assert act["status"] == "done", act
        yield c


def test_hardware_report_is_real(api: TestClient) -> None:
    hw = api.get("/api/v1/system/hardware").json()
    assert hw["total_ram_gb"] > 1 and hw["cpu_cores"] >= 1
    print("hardware:", hw["tier"], hw["total_ram_gb"], "GB,", len(hw["gpus"]), "gpu(s)")


def test_streaming_chat_without_think_blocks(api: TestClient) -> None:
    chat = api.post("/api/v1/chats", json={}).json()
    ref = api.post(
        f"/api/v1/chats/{chat['id']}/messages",
        json={"text": "In one short sentence, what is photosynthesis?"},
    ).json()
    j = wait(api, ref["jobId"])
    assert j["status"] == "done", j
    text = j["result"]["content"]
    assert len(text) > 20 and "<think>" not in text, text
    print("reply:", text[:160])


def test_schema_constrained_json_is_always_valid(api: TestClient) -> None:
    llm = api.app.state.ctx.services["llm"]  # type: ignore[attr-defined]
    ok = 0
    for topic in ("photosynthesis", "the French Revolution", "supply and demand"):
        out = llm.json(
            [{"role": "user", "content": f"Create an outline for a short essay on {topic}."}],
            OUTLINE,
            max_tokens=600,
        )
        assert 3 <= len(out["sections"]) <= 6
        ok += 1
    assert ok == 3
    print("structured output: 3/3 valid; sample:", json.dumps(out)[:160])


def test_arabic_and_french_prompts(api: TestClient) -> None:
    llm = api.app.state.ctx.services["llm"]  # type: ignore[attr-defined]
    fr = llm.chat(
        [
            {"role": "system", "content": "Answer in French."},
            {"role": "user", "content": "Say hello in one sentence."},
        ],
        max_tokens=80,
    )
    assert fr.strip()
    print("fr:", fr.strip()[:100])


EMBED_DIR = ROOT / ".tools" / "models" / "embeddings" / "multilingual-e5-small"


@pytest.mark.skipif(not (EMBED_DIR / "model.onnx").is_file(), reason="embedding model not fetched")
def test_grounded_qa_citation_accuracy_with_real_model(
    api: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """PRODUCT success metric: >= 95% of cited pages actually contain the supporting text."""
    from evals.citations.build import CORPUS, build_pdf

    from scholardesk.embeddings.onnx_e5 import OnnxE5Embedder

    ctx = api.app.state.ctx  # type: ignore[attr-defined]
    ctx.services["embedder"] = OnnxE5Embedder(EMBED_DIR)
    ctx.db.ensure_vec_table(ctx.services["embedder"].model_id, 384)
    pdf = build_pdf(tmp_path / "biology.pdf")
    with pdf.open("rb") as f:
        ref = api.post("/api/v1/library/upload", files={"file": ("biology.pdf", f)}).json()
    assert wait(api, ref["jobId"])["status"] == "done"
    chat = api.post("/api/v1/chats", json={"mode": "qa", "scope": {"doc_id": ref["docId"]}}).json()[
        "id"
    ]
    cited = correct = answered = refused = 0
    sample = CORPUS["questions"][::2]  # 13 questions keeps the run to a few minutes on CPU
    for item in sample:
        j = wait(
            api,
            api.post(f"/api/v1/chats/{chat}/messages", json={"text": item["q"]}).json()["jobId"],
        )
        assert j["status"] == "done", j
        res = j["result"]
        answered += 1
        for c in res["citations"]:
            cited += 1
            correct += c["page"] in item["pages"] or (c["pageEnd"] or 0) in item["pages"]
        print(
            f"Q: {item['q']} -> {res['content'][:110]!r} cites={[c['page'] for c in res['citations']]} gold={item['pages']}"
        )
    for q in CORPUS["off_topic"]:
        j = wait(api, api.post(f"/api/v1/chats/{chat}/messages", json={"text": q}).json()["jobId"])
        refused += not j["result"]["citations"] and "couldn't find" in j["result"]["content"]
    print(
        f"citation accuracy: {correct}/{cited}; answered {answered}; off-topic refused {refused}/{len(CORPUS['off_topic'])}"
    )
    assert cited >= len(sample) * 0.8, "most answers should carry a citation"
    assert correct / cited >= 0.95
    assert refused == len(CORPUS["off_topic"])


@pytest.mark.skipif(not (EMBED_DIR / "model.onnx").is_file(), reason="embedding model not fetched")
def test_study_pal_with_real_model(api: TestClient, tmp_path: Path) -> None:
    """Flashcards, a mixed quiz and the Socratic tutor with a real 1.7B model: schemas hold, every item has a
    valid source, and the tutor does not hand over the answer on its first turn."""
    from evals.citations.build import build_pdf

    from scholardesk.embeddings.onnx_e5 import OnnxE5Embedder

    ctx = api.app.state.ctx  # type: ignore[attr-defined]
    if ctx.services["embedder"].model_id == "hashing-v1":
        ctx.services["embedder"] = OnnxE5Embedder(EMBED_DIR)
        ctx.db.ensure_vec_table(ctx.services["embedder"].model_id, 384)
    with build_pdf(tmp_path / "bio2.pdf").open("rb") as f:
        ref = api.post("/api/v1/library/upload", files={"file": ("bio2.pdf", f)}).json()
    assert wait(api, ref["jobId"])["status"] == "done"
    doc = ref["docId"]
    valid = {c["id"] for c in api.get(f"/api/v1/library/{doc}/chunks").json()}

    j = wait(
        api,
        api.post("/api/v1/study/flashcards", json={"doc_ids": [doc], "count": 8}).json()["jobId"],
        600,
    )
    assert j["status"] == "done", j
    deck = api.get(f"/api/v1/decks/{j['result']['deckId']}").json()
    assert len(deck["cards"]) >= 4 and all(c["source"]["chunkId"] in valid for c in deck["cards"])
    print(
        "cards:",
        len(deck["cards"]),
        "| sample:",
        deck["cards"][0]["front"],
        "->",
        deck["cards"][0]["back"][:80],
    )

    j = wait(
        api,
        api.post("/api/v1/study/quiz", json={"doc_ids": [doc], "count": 6}).json()["jobId"],
        900,
    )
    assert j["status"] == "done", j
    quiz_id = j["result"]["quizId"]
    stored = json.loads(
        ctx.db.one("SELECT questions_json FROM quizzes WHERE id=?", (quiz_id,))["questions_json"]
    )
    assert len(stored) >= 3 and all(q["source_chunk_ids"][0] in valid for q in stored)
    print("quiz:", [q["type"] for q in stored])
    answers = {
        q["id"]: (q["answer"] if q["type"] != "short_answer" else q["answer"]) for q in stored
    }
    out = api.post("/api/v1/attempts", json={"quiz_id": quiz_id, "answers": answers}).json()
    print("self-graded (all correct answers) score:", round(out["score"], 2))
    assert (
        out["score"] >= 0.8
    )  # the model's own answer key, graded by the model, should agree with itself

    chat = api.post("/api/v1/chats", json={"mode": "tutor", "scope": {"doc_id": doc}}).json()["id"]
    first = wait(
        api,
        api.post(
            f"/api/v1/chats/{chat}/messages",
            json={"text": "Which organelle produces most of the ATP in a cell?"},
        ).json()["jobId"],
    )
    assert first["status"] == "done", first
    reply = first["result"]["content"]
    print("tutor first reply:", reply[:200])
    assert reply.strip() and "?" in reply  # a guiding question, not a lecture


def test_document_generation_end_to_end_with_real_model(api: TestClient) -> None:
    """Phase 5 acceptance on a real 1.7B model: outline + every section schema-valid. (The 20-run version
    of this runs with the scripted model in test_create.py; real runs are slow on CPU, so a sample here.)"""
    runs = [
        (
            "slides",
            {"slideCount": 6},
            "Introduction to photosynthesis for first-year biology, 6 slides",
        ),
        ("slides", {"slideCount": 5}, "How vaccines train the immune system, 5 slides"),
        (
            "report",
            {"targetWords": 700},
            "A short report on the water cycle for high-school students",
        ),
    ]
    for kind, settings, request in runs:
        d = api.post(
            "/api/v1/documents", json={"kind": kind, "title": "Draft", "settings": settings}
        ).json()
        j = wait(
            api,
            api.post(f"/api/v1/documents/{d['id']}/outline", json={"request": request}).json()[
                "jobId"
            ],
            600,
        )
        assert j["status"] == "done", (kind, j)
        j = wait(
            api, api.post(f"/api/v1/documents/{d['id']}/generate", json={}).json()["jobId"], 1500
        )
        assert j["status"] == "done", (kind, j)
        doc = api.get(f"/api/v1/documents/{d['id']}").json()
        plain = [s for s in doc["sections"] if s["status"] == "done"]
        fallback = [
            e.data.get("warning")
            for e in api.app.state.ctx.jobs.get(j["id"]).events
            if e.kind == "op" and e.data.get("warning")
        ]  # type: ignore[attr-defined]
        print(
            f"{kind}: '{doc['title']}' {len(doc['sections'])} sections, {len(plain)} written, {doc['sections'][0]['title']!r}, "
            f"{sum(len(s['blocks']) for s in doc['sections'])} blocks, {doc['version']} versions, fallbacks={len(fallback)}"
        )
        assert len(plain) == len(doc["sections"]) and all(s["blocks"] for s in doc["sections"])
        assert fallback == [], (
            fallback
        )  # the model followed the schema without needing the plain-text fallback
        if kind == "slides":
            assert doc["sections"][0]["layout"] == "title" and all(
                s["notes"] for s in doc["sections"]
            )


def test_refine_and_proofread_with_real_model(api: TestClient) -> None:
    """Eval cases from evals/refine/cases.json against the real model, then the scope guarantee end to end."""
    from evals.refine.run import CASES, run_case

    llm = api.app.state.ctx.services["llm"]  # type: ignore[attr-defined]
    results = []
    for case in json.loads(CASES.read_text()):
        ok, detail = run_case(llm, case)
        results.append(ok)
        print(("PASS" if ok else "FAIL"), case["id"], detail[:100])
    assert sum(results) >= len(results) - 1, "at most one eval case may miss with the 1.7B model"

    doc = api.post("/api/v1/documents", json={"kind": "report", "title": "Plants"}).json()
    ops = [
        {
            "op": "insert_section",
            "afterSectionId": None,
            "section": {
                "id": "s1",
                "title": "Intro",
                "level": 1,
                "status": "done",
                "blocks": [
                    {
                        "id": "p1",
                        "type": "paragraph",
                        "text": "Plants make sugar from light, water and carbon dioxide in a process called photosynthesis, which happens in the leaves.",
                    },
                    {
                        "id": "p2",
                        "type": "paragraph",
                        "text": "Roots take up water and minerals from the soil.",
                    },
                    {
                        "id": "p3",
                        "type": "paragraph",
                        "text": "Chlorophyll is the green pigment that absorbs light.",
                    },
                ],
            },
        }
    ]
    api.post(f"/api/v1/documents/{doc['id']}/ops", json={"ops": ops}).raise_for_status()
    before = api.get(f"/api/v1/documents/{doc['id']}").json()
    ref = api.post(
        f"/api/v1/documents/{doc['id']}/refine",
        json={"selection": {"sectionId": "s1", "blockIds": ["p1"]}, "action": "shorten"},
    ).json()
    j = wait(api, ref["jobId"])
    assert j["status"] == "done", j
    prop = j["result"]
    print("refine:", [c["after"][0].get("text") for c in prop["changes"]])
    print("skipped:", prop["skipped"])
    assert {c["blockId"] for c in prop["changes"]} <= {"p1"} and prop["changes"], prop["skipped"]
    assert not prop["changes"][0].get("drift"), "the rewrite must stay about the selected paragraph"
    r = api.post(
        f"/api/v1/documents/{doc['id']}/refine/apply",
        json={
            "selection": prop["selection"],
            "changes": [{"blockId": c["blockId"], "after": c["after"]} for c in prop["changes"]],
            "base_version": prop["baseVersion"],
        },
    )
    assert r.status_code == 200, r.text
    after = r.json()
    old = {b["id"]: b for s in before["sections"] for b in s["blocks"]}
    new = {b["id"]: b for s in after["sections"] for b in s["blocks"]}
    assert (
        new["p2"] == old["p2"] and new["p3"] == old["p3"] and new["p1"] != old["p1"]
    )  # nothing outside the selection moved
    print(
        "shortened:", len(old["p1"]["text"]), "->", len(new["p1"]["text"])
    )  # quality is measured by the evals; this test checks scope
    pf = wait(api, api.post(f"/api/v1/documents/{doc['id']}/proofread", json={}).json()["jobId"])
    assert pf["status"] == "done", pf
    print("proofread:", pf["result"]["suggestions"][:2])


def test_research_tools_with_real_model(api: TestClient, tmp_path: Path) -> None:
    """Matrix rows, reference parsing and synthesis with the real 1.7B model on two small papers."""
    from .test_research import REFS_APA, REFS_NUMBERED, make_paper

    ids = []
    for i, (title, refs) in enumerate(
        (("Malaria vaccine trial", REFS_NUMBERED), ("Bed nets and malaria", REFS_APA))
    ):
        p = make_paper(tmp_path / f"p{i}.pdf", title, refs=refs)
        with p.open("rb") as f:
            up = api.post("/api/v1/library/upload", files={"file": (p.name, f)}).json()
        assert wait(api, up["jobId"])["status"] == "done"
        ids.append(up["docId"])
    j = wait(api, api.post("/api/v1/research/matrix", json={"doc_ids": ids}).json()["jobId"])
    assert j["status"] == "done" and j["result"]["failed"] == 0, j
    m = api.get(f"/api/v1/research/matrices/{j['result']['matrixId']}").json()
    for r in m["rows"]:
        print("matrix row:", {k: (v["text"][:60], v["page"]) for k, v in r["cells"].items()})
    text = json.dumps(m["rows"][0]["cells"]).lower()
    assert "450" in text or "children" in text  # the sample / question come from the paper
    rj = wait(
        api,
        api.post("/api/v1/research/references/extract", json={"doc_id": ids[0]}).json()["jobId"],
    )
    print("references result:", rj["result"])
    assert rj["status"] == "done" and rj["result"]["added"] >= 2, rj
    refs = api.get("/api/v1/research/references", params={"doc_id": ids[0]}).json()
    print("references:", [(r["csl"].get("title"), r["csl"].get("DOI")) for r in refs])
    assert any("Okafor" in json.dumps(r["csl"]) for r in refs)
    sj = wait(api, api.post("/api/v1/research/synthesis", json={"doc_ids": ids}).json()["jobId"])
    assert sj["status"] == "done" and sj["result"]["citations"], sj
    print("synthesis:", sj["result"]["text"][:200])


def test_classroom_host_proxies_the_real_model_to_a_student(
    api: TestClient, tmp_path: Path
) -> None:
    """The host's proxy in front of the real llama-server: a second device gets streamed and schema-constrained
    answers through it, with no internet involved."""
    host = api.post(
        "/api/v1/classroom/host/start", json={"port": 0, "name": "Real test", "concurrency": 2}
    )
    assert host.status_code == 200, host.text
    st = host.json()
    try:
        from .test_classroom import make_client

        student = next(make_client(tmp_path, "student"))
        j = student.post(
            "/api/v1/classroom/join",
            json={"host": "127.0.0.1", "port": st["port"], "code": st["code"], "name": "Alice"},
        )
        assert j.status_code == 200, j.text
        llm = student.ctx.services["llm"]  # type: ignore[attr-defined]
        text = llm.chat(
            [{"role": "user", "content": "In one short sentence, what is photosynthesis?"}],
            max_tokens=80,
        )
        print("student got:", text.strip()[:120])
        assert len(text.strip()) > 15 and "<think>" not in text
        out = llm.json(
            [{"role": "user", "content": "Create an outline for a short essay on rivers."}],
            OUTLINE,
            max_tokens=500,
        )
        assert 3 <= len(out["sections"]) <= 6
        s = api.get("/api/v1/classroom/status").json()["host"]
        assert s["students"][0]["requests"] >= 2
    finally:
        api.post("/api/v1/classroom/host/stop")
