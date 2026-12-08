"""Spike 5: do sqlcipher3 and sqlite-vec work together (encrypted vault)?"""
from __future__ import annotations

import os
import tempfile

import sqlite_vec

try:
    import sqlcipher3  # type: ignore[import-not-found]
except ImportError:
    print("SKIP: sqlcipher3 not installed (vault extra)")
    raise SystemExit(0)


def main() -> None:
    path = os.path.join(tempfile.mkdtemp(), "vault.db")
    db = sqlcipher3.connect(path)
    db.execute("PRAGMA key = 'correct horse battery staple'")
    db.execute("CREATE TABLE t (x TEXT)")
    db.execute("INSERT INTO t VALUES ('secret')")
    db.commit()
    db.close()
    raw = open(path, "rb").read(16)
    assert raw != b"SQLite format 3\x00", "file is not encrypted"
    db = sqlcipher3.connect(path)
    db.execute("PRAGMA key = 'correct horse battery staple'")
    assert db.execute("SELECT x FROM t").fetchone()[0] == "secret"
    try:
        db.enable_load_extension(True)
        sqlite_vec.load(db)
        db.enable_load_extension(False)
        ver = db.execute("SELECT vec_version()").fetchone()[0]
        print(f"OK: encrypted DB readable; sqlite-vec loaded into SQLCipher ({ver})")
    except Exception as e:  # noqa: BLE001
        print(f"PARTIAL: encryption works, sqlite-vec could not load into SQLCipher build: {e!r}")


if __name__ == "__main__":
    main()
