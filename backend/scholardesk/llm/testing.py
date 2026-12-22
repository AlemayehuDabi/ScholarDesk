"""Test doubles for the LLM layer. Used by unit tests and by evals running without a model."""

from __future__ import annotations

import json
from collections.abc import Callable, Iterator, Sequence
from typing import Any

import jsonschema

from scholardesk.embeddings import HashingEmbedder
from scholardesk.llm.client import Cancelled, LLMError, Message, estimate_tokens

Rule = tuple[Callable[[Sequence[Message]], bool], Any]


class ScriptedLLM:
    """A fake LLM. Register rules: first matching rule wins. A rule's response may be a string, a
    JSON-able object (for `json()`), a list (consumed in order), or a callable(messages)->value."""

    def __init__(self) -> None:
        self.rules: list[Rule] = []
        self.calls: list[dict[str, Any]] = []
        self.embedder = HashingEmbedder()

    def when(
        self, contains: str | Callable[[Sequence[Message]], bool], respond: Any
    ) -> ScriptedLLM:
        pred = (
            contains
            if callable(contains)
            else (lambda ms, s=contains: any(s in m["content"] for m in ms))
        )
        self.rules.append((pred, respond))
        return self

    def _resolve(self, messages: Sequence[Message]) -> Any:
        for pred, resp in self.rules:
            if pred(messages):
                if isinstance(resp, list):
                    if not resp:
                        raise LLMError("scripted responses exhausted")
                    return resp.pop(0)
                return resp(messages) if callable(resp) else resp
        raise LLMError("no scripted rule matched: " + messages[-1]["content"][:80])

    def stream_chat(
        self,
        messages: Sequence[Message],
        *,
        should_stop: Callable[[], bool] | None = None,
        **opts: Any,
    ) -> Iterator[str]:
        self.calls.append({"kind": "chat", "messages": list(messages), "opts": opts})
        out = self._resolve(messages)
        text = out if isinstance(out, str) else json.dumps(out)
        for word in text.split(" "):
            if should_stop and should_stop():
                raise Cancelled()
            yield word + " "

    def chat(self, messages: Sequence[Message], **opts: Any) -> str:
        return "".join(self.stream_chat(messages, **opts))

    def json(
        self,
        messages: Sequence[Message],
        schema: dict[str, Any],
        *,
        should_stop: Callable[[], bool] | None = None,
        **opts: Any,
    ) -> Any:
        self.calls.append(
            {
                "kind": "json",
                "messages": list(messages),
                "schema": schema,
                "opts": opts,
                "stoppable": should_stop is not None,
            }
        )
        value = self._resolve(messages)
        if should_stop and should_stop():
            raise Cancelled()
        if isinstance(value, str):
            value = json.loads(value)
        try:
            jsonschema.validate(value, schema)
        except jsonschema.ValidationError as exc:
            raise LLMError(f"scripted JSON does not match schema: {exc.message}") from exc
        return value

    def embed(self, texts: Sequence[str]) -> list[list[float]]:
        return self.embedder.embed(texts)

    def count_tokens(self, text: str) -> int:
        return estimate_tokens(text)
