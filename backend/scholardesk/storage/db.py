"""SQLite access: WAL, sqlite-vec, FTS5, numbered migrations, single writer lock (D-002)."""

from __future__ import annotations

import contextlib
import re
import sqlite3
import struct
import threading
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from scholardesk.errors import UserError

MIGRATIONS_DIR = Path(__file__).parent / "migrations"
_NAME = re.compile(r"^(\d{4})_[a-z0-9_]+\.sql$")


def pack_vector(vec: Sequence[float]) -> bytes:
    return struct.pack(f"{len(vec)}f", *vec)


class DatabaseLocked(UserError):
    """The database is closed because the vault is locked."""


class Database:
    """One connection guarded by an RLock. SQLite is fast enough for a local single-user app and
    this keeps writes serialised without per-call connection churn."""

    def __init__(self, path: Path | str, *, connect: bool = True) -> None:
        self.path = str(path)
        self._lock = threading.RLock()
        self._conn: sqlite3.Connection | None = None
        self.vec_loaded = False
        if connect:
            self.open()

    @property
    def conn(self) -> sqlite3.Connection:
        c = self._conn
        if c is None:
            raise DatabaseLocked("The data is locked. Enter your passphrase to continue.")
        return c

    @property
    def is_open(self) -> bool:
        return self._conn is not None

    def open(self) -> None:
        """Connect (again). The path may have been changed in between (the vault moves the working copy)."""
        with self._lock:
            if self._conn is not None:
                return
            if self.path != ":memory:":
                Path(self.path).parent.mkdir(parents=True, exist_ok=True)
            self._conn = sqlite3.connect(self.path, check_same_thread=False, isolation_level=None)
            self._conn.row_factory = sqlite3.Row
            self.vec_loaded = self._load_vec()
            self._conn.execute("PRAGMA foreign_keys=ON")
            self._conn.execute("PRAGMA journal_mode=WAL")
            self._conn.execute("PRAGMA synchronous=NORMAL")
            self._conn.execute("PRAGMA busy_timeout=5000")

    def _load_vec(self) -> bool:
        try:
            import sqlite_vec

            self.conn.enable_load_extension(True)
            sqlite_vec.load(self.conn)
            self.conn.enable_load_extension(False)
            return True
        except Exception:  # extension loading can be disabled on some builds
            return False

    # -- query helpers ------------------------------------------------------------------
    @contextmanager
    def tx(self) -> Iterator[sqlite3.Connection]:
        with self._lock:
            self.conn.execute("BEGIN IMMEDIATE")
            try:
                yield self.conn
            except BaseException:
                self.conn.execute("ROLLBACK")
                raise
            else:
                self.conn.execute("COMMIT")

    def execute(self, sql: str, params: Sequence[Any] | dict[str, Any] = ()) -> sqlite3.Cursor:
        with self._lock:
            return self.conn.execute(sql, params)

    def query(self, sql: str, params: Sequence[Any] | dict[str, Any] = ()) -> list[sqlite3.Row]:
        with self._lock:
            return self.conn.execute(sql, params).fetchall()

    def one(self, sql: str, params: Sequence[Any] | dict[str, Any] = ()) -> sqlite3.Row | None:
        with self._lock:
            row: sqlite3.Row | None = self.conn.execute(sql, params).fetchone()
            return row

    def close(self) -> None:
        """Close the connection after folding the write-ahead log into the main file (so the file alone is
        the whole database). Safe to call twice."""
        with self._lock:
            if self._conn is None:
                return
            with contextlib.suppress(sqlite3.Error):
                self._conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
            self._conn.close()
            self._conn = None

    # -- meta & migrations --------------------------------------------------------------
    def get_meta(self, key: str, default: str | None = None) -> str | None:
        try:
            row = self.one("SELECT value FROM meta WHERE key=?", (key,))
        except sqlite3.OperationalError:
            return default
        return row["value"] if row else default

    def set_meta(self, key: str, value: str) -> None:
        self.execute(
            "INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (key, value),
        )

    def migrate(self) -> list[str]:
        """Apply pending numbered migrations. Returns the names applied."""
        applied: list[str] = []
        current = int(self.get_meta("schema_version", "0") or 0)
        files = sorted(p for p in MIGRATIONS_DIR.iterdir() if _NAME.match(p.name))
        for path in files:
            number = int(path.name[:4])
            if number <= current:
                continue
            with self._lock:
                # Statement-by-statement inside one transaction so a failed migration rolls back.
                self.conn.execute("BEGIN")
                try:
                    for stmt in _split_sql(path.read_text()):
                        self.conn.execute(stmt)
                    self.conn.execute(
                        "INSERT INTO meta(key,value) VALUES('schema_version',?) "
                        "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                        (str(number),),
                    )
                    self.conn.execute("COMMIT")
                except BaseException:
                    self.conn.execute("ROLLBACK")
                    raise
            applied.append(path.name)
        return applied

    # -- vectors (D-003) ----------------------------------------------------------------
    def ensure_vec_table(self, model_id: str, dim: int) -> bool:
        """Create/refresh chunk_vecs for the active embedding model.
        Returns True when the table was (re)created and a re-index is needed."""
        if not self.vec_loaded:
            return False
        cur_model, cur_dim = self.get_meta("embed_model"), self.get_meta("embed_dim")
        exists = self.one("SELECT 1 FROM sqlite_master WHERE name='chunk_vecs'") is not None
        if exists and cur_model == model_id and cur_dim == str(dim):
            return False
        with self._lock:
            self.conn.execute("DROP TABLE IF EXISTS chunk_vecs")
            self.conn.execute(
                f"CREATE VIRTUAL TABLE chunk_vecs USING vec0(chunk_id TEXT PRIMARY KEY, embedding FLOAT[{int(dim)}])"
            )
        self.set_meta("embed_model", model_id)
        self.set_meta("embed_dim", str(dim))
        return exists  # a fresh DB has nothing to re-index


def _split_sql(script: str) -> list[str]:
    """Split a migration into statements, keeping CREATE TRIGGER ... END; blocks whole."""
    out: list[str] = []
    buf: list[str] = []
    in_trigger = False
    for line in script.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("--"):
            continue
        buf.append(line)
        if stripped.upper().startswith("CREATE TRIGGER"):
            in_trigger = True
        if in_trigger:
            if stripped.upper().rstrip(";") == "END":
                out.append("\n".join(buf))
                buf, in_trigger = [], False
        elif stripped.endswith(";"):
            out.append("\n".join(buf))
            buf = []
    if buf:
        out.append("\n".join(buf))
    return out
