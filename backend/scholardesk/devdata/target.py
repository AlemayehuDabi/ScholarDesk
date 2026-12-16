"""Which data folder a dev-data command acts on, and the checks that make it safe to touch."""

from __future__ import annotations

import os
from collections.abc import Callable
from pathlib import Path

from scholardesk.api.app import build_context
from scholardesk.api.deps import AppContext
from scholardesk.config import Settings, default_data_dir

Log = Callable[[str], None]

BACKEND_NOTE = (
    "Reload the app afterwards (Ctrl+R in the browser, or restart the desktop app) so open pages refetch.\n"
    "Running this while the backend is up is safe for the database (SQLite WAL with a 5 s write timeout), but "
    "stopping the backend first gives the cleanest result."
)


class DevDataError(Exception):
    """A refusal with a message the person running the command can act on."""


def resolve_settings(data_dir: str | None) -> Settings:
    """The data folder from --data-dir, else SCHOLARDESK_DATA_DIR, else the app's default folder."""
    path = Path(data_dir).expanduser() if data_dir else default_data_dir()
    return Settings(data_dir=path.resolve())


def check_target(settings: Settings, *, init: bool = False) -> None:
    """Refuse anything that is not an unlocked, plain ScholarDesk data folder."""
    if settings.vault_path.exists() or settings.sealed_db_path.exists():
        raise DevDataError(
            "The encrypted vault is turned on for this data folder, so the data is sealed and cannot be changed "
            "from here. Turn the vault off in Settings > Encrypted vault first (or use a different --data-dir)."
        )
    if settings.db_path.exists():
        return
    folder = settings.data_dir
    if not init:
        raise DevDataError(
            f"{folder} does not look like a ScholarDesk data folder (no database at {settings.db_path}).\n"
            "Start the app once so it creates its data, point --data-dir at the right folder, "
            "or pass --init to create a fresh one."
        )
    if folder.exists() and any(folder.iterdir()):
        raise DevDataError(
            f"--init only works on a new or empty folder, and {folder} already has files in it."
        )


def open_context(settings: Settings) -> AppContext:
    """The same context the app builds at start-up (migrations, embedder, services), without the web server."""
    os.environ.setdefault("SCHOLARDESK_OLLAMA_URL", "")  # never probe for Ollama from a data tool
    return build_context(settings)


def close_context(ctx: AppContext) -> None:
    ctx.jobs.shutdown()
    ctx.services["models"].shutdown()
    ctx.services["vault"].shutdown()
    ctx.db.close()


def inside(path: Path, folder: Path) -> bool:
    """True when `path` is `folder` or lives under it (symlinks resolved), so deletes can never escape."""
    try:
        return Path(path).resolve().is_relative_to(folder.resolve())
    except OSError:
        return False
