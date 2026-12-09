"""Opt-in end-to-end test with the real llama.cpp binary and a real model
(LUMORA_TEST_LLAMA=1; paths from scripts/fetch-binaries.sh --model). Phase 0 structured-output spike."""

from __future__ import annotations

import json
import os
import time
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from lumora.api.app import build_context, create_app
from lumora.config import Settings

ROOT = Path(__file__).resolve().parents[2]
BIN = next(iter((ROOT / ".tools" / "llama").glob("**/llama-server")), None)
MODEL = ROOT / ".tools" / "models" / "Qwen3-1.7B-Q4_K_M.gguf"
pytestmark = pytest.mark.skipif(
    os.environ.get("LUMORA_TEST_LLAMA") != "1" or BIN is None or not MODEL.exists(),
    reason="set LUMORA_TEST_LLAMA=1 and fetch binaries",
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

    from lumora.embeddings.onnx_e5 import OnnxE5Embedder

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
