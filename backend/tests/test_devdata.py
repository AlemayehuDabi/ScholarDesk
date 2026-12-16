"""The dev-data commands: seed fills a data folder with realistic content through the real pipelines, clear
removes it again, and both refuse folders they must not touch."""

from __future__ import annotations

import json
import re
import shutil
import sqlite3
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from scholardesk.api.app import create_app
from scholardesk.config import Settings
from scholardesk.devdata import clear, seed
from scholardesk.devdata.target import (
    DevDataError,
    check_target,
    close_context,
    inside,
    open_context,
    resolve_settings,
)
from scholardesk.docmodel.model import Document
from scholardesk.docmodel.store import DocumentStore
from scholardesk.settings_store import load_app_settings, save_app_settings
from scholardesk.study.quizzes import dashboard

CITE = re.compile(r"\[(\d+)\]")
USER_TABLES = [
    "library_docs",
    "chunks",
    "annotations",
    "collections",
    "documents",
    "doc_versions",
    "chats",
    "messages",
    "decks",
    "cards",
    "reviews",
    "quizzes",
    "attempts",
    "matrices",
    "refs",
    "fetch_queue",
    "projects",
    "jobs",
]


def _counts(folder: Path) -> dict[str, int]:
    ctx = open_context(resolve_settings(str(folder)))
    try:
        return {t: int(ctx.db.one(f"SELECT COUNT(*) AS n FROM {t}")["n"]) for t in USER_TABLES}  # noqa: S608
    finally:
        close_context(ctx)


@pytest.fixture(scope="module")
def seeded(tmp_path_factory: pytest.TempPathFactory) -> Iterator[Path]:
    folder = tmp_path_factory.mktemp("seeded") / "data"
    assert (
        seed.run(data_dir=str(folder), init=True, reset=False, assume_yes=True, log=lambda _: None)
        == 0
    )
    yield folder


@pytest.fixture()
def copy_of_seeded(seeded: Path, tmp_path: Path) -> Path:
    target = tmp_path / "data"
    shutil.copytree(seeded, target)
    return target


@pytest.fixture()
def ctx(seeded: Path) -> Iterator[object]:
    c = open_context(resolve_settings(str(seeded)))
    yield c
    close_context(c)


# -- seed ------------------------------------------------------------------------------------------------------------
def test_seed_fills_every_area(ctx) -> None:  # type: ignore[no-untyped-def]
    db = ctx.db

    def n(sql: str) -> int:
        return int(db.one(sql)["n"])

    assert n("SELECT COUNT(*) AS n FROM projects") == 1
    assert n("SELECT COUNT(*) AS n FROM collections") == 4
    assert n("SELECT COUNT(*) AS n FROM library_docs WHERE status='ready'") >= 10
    assert (
        n("SELECT COUNT(*) AS n FROM library_docs WHERE status='error'") >= 1
    )  # a damaged file, on purpose
    assert n("SELECT COUNT(*) AS n FROM chunks") > 30
    assert n("SELECT COUNT(*) AS n FROM annotations") >= 5
    assert n("SELECT COUNT(*) AS n FROM documents") == 4
    assert n("SELECT COUNT(*) AS n FROM chats") >= 8
    assert n("SELECT COUNT(*) AS n FROM decks") == 4
    assert n("SELECT COUNT(*) AS n FROM cards") >= 60
    assert n("SELECT COUNT(*) AS n FROM reviews") > 100
    assert n("SELECT COUNT(*) AS n FROM quizzes") >= 3
    assert n("SELECT COUNT(*) AS n FROM attempts") >= 3
    assert n("SELECT COUNT(*) AS n FROM matrices") == 1
    assert n("SELECT COUNT(*) AS n FROM fetch_queue") == 3
    assert load_app_settings(ctx.settings).onboarding_done is True  # opens straight to Home
    if db.vec_loaded:
        assert n("SELECT COUNT(*) AS n FROM chunk_vecs") == n("SELECT COUNT(*) AS n FROM chunks")


def test_library_covers_every_supported_format_and_collection(ctx) -> None:  # type: ignore[no-untyped-def]
    mimes = {r["mime"] for r in ctx.db.query("SELECT mime FROM library_docs WHERE status='ready'")}
    assert {"application/pdf", "text/markdown"} <= mimes
    assert any("presentationml" in m for m in mimes) and any("wordprocessingml" in m for m in mimes)
    assert any("epub" in m for m in mimes)
    names = {
        r["name"]: r["n"]
        for r in ctx.db.query(
            "SELECT c.name, (SELECT COUNT(*) FROM collection_docs cd WHERE cd.collection_id=c.id) AS n FROM collections c"
        )
    }
    assert names["Biology 101"] >= 3 and names["Thesis: drought tolerance"] == 5
    for row in ctx.db.query("SELECT file_path FROM library_docs"):
        assert Path(row["file_path"]).exists()  # originals are on disk, inside the data folder
        assert inside(Path(row["file_path"]), ctx.settings.data_dir)


def test_chat_citations_point_at_real_passages(ctx) -> None:  # type: ignore[no-untyped-def]
    modes = {r["mode"] for r in ctx.db.query("SELECT mode FROM chats")}
    assert modes == {"qa", "tutor", "free"}
    cited = 0
    for m in ctx.db.query("SELECT content, citations_json FROM messages WHERE role='assistant'"):
        cites = json.loads(m["citations_json"] or "[]")
        marked = {int(x) for x in CITE.findall(m["content"])}
        assert marked == {
            c["n"] for c in cites
        }  # every marker has a citation and the other way round
        for c in cites:
            chunk = ctx.db.one("SELECT * FROM chunks WHERE id=?", (c["chunkId"],))
            assert chunk is not None and chunk["doc_id"] == c["docId"]
            assert c["page"] == chunk["page_start"] and chunk["text"].startswith(c["quote"][:40])
            assert c["label"] and c["title"]
            cited += 1
    assert cited >= 12
    assert ctx.db.get_meta(
        "tutor:" + ctx.db.one("SELECT id FROM chats WHERE mode='tutor'")["id"]
    )  # tutor state kept


def test_chats_span_today_this_week_and_earlier(ctx) -> None:  # type: ignore[no-untyped-def]
    now = datetime.now(UTC)
    ages = [
        (now - datetime.fromisoformat(r["created_at"])).days
        for r in ctx.db.query("SELECT created_at FROM chats")
    ]
    assert min(ages) < 1 and any(1 <= a < 7 for a in ages) and max(ages) >= 7


def test_documents_have_a_real_version_history(ctx) -> None:  # type: ignore[no-untyped-def]
    store = DocumentStore(ctx.db)
    kinds = set()
    authors: set[str] = set()
    for d in store.list_documents():
        doc = store.get(d["id"])
        assert isinstance(doc, Document) and doc.sections
        kinds.add(doc.kind)
        authors |= {v["author"] for v in store.versions(d["id"])}
    assert {"report", "slides", "essay", "notes"} <= kinds
    assert {"user", "ai:write", "ai:refine"} <= authors
    report = next(
        store.get(d["id"]) for d in store.list_documents() if d["title"].startswith("Lab report")
    )
    assert {b.type for s in report.sections for b in s.blocks} >= {
        "paragraph",
        "table",
        "chart",
        "bullets",
    }
    assert [r.libraryDocId for r in report.bibliography] and report.word_count() > 200
    slides = next(store.get(d["id"]) for d in store.list_documents() if d["kind"] == "slides")
    assert len(slides.sections) == 8 and all(s.notes for s in slides.sections[:7])


def test_study_data_looks_like_real_use(ctx) -> None:  # type: ignore[no-untyped-def]
    d = dashboard(ctx)
    assert 8 <= d["cards_due"] <= 14 and d["cards_total"] >= 60
    assert d["streak_days"] in (10, 11)  # 11 days of activity, then one quiet day
    assert sum(w["reviews"] for w in d["week"]) > 20
    weak = {t["topic"] for t in d["weak_topics"]}
    assert "Calvin cycle" in weak
    assert {t["topic"]: t["score"] for t in d["topics"]}["Glycolysis"] > 0.7
    assert len(d["recent_attempts"]) >= 3
    for card in ctx.db.query("SELECT * FROM cards LIMIT 200"):
        src = json.loads(card["source_json"])
        chunk = ctx.db.one("SELECT doc_id FROM chunks WHERE id=?", (src["chunkId"],))
        assert chunk is not None and chunk["doc_id"] == src["docId"]
        assert json.loads(card["fsrs_state_json"])  # real FSRS state
    quiz = ctx.db.one("SELECT id FROM quizzes WHERE kind='exam'")
    assert quiz is not None and json.loads(ctx.db.get_meta(f"quiz:{quiz['id']}"))["title"]


def test_matrix_rows_cite_pages_of_real_papers(ctx) -> None:  # type: ignore[no-untyped-def]
    m = ctx.db.one("SELECT * FROM matrices")
    rows, columns = json.loads(m["rows_json"]), json.loads(m["columns_json"])
    assert len(rows) == 5 and len(columns) >= 5
    for row in rows:
        pages = ctx.db.one("SELECT pages FROM library_docs WHERE id=?", (row["docId"],))["pages"]
        assert set(row["cells"]) == {c["key"] for c in columns}
        assert all(c["page"] is None or 1 <= c["page"] <= pages for c in row["cells"].values())
    assert sum(1 for r in rows for c in r["cells"].values() if c.get("edited")) == 2


def test_the_seeded_folder_works_through_the_api(copy_of_seeded: Path) -> None:
    settings = Settings(data_dir=copy_of_seeded, token="t")
    with TestClient(
        create_app(settings), base_url="http://127.0.0.1", headers={"Authorization": "Bearer t"}
    ) as api:
        docs = api.get("/api/v1/library").json()
        assert len(docs) >= 11 and {d["status"] for d in docs} >= {"ready", "error"}
        chat = api.get("/api/v1/chats").json()[0]
        full = api.get(f"/api/v1/chats/{chat['id']}").json()
        assert full["messages"] and full["messages"][0]["role"] == "user"
        assert api.get("/api/v1/study/dashboard").json()["cards_total"] >= 60
        assert (
            len(api.get("/api/v1/decks").json()) == 4
            and len(api.get("/api/v1/quizzes").json()) >= 3
        )
        assert len(api.get("/api/v1/documents").json()) == 4
        assert api.get("/api/v1/research/matrices").json()
        assert api.get("/api/v1/projects").json()[0]["name"] == "Biology 101"
        hit = api.get(
            "/api/v1/library/search", params={"q": "PEP carboxylase bundle sheath"}
        ).json()["hits"]
        assert (
            hit and "carboxylase" in hit[0]["text"].lower()
        )  # search over the seeded passages works


# -- seed: idempotence and reset ---------------------------------------------------------------------------------------
def test_seeding_twice_does_not_duplicate(copy_of_seeded: Path) -> None:
    before = _counts(copy_of_seeded)
    logs: list[str] = []
    assert (
        seed.run(
            data_dir=str(copy_of_seeded), init=False, reset=False, assume_yes=True, log=logs.append
        )
        == 0
    )
    assert any("already seeded" in line for line in logs)
    assert _counts(copy_of_seeded) == before


def test_reset_replaces_the_content_with_a_fresh_seed(copy_of_seeded: Path) -> None:
    before = _counts(copy_of_seeded)
    assert (
        seed.run(
            data_dir=str(copy_of_seeded),
            init=False,
            reset=True,
            assume_yes=True,
            log=lambda _: None,
        )
        == 0
    )
    after = _counts(copy_of_seeded)
    for table in (
        "library_docs",
        "chunks",
        "documents",
        "chats",
        "cards",
        "quizzes",
        "matrices",
        "projects",
    ):
        assert after[table] == before[table]  # not doubled


# -- clear -----------------------------------------------------------------------------------------------------------------
def test_clear_empties_every_screen_but_keeps_settings_models_and_packs(
    copy_of_seeded: Path,
) -> None:
    (copy_of_seeded / "models").mkdir(exist_ok=True)
    (copy_of_seeded / "packs").mkdir(exist_ok=True)
    (copy_of_seeded / "models" / "tiny.gguf").write_bytes(b"GGUF-model")
    (copy_of_seeded / "packs" / "wiki.zim").write_bytes(b"zim")
    (copy_of_seeded / "workspaces" / "default" / "backups").mkdir(parents=True, exist_ok=True)
    (copy_of_seeded / "workspaces" / "default" / "backups" / "b.zip").write_bytes(b"backup")
    config_before = (copy_of_seeded / "config.json").read_text()
    logs: list[str] = []
    assert (
        clear.run(
            data_dir=str(copy_of_seeded), include_settings=False, assume_yes=True, log=logs.append
        )
        == 0
    )
    assert all(v == 0 for v in _counts(copy_of_seeded).values())
    assert (copy_of_seeded / "config.json").read_text() == config_before
    assert (copy_of_seeded / "models" / "tiny.gguf").exists() and (
        copy_of_seeded / "packs" / "wiki.zim"
    ).exists()
    assert (copy_of_seeded / "workspaces" / "default" / "backups" / "b.zip").exists()
    ws = copy_of_seeded / "workspaces" / "default" / "files"
    assert not any(p.is_file() for p in (ws / "originals").rglob("*"))
    con = sqlite3.connect(copy_of_seeded / "workspaces" / "default" / "scholardesk.db")
    meta = {r[0] for r in con.execute("SELECT key FROM meta")}
    con.close()
    assert not {k for k in meta if k.startswith(("quiz:", "tutor:", "glossary:", "devdata:"))}
    assert {"schema_version", "embed_model", "embed_dim"} <= meta
    assert any("library documents" in line for line in logs)


def test_clear_can_reset_settings_too(copy_of_seeded: Path) -> None:
    settings = resolve_settings(str(copy_of_seeded))
    save_app_settings(
        settings,
        load_app_settings(settings).model_copy(update={"language": "fr", "onboarding_done": True}),
    )
    assert (
        clear.run(
            data_dir=str(copy_of_seeded), include_settings=True, assume_yes=True, log=lambda _: None
        )
        == 0
    )
    after = load_app_settings(settings)
    assert after.onboarding_done is False and after.language == "en"


def test_clear_asks_first_and_only_a_typed_clear_confirms(
    copy_of_seeded: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    before = _counts(copy_of_seeded)
    monkeypatch.setattr("sys.stdin.isatty", lambda: False)
    assert (
        clear.run(
            data_dir=str(copy_of_seeded),
            include_settings=False,
            assume_yes=False,
            log=lambda _: None,
        )
        == 1
    )
    assert _counts(copy_of_seeded) == before  # no terminal and no --yes: nothing deleted
    monkeypatch.setattr("sys.stdin.isatty", lambda: True)
    monkeypatch.setattr("builtins.input", lambda _prompt="": "yes")
    assert (
        clear.run(
            data_dir=str(copy_of_seeded),
            include_settings=False,
            assume_yes=False,
            log=lambda _: None,
        )
        == 1
    )
    assert _counts(copy_of_seeded) == before  # anything but the word 'clear' is a no
    monkeypatch.setattr("builtins.input", lambda _prompt="": "clear")
    assert (
        clear.run(
            data_dir=str(copy_of_seeded),
            include_settings=False,
            assume_yes=False,
            log=lambda _: None,
        )
        == 0
    )
    assert all(v == 0 for v in _counts(copy_of_seeded).values())


def test_clear_never_deletes_files_outside_the_data_folder(
    copy_of_seeded: Path, tmp_path: Path
) -> None:
    outside = tmp_path / "precious.pdf"
    outside.write_bytes(b"do not delete")
    con = sqlite3.connect(copy_of_seeded / "workspaces" / "default" / "scholardesk.db")
    con.execute(
        "UPDATE library_docs SET file_path=? WHERE id=(SELECT id FROM library_docs LIMIT 1)",
        (str(outside),),
    )
    con.commit()
    con.close()
    clear.run(
        data_dir=str(copy_of_seeded), include_settings=False, assume_yes=True, log=lambda _: None
    )
    assert outside.read_bytes() == b"do not delete"


def test_clearing_an_empty_folder_is_fine(tmp_path: Path) -> None:
    folder = tmp_path / "data"
    assert (
        seed.run(data_dir=str(folder), init=True, reset=False, assume_yes=True, log=lambda _: None)
        == 0
    )
    assert (
        clear.run(data_dir=str(folder), include_settings=False, assume_yes=True, log=lambda _: None)
        == 0
    )
    logs: list[str] = []
    assert (
        clear.run(data_dir=str(folder), include_settings=False, assume_yes=True, log=logs.append)
        == 0
    )
    assert any("nothing to delete" in line for line in logs)


# -- refusals ----------------------------------------------------------------------------------------------------------------
def test_both_commands_refuse_a_vault_protected_folder(copy_of_seeded: Path) -> None:
    (copy_of_seeded / "vault.json").write_text("{}")
    with pytest.raises(DevDataError, match="vault"):
        seed.run(
            data_dir=str(copy_of_seeded),
            init=False,
            reset=False,
            assume_yes=True,
            log=lambda _: None,
        )
    with pytest.raises(DevDataError, match="vault"):
        clear.run(
            data_dir=str(copy_of_seeded),
            include_settings=False,
            assume_yes=True,
            log=lambda _: None,
        )


def test_both_commands_refuse_a_folder_without_a_database(tmp_path: Path) -> None:
    folder = tmp_path / "not-a-data-folder"
    folder.mkdir()
    (folder / "notes.txt").write_text("my files")
    for run in (
        lambda: seed.run(
            data_dir=str(folder), init=False, reset=False, assume_yes=True, log=lambda _: None
        ),
        lambda: clear.run(
            data_dir=str(folder), include_settings=False, assume_yes=True, log=lambda _: None
        ),
    ):
        with pytest.raises(DevDataError, match="does not look like a ScholarDesk data folder"):
            run()
    assert sorted(p.name for p in folder.iterdir()) == [
        "notes.txt"
    ]  # nothing was created or removed


def test_init_refuses_a_folder_that_already_has_files(tmp_path: Path) -> None:
    folder = tmp_path / "documents"
    folder.mkdir()
    (folder / "thesis.docx").write_bytes(b"x")
    with pytest.raises(DevDataError, match="new or empty"):
        check_target(resolve_settings(str(folder)), init=True)
    assert [p.name for p in folder.iterdir()] == ["thesis.docx"]


def test_inside_resolves_symlinks(tmp_path: Path) -> None:
    folder = tmp_path / "data"
    folder.mkdir()
    link = folder / "escape"
    link.symlink_to(tmp_path)
    assert inside(folder / "a.txt", folder) and not inside(link / "a.txt", folder)
