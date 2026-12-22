"""Project backup and restore (PRODUCT 4.7 / IMPLEMENTATION §6 Projects).

A backup is one zip: `manifest.json`, one `data/<table>.jsonl` per table with the project's rows, and the
original files of its library documents. It can be copied to a USB stick and restored on another machine.
Restore never overwrites anything: ids that already exist are given new ones (and every reference to them,
including ids stored inside JSON, is rewritten), and documents already in the library (same checksum) are
reused instead of duplicated."""

from __future__ import annotations

import base64
import json
import re
import shutil
import uuid
import zipfile
from pathlib import Path
from typing import Any

from scholardesk.api.deps import AppContext
from scholardesk.errors import UserError
from scholardesk.ingest.pipeline import _embed_chunks, originals_dir
from scholardesk.jobs.manager import JobContext, now_iso
from scholardesk.vault.files import plain_path, protect_existing

FORMAT = 1
# (table, how its rows are found for a project). Order matters: parents before children on restore.
PLAN: list[tuple[str, str]] = [
    ("collections", "SELECT * FROM collections WHERE project_id=:p"),
    (
        "library_docs",
        "SELECT DISTINCT d.* FROM library_docs d JOIN collection_docs cd ON cd.doc_id=d.id JOIN collections c ON c.id=cd.collection_id WHERE c.project_id=:p",
    ),
    (
        "collection_docs",
        "SELECT cd.* FROM collection_docs cd JOIN collections c ON c.id=cd.collection_id WHERE c.project_id=:p",
    ),
    (
        "chunks",
        "SELECT ch.* FROM chunks ch WHERE ch.doc_id IN (SELECT cd.doc_id FROM collection_docs cd JOIN collections c ON c.id=cd.collection_id WHERE c.project_id=:p) ORDER BY ch.doc_id, ch.ordinal",
    ),
    (
        "annotations",
        "SELECT a.* FROM annotations a WHERE a.doc_id IN (SELECT cd.doc_id FROM collection_docs cd JOIN collections c ON c.id=cd.collection_id WHERE c.project_id=:p)",
    ),
    ("documents", "SELECT * FROM documents WHERE project_id=:p"),
    (
        "doc_versions",
        "SELECT v.* FROM doc_versions v JOIN documents d ON d.id=v.doc_id WHERE d.project_id=:p ORDER BY v.doc_id, v.version",
    ),
    (
        "doc_assets",
        "SELECT a.* FROM doc_assets a JOIN documents d ON d.id=a.doc_id WHERE d.project_id=:p",
    ),
    (
        "doc_branches",
        "SELECT b.* FROM doc_branches b JOIN documents d ON d.id=b.doc_id WHERE d.project_id=:p",
    ),
    ("chats", "SELECT * FROM chats WHERE project_id=:p"),
    (
        "messages",
        "SELECT m.* FROM messages m JOIN chats c ON c.id=m.chat_id WHERE c.project_id=:p ORDER BY m.rowid",
    ),
    ("decks", "SELECT * FROM decks WHERE project_id=:p"),
    ("cards", "SELECT c.* FROM cards c JOIN decks d ON d.id=c.deck_id WHERE d.project_id=:p"),
    (
        "reviews",
        "SELECT r.* FROM reviews r JOIN cards c ON c.id=r.card_id JOIN decks d ON d.id=c.deck_id WHERE d.project_id=:p",
    ),
    ("quizzes", "SELECT * FROM quizzes WHERE project_id=:p"),
    (
        "attempts",
        "SELECT a.* FROM attempts a JOIN quizzes q ON q.id=a.quiz_id WHERE q.project_id=:p",
    ),
    ("study_plans", "SELECT * FROM study_plans WHERE project_id=:p"),
    ("matrices", "SELECT * FROM matrices WHERE project_id=:p"),
    ("refs", "SELECT * FROM refs WHERE project_id=:p"),
]
PRIMARY_KEYS = {
    "collections": ("id",),
    "library_docs": ("id",),
    "collection_docs": ("collection_id", "doc_id"),
    "chunks": ("id",),
    "annotations": ("id",),
    "documents": ("id",),
    "doc_versions": ("doc_id", "version"),
    "doc_assets": ("id",),
    "doc_branches": ("doc_id", "name"),
    "chats": ("id",),
    "messages": ("id",),
    "decks": ("id",),
    "cards": ("id",),
    "reviews": ("id",),
    "quizzes": ("id",),
    "attempts": ("id",),
    "study_plans": ("id",),
    "matrices": ("id",),
    "refs": ("id",),
}
ID_TABLES = (
    "collections",
    "library_docs",
    "chunks",
    "annotations",
    "documents",
    "doc_assets",
    "chats",
    "messages",
    "decks",
    "cards",
    "reviews",
    "quizzes",
    "attempts",
    "study_plans",
    "matrices",
    "refs",
)
_ID = re.compile(r"^[0-9a-f]{32}$")


class BackupError(UserError):
    pass


def _enc(v: Any) -> Any:
    return {"__b64": base64.b64encode(v).decode()} if isinstance(v, bytes) else v


def _dec(v: Any) -> Any:
    return base64.b64decode(v["__b64"]) if isinstance(v, dict) and "__b64" in v else v


def backups_dir(ctx: AppContext) -> Path:
    return ctx.settings.workspace_dir / "backups"


def _slug(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9]+", "-", name).strip("-").lower()[:40] or "project"


def backup(ctx: AppContext, job: JobContext, project_id: str) -> dict[str, Any]:
    proj = ctx.db.one("SELECT * FROM projects WHERE id=?", (project_id,))
    if proj is None:
        raise BackupError("That project does not exist.")
    out_dir = backups_dir(ctx)
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = now_iso().replace(":", "").replace("-", "")[:15]
    name = f"{_slug(proj['name'])}-{stamp}.scholardesk.zip"
    tmp = out_dir / (name + ".part")
    counts: dict[str, int] = {}
    files: list[Path] = []
    embedder = ctx.services["embedder"]
    try:
        with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as z:
            for n, (table, sql) in enumerate(PLAN):
                job.progress(0.02 + 0.6 * n / len(PLAN), f"Saving {table.replace('_', ' ')}")
                rows = [dict(r) for r in ctx.db.query(sql, {"p": project_id})]
                counts[table] = len(rows)
                if table in ("library_docs", "doc_assets"):
                    files += [plain_path(ctx, r["file_path"]) for r in rows if r.get("file_path")]
                    for r in rows:
                        r["file_path"] = Path(r["file_path"]).name if r.get("file_path") else None
                z.writestr(
                    f"data/{table}.jsonl",
                    "\n".join(
                        json.dumps({k: _enc(v) for k, v in r.items()}, ensure_ascii=False)
                        for r in rows
                    ),
                )
                if table == "chunks" and ctx.db.vec_loaded and rows:
                    vecs = []
                    ids = [r["id"] for r in rows]
                    for i in range(0, len(ids), 500):
                        part = ids[i : i + 500]
                        for v in ctx.db.query(
                            f"SELECT chunk_id, embedding FROM chunk_vecs WHERE chunk_id IN ({','.join('?' * len(part))})",
                            part,
                        ):
                            vecs.append(
                                {
                                    "chunk_id": v["chunk_id"],
                                    "embedding": _enc(bytes(v["embedding"])),
                                }
                            )
                    z.writestr("data/chunk_vecs.jsonl", "\n".join(json.dumps(v) for v in vecs))
            files = list(dict.fromkeys(files))  # the same picture can be used by several documents
            for i, f in enumerate(files):
                job.progress(
                    0.62 + 0.36 * i / max(1, len(files)), f"Adding file {i + 1} of {len(files)}"
                )
                if f.is_file():
                    z.write(f, f"files/{f.name}")
            z.writestr(
                "manifest.json",
                json.dumps(
                    {
                        "app": "scholardesk",
                        "format": FORMAT,
                        "schemaVersion": int(ctx.db.get_meta("schema_version", "0") or 0),
                        "createdAt": now_iso(),
                        "embedModel": embedder.model_id,
                        "embedDim": embedder.dim,
                        "project": {
                            "id": proj["id"],
                            "name": proj["name"],
                            "createdAt": proj["created_at"],
                        },
                        "counts": counts,
                    },
                    indent=2,
                ),
            )
        tmp.replace(out_dir / name)
    finally:
        tmp.unlink(missing_ok=True)
    job.progress(1.0, "Backup ready")
    return {"name": name, "bytes": (out_dir / name).stat().st_size, "counts": counts}


def list_backups(ctx: AppContext) -> list[dict[str, Any]]:
    out = []
    for f in sorted(
        backups_dir(ctx).glob("*.scholardesk.zip"), key=lambda p: p.stat().st_mtime, reverse=True
    ):
        try:
            with zipfile.ZipFile(f) as z:
                m = json.loads(z.read("manifest.json"))
            out.append(
                {
                    "name": f.name,
                    "bytes": f.stat().st_size,
                    "project": m["project"]["name"],
                    "createdAt": m["createdAt"],
                    "counts": m["counts"],
                }
            )
        except Exception:  # noqa: BLE001 - a half-written or foreign file is just not listed
            continue
    return out


def _read_rows(z: zipfile.ZipFile, name: str) -> list[dict[str, Any]]:
    try:
        raw = z.read(f"data/{name}.jsonl").decode("utf-8")
    except KeyError:
        return []
    return [
        {k: _dec(v) for k, v in json.loads(line).items()}
        for line in raw.splitlines()
        if line.strip()
    ]


def _replace_ids(value: Any, idmap: dict[str, str]) -> Any:
    if not idmap:
        return value
    if isinstance(value, str):
        # ids appear whole or embedded in JSON text; they are 32-char random hex, so replacing is safe
        for old, new in idmap.items():
            if old in value:
                value = value.replace(old, new)
        return value
    return value


def restore(ctx: AppContext, job: JobContext, source: Path) -> dict[str, Any]:
    if not source.is_file():
        raise BackupError("That backup file was not found.")
    try:
        z = zipfile.ZipFile(source)
        manifest = json.loads(z.read("manifest.json"))
    except (zipfile.BadZipFile, KeyError, json.JSONDecodeError) as exc:
        raise BackupError("This is not a ScholarDesk backup file, or it is damaged.") from exc
    with z:
        if manifest.get("app") != "scholardesk" or manifest.get("format") != FORMAT:
            raise BackupError(
                "This backup was made by a different version of ScholarDesk and cannot be read."
            )
        current = int(ctx.db.get_meta("schema_version", "0") or 0)
        if int(manifest.get("schemaVersion", 0)) > current:
            raise BackupError(
                "This backup is from a newer version of ScholarDesk. Update the app first."
            )
        data = {t: _read_rows(z, t) for t, _ in PLAN}
        vecs = _read_rows(z, "chunk_vecs")
        job.progress(0.1, "Checking what is already here")
        idmap: dict[str, str] = {}
        proj = manifest["project"]
        pid = proj["id"]
        renamed = ctx.db.one("SELECT 1 FROM projects WHERE id=?", (pid,)) is not None
        if renamed:
            idmap[pid] = uuid.uuid4().hex
        for table in ID_TABLES:
            if table == "library_docs":
                continue
            have = (
                {r["id"] for r in ctx.db.query(f"SELECT id FROM {table}")} if data[table] else set()
            )
            for r in data[table]:
                if r["id"] in have:
                    idmap[r["id"]] = uuid.uuid4().hex
        # library documents: reuse the one already in the library when the checksum matches
        reused: dict[str, str] = {}
        skip_chunks: set[str] = set()
        for r in data["library_docs"]:
            same = ctx.db.one("SELECT id FROM library_docs WHERE sha256=?", (r["sha256"],))
            if same:
                reused[r["id"]] = same["id"]
                idmap[r["id"]] = same["id"]
                existing = {
                    c["ordinal"]: c["id"]
                    for c in ctx.db.query(
                        "SELECT id, ordinal FROM chunks WHERE doc_id=?", (same["id"],)
                    )
                }
                for c in data["chunks"]:
                    if c["doc_id"] == r["id"]:
                        skip_chunks.add(c["id"])
                        if c["ordinal"] in existing:
                            idmap[c["id"]] = existing[c["ordinal"]]
            elif ctx.db.one("SELECT 1 FROM library_docs WHERE id=?", (r["id"],)):
                idmap[r["id"]] = uuid.uuid4().hex
        job.progress(0.2, "Restoring files")
        originals = originals_dir(ctx)
        originals.mkdir(parents=True, exist_ok=True)
        for r in data["library_docs"]:
            if r["id"] in reused or not r.get("file_path"):
                continue
            dest = originals / r["file_path"]
            if not dest.exists() and not dest.with_name(dest.name + ".enc").exists():
                try:
                    with z.open(f"files/{r['file_path']}") as src, dest.open("wb") as out:
                        shutil.copyfileobj(src, out)
                    protect_existing(ctx, dest)  # encrypted straight away when a vault is on
                except KeyError:
                    r["status"], r["error"] = "error", "The original file was not in the backup."
            r["file_path"] = str(dest)
        for r in data[
            "doc_assets"
        ]:  # pictures are named by checksum, so one already here is the same picture
            dest = originals / Path(r["file_path"]).name
            if not dest.exists() and not dest.with_name(dest.name + ".enc").exists():
                try:
                    with z.open(f"files/{dest.name}") as src, dest.open("wb") as out:
                        shutil.copyfileobj(src, out)
                    protect_existing(ctx, dest)
                except KeyError:
                    pass  # shown as a picture placeholder, like a picture that was deleted
            r["file_path"] = str(dest)
        emb = ctx.services["embedder"]
        same_model = (
            manifest.get("embedModel") == emb.model_id
            and manifest.get("embedDim", emb.dim) == emb.dim
        )
        job.progress(0.35, "Restoring your data")
        name = proj["name"] + (" (restored)" if renamed else "")
        new_chunks: list[tuple[str, str]] = []
        with ctx.db.tx() as con:
            con.execute(
                "INSERT INTO projects(id,name,created_at) VALUES(?,?,?)",
                (idmap.get(pid, pid), name, proj["createdAt"]),
            )
            for table, _ in PLAN:
                cols = [x["name"] for x in ctx.db.query(f"PRAGMA table_info({table})")]
                for r in data[table]:
                    if table == "library_docs" and r["id"] in reused:
                        continue
                    if table == "chunks" and r["id"] in skip_chunks:
                        continue
                    if table == "collection_docs" and ctx.db.one(
                        "SELECT 1 FROM collection_docs WHERE collection_id=? AND doc_id=?",
                        (
                            idmap.get(r["collection_id"], r["collection_id"]),
                            idmap.get(r["doc_id"], r["doc_id"]),
                        ),
                    ):
                        continue
                    row = {k: _replace_ids(v, idmap) for k, v in r.items() if k in cols}
                    if (
                        table
                        in (
                            "collections",
                            "documents",
                            "chats",
                            "decks",
                            "quizzes",
                            "study_plans",
                            "matrices",
                            "refs",
                        )
                        and "project_id" in row
                    ):
                        row["project_id"] = idmap.get(pid, pid)
                    if table == "documents":
                        row["id"] = idmap.get(r["id"], r["id"])
                    marks = ",".join("?" * len(row))
                    con.execute(
                        f"INSERT INTO {table}({','.join(row)}) VALUES({marks})", list(row.values())
                    )
                    if table == "chunks":
                        new_chunks.append((row["id"], row["text"]))
            if same_model:
                for v in vecs:
                    cid = idmap.get(v["chunk_id"], v["chunk_id"])
                    if v["chunk_id"] not in skip_chunks and ctx.db.vec_loaded:
                        con.execute(
                            "INSERT INTO chunk_vecs(chunk_id, embedding) VALUES(?,?)",
                            (cid, v["embedding"]),
                        )
    if (
        not same_model and new_chunks
    ):  # the backup was indexed with a different embedding model: index again
        _embed_chunks(ctx, job, new_chunks, 0.5, 0.98)
    job.progress(1.0, "Restored")
    return {
        "projectId": idmap.get(pid, pid),
        "name": name,
        "renamed": renamed,
        "documentsReused": len(reused),
        "counts": {t: len(rows) for t, rows in data.items()},
        "reindexed": bool(not same_model and new_chunks),
    }
