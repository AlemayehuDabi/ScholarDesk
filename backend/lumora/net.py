"""The single choke point for outbound network traffic (AGENTS rule 5, PRODUCT 4.5).

* purpose "research": scholarly search & OA downloads. Needs the global online switch.
* purpose "download": models, packs, updates. Only on an explicit user action (user_initiated=True).
Nothing else in the backend may create its own HTTP client for the internet. Local calls to the
loopback llama-server do not go through the gate.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Literal

import httpx

Purpose = Literal["research", "download"]


class OnlineDisabled(PermissionError):
    """Raised when something tries to reach the internet while that is not allowed."""


class OnlineGate:
    def __init__(self, online_enabled: Callable[[], bool]) -> None:
        self._online_enabled = online_enabled
        self.log: list[
            tuple[str, str]
        ] = []  # (purpose, host) of every allowed request, for tests/diagnostics

    def check(self, purpose: Purpose, *, user_initiated: bool = False) -> None:
        if purpose == "research" and not self._online_enabled():
            raise OnlineDisabled("Online research is switched off")
        if purpose == "download" and not user_initiated:
            raise OnlineDisabled("Downloads only run when you ask for them")

    def client(
        self,
        purpose: Purpose,
        *,
        user_initiated: bool = False,
        timeout: float = 30.0,
        headers: dict[str, str] | None = None,
        transport: httpx.BaseTransport | None = None,
    ) -> httpx.Client:
        self.check(purpose, user_initiated=user_initiated)

        def _record(request: httpx.Request) -> None:
            self.check(purpose, user_initiated=user_initiated)  # re-check on every request
            self.log.append((purpose, request.url.host))

        return httpx.Client(
            timeout=timeout,
            headers=headers,
            follow_redirects=True,
            transport=transport,
            event_hooks={"request": [_record]},
        )
