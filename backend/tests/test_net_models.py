from __future__ import annotations

import json
from pathlib import Path

import httpx
import pytest

from scholardesk.config import Settings
from scholardesk.jobs.manager import JobManager
from scholardesk.llm.handle import LLMHandle
from scholardesk.models.download import ChecksumMismatch, DownloadError, download_file
from scholardesk.models.manager import ModelError, ModelManager
from scholardesk.net import OnlineDisabled, OnlineGate

from .helpers import gguf_bytes, hardware, serve_bytes, sha


# -- OnlineGate ----------------------------------------------------------------------------------
def test_gate_blocks_research_when_offline_and_allows_when_on() -> None:
    on = {"v": False}
    gate = OnlineGate(lambda: on["v"])
    with pytest.raises(OnlineDisabled):
        gate.client("research")
    on["v"] = True
    gate.client("research").close()


def test_gate_downloads_need_explicit_user_action() -> None:
    gate = OnlineGate(lambda: True)
    with pytest.raises(OnlineDisabled, match="when you ask"):
        gate.client("download")
    gate.client("download", user_initiated=True).close()


def test_gate_rechecks_every_request_and_logs() -> None:
    on = {"v": True}
    gate = OnlineGate(lambda: on["v"])
    transport = httpx.MockTransport(lambda r: httpx.Response(200, text="ok"))
    c = gate.client("research", transport=transport)
    assert c.get("https://api.openalex.org/works").text == "ok"
    assert gate.log == [("research", "api.openalex.org")]
    on["v"] = False  # user flips the switch while the client is alive
    with pytest.raises(OnlineDisabled):
        c.get("https://api.openalex.org/works")


# -- downloads -----------------------------------------------------------------------------------
def test_download_verifies_checksum(tmp_path: Path) -> None:
    data = gguf_bytes(50_000)
    with serve_bytes(data) as url, httpx.Client() as c:
        out = download_file(c, url, tmp_path / "m.gguf", expected_sha256=sha(data))
    assert out.read_bytes() == data and not (tmp_path / "m.gguf.part").exists()


def test_download_resumes_after_dropped_connection(tmp_path: Path) -> None:
    data = gguf_bytes(200_000, seed=1)
    seen: list[int] = []
    with serve_bytes(data, drop_after=70_000) as url, httpx.Client() as c:
        download_file(
            c,
            url,
            tmp_path / "m.gguf",
            expected_sha256=sha(data),
            on_progress=lambda d, t: seen.append(d),
        )
    assert (tmp_path / "m.gguf").read_bytes() == data
    assert seen[-1] == len(data)


def test_download_resumes_from_existing_part_file(tmp_path: Path) -> None:
    data = gguf_bytes(100_000, seed=2)
    (tmp_path / "m.gguf.part").write_bytes(data[:30_000])  # an earlier, interrupted attempt
    with serve_bytes(data) as url, httpx.Client() as c:
        download_file(c, url, tmp_path / "m.gguf", expected_sha256=sha(data))
    assert (tmp_path / "m.gguf").read_bytes() == data


def test_download_restarts_when_server_ignores_range(tmp_path: Path) -> None:
    data = gguf_bytes(60_000, seed=3)
    (tmp_path / "m.gguf.part").write_bytes(b"garbage" * 100)
    with serve_bytes(data, ignore_range=True) as url, httpx.Client() as c:
        download_file(c, url, tmp_path / "m.gguf", expected_sha256=sha(data))
    assert (tmp_path / "m.gguf").read_bytes() == data


def test_download_rejects_corrupt_file_and_cleans_up(tmp_path: Path) -> None:
    data = gguf_bytes(20_000)
    with serve_bytes(data) as url, httpx.Client() as c, pytest.raises(ChecksumMismatch):
        download_file(c, url, tmp_path / "m.gguf", expected_sha256="0" * 64)
    assert not (tmp_path / "m.gguf").exists() and not (tmp_path / "m.gguf.part").exists()


def test_download_cancel_and_http_errors(tmp_path: Path) -> None:
    with (
        serve_bytes(gguf_bytes(500_000)) as url,
        httpx.Client() as c,
        pytest.raises(DownloadError, match="cancelled"),
    ):
        download_file(c, url, tmp_path / "a.gguf", should_cancel=lambda: True)
    bad = httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(404)))
    with pytest.raises(DownloadError, match="HTTP 404"):
        download_file(bad, "http://x/f", tmp_path / "b.gguf")


# -- ModelManager --------------------------------------------------------------------------------
def make_manager(
    tmp_path: Path, *, entries: list[dict] | None = None, free: float = 6.0, tier: str = "lite"
):  # type: ignore[no-untyped-def]
    s = Settings(data_dir=tmp_path, token="t")
    s.ensure_dirs()
    if entries is not None:
        (tmp_path / "catalog").mkdir()
        (tmp_path / "catalog" / "models.json").write_text(
            json.dumps({"version": 1, "models": entries})
        )
    gate = OnlineGate(lambda: False)
    llm = LLMHandle()
    mm = ModelManager(s, gate, llm, hardware=lambda: hardware(tier, free=free))
    return mm, JobManager()


def entry(mid: str, data: bytes, url: str = "http://x/f", **kw: object) -> dict:
    return {
        "id": mid,
        "kind": "chat",
        "name": mid,
        "file_url": url,
        "filename": f"{mid}.gguf",
        "sha256": sha(data),
        "size_bytes": len(data),
        "tier": "lite",
        "min_ram_gb": 1,
        **kw,
    }


def run(jm: JobManager, fn):  # type: ignore[no-untyped-def]
    job = jm.wait(jm.submit("t", fn).id, timeout=30)
    return job


def test_manager_download_job_registers_model(tmp_path: Path) -> None:
    data = gguf_bytes(30_000, seed=5)
    with serve_bytes(data) as url:
        mm, jm = make_manager(tmp_path, entries=[entry("tiny", data, url)])
        # downloads run through the gate with user_initiated=True, even though online research is off
        job = run(jm, lambda jc: mm.download("tiny", jc))
    assert job.status == "done", job.error
    assert [m.id for m in mm.installed()] == ["tiny"]
    view = next(v for v in mm.catalog() if v.id == "tiny")
    assert view.installed and view.fits


def test_manager_download_checksum_failure_is_a_clear_error(tmp_path: Path) -> None:
    data = gguf_bytes(30_000, seed=6)
    with serve_bytes(gguf_bytes(30_000, seed=7)) as url:  # server sends different bytes
        mm, jm = make_manager(tmp_path, entries=[entry("tiny", data, url)])
        job = run(jm, lambda jc: mm.download("tiny", jc))
    assert job.status == "error" and "checksum mismatch" in (job.error or "")
    assert mm.installed() == []


def test_import_matches_catalog_by_checksum_and_rejects_non_gguf(tmp_path: Path) -> None:
    data = gguf_bytes(30_000, seed=8)
    mm, jm = make_manager(tmp_path, entries=[entry("known", data, context=8192)])
    usb = tmp_path / "usb"
    usb.mkdir()
    (usb / "whatever-name.gguf").write_bytes(data)
    job = run(jm, lambda jc: mm.import_file(usb / "whatever-name.gguf", jc))
    assert job.status == "done" and job.result["modelId"] == "known"
    assert mm.installed()[0].context == 8192  # catalog settings applied
    (usb / "notes.gguf").write_bytes(b"not a model")
    assert (
        run(jm, lambda jc: mm.import_file(usb / "notes.gguf", jc)).error
        == "This is not a GGUF model file."
    )
    (usb / "custom.gguf").write_bytes(gguf_bytes(9000, seed=9))
    custom = run(jm, lambda jc: mm.import_file(usb / "custom.gguf", jc, "My model"))
    assert custom.result["modelId"] == "local-my-model"


def test_recommendation_follows_tier_and_free_ram(tmp_path: Path) -> None:
    small, big = gguf_bytes(1_000_000, 1), gguf_bytes(2_000_000, 2)
    entries = [
        entry("tiny", small, size_bytes=1_107_409_472),
        entry("small", big, size_bytes=2_497_281_312, default_for_tier=True),
        entry("std", big, size_bytes=5_027_784_512, tier="standard", default_for_tier=True),
    ]
    mm, _ = make_manager(tmp_path, entries=entries, free=6.0, tier="lite")
    assert mm.recommended_id() == "small"  # 8 GB laptop -> the 2.5 GB model
    mm2, _ = make_manager(tmp_path / "b", entries=entries, free=2.5, tier="lite")
    assert mm2.recommended_id() == "tiny"  # not enough free RAM for the default
    mm3, _ = make_manager(tmp_path / "c", entries=entries, free=14, tier="standard")
    assert mm3.recommended_id() == "std"


def test_activate_refuses_when_free_memory_is_too_low(tmp_path: Path) -> None:
    data = gguf_bytes(8000, seed=10)
    mm, jm = make_manager(tmp_path, entries=[entry("big", data, size_bytes=1)], free=0.2)
    (mm.settings.models_dir / "big.gguf").write_bytes(data)
    mm._register(
        "big",
        name="big",
        filename="big.gguf",
        size_bytes=6 * 1024**3,
        sha256="x",
        context=4096,
        chat_template_kwargs={},
    )
    with pytest.raises(ModelError, match="Not enough free memory"):
        mm.activate("big")


def test_delete_unknown_or_missing_file(tmp_path: Path) -> None:
    mm, _ = make_manager(tmp_path, entries=[])
    with pytest.raises(ModelError, match="not installed"):
        mm.delete("nope")


# -- search (embedding) model component ----------------------------------------------------------------
def test_embedding_download_verifies_and_rejects_a_corrupt_model(tmp_path: Path) -> None:
    from fastapi.testclient import TestClient

    from scholardesk.api.app import build_context, create_app

    from .conftest import TOKEN

    model, tok = b"not really onnx " * 100, b'{"fake": "tokenizer"}'
    with serve_bytes(model) as murl, serve_bytes(tok) as turl:
        entry_ = {
            "id": "emb",
            "kind": "embedding",
            "name": "emb",
            "file_url": murl,
            "filename": "model.onnx",
            "sha256": sha(model),
            "size_bytes": len(model),
            "tier": "lite",
            "min_ram_gb": 1,
            "extra_files": [
                {
                    "url": turl,
                    "filename": "tokenizer.json",
                    "sha256": sha(tok),
                    "size_bytes": len(tok),
                }
            ],
        }
        (tmp_path / "catalog").mkdir()
        (tmp_path / "catalog" / "models.json").write_text(
            json.dumps({"version": 1, "models": [entry_]})
        )
        ctx = build_context(Settings(data_dir=tmp_path, token=TOKEN))
        with TestClient(create_app(ctx=ctx), headers={"Authorization": f"Bearer {TOKEN}"}) as c:
            st = c.get("/api/v1/models/embedding").json()
            assert (
                st["installed"] is False
                and st["active_model"] == "hashing-v1"
                and st["download_id"] == "emb"
            )
            ref = c.post("/api/v1/models/embedding/download").json()
            job = ctx.jobs.wait(ref["jobId"], timeout=30)
            # the files verify, but they are not a loadable model: it is removed and search keeps working
            assert job.status == "error" and "could not be loaded" in (job.error or "")
            assert c.get("/api/v1/models/embedding").json()["installed"] is False
            assert ctx.services["embedder"].model_id == "hashing-v1"
