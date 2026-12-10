"""The single choke point for outbound network traffic (AGENTS rule 5, PRODUCT 4.5).

* purpose "research": scholarly search & OA downloads. Needs the global online switch.
* purpose "download": models, packs, updates. Only on an explicit user action (user_initiated=True).
* purpose "lan": talking to a Classroom host on the local network. Explicit user action only, no internet
  needed, and only to private addresses (a public address is refused, so this can never leak data out).
Nothing else in the backend may create its own HTTP client for the internet. Local calls to the
loopback llama-server do not go through the gate.
"""

from __future__ import annotations

import ipaddress
from collections.abc import Callable
from typing import Literal

import httpx

Purpose = Literal["research", "download", "lan"]


class OnlineDisabled(PermissionError):
    """Raised when something tries to reach the internet while that is not allowed."""


def is_private_host(host: str) -> bool:
    """Loopback, link-local, private-range IP literals and `.local` names: addresses that stay on the LAN."""
    h = host.strip("[]").lower()
    if h in ("localhost",) or h.endswith(".local"):
        return True
    try:
        ip = ipaddress.ip_address(h)
    except ValueError:
        return False
    return ip.is_private or ip.is_loopback or ip.is_link_local


class OnlineGate:
    def __init__(self, online_enabled: Callable[[], bool]) -> None:
        self._online_enabled = online_enabled
        self.log: list[
            tuple[str, str]
        ] = []  # (purpose, host) of every allowed request, for tests/diagnostics

    def check(self, purpose: Purpose, *, user_initiated: bool = False) -> None:
        if purpose == "research" and not self._online_enabled():
            raise OnlineDisabled("Online research is switched off")
        if purpose in ("download", "lan") and not user_initiated:
            raise OnlineDisabled("This only runs when you ask for it")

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
            if purpose == "lan" and not is_private_host(request.url.host):
                raise OnlineDisabled("Classroom only works with computers on your own network")
            self.log.append((purpose, request.url.host))

        return httpx.Client(
            timeout=timeout,
            headers=headers,
            follow_redirects=True,
            transport=transport,
            event_hooks={"request": [_record]},
        )
