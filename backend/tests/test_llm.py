from __future__ import annotations

import socket
import sys
import threading
from pathlib import Path

import httpx
import pytest

from scholardesk.embeddings import EMBEDDERS, HashingEmbedder
from scholardesk.llm.client import (
    Cancelled,
    LLMClient,
    LLMError,
    estimate_tokens,
    fit_to_budget,
)
from scholardesk.llm.runner import LlamaRunner, RunnerError
from scholardesk.llm.testing import ScriptedLLM
from scholardesk.system.hardware import LlamaFlags, parse_list_devices

FAKE = str(Path(__file__).parent / "fakes" / "llama_fake.py")
SCHEMA = {
    "type": "object",
    "properties": {"title": {"type": "string"}, "n": {"type": "integer"}},
    "required": ["title", "n"],
}


@pytest.fixture()
def runner():  # type: ignore[no-untyped-def]
    r = LlamaRunner([sys.executable, FAKE])
    r.start(Path("model.gguf"), LlamaFlags(ctx_size=1024, threads=1), ready_timeout=20)
    yield r
    r.stop()


def test_runner_starts_serves_and_stops(runner: LlamaRunner) -> None:
    assert runner.running and runner.base_url.startswith("http://127.0.0.1:")
    c = LLMClient(runner.base_url, runner.api_key)
    assert c.healthy()
    assert "Echo: hello" in c.chat([{"role": "user", "content": "hello"}])
    runner.stop()
    assert not runner.running


def test_runner_binds_loopback_and_requires_key(runner: LlamaRunner) -> None:
    r = httpx.post(f"{runner.base_url}/v1/chat/completions", json={"messages": []})
    assert r.status_code == 401
    assert "--api-key" in runner.build_args(Path("m.gguf"), LlamaFlags())


def test_runner_restart_switches_model_and_port(runner: LlamaRunner) -> None:
    runner.start(Path("other.gguf"), LlamaFlags(ctx_size=512, threads=1), ready_timeout=20)
    assert runner.model_path == Path("other.gguf") and runner.running


def test_runner_reports_crash_with_log() -> None:
    r = LlamaRunner([sys.executable, "-c", "import sys; print('boom: bad gguf'); sys.exit(3)"])
    with pytest.raises(RunnerError, match="boom: bad gguf"):
        r.start(Path("m.gguf"), LlamaFlags(), ready_timeout=10)


def test_runner_timeout_when_never_ready() -> None:
    r = LlamaRunner([sys.executable, "-c", "import time; time.sleep(30)"])
    with pytest.raises(RunnerError, match="did not become ready"):
        r.start(Path("m.gguf"), LlamaFlags(), ready_timeout=1.0)
    assert not r.running


def test_list_devices_from_fake_binary() -> None:
    import subprocess

    out = subprocess.run(
        [sys.executable, FAKE, "--list-devices"], capture_output=True, text=True
    ).stdout
    assert parse_list_devices(out)[0].vram_mb == 4096


def test_stream_chat_and_cancel(runner: LlamaRunner) -> None:
    c = LLMClient(runner.base_url, runner.api_key)
    pieces = list(c.stream_chat([{"role": "user", "content": "one two three"}]))
    assert "".join(pieces).strip() == "Echo: one two three"
    stop_after = iter([False, False, True])
    with pytest.raises(Cancelled):
        list(
            c.stream_chat(
                [{"role": "user", "content": "a b c d e f"}],
                should_stop=lambda: next(stop_after, True),
            )
        )


def test_json_is_schema_constrained(runner: LlamaRunner) -> None:
    c = LLMClient(runner.base_url, runner.api_key)
    assert c.json([{"role": "user", "content": "go"}], SCHEMA) == {"title": "x", "n": 0}


def test_json_retries_once_then_raises() -> None:
    calls = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        bad = "not json" if calls["n"] == 1 else '```json\n{"title": "ok", "n": 2}\n```'
        return httpx.Response(200, json={"choices": [{"message": {"content": bad}}]})

    c = LLMClient("http://x", transport=httpx.MockTransport(handler))
    assert c.json([{"role": "user", "content": "q"}], SCHEMA) == {"title": "ok", "n": 2}
    assert calls["n"] == 2

    always_bad = LLMClient(
        "http://x",
        transport=httpx.MockTransport(
            lambda r: httpx.Response(
                200, json={"choices": [{"message": {"content": '{"title": 1}'}}]}
            )
        ),
    )
    with pytest.raises(LLMError, match="valid JSON"):
        always_bad.json([{"role": "user", "content": "q"}], SCHEMA)


def test_json_can_be_stopped_while_the_model_is_still_silent() -> None:
    """Stop must not wait for the answer, and the server must see the connection close."""
    asked, hung_up = threading.Event(), threading.Event()
    listener = socket.create_server(("127.0.0.1", 0))

    def serve() -> None:
        conn, _ = listener.accept()
        with conn:
            conn.settimeout(20)
            while b"json_schema" not in conn.recv(65536):
                pass
            asked.set()
            try:
                while conn.recv(65536):
                    pass
            except ConnectionError:
                pass
            hung_up.set()

    threading.Thread(target=serve, daemon=True).start()
    c = LLMClient(f"http://127.0.0.1:{listener.getsockname()[1]}")
    try:
        with pytest.raises(Cancelled):
            c.json([{"role": "user", "content": "q"}], SCHEMA, should_stop=asked.is_set)
        assert hung_up.wait(5)
    finally:
        listener.close()


def test_a_stoppable_json_call_still_answers_retries_and_reports_errors(
    runner: LlamaRunner,
) -> None:
    c = LLMClient(runner.base_url, runner.api_key)
    ask = [{"role": "user", "content": "go"}]
    assert c.json(ask, SCHEMA, should_stop=lambda: False) == {"title": "x", "n": 0}
    with pytest.raises(Cancelled):
        c.json(ask, SCHEMA, should_stop=lambda: True)
    with pytest.raises(LLMError):
        LLMClient("http://127.0.0.1:1", timeout=2).json(ask, SCHEMA, should_stop=lambda: False)


def test_unreachable_server_is_a_clean_error() -> None:
    c = LLMClient("http://127.0.0.1:1", timeout=2)
    with pytest.raises(LLMError):
        c.chat([{"role": "user", "content": "x"}])
    assert c.healthy() is False


def test_token_count_falls_back_to_estimate() -> None:
    c = LLMClient("http://127.0.0.1:1")
    assert c.count_tokens("hello world, this is text") == estimate_tokens(
        "hello world, this is text"
    )


def test_context_budget_trims_in_order() -> None:
    items = ["a" * 360, "b" * 360, "c" * 360]  # ~100 tokens each
    assert fit_to_budget(items, 250) == items[:2]
    assert fit_to_budget(items, 5) == []
    assert estimate_tokens("مرحبا بالعالم") > estimate_tokens("hello world")  # Arabic costs more


def test_hashing_embedder_is_deterministic_and_normalised() -> None:
    e = HashingEmbedder(64)
    a, b = e.embed(["photosynthesis in plants", "photosynthesis in plants"])
    assert a == b and abs(sum(x * x for x in a) - 1.0) < 1e-6
    far = e.embed(["quantum chromodynamics"])[0]
    assert sum(x * y for x, y in zip(a, far, strict=True)) < sum(x * x for x in a)


def test_scripted_llm_rules_lists_and_schema() -> None:
    llm = ScriptedLLM().when("outline", {"title": "T", "n": 1}).when("chat", ["one two", "three"])
    assert llm.json([{"role": "user", "content": "make outline"}], SCHEMA) == {"title": "T", "n": 1}
    assert llm.chat([{"role": "user", "content": "chat"}]).strip() == "one two"
    assert llm.chat([{"role": "user", "content": "chat"}]).strip() == "three"
    with pytest.raises(LLMError):
        llm.chat([{"role": "user", "content": "unmatched"}])
    bad = ScriptedLLM().when("x", {"title": 1})
    with pytest.raises(LLMError, match="schema"):
        bad.json([{"role": "user", "content": "x"}], SCHEMA)


def test_embedders_are_a_registry() -> None:
    assert "hashing" in EMBEDDERS and EMBEDDERS.create("hashing", 32).dim == 32


def test_runner_retries_once_on_early_exit_and_keeps_the_log(tmp_path: Path) -> None:
    """Port-race regression: the first attempt dies immediately (as when another socket took the port);
    the second attempt must succeed. If both die the real log must be in the error."""
    marker = tmp_path / "first-attempt"
    script = tmp_path / "flaky.py"
    script.write_text(
        "import os, sys, runpy\n"
        f"m = {str(marker)!r}\n"
        "if not os.path.exists(m):\n"
        "    open(m, 'w').close(); print('OSError: [Errno 98] Address already in use'); sys.exit(1)\n"
        f"sys.argv[0] = {FAKE!r}; runpy.run_path({FAKE!r}, run_name='__main__')\n"
    )
    r = LlamaRunner([sys.executable, str(script)])
    try:
        r.start(Path("m.gguf"), LlamaFlags(ctx_size=512, threads=1), ready_timeout=20)
        assert r.running and LLMClient(r.base_url, r.api_key).healthy()
    finally:
        r.stop()
    dead = LlamaRunner(
        [sys.executable, "-c", "print('GGUF header is corrupt'); raise SystemExit(2)"]
    )
    with pytest.raises(RunnerError, match="GGUF header is corrupt"):
        dead.start(Path("m.gguf"), LlamaFlags(), ready_timeout=10)
