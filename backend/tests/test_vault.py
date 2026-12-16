from __future__ import annotations

import io
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx
import pymupdf
import pytest
from fastapi.testclient import TestClient

from scholardesk.api.app import build_context, create_app
from scholardesk.config import Settings
from scholardesk.i18n_errors import translate
from scholardesk.vault import crypto

from .conftest import TOKEN

A = "/api/v1"
PASS = "correct horse battery"
CANARY = "CANARY-vault-7731"


def wait(c: TestClient, job_id: str) -> dict[str, Any]:
    end = time.monotonic() + 90
    while time.monotonic() < end:
        j: dict[str, Any] = c.get(f"{A}/jobs/{job_id}").json()
        if j["status"] in {"done", "error", "cancelled"}:
            return j
        time.sleep(0.03)
    raise TimeoutError


def boot(tmp: Path) -> tuple[TestClient, Any]:
    ctx = build_context(Settings(data_dir=tmp / "d", token=TOKEN))
    c = TestClient(create_app(ctx=ctx), headers={"Authorization": f"Bearer {TOKEN}"})
    c.__enter__()
    return c, ctx


@pytest.fixture()
def app(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setenv("SCHOLARDESK_VAULT_CHECKPOINT_S", "0")
    c, ctx = boot(tmp_path)
    c.ctx, c.tmp = ctx, tmp_path  # type: ignore[attr-defined]
    yield c
    c.__exit__(None, None, None)


def canary_pdf(path: Path) -> Path:
    d = pymupdf.open()
    d.new_page().insert_textbox(
        pymupdf.Rect(72, 72, 520, 700),
        f"{CANARY} secret thesis text about enzymes and plants.",
        fontsize=11,
    )
    d.save(str(path))
    return path


def leaks(root: Path) -> list[str]:
    return [str(f) for f in root.rglob("*") if f.is_file() and CANARY.encode() in f.read_bytes()]


# -- crypto ---------------------------------------------------------------------------------------------------------
def test_sealed_files_round_trip_and_detect_any_tampering(tmp_path: Path) -> None:
    key = crypto.os.urandom(32)
    src = tmp_path / "a.bin"
    src.write_bytes(b"x" * (crypto.CHUNK * 2 + 123))
    enc = tmp_path / "a.enc"
    crypto.seal_file(src, enc, key)
    assert enc.read_bytes()[:5] == b"LMRV1" and b"xxxx" not in enc.read_bytes()
    out = tmp_path / "b.bin"
    crypto.unseal_file(enc, out, key)
    assert out.read_bytes() == src.read_bytes()
    raw = enc.read_bytes()
    for bad in (
        raw[:-5],
        raw[: crypto.CHUNK],
        raw[:20] + bytes([raw[20] ^ 1]) + raw[21:],
    ):  # cut off, dropped chunks, flipped bit
        with pytest.raises(crypto.VaultCryptoError):
            crypto.unseal_stream(io.BytesIO(bad), io.BytesIO(), key)
    with pytest.raises(crypto.VaultCryptoError):
        crypto.unseal_stream(io.BytesIO(raw), io.BytesIO(), crypto.os.urandom(32))
    empty = tmp_path / "e"
    empty.write_bytes(b"")
    crypto.seal_file(empty, tmp_path / "e.enc", key)
    crypto.unseal_file(tmp_path / "e.enc", tmp_path / "e2", key)
    assert (tmp_path / "e2").read_bytes() == b""


def test_key_wrapping_needs_the_right_passphrase() -> None:
    salt, dek = crypto.os.urandom(16), crypto.os.urandom(32)
    kek = crypto.derive_key("pw-one-12345", salt, {"time": 1, "memory_kib": 1024, "lanes": 1})
    wrapped = crypto.wrap_key(kek, dek)
    assert crypto.unwrap_key(kek, wrapped) == dek
    with pytest.raises(crypto.VaultCryptoError):
        crypto.unwrap_key(
            crypto.derive_key("pw-two-12345", salt, {"time": 1, "memory_kib": 1024, "lanes": 1}),
            wrapped,
        )


# -- the vault end to end ---------------------------------------------------------------------------------------------
def add_doc(app: TestClient) -> str:
    p = canary_pdf(app.tmp / "s.pdf")  # type: ignore[attr-defined]
    with p.open("rb") as f:
        up = app.post(f"{A}/library/upload", files={"file": ("s.pdf", f)}).json()
    assert wait(app, up["jobId"])["status"] == "done"
    return str(up["docId"])


def test_nothing_readable_is_left_on_disk_while_locked_and_everything_returns_on_unlock(
    app: TestClient,
) -> None:
    doc = add_doc(app)
    root = app.ctx.settings.data_dir  # type: ignore[attr-defined]
    assert leaks(root)  # sanity: without a vault the canary is on disk
    j = wait(
        app,
        app.post(f"{A}/vault/enable", json={"passphrase": PASS, "idle_minutes": 5}).json()["jobId"],
    )
    assert j["status"] == "done", j
    assert app.get(f"{A}/vault/status").json() == {
        "enabled": True,
        "locked": False,
        "idleMinutes": 5,
        "minLength": 8,
        "recoveryPossible": False,
    }
    assert app.get(f"{A}/library/{doc}/file").status_code == 200  # reading works while unlocked
    app.post(f"{A}/vault/lock", json={})
    assert (
        leaks(root) == []
    )  # not in the database, the originals, the page cache or the working copy
    assert not any(root.rglob("runtime/**/*.db")) and (root / "vault.json").exists()
    assert (
        app.get(f"{A}/library").status_code == 423 and app.get(f"{A}/documents").status_code == 423
    )
    assert app.get(f"{A}/vault/status").json()["locked"] is True
    bad = app.post(f"{A}/vault/unlock", json={"passphrase": "wrong wrong wrong"})
    assert bad.status_code == 403 and app.get(f"{A}/library").status_code == 423
    assert app.post(f"{A}/vault/unlock", json={"passphrase": PASS}).json()["locked"] is False
    lib = app.get(f"{A}/library").json()
    assert [d["id"] for d in lib] == [doc] and lib[0]["status"] == "ready"
    assert app.get(f"{A}/library/{doc}/file").content.startswith(
        b"%PDF"
    )  # the original decrypts on demand
    hits = app.get(f"{A}/library/search", params={"q": "enzymes plants"}).json()["hits"]
    assert hits and CANARY in hits[0]["text"]  # the index and vectors came back


def test_new_uploads_while_the_vault_is_on_are_encrypted_at_once(app: TestClient) -> None:
    wait(app, app.post(f"{A}/vault/enable", json={"passphrase": PASS}).json()["jobId"])
    add_doc(app)
    root = app.ctx.settings.data_dir  # type: ignore[attr-defined]
    originals = app.ctx.settings.workspace_dir / "files" / "originals"  # type: ignore[attr-defined]
    assert [f.suffix for f in originals.iterdir()] == [".enc"]
    app.post(f"{A}/vault/lock", json={})
    assert leaks(root) == []


def test_restart_starts_locked_and_a_killed_app_loses_nothing(
    app: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    add_doc(app)
    wait(app, app.post(f"{A}/vault/enable", json={"passphrase": PASS}).json()["jobId"])
    app.post(f"{A}/library/upload", files={"file": ("notes.txt", b"second doc " * 50)})
    time.sleep(0.5)
    ctx = app.ctx  # type: ignore[attr-defined]
    ctx.services["vault"]._stop_timer()
    ctx.db.close()  # the app is killed while unlocked: the sealed copy is old, the runtime copy is newer
    c2, ctx2 = boot(app.tmp)  # type: ignore[attr-defined]
    try:
        assert (
            c2.get(f"{A}/vault/status").json()["locked"] is True
            and c2.get(f"{A}/library").status_code == 423
        )
        assert c2.post(f"{A}/vault/unlock", json={"passphrase": PASS}).status_code == 200
        assert len(c2.get(f"{A}/library").json()) == 2
    finally:
        c2.__exit__(None, None, None)


def test_passphrase_rules_changes_lockout_and_turning_it_off(app: TestClient) -> None:
    doc = add_doc(app)
    assert app.post(f"{A}/vault/enable", json={"passphrase": "short"}).status_code == 422
    wait(app, app.post(f"{A}/vault/enable", json={"passphrase": PASS}).json()["jobId"])
    assert app.post(f"{A}/vault/enable", json={"passphrase": PASS}).status_code == 409
    assert (
        app.post(
            f"{A}/vault/change-passphrase",
            json={"old": "nope nope nope", "new": "brand new phrase"},
        ).status_code
        == 403
    )
    assert (
        app.post(
            f"{A}/vault/change-passphrase", json={"old": PASS, "new": "brand new phrase"}
        ).status_code
        == 200
    )
    app.post(f"{A}/vault/lock", json={})
    assert (
        app.post(f"{A}/vault/unlock", json={"passphrase": PASS}).status_code == 403
    )  # the old one no longer works
    for _ in range(4):
        app.post(f"{A}/vault/unlock", json={"passphrase": "guess guess guess"})
    assert (
        app.post(f"{A}/vault/unlock", json={"passphrase": "brand new phrase"}).status_code == 429
    )  # locked out for a moment
    app.ctx.services["vault"]._fails.clear()  # type: ignore[attr-defined]
    assert app.post(f"{A}/vault/unlock", json={"passphrase": "brand new phrase"}).status_code == 200
    d = wait(
        app, app.post(f"{A}/vault/disable", json={"passphrase": "brand new phrase"}).json()["jobId"]
    )
    assert d["status"] == "done" and app.get(f"{A}/vault/status").json()["enabled"] is False
    root = app.ctx.settings.data_dir  # type: ignore[attr-defined]
    assert (
        not (root / "vault.json").exists()
        and leaks(root)
        and app.get(f"{A}/library/{doc}/file").status_code == 200
    )


def test_locking_waits_for_running_tasks_unless_forced(app: TestClient) -> None:
    wait(app, app.post(f"{A}/vault/enable", json={"passphrase": PASS}).json()["jobId"])
    import threading

    gate = threading.Event()
    app.ctx.jobs.submit("slow", lambda jc: gate.wait(5))  # type: ignore[attr-defined]
    time.sleep(0.1)
    r = app.post(f"{A}/vault/lock", json={})
    assert r.status_code == 409 and "still running" in r.json()["detail"]
    assert app.post(f"{A}/vault/lock", json={"force": True}).json()["locked"] is True
    gate.set()


def test_backup_and_restore_work_with_the_vault_on(app: TestClient) -> None:
    doc = add_doc(app)
    pid = app.post(f"{A}/projects", json={"name": "P"}).json()["id"]
    col = app.post(f"{A}/collections", json={"name": "C", "project_id": pid}).json()["id"]
    app.post(f"{A}/collections/{col}/docs", json={"doc_id": doc})
    wait(app, app.post(f"{A}/vault/enable", json={"passphrase": PASS}).json()["jobId"])
    res = wait(app, app.post(f"{A}/projects/{pid}/backup").json()["jobId"])
    assert res["status"] == "done", res
    import zipfile

    z = zipfile.ZipFile(app.ctx.settings.workspace_dir / "backups" / res["result"]["name"])  # type: ignore[attr-defined]
    assert any(
        n.endswith(".pdf") for n in z.namelist()
    )  # the zip holds the decrypted original (documented: backups are not encrypted)


# -- translated errors ---------------------------------------------------------------------------------------------------
def test_error_messages_are_translated_and_unknown_ones_pass_through() -> None:
    assert translate("No model is active. Open Models and choose one first.", "fr").startswith(
        "Aucun modèle"
    )
    assert translate("No model is active. Open Models and choose one first.", "ar").startswith(
        "لا يوجد"
    )
    assert (
        translate("This document changed (now version 7). Reload and try again.", "fr")
        == "Ce document a changé (version 7 maintenant). Rechargez et réessayez."
    )
    assert translate("Something nobody translated.", "ar") == "Something nobody translated."
    assert translate("No model is active. Open Models and choose one first.", "en").startswith(
        "No model"
    )


def test_every_user_facing_message_has_french_and_arabic() -> None:
    import ast

    from scholardesk.i18n_errors import _load

    exact, patterns = _load()
    internal = (
        "prompt ",
        "theme ",
        "scripted",
        "dangling",
        "missing argument",
        "unbalanced",
        "unsupported command",
        "unknown key",
        "does not satisfy",
        "is already registered",
        "is not callable",
        "port ",
        "llama-server",
        "model server error",
        "connection lost",
        "download failed",
        "No provider could be reached",
        "Unknown chat mode",
        "Unknown question type",
        "Unknown queue item",
        "two ",
        "there is no",
        "rating must",
        "cannot be changed",
        "front-matter",
        "A branch called",
        "could not reach",
        "model did not",
        "Choose a document",
        "Unknown theme",
        "Unknown export",
        "Unknown provider",
        "Unknown quick",
        "Could not open a port",
        "Unknown model:",
        "invalid colour",
        "This model",
        "The model could not be loaded",
    )
    missing = []
    for f in Path("scholardesk").rglob("*.py"):
        if "devdata" in f.parts:
            continue  # developer command-line tools: their messages go to a terminal, never into the app
        for n in ast.walk(ast.parse(f.read_text())):
            if (
                isinstance(n, ast.Raise)
                and isinstance(n.exc, ast.Call)
                and (
                    getattr(n.exc.func, "id", getattr(n.exc.func, "attr", "")).endswith("Error")
                    or getattr(n.exc.func, "id", "") == "HTTPException"
                )
            ):
                for a in n.exc.args:
                    if (
                        isinstance(a, ast.Constant)
                        and isinstance(a.value, str)
                        and len(a.value) > 12
                        and not a.value.startswith(internal)
                        and a.value not in exact
                    ):
                        missing.append(a.value)
    assert missing == [], f"add French/Arabic for: {missing}"
    assert all("fr" in v and "ar" in v for v in exact.values()) and all(
        "fr" in p and "ar" in p for _, p in patterns
    )


def test_the_api_answers_in_the_users_language(app: TestClient) -> None:
    from scholardesk.settings_store import load_app_settings, save_app_settings

    ctx = app.ctx  # type: ignore[attr-defined]
    save_app_settings(
        ctx.settings, load_app_settings(ctx.settings).model_copy(update={"language": "fr"})
    )
    r = app.get(f"{A}/documents/nope")
    assert r.status_code == 404 and "n’existe pas" in r.json()["detail"]
    save_app_settings(
        ctx.settings, load_app_settings(ctx.settings).model_copy(update={"language": "en"})
    )
    assert "does not exist" in app.get(f"{A}/documents/nope").json()["detail"]


# -- update check ----------------------------------------------------------------------------------------------------------
def test_update_check_compares_versions_and_is_user_initiated(app: TestClient) -> None:
    from scholardesk import updates

    assert (
        updates.is_newer("1.2.0", "1.1.9")
        and not updates.is_newer("1.0.0", "1.0.0")
        and updates.is_newer("0.10.0", "0.9.0")
    )
    app.ctx.services["update_transport"] = httpx.MockTransport(
        lambda r: httpx.Response(
            200, json={"version": "99.0.0", "notes": "New", "url": "https://example.org/dl"}
        )
    )  # type: ignore[attr-defined]
    r = app.post(f"{A}/system/update-check").json()
    assert (
        r["available"] is True and r["latest"] == "99.0.0" and r["url"] == "https://example.org/dl"
    )
    app.ctx.services["update_transport"] = httpx.MockTransport(lambda r: httpx.Response(500))  # type: ignore[attr-defined]
    assert app.post(f"{A}/system/update-check").status_code == 502
