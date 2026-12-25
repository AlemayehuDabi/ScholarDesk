"""LLM layer (IMPLEMENTATION §7.1): one client for any OpenAI-compatible server
(llama-server, Ollama, or a Classroom host). Chat is streamed; structured output is
schema-constrained and validated with one retry."""

from __future__ import annotations

import asyncio
import json
import math
import re
from collections.abc import Callable, Iterator, Sequence
from typing import Any, Protocol, runtime_checkable

import httpx
import jsonschema

from scholardesk.embeddings import Embedder, HashingEmbedder, pack  # noqa: F401 (re-exported)
from scholardesk.errors import UserError

Message = dict[str, str]


class LLMError(UserError, RuntimeError):
    pass


class Cancelled(Exception):
    """Raised when the caller's stop callback fires while the model is answering."""


@runtime_checkable
class LLM(Protocol):
    def stream_chat(
        self,
        messages: Sequence[Message],
        *,
        should_stop: Callable[[], bool] | None = None,
        **opts: Any,
    ) -> Iterator[str]: ...
    def chat(self, messages: Sequence[Message], **opts: Any) -> str: ...
    def json(
        self,
        messages: Sequence[Message],
        schema: dict[str, Any],
        *,
        should_stop: Callable[[], bool] | None = None,
        **opts: Any,
    ) -> Any: ...
    def embed(self, texts: Sequence[str]) -> list[list[float]]: ...
    def count_tokens(self, text: str) -> int: ...


# -- tokens & context budget ---------------------------------------------------------------
_NON_LATIN = re.compile(r"[Ѐ-ӿ؀-ۿऀ-ॿ぀-ヿ㐀-鿿가-힯]")


def estimate_tokens(text: str) -> int:
    """Cheap token estimate used when the server cannot tokenize. Deliberately pessimistic."""
    if not text:
        return 0
    non_latin = len(_NON_LATIN.findall(text))
    latin = len(text) - non_latin
    return math.ceil(latin / 3.6 + non_latin / 1.6)


def fit_to_budget(
    items: Sequence[str], budget_tokens: int, count: Callable[[str], int] = estimate_tokens
) -> list[str]:
    """Keep items in order (most relevant first) until the token budget is exhausted."""
    out: list[str] = []
    used = 0
    for item in items:
        n = count(item)
        if used + n > budget_tokens:
            break
        out.append(item)
        used += n
    return out


def context_budget(ctx_size: int, reserve_output: int = 1024, system_overhead: int = 400) -> int:
    return max(256, ctx_size - reserve_output - system_overhead)


# -- HTTP client ----------------------------------------------------------------------------
STRUCTURED = {"temperature": 0.3}
CREATIVE = {"temperature": 0.7}
STOP_POLL_S = 0.1  # how often a waiting call looks at its stop callback


class LLMClient:
    def __init__(
        self,
        base_url: str,
        token: str = "",
        *,
        embedder: Embedder | None = None,
        model: str | None = None,
        timeout: float = 300.0,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.model = model
        # tests pass a MockTransport, which serves both the plain and the stoppable (async) client
        self._async_transport = (
            transport if isinstance(transport, httpx.AsyncBaseTransport) else None
        )
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        self._http = httpx.Client(
            base_url=self.base_url,
            headers=headers,
            timeout=httpx.Timeout(timeout, connect=10.0),
            transport=transport,
        )
        self.embedder: Embedder = embedder or HashingEmbedder()

    def close(self) -> None:
        self._http.close()

    def upstream(self) -> tuple[str, dict[str, str]]:
        """Where this client talks to and how to authenticate (used by the Classroom host proxy)."""
        auth = self._http.headers.get("authorization")
        return self.base_url, ({"Authorization": auth} if auth else {})

    # -- chat --------------------------------------------------------------------------------
    def _payload(
        self, messages: Sequence[Message], stream: bool, opts: dict[str, Any]
    ) -> dict[str, Any]:
        body: dict[str, Any] = {"messages": list(messages), "stream": stream, "temperature": 0.7}
        if self.model:
            body["model"] = self.model
        body.update({k: v for k, v in opts.items() if v is not None})
        return body

    def stream_chat(
        self,
        messages: Sequence[Message],
        *,
        should_stop: Callable[[], bool] | None = None,
        **opts: Any,
    ) -> Iterator[str]:
        body = self._payload(messages, True, opts)
        try:
            with self._http.stream("POST", "/v1/chat/completions", json=body) as r:
                if r.status_code != 200:
                    r.read()
                    raise LLMError(f"model server error {r.status_code}: {r.text[:200]}")
                for line in r.iter_lines():
                    if should_stop and should_stop():
                        raise Cancelled()
                    if not line.startswith("data:"):
                        continue
                    data = line[5:].strip()
                    if data == "[DONE]":
                        return
                    try:
                        delta = json.loads(data)["choices"][0].get("delta", {})
                    except (json.JSONDecodeError, KeyError, IndexError):
                        continue
                    piece = delta.get("content")
                    if piece:
                        yield piece
        except httpx.HTTPError as exc:
            raise LLMError(f"could not reach the model: {exc}") from exc

    def chat(self, messages: Sequence[Message], **opts: Any) -> str:
        return "".join(self.stream_chat(messages, **opts))

    # -- structured output -------------------------------------------------------------------
    def _post(
        self, path: str, body: dict[str, Any], should_stop: Callable[[], bool] | None
    ) -> httpx.Response:
        """POST and wait for the whole reply. With `should_stop` the wait can be abandoned at any
        moment, also before the first token; closing the connection makes the server stop too."""
        if should_stop is None:
            return self._http.post(path, json=body)

        async def run() -> httpx.Response:
            async with httpx.AsyncClient(
                base_url=self.base_url,
                headers=self._http.headers,
                timeout=self._http.timeout,
                transport=self._async_transport,
            ) as http:
                request = asyncio.ensure_future(http.post(path, json=body))
                while not request.done():
                    if should_stop():
                        request.cancel()
                        await asyncio.gather(request, return_exceptions=True)
                        raise Cancelled()
                    await asyncio.wait({request}, timeout=STOP_POLL_S)
                return request.result()

        if should_stop():
            raise Cancelled()
        return asyncio.run(run())

    def json(
        self,
        messages: Sequence[Message],
        schema: dict[str, Any],
        *,
        retries: int = 1,
        should_stop: Callable[[], bool] | None = None,
        **opts: Any,
    ) -> Any:
        """Schema-constrained generation + validation. On failure retry once with the error appended
        (IMPLEMENTATION §7.3 step 4); the caller decides the fallback after LLMError. Raises
        Cancelled as soon as `should_stop` says so."""
        msgs = list(messages)
        last_err = ""
        for _attempt in range(retries + 1):
            body = self._payload(msgs, False, {**STRUCTURED, **opts})
            body["response_format"] = {
                "type": "json_schema",
                "json_schema": {"name": "output", "strict": True, "schema": schema},
            }
            try:
                r = self._post("/v1/chat/completions", body, should_stop)
            except httpx.HTTPError as exc:
                raise LLMError(f"could not reach the model: {exc}") from exc
            if r.status_code != 200:
                raise LLMError(f"model server error {r.status_code}: {r.text[:200]}")
            text = r.json()["choices"][0]["message"]["content"] or ""
            try:
                value = json.loads(_strip_fences(text))
                jsonschema.validate(value, schema)
                return value
            except (json.JSONDecodeError, jsonschema.ValidationError) as exc:
                last_err = str(exc).splitlines()[0][:300]
                msgs = [
                    *msgs,
                    {"role": "assistant", "content": text},
                    {
                        "role": "user",
                        "content": f"That was not valid ({last_err}). Reply again with only valid JSON.",
                    },
                ]
        raise LLMError(f"model did not return valid JSON: {last_err}")

    # -- embeddings & tokens -----------------------------------------------------------------
    def embed(self, texts: Sequence[str]) -> list[list[float]]:
        return self.embedder.embed(texts)

    def count_tokens(self, text: str) -> int:
        try:
            r = self._http.post("/tokenize", json={"content": text}, timeout=5.0)
            if r.status_code == 200:
                return len(r.json()["tokens"])
        except (httpx.HTTPError, KeyError, ValueError):
            pass
        return estimate_tokens(text)

    def healthy(self) -> bool:
        try:
            return self._http.get("/health", timeout=3.0).status_code == 200
        except httpx.HTTPError:
            return False


def _strip_fences(text: str) -> str:
    t = text.strip()
    if t.startswith("```"):
        t = re.sub(r"^```[a-zA-Z]*\n?", "", t)
        t = re.sub(r"\n?```$", "", t)
    return t.strip()
