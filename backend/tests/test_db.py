from __future__ import annotations

import sqlite3

import pytest

from scholardesk.storage.db import Database, pack_vector


@pytest.fixture()
def db(tmp_path):  # type: ignore[no-untyped-def]
    d = Database(tmp_path / "t.db")
    d.migrate()
    yield d
    d.close()


def test_migrations_apply_once(tmp_path) -> None:  # type: ignore[no-untyped-def]
    d = Database(tmp_path / "m.db")
    assert d.migrate() == [
        "0001_init.sql",
        "0002_library_warnings.sql",
        "0003_research_packs.sql",
        "0004_doc_assets.sql",
    ]
    assert d.migrate() == []
    assert d.get_meta("schema_version") == "4"


def test_pragmas(db: Database) -> None:
    assert db.one("PRAGMA foreign_keys")[0] == 1
    assert db.one("PRAGMA journal_mode")[0] == "wal"


def test_fts_triggers_keep_index_in_sync(db: Database) -> None:
    db.execute("INSERT INTO library_docs(id,title,created_at) VALUES('d','T','now')")
    db.execute(
        "INSERT INTO chunks(id,doc_id,ordinal,text) VALUES('c1','d',0,'photosynthesis in plants')"
    )
    assert [
        r["id"]
        for r in db.query(
            "SELECT c.id FROM chunks_fts f JOIN chunks c ON c.rowid=f.rowid WHERE chunks_fts MATCH 'photosynthesis'"
        )
    ] == ["c1"]
    db.execute("UPDATE chunks SET text='mitochondria' WHERE id='c1'")
    assert db.query("SELECT 1 FROM chunks_fts WHERE chunks_fts MATCH 'photosynthesis'") == []
    assert len(db.query("SELECT 1 FROM chunks_fts WHERE chunks_fts MATCH 'mitochondria'")) == 1
    db.execute("DELETE FROM chunks WHERE id='c1'")
    assert db.query("SELECT 1 FROM chunks_fts WHERE chunks_fts MATCH 'mitochondria'") == []


def test_cascade_delete_doc_removes_chunks(db: Database) -> None:
    db.execute("INSERT INTO library_docs(id,title,created_at) VALUES('d','T','now')")
    db.execute("INSERT INTO chunks(id,doc_id,ordinal,text) VALUES('c1','d',0,'x')")
    db.execute("DELETE FROM library_docs WHERE id='d'")
    assert db.query("SELECT 1 FROM chunks") == []


def test_vec_table_created_and_recreated_on_model_change(db: Database) -> None:
    assert db.vec_loaded
    assert db.ensure_vec_table("m1", 4) is False  # fresh DB: nothing to re-index
    db.execute(
        "INSERT INTO chunk_vecs(chunk_id, embedding) VALUES('a', ?)", (pack_vector([1, 0, 0, 0]),)
    )
    assert db.ensure_vec_table("m1", 4) is False  # unchanged
    assert db.ensure_vec_table("m2", 8) is True  # changed: caller must re-index
    assert db.query("SELECT 1 FROM chunk_vecs") == []
    assert db.get_meta("embed_dim") == "8"


def test_failed_migration_rolls_back(tmp_path, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    import scholardesk.storage.db as mod

    mdir = tmp_path / "mig"
    mdir.mkdir()
    (mdir / "0001_a.sql").write_text(
        "CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);\nCREATE TABLE a (x);"
    )
    (mdir / "0002_bad.sql").write_text("CREATE TABLE b (x);\nTHIS IS NOT SQL;")
    monkeypatch.setattr(mod, "MIGRATIONS_DIR", mdir)
    d = Database(tmp_path / "r.db")
    with pytest.raises(sqlite3.OperationalError):
        d.migrate()
    assert d.get_meta("schema_version") == "1"
    assert d.one("SELECT 1 FROM sqlite_master WHERE name='b'") is None
