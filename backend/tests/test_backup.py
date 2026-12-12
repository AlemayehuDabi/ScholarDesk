from __future__ import annotations

import json
import time
import zipfile
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from evals.citations.build import build_pdf
from fastapi.testclient import TestClient

from scholardesk.api.app import build_context, create_app
from scholardesk.config import Settings
from scholardesk.docmodel.model import Document, Section, parse_block
from scholardesk.docmodel.store import DocumentStore
from scholardesk.embeddings import HashingEmbedder
from scholardesk.rag.retrieve import Scope, hybrid_search

from .conftest import TOKEN

A = "/api/v1"


def wait(c: TestClient, job_id: str, timeout: float = 90) -> dict[str, Any]:
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        j: dict[str, Any] = c.get(f"{A}/jobs/{job_id}").json()
        if j["status"] in {"done", "error", "cancelled"}:
            return j
        time.sleep(0.03)
    raise TimeoutError


def make_client(tmp: Path, name: str) -> Iterator[TestClient]:
    ctx = build_context(Settings(data_dir=tmp / name, token=TOKEN))
    with TestClient(create_app(ctx=ctx), headers={"Authorization": f"Bearer {TOKEN}"}) as c:
        c.ctx, c.tmp = ctx, tmp  # type: ignore[attr-defined]
        yield c


@pytest.fixture()
def api(tmp_path: Path) -> Iterator[TestClient]:
    yield from make_client(tmp_path, "one")


@pytest.fixture()
def other(tmp_path: Path) -> Iterator[TestClient]:
    yield from make_client(tmp_path, "two")


def rows(api: TestClient, sql: str, *p: Any) -> list[dict[str, Any]]:
    return [dict(r) for r in api.ctx.db.query(sql, p)]  # type: ignore[attr-defined]


def populate(api: TestClient) -> dict[str, str]:
    """A project with a paper, an authored document, a chat, flashcards, a quiz, a matrix and references."""
    db = api.ctx.db  # type: ignore[attr-defined]
    pid = api.post(f"{A}/projects", json={"name": "Biology course"}).json()["id"]
    other_pid = api.post(f"{A}/projects", json={"name": "Unrelated"}).json()["id"]
    col = api.post(f"{A}/collections", json={"name": "Papers", "project_id": pid}).json()["id"]
    with build_pdf(api.tmp / "b.pdf").open("rb") as f:  # type: ignore[attr-defined]
        up = api.post(
            f"{A}/library/upload", files={"file": ("b.pdf", f)}, data={"collection_id": col}
        ).json()
    wait(api, up["jobId"])
    doc = DocumentStore(db).create(
        Document(
            id="d" * 32,
            kind="report",
            title="My report",
            language="en",
            sections=[
                Section(
                    id="s1",
                    title="Intro",
                    level=1,
                    status="done",
                    blocks=[parse_block({"id": "b1", "type": "paragraph", "text": "Hello"})],
                )
            ],
        ),
        pid,
    )
    DocumentStore(db).apply(doc.id, [{"op": "set_meta", "patch": {"title": "My report v2"}}])
    chat = api.post(
        f"{A}/chats", json={"project_id": pid, "mode": "qa", "scope": {"doc_id": up["docId"]}}
    ).json()["id"]
    db.execute(
        "INSERT INTO messages(id,chat_id,role,content,citations_json,created_at) VALUES(?,?,?,?,?,?)",
        (
            "m" * 32,
            chat,
            "assistant",
            "Answer [1]",
            json.dumps([{"docId": up["docId"]}]),
            "2026-01-01T00:00:00Z",
        ),
    )
    chunk = db.one("SELECT id FROM chunks WHERE doc_id=? ORDER BY ordinal LIMIT 1", (up["docId"],))[
        "id"
    ]
    db.execute(
        "INSERT INTO decks(id,project_id,name,source_doc_ids) VALUES(?,?,?,?)",
        ("e" * 32, pid, "Deck", json.dumps([up["docId"]])),
    )
    db.execute(
        "INSERT INTO cards(id,deck_id,front,back,source_json,due_at) VALUES(?,?,?,?,?,?)",
        (
            "c" * 32,
            "e" * 32,
            "Q",
            "A",
            json.dumps({"chunkId": chunk, "docId": up["docId"]}),
            "2026-01-02T00:00:00Z",
        ),
    )
    db.execute(
        "INSERT INTO reviews(id,card_id,rating,reviewed_at) VALUES(?,?,?,?)",
        ("f" * 32, "c" * 32, 3, "2026-01-01T00:00:00Z"),
    )
    db.execute(
        "INSERT INTO quizzes(id,project_id,kind,questions_json,created_at) VALUES(?,?,?,?,?)",
        ("a" * 32, pid, "quiz", json.dumps([{"source": [chunk]}]), "2026-01-01T00:00:00Z"),
    )
    db.execute(
        "INSERT INTO attempts(id,quiz_id,answers_json,score) VALUES(?,?,?,?)",
        ("b" * 32, "a" * 32, "[]", 0.5),
    )
    db.execute(
        "INSERT INTO matrices(id,project_id,name,columns_json,rows_json,created_at) VALUES(?,?,?,?,?,?)",
        ("9" * 32, pid, "Matrix", "[]", "[]", "2026-01-01T00:00:00Z"),
    )
    db.execute(
        "INSERT INTO refs(id,project_id,csl_json,source_doc_id,created_at) VALUES(?,?,?,?,?)",
        ("8" * 32, pid, json.dumps({"title": "Ref"}), up["docId"], "2026-01-01T00:00:00Z"),
    )
    # data of another project that must NOT leak into the backup
    db.execute(
        "INSERT INTO decks(id,project_id,name) VALUES(?,?,?)", ("7" * 32, other_pid, "Other deck")
    )
    DocumentStore(db).create(
        Document(id="6" * 32, kind="essay", title="Other doc", language="en"), other_pid
    )
    return {"pid": pid, "doc": up["docId"], "chunk": chunk, "document": doc.id, "chat": chat}


def do_backup(api: TestClient, pid: str) -> dict[str, Any]:
    j = wait(api, api.post(f"{A}/projects/{pid}/backup").json()["jobId"])
    assert j["status"] == "done", j
    return j["result"]  # type: ignore[no-any-return]


def do_restore(api: TestClient, **body: Any) -> dict[str, Any]:
    return wait(api, api.post(f"{A}/projects/restore", json=body).json()["jobId"])


def test_a_backup_holds_only_that_projects_data_and_its_files(api: TestClient) -> None:
    ids = populate(api)
    res = do_backup(api, ids["pid"])
    path = api.ctx.settings.workspace_dir / "backups" / res["name"]  # type: ignore[attr-defined]
    assert (
        res["name"].startswith("biology-course-")
        and res["name"].endswith(".scholardesk.zip")
        and res["bytes"] > 1000
    )
    with zipfile.ZipFile(path) as z:
        names = set(z.namelist())
        m = json.loads(z.read("manifest.json"))
        decks = [json.loads(line) for line in z.read("data/decks.jsonl").decode().splitlines()]
        docs = [json.loads(line) for line in z.read("data/documents.jsonl").decode().splitlines()]
    assert {
        "manifest.json",
        "data/chunk_vecs.jsonl",
        "data/cards.jsonl",
        "data/doc_versions.jsonl",
    } <= names and any(n.startswith("files/") and n.endswith(".pdf") for n in names)
    assert (
        m["project"]["name"] == "Biology course"
        and m["counts"]["documents"] == 1
        and m["counts"]["library_docs"] == 1
        and m["counts"]["cards"] == 1
        and m["counts"]["doc_versions"] == 2
    )
    assert [d["name"] for d in decks] == ["Deck"] and [d["title"] for d in docs] == [
        "My report v2"
    ]  # nothing from the other project
    assert api.get(f"{A}/backups").json()[0]["project"] == "Biology course"


def test_restore_on_another_computer_brings_everything_back_and_search_works(
    api: TestClient, other: TestClient
) -> None:
    ids = populate(api)
    name = do_backup(api, ids["pid"])["name"]
    zip_path = api.ctx.settings.workspace_dir / "backups" / name  # type: ignore[attr-defined]
    j = do_restore(other, path=str(zip_path))  # the zip travelled on a USB stick
    assert j["status"] == "done", j
    r = j["result"]
    assert (
        r["projectId"] == ids["pid"]
        and r["renamed"] is False
        and r["name"] == "Biology course"
        and r["documentsReused"] == 0
        and r["reindexed"] is False
    )
    assert [p["name"] for p in other.get(f"{A}/projects").json()] == ["Biology course"]
    doc = other.get(f"{A}/documents/{ids['document']}").json()
    assert (
        doc["title"] == "My report v2"
        and doc["version"] == 2
        and len(other.get(f"{A}/documents/{ids['document']}/versions").json()) == 2
    )
    assert (
        other.get(f"{A}/documents/{ids['document']}", params={"version": 1}).json()["title"]
        == "My report"
    )  # history survives
    [lib] = other.get(f"{A}/library").json()
    assert (
        lib["status"] == "ready"
        and Path(rows(other, "SELECT file_path FROM library_docs")[0]["file_path"]).is_file()
    )
    assert Path(rows(other, "SELECT file_path FROM library_docs")[0]["file_path"]).is_relative_to(
        other.ctx.settings.workspace_dir
    )  # type: ignore[attr-defined]
    hits = hybrid_search(
        other.ctx,
        "Which enzyme do C3 plants use to fix carbon dioxide?",
        Scope(doc_ids=[ids["doc"]]),
    ).hits  # type: ignore[attr-defined]
    assert hits and hits[0].page_start  # the vectors came along: no re-indexing needed
    assert (
        rows(other, "SELECT COUNT(*) AS n FROM chunk_vecs")[0]["n"]
        == rows(other, "SELECT COUNT(*) AS n FROM chunks")[0]["n"]
    )
    assert [r["front"] for r in rows(other, "SELECT front FROM cards")] == ["Q"] and len(
        rows(other, "SELECT * FROM reviews")
    ) == 1
    assert (
        rows(other, "SELECT content FROM messages")[0]["content"] == "Answer [1]"
        and len(rows(other, "SELECT * FROM attempts")) == 1
    )
    assert (
        rows(other, "SELECT name FROM matrices")[0]["name"] == "Matrix"
        and len(rows(other, "SELECT * FROM refs")) == 1
    )
    assert (
        rows(other, "SELECT COUNT(*) AS n FROM decks")[0]["n"] == 1
    )  # the other project's deck did not come


def test_restoring_into_the_same_workspace_makes_a_copy_and_changes_nothing_else(
    api: TestClient,
) -> None:
    ids = populate(api)
    name = do_backup(api, ids["pid"])["name"]
    before = {
        t: rows(api, f"SELECT COUNT(*) AS n FROM {t}")[0]["n"]
        for t in ("library_docs", "chunks", "chunk_vecs", "documents", "decks", "cards", "projects")
    }
    j = do_restore(api, name=name)
    assert j["status"] == "done", j
    r = j["result"]
    assert (
        r["renamed"] is True
        and r["name"] == "Biology course (restored)"
        and r["projectId"] != ids["pid"]
        and r["documentsReused"] == 1
    )
    after = {t: rows(api, f"SELECT COUNT(*) AS n FROM {t}")[0]["n"] for t in before}
    assert (
        after["library_docs"] == before["library_docs"]
        and after["chunks"] == before["chunks"]
        and after["chunk_vecs"] == before["chunk_vecs"]
    )  # the paper is shared, not copied
    assert (
        after["documents"] == before["documents"] + 1
        and after["decks"] == before["decks"] + 1
        and after["cards"] == before["cards"] + 1
        and after["projects"] == before["projects"] + 1
    )
    new_pid = r["projectId"]
    new_doc = rows(api, "SELECT id FROM documents WHERE project_id=?", new_pid)[0]["id"]
    assert (
        new_doc != ids["document"] and api.get(f"{A}/documents/{new_doc}").json()["id"] == new_doc
    )  # the id inside the JSON follows
    card = rows(
        api,
        "SELECT source_json, deck_id FROM cards WHERE deck_id IN (SELECT id FROM decks WHERE project_id=?)",
        new_pid,
    )[0]
    assert json.loads(card["source_json"]) == {
        "chunkId": ids["chunk"],
        "docId": ids["doc"],
    }  # references into the shared paper still resolve
    assert (
        rows(api, "SELECT name FROM collections WHERE project_id=?", new_pid)[0]["name"] == "Papers"
    )
    assert (
        len(
            rows(
                api,
                "SELECT * FROM collection_docs WHERE collection_id IN (SELECT id FROM collections WHERE project_id=?)",
                new_pid,
            )
        )
        == 1
    )
    again = do_restore(api, name=name)  # and it can be restored again and again
    assert again["status"] == "done" and again["result"]["projectId"] not in (ids["pid"], new_pid)
    assert (
        api.get(f"{A}/documents/{ids['document']}").json()["title"] == "My report v2"
    )  # the original is untouched


def test_a_backup_made_with_another_embedding_model_is_indexed_again(
    api: TestClient, other: TestClient
) -> None:
    ids = populate(api)
    name = do_backup(api, ids["pid"])["name"]
    zip_path = api.ctx.settings.workspace_dir / "backups" / name  # type: ignore[attr-defined]
    emb = HashingEmbedder(64)
    other.ctx.services["embedder"] = emb  # type: ignore[attr-defined]
    other.ctx.db.ensure_vec_table(emb.model_id, emb.dim)  # type: ignore[attr-defined]
    j = do_restore(other, path=str(zip_path))
    assert j["status"] == "done", j["error"]
    assert j["result"]["reindexed"] is True
    n = rows(other, "SELECT COUNT(*) AS n FROM chunks")[0]["n"]
    assert n > 0 and rows(other, "SELECT COUNT(*) AS n FROM chunk_vecs")[0]["n"] == n


def test_bad_backups_are_refused_with_a_clear_message_and_change_nothing(
    api: TestClient, tmp_path: Path
) -> None:
    ids = populate(api)
    before = rows(api, "SELECT COUNT(*) AS n FROM projects")[0]["n"]
    junk = tmp_path / "junk.zip"
    junk.write_bytes(b"not a zip")
    assert "not a ScholarDesk backup" in do_restore(api, path=str(junk))["error"]
    foreign = tmp_path / "foreign.zip"
    with zipfile.ZipFile(foreign, "w") as z:
        z.writestr("manifest.json", json.dumps({"app": "other", "format": 1}))
    assert "different version" in do_restore(api, path=str(foreign))["error"]
    newer = tmp_path / "newer.zip"
    with zipfile.ZipFile(newer, "w") as z:
        z.writestr(
            "manifest.json",
            json.dumps(
                {
                    "app": "scholardesk",
                    "format": 1,
                    "schemaVersion": 99,
                    "project": {"id": "x", "name": "x", "createdAt": ""},
                }
            ),
        )
    assert "newer version" in do_restore(api, path=str(newer))["error"]
    assert "not found" in do_restore(api, path=str(tmp_path / "missing.zip"))["error"]
    assert api.post(f"{A}/projects/restore", json={"path": "relative.zip"}).status_code == 422
    assert api.post(f"{A}/projects/restore", json={}).status_code == 422
    assert api.post(f"{A}/projects/nope/backup").status_code == 404
    assert rows(api, "SELECT COUNT(*) AS n FROM projects")[0]["n"] == before and ids["pid"]


def test_a_failure_halfway_through_leaves_no_partial_project(
    api: TestClient, other: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    ids = populate(api)
    zip_path = api.ctx.settings.workspace_dir / "backups" / do_backup(api, ids["pid"])["name"]  # type: ignore[attr-defined]
    # corrupt one row so that the insert fails after earlier tables were written
    broken = other.tmp / "broken.scholardesk.zip"  # type: ignore[attr-defined]
    with zipfile.ZipFile(zip_path) as zin, zipfile.ZipFile(broken, "w") as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename == "data/cards.jsonl":
                row = json.loads(data.decode().splitlines()[0])
                row["deck_id"] = None  # violates NOT NULL
                data = json.dumps(row).encode()
            zout.writestr(item, data)
    j = do_restore(other, path=str(broken))
    assert j["status"] == "error"
    for t in ("projects", "documents", "decks", "cards", "collections", "chunks", "library_docs"):
        assert rows(other, f"SELECT COUNT(*) AS n FROM {t}")[0]["n"] == 0, t  # all or nothing


def test_backup_files_can_be_listed_downloaded_copied_and_deleted(api: TestClient) -> None:
    ids = populate(api)
    name = do_backup(api, ids["pid"])["name"]
    r = api.get(f"{A}/backups/{name}")
    assert r.status_code == 200 and r.content[:2] == b"PK" and "zip" in r.headers["content-type"]
    dest = api.tmp / "usb" / "copy.scholardesk.zip"  # type: ignore[attr-defined]
    dest.parent.mkdir()
    assert api.post(f"{A}/backups/{name}/copy", json={"dest": str(dest)}).json() == {
        "saved": str(dest)
    }
    assert zipfile.is_zipfile(dest)
    assert api.post(f"{A}/backups/{name}/copy", json={"dest": "rel.zip"}).status_code == 422
    for bad in ("..%2Fx.scholardesk.zip", "notabackup.zip", "a/b.scholardesk.zip"):
        assert api.get(f"{A}/backups/{bad}").status_code in (400, 404, 422), bad
    assert (
        api.delete(f"{A}/backups/{name}").json() == {"ok": True}
        and api.get(f"{A}/backups").json() == []
    )
    assert api.get(f"{A}/backups/{name}").status_code == 404
