"""Remove all user content from a data folder so every screen shows its true empty state.

Deleted: library documents (rows, chunks, vectors, original files, page images), collections, highlights,
written documents with their versions and branches, chats, flashcard decks and reviews, quizzes and attempts,
research matrices and references, the fetch queue, projects, exported files and job history.

Kept: settings (unless --include-settings), downloaded models and the engine, installed knowledge packs, the
embedding model, project backups, and the database schema itself."""

from __future__ import annotations

import argparse
import contextlib
import shutil
import sqlite3
import sys
from pathlib import Path

from scholardesk.api.deps import AppContext
from scholardesk.api.schemas import AppSettings
from scholardesk.devdata.target import (
    BACKEND_NOTE,
    DevDataError,
    Log,
    check_target,
    close_context,
    inside,
    open_context,
    resolve_settings,
)
from scholardesk.ingest.pipeline import drop_chunks
from scholardesk.settings_store import save_app_settings

# (label shown to the person, table) in the order they are reported.
COUNTED: list[tuple[str, str]] = [
    ("library documents", "library_docs"),
    ("text passages (chunks)", "chunks"),
    ("highlights", "annotations"),
    ("collections", "collections"),
    ("written documents", "documents"),
    ("document versions", "doc_versions"),
    ("chats", "chats"),
    ("chat messages", "messages"),
    ("flashcard decks", "decks"),
    ("flashcards", "cards"),
    ("card reviews", "reviews"),
    ("quizzes", "quizzes"),
    ("quiz attempts", "attempts"),
    ("study plans", "study_plans"),
    ("literature matrices", "matrices"),
    ("references", "refs"),
    ("fetch queue items", "fetch_queue"),
    ("projects", "projects"),
    ("custom assistants", "assistants"),
    ("job history rows", "jobs"),
]
# Parents whose rows cascade to their children (documents -> versions, chats -> messages, ...).
TOP_LEVEL = [
    "documents",
    "chats",
    "decks",
    "quizzes",
    "study_plans",
    "matrices",
    "refs",
    "fetch_queue",
    "collections",
    "projects",
    "assistants",
    "jobs",
]
# Keys the app stores in the `meta` table per piece of user content. Everything else (schema_version,
# embed_model, embed_dim) is the app's own bookkeeping and stays.
META_PATTERNS = ("quiz:%", "tutor:%", "glossary:%", "devdata:%")


def _count(ctx: AppContext, table: str) -> int:
    try:
        row = ctx.db.one(f"SELECT COUNT(*) AS n FROM {table}")  # noqa: S608 - fixed table names above
    except sqlite3.OperationalError:
        return 0
    return int(row["n"]) if row else 0


def _folder_files(folder: Path) -> int:
    return sum(1 for p in folder.rglob("*") if p.is_file()) if folder.exists() else 0


def count_content(ctx: AppContext) -> dict[str, int]:
    """What `clear_content` would delete, by label."""
    counts = {label: _count(ctx, table) for label, table in COUNTED}
    ws = ctx.settings.workspace_dir
    counts["original files on disk"] = _folder_files(ws / "files" / "originals")
    counts["exported files"] = _folder_files(ws / "exports")
    return counts


def _remove_library_documents(ctx: AppContext) -> None:
    """Chunks and their vectors first (the vector table has no cascade), then the row, then the files."""
    data_dir = ctx.settings.data_dir
    derived = ctx.settings.workspace_dir / "files" / "derived"
    for row in ctx.db.query("SELECT id, file_path FROM library_docs"):
        drop_chunks(ctx, row["id"])
        ctx.db.execute("DELETE FROM library_docs WHERE id=?", (row["id"],))
        if row["file_path"]:
            for candidate in (Path(row["file_path"]), Path(str(row["file_path"]) + ".enc")):
                if inside(candidate, data_dir):  # never delete outside the data folder
                    candidate.unlink(missing_ok=True)
        if inside(derived / row["id"], data_dir):
            shutil.rmtree(derived / row["id"], ignore_errors=True)
    if ctx.db.vec_loaded:
        ctx.db.execute("DELETE FROM chunk_vecs")  # anything orphaned by an older bug


def _empty_folder(folder: Path, data_dir: Path) -> None:
    if not folder.exists() or not inside(folder, data_dir):
        return
    for child in folder.iterdir():
        if child.is_dir() and not child.is_symlink():
            shutil.rmtree(child, ignore_errors=True)
        else:
            child.unlink(missing_ok=True)


def clear_content(ctx: AppContext, *, include_settings: bool = False) -> dict[str, int]:
    """Delete all user content. Returns the counts that were removed."""
    removed = count_content(ctx)
    _remove_library_documents(ctx)
    with ctx.db.tx() as c:
        for table in TOP_LEVEL:
            c.execute(f"DELETE FROM {table}")  # noqa: S608 - fixed table names above
        for pattern in META_PATTERNS:
            c.execute("DELETE FROM meta WHERE key LIKE ?", (pattern,))
    # The originals and page images folders are managed entirely by the app (content-addressed copies), so they
    # are emptied directly: this also removes files whose stored path no longer matches, for example after the
    # data folder was moved. Exported files are derived from documents and go too. Backups are kept.
    for sub in (("files", "originals"), ("files", "derived"), ("exports",)):
        _empty_folder(ctx.settings.workspace_dir.joinpath(*sub), ctx.settings.data_dir)
    if include_settings:
        save_app_settings(ctx.settings, AppSettings())  # onboarding_done goes back to false
    with contextlib.suppress(
        sqlite3.OperationalError
    ):  # skipped quietly if a running app holds the file
        ctx.db.execute("VACUUM")  # give the freed space back
    return removed


def describe(counts: dict[str, int]) -> list[str]:
    lines = [f"  {n:>6}  {label}" for label, n in counts.items() if n]
    return lines or ["  (nothing to delete: this data folder has no user content)"]


def confirm(counts: dict[str, int], include_settings: bool, log: Log) -> bool:
    log("This will permanently delete:")
    for line in describe(counts):
        log(line)
    log(
        "Kept: models, the engine, knowledge packs, the embedding model, project backups"
        + ("" if include_settings else ", and your settings")
        + "."
    )
    if include_settings:
        log(
            "Also deleted: settings (language, theme, ...). The first-launch onboarding will show again."
        )
    if not sys.stdin.isatty():
        log("Not running in a terminal, so I cannot ask. Re-run with --yes to confirm.")
        return False
    return input("Type 'clear' to continue: ").strip().lower() == "clear"


def run(
    *,
    data_dir: str | None,
    include_settings: bool,
    assume_yes: bool,
    log: Log = print,
) -> int:
    settings = resolve_settings(data_dir)
    log(f"Data folder: {settings.data_dir}")
    check_target(settings)
    ctx = open_context(settings)
    try:
        counts = count_content(ctx)
        if not assume_yes and not confirm(counts, include_settings, log):
            log("Nothing was deleted.")
            return 1
        removed = clear_content(ctx, include_settings=include_settings)
    finally:
        close_context(ctx)
    log("Deleted:")
    for line in describe(removed):
        log(line)
    log(BACKEND_NOTE)
    return 0


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(
        prog="clear-data",
        description="Delete all user content from a ScholarDesk data folder so every page shows its empty state.",
        epilog=BACKEND_NOTE,
    )
    p.add_argument(
        "--data-dir",
        default=None,
        help="data folder (default: SCHOLARDESK_DATA_DIR, else the app's folder)",
    )
    p.add_argument(
        "--include-settings",
        action="store_true",
        help="also reset settings (onboarding shows again)",
    )
    p.add_argument("--yes", action="store_true", help="do not ask for confirmation")
    args = p.parse_args(argv)
    try:
        return run(
            data_dir=args.data_dir, include_settings=args.include_settings, assume_yes=args.yes
        )
    except DevDataError as exc:
        print(f"Refused: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
