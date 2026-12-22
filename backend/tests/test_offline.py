"""IMPLEMENTATION M7 acceptance: with online off, zero outbound network requests (network blocked in tests)."""

from __future__ import annotations

import re
import time
from collections.abc import Iterator, Sequence
from pathlib import Path
from typing import Any

import pytest
from evals.citations.build import build_pdf
from fastapi.testclient import TestClient

from scholardesk.api.app import build_context, create_app
from scholardesk.config import Settings
from scholardesk.llm.client import Message
from scholardesk.llm.testing import ScriptedLLM

from .conftest import TOKEN
from .packs_fixture import make_zim

A = "/api/v1"
ROOT = Path(__file__).resolve().parents[1] / "scholardesk"
# The only modules that may open a connection themselves: the gate, and the local/user-chosen LLM server clients.
ALLOWED_CLIENTS = {
    "net.py",
    "llm/runner.py",
    "llm/backends.py",
    "llm/client.py",
    "classroom/host.py",
}  # host.py: the Classroom proxy talks only to this computer's own model server


def test_only_the_gate_and_the_llm_clients_create_http_connections() -> None:
    offenders = []
    for f in ROOT.rglob("*.py"):
        rel = f.relative_to(ROOT).as_posix()
        text = f.read_text()
        if re.search(
            r"\bimport (requests|urllib\.request|aiohttp|http\.client)|from (requests|urllib\.request|aiohttp|http\.client) import",
            text,
        ):
            offenders.append(rel)
        if rel not in ALLOWED_CLIENTS and re.search(
            r"httpx\.(Client|AsyncClient|get|post|put|stream|request)\(", text
        ):
            offenders.append(rel)
    assert offenders == [], f"network access must go through OnlineGate: {offenders}"


def wait(c: TestClient, job_id: str) -> dict[str, Any]:
    end = time.monotonic() + 90
    while time.monotonic() < end:
        j: dict[str, Any] = c.get(f"{A}/jobs/{job_id}").json()
        if j["status"] in {"done", "error", "cancelled"}:
            return j
        time.sleep(0.03)
    raise TimeoutError


@pytest.fixture()
def api(tmp_path: Path) -> Iterator[TestClient]:
    ctx = build_context(Settings(data_dir=tmp_path / "d", token=TOKEN))
    with TestClient(create_app(ctx=ctx), headers={"Authorization": f"Bearer {TOKEN}"}) as c:
        c.ctx, c.tmp = ctx, tmp_path  # type: ignore[attr-defined]
        yield c


def test_a_whole_study_and_writing_session_works_offline_with_nothing_leaving_the_machine(
    api: TestClient, no_outbound_network: list[str]
) -> None:
    assert api.get(f"{A}/settings").json()["online_enabled"] is True  # online first (D-023)
    api.put(f"{A}/settings", json={"online_enabled": False}).raise_for_status()  # the user switches it off
    ctx = api.ctx  # type: ignore[attr-defined]

    def reply(ms: Sequence[Message]) -> Any:
        sys = ms[0]["content"]
        if "literature matrix" in sys:
            keys = [ln[2:].split(":")[0] for ln in sys.splitlines() if ln.startswith("- ")]
            return {k: {"text": "x", "source": 1} for k in keys}
        if "You edit one block" in sys:
            return {"blocks": [{"type": "paragraph", "text": "Plants make sugar from light."}]}
        return "C3 plants use RuBisCO [1]."

    ctx.services["llm"].set(ScriptedLLM().when("", reply))
    # library + grounded answer
    with build_pdf(api.tmp / "b.pdf").open("rb") as f:  # type: ignore[attr-defined]
        up = api.post(f"{A}/library/upload", files={"file": ("b.pdf", f)}).json()
    assert wait(api, up["jobId"])["status"] == "done"
    chat = api.post(f"{A}/chats", json={"mode": "qa", "scope": {"doc_id": up["docId"]}}).json()[
        "id"
    ]
    ans = wait(
        api,
        api.post(
            f"{A}/chats/{chat}/messages", json={"text": "Which enzyme do C3 plants use?"}
        ).json()["jobId"],
    )
    assert ans["status"] == "done" and ans["result"]["citations"]
    # authoring, refining, exporting
    doc = api.post(f"{A}/documents", json={"kind": "report", "title": "Offline"}).json()
    api.post(
        f"{A}/documents/{doc['id']}/ops",
        json={
            "ops": [
                {
                    "op": "insert_section",
                    "afterSectionId": None,
                    "section": {
                        "id": "s1",
                        "title": "Intro",
                        "level": 1,
                        "status": "done",
                        "blocks": [
                            {
                                "id": "p1",
                                "type": "paragraph",
                                "text": "Plants make food using light and water.",
                            }
                        ],
                    },
                }
            ]
        },
    ).raise_for_status()
    prop = wait(
        api,
        api.post(
            f"{A}/documents/{doc['id']}/refine",
            json={"selection": {"sectionId": "s1", "blockIds": ["p1"]}, "action": "shorten"},
        ).json()["jobId"],
    )
    assert prop["status"] == "done"
    for fmt in ("md", "pdf", "docx"):
        assert (
            wait(
                api,
                api.post(f"{A}/documents/{doc['id']}/export", json={"format": fmt}).json()["jobId"],
            )["status"]
            == "done"
        )
    # research tools on the user's own papers, knowledge packs, backups
    assert (
        wait(
            api, api.post(f"{A}/research/matrix", json={"doc_ids": [up["docId"]]}).json()["jobId"]
        )["status"]
        == "done"
    )
    make_zim(ctx.settings.packs_dir / "t.zim")
    assert (
        api.get(f"{A}/packs/installed").json()[0]["articles"] == 4
        and api.get(f"{A}/packs/catalog").status_code == 200
    )
    pid = api.post(f"{A}/projects", json={"name": "P"}).json()["id"]
    assert wait(api, api.post(f"{A}/projects/{pid}/backup").json()["jobId"])["status"] == "done"
    # everything above ran without a single outbound connection or DNS lookup, and online routes are closed
    assert api.post(f"{A}/online/search", json={"query": "malaria"}).status_code == 403
    assert no_outbound_network == [] and ctx.services["gate"].log == []
