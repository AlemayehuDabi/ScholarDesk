"""Opt-in integration test against a real local Ollama (SCHOLARDESK_TEST_OLLAMA=1 [SCHOLARDESK_TEST_MODEL=name]).
This is the Phase 0 "small-model structured output" spike, kept as a regression check."""

from __future__ import annotations

import os

import httpx
import pytest

from scholardesk.config import Settings
from scholardesk.llm.backends import ModelSpec, OllamaBackend
from scholardesk.llm.handle import LLMHandle

pytestmark = pytest.mark.skipif(
    os.environ.get("SCHOLARDESK_TEST_OLLAMA") != "1", reason="set SCHOLARDESK_TEST_OLLAMA=1"
)

URL = os.environ.get("SCHOLARDESK_OLLAMA_REAL_URL", "http://127.0.0.1:11434")
OUTLINE = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "sections": {
            "type": "array",
            "minItems": 3,
            "items": {
                "type": "object",
                "properties": {"title": {"type": "string"}, "level": {"type": "integer"}},
                "required": ["title", "level"],
            },
        },
    },
    "required": ["title", "sections"],
}


@pytest.fixture(scope="module")
def llm(tmp_path_factory) -> LLMHandle:  # type: ignore[no-untyped-def]
    backend = OllamaBackend(Settings(data_dir=tmp_path_factory.mktemp("d"), ollama_url=URL))
    if not backend.detect().available:
        pytest.skip("Ollama not reachable")
    name = os.environ.get("SCHOLARDESK_TEST_MODEL") or backend.models()[0]
    res = backend.start(
        ModelSpec(id=f"ollama:{name}", name=name, options={"ollama_name": name}), None
    )  # type: ignore[arg-type]
    h = LLMHandle()
    h.set(res.client, name, res.default_opts)
    return h


def test_streams_plain_text_without_think_blocks(llm: LLMHandle) -> None:
    text = llm.chat(
        [{"role": "user", "content": "Reply with exactly one short sentence about the sun."}],
        max_tokens=300,
    )
    assert text.strip() and "<think>" not in text


def test_schema_constrained_outline_is_valid(llm: LLMHandle) -> None:
    out = llm.json(
        [
            {
                "role": "user",
                "content": "Create an outline for a short essay on photosynthesis for first-year biology.",
            }
        ],
        OUTLINE,
        max_tokens=900,
    )
    assert len(out["sections"]) >= 3 and all(isinstance(s["level"], int) for s in out["sections"])


def test_answers_in_the_requested_language(llm: LLMHandle) -> None:
    text = llm.chat(
        [
            {"role": "system", "content": "Always answer in French."},
            {"role": "user", "content": "Say hello and name one planet."},
        ],
        max_tokens=300,
    )
    assert any(
        w in text.lower() for w in ("bonjour", "salut", "planète", "terre", "mars", "jupiter")
    )
    _ = httpx
