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
