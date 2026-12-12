"""End to end through the HTTP API: import a model, activate it via the real llama-server backend
(a fake binary), chat with streaming, stop mid-reply, and persistence."""

from __future__ import annotations

import json
import sys
import time
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from scholardesk.api.app import build_context, create_app
from scholardesk.config import Settings

from .conftest import TOKEN
from .helpers import gguf_bytes, hardware, make_fake_llama_binary

pytestmark = pytest.mark.skipif(sys.platform == "win32", reason="uses a shell-script fake binary")


@pytest.fixture()
def api(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    binary = make_fake_llama_binary(tmp_path)
    settings = Settings(data_dir=tmp_path / "data", token=TOKEN, llama_server_path=str(binary))
    monkeypatch.setenv("FAKE_LLM_TOKEN_DELAY", "0")
    ctx = build_context(settings, hardware=lambda: hardware("lite", free=6.0))
    with TestClient(create_app(ctx=ctx), headers={"Authorization": f"Bearer {TOKEN}"}) as c:
        c.tmp = tmp_path  # type: ignore[attr-defined]
        yield c


def wait_job(client: TestClient, job_id: str) -> dict:  # type: ignore[type-arg]
    end = time.monotonic() + 30
    while time.monotonic() < end:
        j = client.get(f"/api/v1/jobs/{job_id}").json()
        if j["status"] in {"done", "error", "cancelled"}:
            return j  # type: ignore[no-any-return]
        time.sleep(0.05)
    raise TimeoutError(job_id)


def sse(client: TestClient, job_id: str) -> list[tuple[str, dict]]:  # type: ignore[type-arg]
    out, kind = [], ""
    with client.stream("GET", f"/api/v1/jobs/{job_id}/events") as r:
        for ln in r.iter_lines():
            if ln.startswith("event: "):
                kind = ln[7:]
            elif ln.startswith("data: "):
                out.append((kind, json.loads(ln[6:])))
    return out


def install_and_activate(client: TestClient) -> str:
    gguf = client.tmp / "usb-model.gguf"  # type: ignore[attr-defined]
    gguf.write_bytes(gguf_bytes(20_000, seed=42))
    j = wait_job(
        client,
        client.post("/api/v1/models/import", json={"path": str(gguf), "name": "Test Model"}).json()[
            "jobId"
        ],
    )
    assert j["status"] == "done", j
    model_id = j["result"]["modelId"]
    a = wait_job(
        client, client.post("/api/v1/models/activate", json={"id": model_id}).json()["jobId"]
    )
    assert a["status"] == "done", a
    return model_id  # type: ignore[no-any-return]


def test_hardware_catalog_and_engine_endpoints(api: TestClient) -> None:
    hw = api.get("/api/v1/system/hardware").json()
    assert hw["tier"] == "lite" and hw["free_ram_gb"] == 6.0
    cat = api.get("/api/v1/models/catalog").json()
    assert {m["id"] for m in cat} >= {"qwen3-4b-q4km", "qwen3-8b-q4km"}
    assert (
        sum(m["recommended"] for m in cat) == 1
        and next(m for m in cat if m["recommended"])["id"] == "qwen3-4b-q4km"
    )
    eng = api.get("/api/v1/models/engine").json()
    assert eng["found"] is True and {b["key"] for b in eng["backends"]} == {
        "llama-server",
        "ollama",
        "remote",
    }


def test_registries_endpoint_lists_providers(api: TestClient) -> None:
    regs = api.get("/api/v1/system/registries").json()
    assert {e["key"] for e in regs["llm_backends"]} == {"llama-server", "ollama", "remote"}
    assert "free" in {e["key"] for e in regs["chat_modes"]}
    assert {"system", "models", "chats", "projects"} <= {e["key"] for e in regs["routers"]}


def test_chat_without_a_model_gives_a_helpful_error(api: TestClient) -> None:
    chat = api.post("/api/v1/chats", json={}).json()
    job = wait_job(
        api, api.post(f"/api/v1/chats/{chat['id']}/messages", json={"text": "hi"}).json()["jobId"]
    )
    assert job["status"] == "error" and "No model is active" in job["error"]


def test_full_flow_import_activate_chat_stream(api: TestClient) -> None:
    model_id = install_and_activate(api)
    assert model_id == "local-test-model"
    assert [m["active"] for m in api.get("/api/v1/models/installed").json()] == [True]
    chat = api.post("/api/v1/chats", json={"title": None}).json()
    ref = api.post(
        f"/api/v1/chats/{chat['id']}/messages", json={"text": "What is photosynthesis?"}
    ).json()
    events = sse(api, ref["jobId"])
    tokens = "".join(d["text"] for k, d in events if k == "token")
    assert "Echo: What is photosynthesis?" in tokens and events[-2][0] == "done"
    saved = api.get(f"/api/v1/chats/{chat['id']}").json()
    assert [m["role"] for m in saved["messages"]] == ["user", "assistant"]
    assert (
        saved["messages"][1]["content"].startswith("Echo: ")
        and saved["title"] == "What is photosynthesis?"
    )
    assert api.get("/api/v1/chats").json()[0]["id"] == chat["id"]
    # the system prompt is rendered in the user's language and includes the no-invented-citations rule
    follow = api.post(
        f"/api/v1/chats/{chat['id']}/messages", json={"text": "and chlorophyll?"}
    ).json()
    sse(api, follow["jobId"])
    assert len(api.get(f"/api/v1/chats/{chat['id']}").json()["messages"]) == 4


def test_stop_keeps_the_partial_reply(api: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    install_and_activate(api)
    llm = api.app.state.ctx.services["llm"]  # type: ignore[attr-defined]
    chat = api.post("/api/v1/chats", json={}).json()
    long_text = " ".join(f"word{i}" for i in range(400))
    # slow the stream down enough to cancel it mid-way
    real = llm._client.stream_chat

    def slow(messages, **kw):  # type: ignore[no-untyped-def]
        for piece in real(messages, **kw):
            time.sleep(0.01)
            yield piece

    monkeypatch.setattr(llm._client, "stream_chat", slow)
    ref = api.post(f"/api/v1/chats/{chat['id']}/messages", json={"text": long_text}).json()
    time.sleep(0.4)
    assert api.post(f"/api/v1/jobs/{ref['jobId']}/cancel").status_code == 200
    j = wait_job(api, ref["jobId"])
    assert j["status"] == "cancelled"
    msgs = api.get(f"/api/v1/chats/{chat['id']}").json()["messages"]
    assert msgs[-1]["role"] == "assistant" and 0 < len(msgs[-1]["content"]) < len(long_text)


def test_delete_active_model_is_refused_then_allowed(api: TestClient) -> None:
    model_id = install_and_activate(api)
    assert api.delete(f"/api/v1/models/{model_id}").status_code == 409
    api.post("/api/v1/models/deactivate")
    assert api.delete(f"/api/v1/models/{model_id}").status_code == 200
    assert api.get("/api/v1/models/installed").json() == []


def test_unknown_mode_and_chat_are_clean_errors(api: TestClient) -> None:
    assert api.post("/api/v1/chats", json={"mode": "telepathy"}).status_code == 422
    assert api.get("/api/v1/chats/nope").status_code == 404
    assert api.post("/api/v1/chats/nope/messages", json={"text": "x"}).status_code == 404
    assert api.post("/api/v1/models/download", json={"id": "nope"}).status_code == 404


def test_projects_crud(api: TestClient) -> None:
    p = api.post("/api/v1/projects", json={"name": "Biology 101"}).json()
    assert api.get("/api/v1/projects").json()[0]["name"] == "Biology 101"
    assert api.put(f"/api/v1/projects/{p['id']}", json={"name": "Bio"}).json()["name"] == "Bio"
    assert api.put("/api/v1/projects/zzz", json={"name": "x"}).status_code == 404
    api.delete(f"/api/v1/projects/{p['id']}")
    assert api.get("/api/v1/projects").json() == []


def test_remote_backend_connects_to_another_host(api: TestClient) -> None:
    """A Classroom client / any OpenAI-compatible host: no local model file involved."""
    from pathlib import Path as P

    from scholardesk.llm.runner import LlamaRunner
    from scholardesk.system.hardware import LlamaFlags

    from .helpers import FAKE_LLAMA

    host = LlamaRunner([sys.executable, str(FAKE_LLAMA)])
    host.start(P("m.gguf"), LlamaFlags(ctx_size=512, threads=1), ready_timeout=20)
    try:
        bad = api.post("/api/v1/models/connect", json={"url": "http://127.0.0.1:1"})
        assert bad.status_code == 409 and "Could not reach" in bad.json()["detail"]
        ok = api.post("/api/v1/models/connect", json={"url": host.base_url, "token": host.api_key})
        assert ok.status_code == 200
        chat = api.post("/api/v1/chats", json={}).json()
        ref = api.post(f"/api/v1/chats/{chat['id']}/messages", json={"text": "ping"}).json()
        assert "Echo: ping" in "".join(d["text"] for k, d in sse(api, ref["jobId"]) if k == "token")
    finally:
        host.stop()
