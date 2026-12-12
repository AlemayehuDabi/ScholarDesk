from __future__ import annotations

import ipaddress
import os
import socket
import sys
from collections.abc import Iterator
from pathlib import Path
from pathlib import Path as _P

import pytest
from fastapi.testclient import TestClient

from scholardesk.api.app import API_PREFIX, create_app
from scholardesk.config import Settings

# Tests must not depend on the host: never detect a real Ollama unless a test opts in.
os.environ["SCHOLARDESK_OLLAMA_URL"] = ""
os.environ["SCHOLARDESK_NO_AUTOSTART"] = "1"

sys.path.insert(0, str(_P(__file__).resolve().parents[2]))  # repo root: lets tests import evals/

TOKEN = "test-token"
_LOCAL = {"localhost", "127.0.0.1", "::1", "", "0.0.0.0"}  # noqa: S104 - a comparison list, not a bind


def _is_local(host: object) -> bool:
    if isinstance(host, bytes):
        host = host.decode()
    if not isinstance(host, str) or host in _LOCAL:
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


class OutboundNetworkBlocked(AssertionError):
    pass


@pytest.fixture(autouse=True)
def no_outbound_network(monkeypatch: pytest.MonkeyPatch) -> Iterator[list[str]]:
    """No test may reach the internet (AGENTS rule 5): only loopback sockets work. Network behaviour is
    tested with httpx.MockTransport or the fake servers in tests/fakes. Yields the attempted hosts."""
    attempts: list[str] = []
    real_connect, real_connect_ex, real_getaddrinfo = (
        socket.socket.connect,
        socket.socket.connect_ex,
        socket.getaddrinfo,
    )

    def host_of(address: object) -> object:
        return address[0] if isinstance(address, tuple) and address else address

    def guard(real):  # type: ignore[no-untyped-def]
        def wrapper(self, address, *a, **k):  # type: ignore[no-untyped-def]
            h = host_of(address)
            if self.family != socket.AF_UNIX and not _is_local(h):
                attempts.append(str(h))
                raise OutboundNetworkBlocked(f"test tried to reach {h}")
            return real(self, address, *a, **k)

        return wrapper

    def getaddrinfo(host, *a, **k):  # type: ignore[no-untyped-def]
        if not _is_local(host):
            attempts.append(str(host))
            raise OutboundNetworkBlocked(f"test tried to resolve {host}")
        return real_getaddrinfo(host, *a, **k)

    monkeypatch.setattr(socket.socket, "connect", guard(real_connect))
    monkeypatch.setattr(socket.socket, "connect_ex", guard(real_connect_ex))
    monkeypatch.setattr(socket, "getaddrinfo", getaddrinfo)
    yield attempts


@pytest.fixture()
def settings(tmp_path: Path) -> Settings:
    return Settings(data_dir=tmp_path, token=TOKEN)


@pytest.fixture()
def client(settings: Settings) -> Iterator[TestClient]:
    app = create_app(settings)
    with TestClient(
        app, base_url="http://127.0.0.1", headers={"Authorization": f"Bearer {TOKEN}"}
    ) as c:
        c.api = API_PREFIX  # type: ignore[attr-defined]
        yield c
