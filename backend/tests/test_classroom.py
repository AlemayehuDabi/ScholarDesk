"""Classroom mode (M7.5 acceptance): two clients chat through one host with no internet, and documents never
leave the client devices."""

from __future__ import annotations

import http.server
import json
import os
import socket
import subprocess
import sys
import threading
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx
import pymupdf
import pytest
from fastapi.testclient import TestClient

from scholardesk.api.app import build_context, create_app
from scholardesk.classroom import CODE_ALPHABET, CODE_LENGTH
from scholardesk.classroom.discovery import ADVERTISERS, DISCOVERERS, discover_all
from scholardesk.config import Settings
from scholardesk.llm.client import LLMClient
from scholardesk.net import OnlineDisabled, OnlineGate, is_private_host

from .conftest import TOKEN
from .helpers import FAKE_LLAMA

A = "/api/v1"


@pytest.fixture(autouse=True)
def no_real_mdns(monkeypatch: pytest.MonkeyPatch) -> None:
    """Hosting advertises on the network only when a test asks for it (the mDNS round trip test does)."""
    import scholardesk.classroom.host as hostmod

    monkeypatch.setattr(hostmod, "lan_addresses", lambda: [])


# -- a stand-in model server that records every request it gets ----------------------------------------------------
class Upstream:
    def __init__(self, token_delay: float = 0.0) -> None:
        self.bodies: list[dict[str, Any]] = []
        self.delay = token_delay
        self.active = 0
        self.peak = 0
        up = self

        class H(http.server.BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *a: Any) -> None:
                pass

            def _json(self, code: int, obj: Any) -> None:
                data = json.dumps(obj).encode()
                self.send_response(code)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def do_GET(self) -> None:
                self._json(200, {"status": "ok"})

            def do_POST(self) -> None:
                body = json.loads(
                    self.rfile.read(int(self.headers.get("Content-Length", "0"))) or b"{}"
                )
                if self.path == "/tokenize":
                    return self._json(
                        200, {"tokens": list(range(len(body.get("content", "").split())))}
                    )
                up.bodies.append(body)
                last = body["messages"][-1]["content"]
                text = "Echo: " + last[:60]
                if not body.get("stream"):
                    time.sleep(up.delay * 3)
                    return self._json(
                        200, {"choices": [{"message": {"role": "assistant", "content": text}}]}
                    )
                up.active += 1
                up.peak = max(up.peak, up.active)
                try:
                    self.send_response(200)
                    self.send_header("Content-Type", "text/event-stream")
                    self.send_header("Transfer-Encoding", "chunked")
                    self.end_headers()

                    def chunk(s: str) -> None:
                        b = s.encode()
                        self.wfile.write(f"{len(b):x}\r\n".encode() + b + b"\r\n")
                        self.wfile.flush()

                    for w in text.split(" "):
                        chunk(
                            "data: "
                            + json.dumps({"choices": [{"delta": {"content": w + " "}}]})
                            + "\n\n"
                        )
                        time.sleep(up.delay)
                    chunk("data: [DONE]\n\n")
                    self.wfile.write(b"0\r\n\r\n")
                except (BrokenPipeError, ConnectionResetError):
                    pass
                finally:
                    up.active -= 1

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.port = int(self.server.server_address[1])
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.port}"

    def close(self) -> None:
        self.server.shutdown()


@pytest.fixture()
def upstream() -> Iterator[Upstream]:
    u = Upstream()
    yield u
    u.close()


def make_client(tmp: Path, name: str) -> Iterator[TestClient]:
    ctx = build_context(Settings(data_dir=tmp / name, token=TOKEN))
    with TestClient(create_app(ctx=ctx), headers={"Authorization": f"Bearer {TOKEN}"}) as c:
        c.ctx, c.tmp = ctx, tmp  # type: ignore[attr-defined]
        yield c


@pytest.fixture()
def host(tmp_path: Path, upstream: Upstream) -> Iterator[TestClient]:
    for c in make_client(tmp_path, "host"):
        c.ctx.services["llm"].set(LLMClient(upstream.url), "teacher-model")  # type: ignore[attr-defined]
        c.ctx.services["llm"].default_opts = {"chat_template_kwargs": {"enable_thinking": False}}  # type: ignore[attr-defined]
        yield c
        c.post(f"{A}/classroom/host/stop")


@pytest.fixture()
def alice(tmp_path: Path) -> Iterator[TestClient]:
    yield from make_client(tmp_path, "alice")


@pytest.fixture()
def bob(tmp_path: Path) -> Iterator[TestClient]:
    yield from make_client(tmp_path, "bob")


def idle_status(host: TestClient, served: int | None = None) -> dict[str, Any]:
    """The host's status once the proxy has finished bookkeeping (it releases a request just after the reply)."""
    end = time.monotonic() + 3
    while True:
        s: dict[str, Any] = host.get(f"{A}/classroom/status").json()["host"]
        if (
            s["active"] == 0 and s["waiting"] == 0 and (served is None or s["served"] >= served)
        ) or time.monotonic() > end:
            return s
        time.sleep(0.05)


def start(host: TestClient, **body: Any) -> dict[str, Any]:
    r = host.post(f"{A}/classroom/host/start", json={"port": 0, **body})
    assert r.status_code == 200, r.text
    return dict(r.json())


def join(student: TestClient, port: int, code: str, name: str = "Student") -> Any:
    return student.post(
        f"{A}/classroom/join", json={"host": "127.0.0.1", "port": port, "code": code, "name": name}
    )


def say(student: TestClient, text: str) -> str:
    return str(student.ctx.services["llm"].chat([{"role": "user", "content": text}]))  # type: ignore[attr-defined]


# -- hosting ---------------------------------------------------------------------------------------------------------------
def test_hosting_needs_a_model_and_gives_a_readable_join_code(
    host: TestClient, tmp_path: Path
) -> None:
    empty = next(make_client(tmp_path, "nomodel"))
    r = empty.post(f"{A}/classroom/host/start", json={"port": 0})
    assert r.status_code == 409 and "Choose a model first" in r.json()["detail"]
    st = start(host, name="Room 12")
    assert (
        st["running"]
        and st["name"] == "Room 12"
        and st["port"] > 0
        and st["model"] == "teacher-model"
    )
    assert (
        len(st["code"]) == CODE_LENGTH
        and set(st["code"]) <= set(CODE_ALPHABET)
        and st["students"] == []
    )
    assert (
        host.post(f"{A}/classroom/host/start", json={"port": 0}).status_code == 409
    )  # already hosting
    host.post(f"{A}/classroom/host/stop")
    assert host.get(f"{A}/classroom/status").json()["host"]["running"] is False
    assert host.get(f"{A}/classroom/status").json()["host"]["code"] == ""


def test_a_computer_using_someone_elses_model_cannot_host(
    host: TestClient, alice: TestClient, upstream: Upstream
) -> None:
    st = start(host)
    assert join(alice, st["port"], st["code"]).status_code == 200
    r = alice.post(f"{A}/classroom/host/start", json={"port": 0})
    assert r.status_code == 409 and "Leave the class" in r.json()["detail"]


# -- joining -----------------------------------------------------------------------------------------------------------------
def test_two_students_chat_through_one_host_and_the_host_sees_who_is_connected(
    host: TestClient,
    alice: TestClient,
    bob: TestClient,
    upstream: Upstream,
    no_outbound_network: list[str],
) -> None:
    st = start(host)
    a = join(alice, st["port"], st["code"].lower(), "Alice")  # codes are not case sensitive
    b = join(bob, st["port"], st["code"], "Bob")
    assert a.status_code == 200 and b.status_code == 200
    assert (
        a.json()["client"]["connected"] is True
        and a.json()["client"]["hostName"] == st["name"]
        and "token" not in a.json()["client"]
    )
    assert say(alice, "Hello from Alice") == "Echo: Hello from Alice "
    assert say(bob, "Hello from Bob") == "Echo: Hello from Bob "
    s = idle_status(host, 2)
    assert (
        {x["name"]: x["requests"] for x in s["students"]} == {"Alice": 1, "Bob": 1}
        and s["served"] == 2
        and s["waiting"] == 0
        and s["active"] == 0
    )
    assert (
        no_outbound_network == []
    )  # a classroom needs no internet: nothing but loopback/LAN sockets were used
    # structured output (the app's document generation) works through the host as well
    assert alice.ctx.services["llm"].count_tokens("one two three") == 3  # type: ignore[attr-defined]


def test_wrong_codes_are_refused_and_guessing_is_rate_limited(
    host: TestClient, alice: TestClient
) -> None:
    st = start(host)
    for _ in range(5):
        r = join(alice, st["port"], "WRONG1")
        assert r.status_code == 409 and "not right" in r.json()["detail"]
    r = join(
        alice, st["port"], st["code"]
    )  # even the right code is refused for a while after 5 misses
    assert r.status_code == 409 and "Too many wrong codes" in r.json()["detail"]
    assert alice.get(f"{A}/classroom/status").json()["client"]["connected"] is False


def test_the_students_own_model_use_is_replaced_by_the_host_and_leaving_restores_it(
    host: TestClient, alice: TestClient
) -> None:
    st = start(host)
    join(alice, st["port"], st["code"], "Alice")
    assert (
        alice.ctx.settings.data_dir / "classroom.json"
    ).stat().st_mode & 0o077 == 0  # the token file is private
    left = alice.post(f"{A}/classroom/leave").json()["client"]
    assert (
        left["connected"] is False
        and left["saved"] is False
        and not alice.ctx.services["llm"].ready
    )  # type: ignore[attr-defined]


def test_a_public_address_is_refused_and_nothing_is_sent(
    alice: TestClient, no_outbound_network: list[str]
) -> None:
    r = alice.post(
        f"{A}/classroom/join", json={"host": "8.8.8.8", "port": 8766, "code": "ABC234", "name": "x"}
    )
    assert r.status_code == 409 and "own network" in r.json()["detail"]
    r = alice.post(
        f"{A}/classroom/join",
        json={"host": "example.com", "port": 8766, "code": "ABC234", "name": "x"},
    )
    assert r.status_code == 409 and no_outbound_network == []


def test_private_address_rules_and_the_gate_purpose() -> None:
    for ok in (
        "127.0.0.1",
        "localhost",
        "192.168.1.20",
        "10.0.0.5",
        "172.16.4.4",
        "teacher-pc.local",
        "169.254.1.1",
        "::1",
    ):
        assert is_private_host(ok), ok
    for bad in ("8.8.8.8", "example.com", "172.32.0.1", "1.1.1.1", ""):
        assert not is_private_host(bad), bad
    gate = OnlineGate(lambda: True)
    with pytest.raises(OnlineDisabled):
        gate.client("lan")  # only on an explicit user action
    c = gate.client(
        "lan", user_initiated=True, transport=httpx.MockTransport(lambda r: httpx.Response(200))
    )
    assert c.get("http://192.168.1.5/x").status_code == 200
    with pytest.raises(OnlineDisabled):
        c.get("http://93.184.216.34/x")  # a public address never goes through
    off = OnlineGate(
        lambda: False
    )  # classroom works with the online switch off: no internet involved
    assert off.client("lan", user_initiated=True) is not None


# -- documents stay on the student's device -----------------------------------------------------------------------------------
def test_documents_never_leave_the_students_device(
    host: TestClient, alice: TestClient, upstream: Upstream, tmp_path: Path
) -> None:
    from .test_study_pal import wait

    st = start(host)
    join(alice, st["port"], st["code"], "Alice")
    pdf = tmp_path / "secret.pdf"
    d = pymupdf.open()
    d.new_page().insert_textbox(
        pymupdf.Rect(72, 72, 520, 700),
        "Photosynthesis uses chlorophyll to absorb light energy in plants.",
        fontsize=11,
    )
    topics = [
        "basalt",
        "granite",
        "marble",
        "quartz",
        "feldspar",
        "limestone",
        "sandstone",
        "obsidian",
        "gneiss",
        "slate",
    ] * 3
    for k, word in enumerate(
        topics
    ):  # a long document: only a few passages are ever relevant to a question
        d.new_page().insert_textbox(
            pymupdf.Rect(72, 72, 520, 700),
            f"Chapter {k}. The mineral {word} number {k} forms under pressure and heat in the crust.",
            fontsize=11,
        )
    d.new_page().insert_textbox(
        pymupdf.Rect(72, 72, 520, 700),
        "CANARY-9f3b unpublished thesis result about volcano seismology and magma chambers.",
        fontsize=11,
    )
    d.save(str(pdf))
    with pdf.open("rb") as f:
        up = alice.post(f"{A}/library/upload", files={"file": ("secret.pdf", f)}).json()
    assert wait(alice, up["jobId"])["status"] == "done"
    chat = alice.post(f"{A}/chats", json={"mode": "qa", "scope": {"doc_id": up["docId"]}}).json()[
        "id"
    ]
    j = wait(
        alice,
        alice.post(
            f"{A}/chats/{chat}/messages",
            json={"text": "How do plants absorb light with chlorophyll?"},
        ).json()["jobId"],
    )
    assert j["status"] == "done" and j["result"]["content"].startswith("Echo:")
    sent = json.dumps(upstream.bodies)
    assert (
        "chlorophyll" in sent
    )  # the question and the passages it is answered from do go to the host...
    assert (
        sent.count("Chapter") <= 6 and "Chapter 29" not in sent
    )  # ...but only a handful of passages, never the whole document
    assert "%PDF" not in sent  # and never the file itself
    assert alice.ctx.db.one("SELECT COUNT(*) AS n FROM library_docs")["n"] == 1  # type: ignore[attr-defined]
    assert host.ctx.db.one("SELECT COUNT(*) AS n FROM library_docs")["n"] == 0  # type: ignore[attr-defined]


def test_the_host_exposes_nothing_but_chat(host: TestClient, alice: TestClient) -> None:
    st = start(host)
    base = f"http://127.0.0.1:{st['port']}"
    token = join(alice, st["port"], st["code"]).json() and alice.ctx.services["models"]  # noqa: F841
    with httpx.Client(base_url=base) as h:
        for path in (
            "/api/v1/library",
            "/api/v1/settings",
            "/api/v1/documents",
            "/docs",
            "/openapi.json",
            "/files/originals",
            "/api/v1/classroom/status",
        ):
            assert h.get(path).status_code == 404, path
        assert h.get("/health").json() == {"status": "ok"}
        assert h.post("/v1/chat/completions", json={"messages": []}).status_code == 401  # no token
        assert (
            h.post(
                "/v1/chat/completions",
                json={"messages": []},
                headers={"Authorization": "Bearer nope"},
            ).status_code
            == 401
        )
        assert h.get("/v1/models").status_code == 401


# -- host controls --------------------------------------------------------------------------------------------------------------
def test_the_host_applies_its_own_limits_and_model_settings(
    host: TestClient, alice: TestClient, upstream: Upstream
) -> None:
    st = start(host)
    join(alice, st["port"], st["code"])
    alice.ctx.services["llm"].chat(
        [{"role": "user", "content": "hi"}], max_tokens=999_999, model="gpt-whatever"
    )  # type: ignore[attr-defined]
    body = upstream.bodies[-1]
    assert (
        body["max_tokens"] == 4096 and "model" not in body
    )  # the host's cap wins; the student cannot pick another model
    assert body["chat_template_kwargs"] == {
        "enable_thinking": False
    }  # the teacher's model settings apply to students too


def test_rotating_the_code_stops_new_joins_but_keeps_current_students(
    host: TestClient, alice: TestClient, bob: TestClient
) -> None:
    st = start(host)
    join(alice, st["port"], st["code"], "Alice")
    new = host.post(f"{A}/classroom/host/rotate-code").json()["code"]
    assert new != st["code"]
    assert join(bob, st["port"], st["code"]).status_code == 409  # the old code is dead
    assert say(alice, "still here") == "Echo: still here "  # Alice keeps working
    assert join(bob, st["port"], new, "Bob").status_code == 200


def test_the_teacher_can_remove_a_student(
    host: TestClient, alice: TestClient, bob: TestClient
) -> None:
    st = start(host)
    join(alice, st["port"], st["code"], "Alice")
    join(bob, st["port"], st["code"], "Bob")
    students = host.get(f"{A}/classroom/status").json()["host"]["students"]
    alice_id = next(s["id"] for s in students if s["name"] == "Alice")
    after = host.delete(f"{A}/classroom/host/students/{alice_id}").json()
    assert [s["name"] for s in after["students"]] == ["Bob"]
    from scholardesk.llm.client import LLMError

    with pytest.raises(LLMError, match="401"):
        say(alice, "am I still in?")
    assert say(bob, "yes") == "Echo: yes "


def test_stopping_the_class_closes_the_port(host: TestClient, alice: TestClient) -> None:
    st = start(host)
    join(alice, st["port"], st["code"])
    host.post(f"{A}/classroom/host/stop")
    with (
        pytest.raises((httpx.ConnectError, OSError)),
        socket.create_connection(("127.0.0.1", st["port"]), timeout=1),
    ):
        pass
    from scholardesk.llm.client import LLMError

    with pytest.raises(LLMError, match="could not reach"):
        say(alice, "anyone?")


def test_the_port_falls_forward_when_busy(host: TestClient) -> None:
    blocker = socket.socket()
    blocker.bind(("0.0.0.0", 0))  # noqa: S104
    blocker.listen()
    busy = blocker.getsockname()[1]
    try:
        st = host.post(f"{A}/classroom/host/start", json={"port": busy}).json()
        assert st["running"] and busy < st["port"] <= busy + 20
    finally:
        blocker.close()


# -- the queue -----------------------------------------------------------------------------------------------------------------------
def stream_lines(base: str, token: str, text: str, out: list[str], done: list[float]) -> None:
    with (
        httpx.Client(base_url=base, timeout=30) as h,
        h.stream(
            "POST",
            "/v1/chat/completions",
            json={"messages": [{"role": "user", "content": text}], "stream": True},
            headers={"Authorization": f"Bearer {token}"},
        ) as r,
    ):
        out.append(str(r.status_code))
        for line in r.iter_lines():
            if line.startswith(": queued"):
                out.append(line)
        done.append(time.monotonic())


def tokens_of(host: TestClient, n: int, port: int, code: str) -> list[str]:
    toks = []
    for i in range(n):
        r = httpx.post(
            f"http://127.0.0.1:{port}/classroom/join", json={"code": code, "name": f"S{i}"}
        )
        toks.append(r.json()["token"])
    return toks


def test_requests_wait_in_a_fair_queue_and_the_host_runs_only_as_many_as_it_can(
    host: TestClient, upstream: Upstream
) -> None:
    upstream.delay = 0.35
    st = start(host, concurrency=1)
    toks = tokens_of(host, 3, st["port"], st["code"])
    base = f"http://127.0.0.1:{st['port']}"
    outs: list[list[str]] = [[], [], []]
    done: list[list[float]] = [[], [], []]
    threads = []
    for i, tk in enumerate(toks):
        t = threading.Thread(
            target=stream_lines, args=(base, tk, f"question {i}", outs[i], done[i])
        )
        t.start()
        threads.append(t)
        time.sleep(0.1)  # arrive in order
    time.sleep(0.2)
    mid = host.get(f"{A}/classroom/status").json()["host"]
    assert mid["active"] == 1 and mid["waiting"] == 2  # one is running, two are waiting their turn
    for t in threads:
        t.join(30)
    assert upstream.peak == 1  # the model server never saw more than one at a time
    assert [o[0] for o in outs] == ["200", "200", "200"]
    assert (
        outs[0][1:] == [] and outs[1][1:] and outs[2][1:]
    )  # later arrivals were told they are queued
    assert done[0][0] < done[1][0] < done[2][0]  # first come, first served
    end = idle_status(host, 3)
    assert end["served"] == 3 and end["active"] == 0 and end["waiting"] == 0


def test_one_student_cannot_hog_the_host(host: TestClient, upstream: Upstream) -> None:
    upstream.delay = 0.15
    st = start(host, concurrency=1)
    [tk] = tokens_of(host, 1, st["port"], st["code"])
    base = f"http://127.0.0.1:{st['port']}"
    results: list[list[str]] = [[], []]
    ts = [
        threading.Thread(target=stream_lines, args=(base, tk, f"q{i}", results[i], []))
        for i in range(2)
    ]
    for t in ts:
        t.start()
        time.sleep(0.1)
    third = httpx.post(
        f"{base}/v1/chat/completions",
        json={"messages": [{"role": "user", "content": "q3"}]},
        headers={"Authorization": f"Bearer {tk}"},
        timeout=10,
    )
    assert third.status_code == 429 and "already have requests waiting" in third.json()["detail"]
    for t in ts:
        t.join(30)
    assert [r[0] for r in results] == ["200", "200"]


def test_a_student_who_disconnects_while_waiting_frees_the_queue(
    host: TestClient, upstream: Upstream
) -> None:
    upstream.delay = 0.1
    st = start(host, concurrency=1)
    t1, t2 = tokens_of(host, 2, st["port"], st["code"])
    base = f"http://127.0.0.1:{st['port']}"
    first = threading.Thread(target=stream_lines, args=(base, t1, "long one", [], []))
    first.start()
    time.sleep(0.15)
    h = httpx.Client(base_url=base, timeout=30)
    r = h.stream(
        "POST",
        "/v1/chat/completions",
        json={"messages": [{"role": "user", "content": "impatient"}], "stream": True},
        headers={"Authorization": f"Bearer {t2}"},
    )
    r.__enter__()
    time.sleep(0.3)
    r.__exit__(None, None, None)  # the second student closes the app while waiting
    h.close()
    first.join(30)
    s = idle_status(host)
    assert s["waiting"] == 0 and s["active"] == 0


def test_non_streaming_requests_are_queued_too(host: TestClient, upstream: Upstream) -> None:
    st = start(host, concurrency=1)
    [tk] = tokens_of(host, 1, st["port"], st["code"])
    r = httpx.post(
        f"http://127.0.0.1:{st['port']}/v1/chat/completions",
        json={"messages": [{"role": "user", "content": "json please"}]},
        headers={"Authorization": f"Bearer {tk}"},
        timeout=10,
    )
    assert r.status_code == 200 and r.json()["choices"][0]["message"]["content"].startswith(
        "Echo: json please"
    )
    assert (
        httpx.post(
            f"http://127.0.0.1:{st['port']}/v1/chat/completions",
            content=b"not json",
            headers={"Authorization": f"Bearer {tk}"},
        ).status_code
        == 400
    )
    assert (
        httpx.post(
            f"http://127.0.0.1:{st['port']}/v1/chat/completions",
            json={"nope": 1},
            headers={"Authorization": f"Bearer {tk}"},
        ).status_code
        == 400
    )
    big = {"messages": [{"role": "user", "content": "x" * 600_000}]}
    assert (
        httpx.post(
            f"http://127.0.0.1:{st['port']}/v1/chat/completions",
            json=big,
            headers={"Authorization": f"Bearer {tk}"},
            timeout=10,
        ).status_code
        == 413
    )


# -- reconnecting, discovery -----------------------------------------------------------------------------------------------------------
def test_a_saved_class_can_be_reconnected_and_a_forgetful_host_means_joining_again(
    host: TestClient, alice: TestClient, tmp_path: Path
) -> None:
    st = start(host)
    join(alice, st["port"], st["code"], "Alice")
    alice.ctx.services["models"].deactivate()  # type: ignore[attr-defined]  # the app was restarted
    assert alice.get(f"{A}/classroom/status").json()["client"] == {
        **alice.get(f"{A}/classroom/status").json()["client"],
        "saved": True,
        "connected": False,
    }
    assert (
        alice.post(f"{A}/classroom/reconnect").json()["client"]["connected"] is True
        and say(alice, "back") == "Echo: back "
    )
    host.post(f"{A}/classroom/host/stop")
    start(host, port=st["port"])  # restarted on the same port: the old token is unknown
    alice.ctx.services["models"].deactivate()  # type: ignore[attr-defined]
    r = alice.post(f"{A}/classroom/reconnect")
    assert r.status_code == 409 and "Join again with the code" in r.json()["detail"]
    assert (
        alice.get(f"{A}/classroom/status").json()["client"]["saved"] is False
    )  # the stale token was forgotten
    assert alice.post(f"{A}/classroom/reconnect").status_code == 409


def test_discovery_is_a_registry_and_one_broken_method_never_hides_the_others(
    alice: TestClient,
) -> None:
    class Good:
        def discover(self, timeout: float) -> list[dict[str, Any]]:
            return [
                {
                    "name": "Room 12",
                    "host": "192.168.1.5",
                    "port": 8766,
                    "model": "qwen",
                    "source": "x",
                },
                {"name": "dup", "host": "192.168.1.5", "port": 8766, "model": "", "source": "x"},
            ]

    class Broken:
        def discover(self, timeout: float) -> list[dict[str, Any]]:
            raise RuntimeError("no multicast here")

    with DISCOVERERS.temporary():
        DISCOVERERS.register("good", Good, priority=50)
        DISCOVERERS.register("broken", Broken, priority=99)
        found = discover_all(0.01)
        assert [h["name"] for h in found] == ["Room 12"]  # the same host found twice is listed once
        j = alice.post(f"{A}/classroom/discover").json()["jobId"]
        deadline = time.monotonic() + 10
        while (res := alice.get(f"{A}/jobs/{j}").json())["status"] not in (
            "done",
            "error",
        ) and time.monotonic() < deadline:
            time.sleep(0.05)
        assert res["status"] == "done" and res["result"]["hosts"][0]["host"] == "192.168.1.5"


def test_starting_a_class_advertises_it_with_the_model_name(
    host: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    seen: list[tuple[str, int, list[str], dict[str, str]]] = []

    class Spy:
        def advertise(
            self, name: str, port: int, addresses: list[str], props: dict[str, str]
        ) -> Any:
            seen.append((name, port, addresses, props))

            class H:
                closed = False

                def close(self) -> None:
                    H.closed = True

            return H()

    import scholardesk.classroom.host as hostmod

    monkeypatch.setattr(hostmod, "lan_addresses", lambda: ["192.168.1.10"])
    with ADVERTISERS.temporary():
        ADVERTISERS.register("spy", Spy, priority=100)
        st = start(host, name="Room 12")
    assert (
        seen
        and seen[0][0] == "Room 12"
        and seen[0][1] == st["port"]
        and seen[0][2] == ["192.168.1.10"]
        and seen[0][3]["model"] == "teacher-model"
    )
    assert st["addresses"] == [
        f"192.168.1.10:{st['port']}"
    ]  # what students can type if discovery does not work


def test_mdns_round_trip_on_this_machine_if_multicast_is_available(host: TestClient) -> None:
    st = start(host, name="Mdns test class")
    try:
        found = discover_all(2.0)
    except Exception:  # noqa: BLE001
        pytest.skip("no multicast in this environment")
    mine = [h for h in found if h["port"] == st["port"]]
    if not mine:
        pytest.skip("mDNS is not available here (sandbox or firewall)")
    assert mine[0]["name"] == "Mdns test class" and mine[0]["model"] == "teacher-model"


def test_the_fake_llama_server_works_as_a_real_upstream(tmp_path: Path) -> None:
    """The host proxy also fronts the project's llama-server stand-in (same protocol as the real one)."""
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    proc = subprocess.Popen(
        [sys.executable, str(FAKE_LLAMA), "--port", str(port)], env={**os.environ}
    )
    try:
        for _ in range(50):
            try:
                if httpx.get(f"http://127.0.0.1:{port}/health").status_code == 200:
                    break
            except httpx.HTTPError:
                time.sleep(0.1)
        host_c = next(make_client(tmp_path, "h2"))
        host_c.ctx.services["llm"].set(LLMClient(f"http://127.0.0.1:{port}"), "fake")  # type: ignore[attr-defined]
        st = start(host_c)
        stud = next(make_client(tmp_path, "s2"))
        assert join(stud, st["port"], st["code"]).status_code == 200
        out = stud.ctx.services["llm"].json(
            [{"role": "user", "content": "x"}],
            {"type": "object", "properties": {"a": {"type": "integer"}}, "required": ["a"]},
        )  # type: ignore[attr-defined]
        assert out == {
            "a": 0
        }  # schema-constrained output (document generation) passes through the host
        host_c.post(f"{A}/classroom/host/stop")
    finally:
        proc.terminate()
