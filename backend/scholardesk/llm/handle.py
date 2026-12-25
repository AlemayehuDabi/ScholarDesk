"""A stable LLM reference the rest of the backend holds while the underlying client changes
(model switch, Classroom host, tests). Implements the LLM protocol by delegation."""

from __future__ import annotations

import re
from collections.abc import Callable, Iterator, Sequence
from typing import Any

from scholardesk.llm.client import LLM, LLMError, Message, estimate_tokens

_THINK = re.compile(r"<think>.*?</think>\s*", re.DOTALL)


class ThinkFilter:
    """Streaming filter that drops <think>…</think> blocks some models emit (Qwen3)."""

    def __init__(self) -> None:
        self.buf = ""
        self.inside = False

    def feed(self, piece: str) -> str:
        self.buf += piece
        out = ""
        while True:
            if self.inside:
                end = self.buf.find("</think>")
                if end == -1:
                    self.buf = self.buf[-7:]  # keep a possible partial closing tag
                    return out
                self.buf = self.buf[end + len("</think>") :].lstrip("\n")
                self.inside = False
            else:
                start = self.buf.find("<think>")
                if start == -1:
                    # hold back a possible partial "<think>" prefix
                    keep = 0
                    for k in range(1, 7):
                        if self.buf.endswith("<think>"[:k]):
                            keep = k
                    out += self.buf[: len(self.buf) - keep]
                    self.buf = self.buf[len(self.buf) - keep :]
                    return out
                out += self.buf[:start]
                self.buf = self.buf[start + len("<think>") :]
                self.inside = True

    def flush(self) -> str:
        out = "" if self.inside else self.buf
        self.buf = ""
        return out


def strip_think(text: str) -> str:
    return _THINK.sub("", text)


class LLMHandle:
    def __init__(self, client: LLM | None = None) -> None:
        self._client = client
        self.model_id: str | None = None
        self.default_opts: dict[str, Any] = {}
        self.ctx_size = 4096

    def set(
        self,
        client: LLM | None,
        model_id: str | None = None,
        default_opts: dict[str, Any] | None = None,
        ctx_size: int = 4096,
    ) -> None:
        self._client = client
        self.model_id = model_id
        self.default_opts = default_opts or {}
        self.ctx_size = ctx_size

    @property
    def ready(self) -> bool:
        return self._client is not None

    def upstream(self) -> tuple[str, dict[str, str]] | None:
        """(base URL, auth headers) of the model server behind this handle, when it is an HTTP one."""
        up = getattr(self._client, "upstream", None)
        return up() if callable(up) else None

    def _c(self) -> LLM:
        if self._client is None:
            raise LLMError("No model is active. Open Models and choose one first.")
        return self._client

    def stream_chat(
        self,
        messages: Sequence[Message],
        *,
        should_stop: Callable[[], bool] | None = None,
        **opts: Any,
    ) -> Iterator[str]:
        flt = ThinkFilter()
        for piece in self._c().stream_chat(
            messages, should_stop=should_stop, **{**self.default_opts, **opts}
        ):
            if clean := flt.feed(piece):
                yield clean
        if tail := flt.flush():
            yield tail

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
        return self._c().json(
            messages, schema, should_stop=should_stop, **{**self.default_opts, **opts}
        )

    def embed(self, texts: Sequence[str]) -> list[list[float]]:
        return self._c().embed(texts)

    def count_tokens(self, text: str) -> int:
        return self._c().count_tokens(text) if self._client else estimate_tokens(text)
