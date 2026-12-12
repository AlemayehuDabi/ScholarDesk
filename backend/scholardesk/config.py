"""Runtime configuration. Everything is local; no network defaults."""

from __future__ import annotations

import os
import secrets
from dataclasses import dataclass, field
from pathlib import Path


def default_data_dir() -> Path:
    override = os.environ.get("SCHOLARDESK_DATA_DIR")
    if override:
        return Path(override)
    if os.name == "nt":
        base = Path(os.environ.get("APPDATA", Path.home() / "AppData" / "Roaming"))
    elif os.uname().sysname == "Darwin":
        base = Path.home() / "Library" / "Application Support"
    else:
        base = Path(os.environ.get("XDG_DATA_HOME", Path.home() / ".local" / "share"))
    return base / "ScholarDesk"


@dataclass(slots=True)
class Settings:
    data_dir: Path = field(default_factory=default_data_dir)
    token: str = field(
        default_factory=lambda: os.environ.get("SCHOLARDESK_TOKEN") or secrets.token_urlsafe(24)
    )
    host: str = "127.0.0.1"
    port: int = 0
    workspace_id: str = "default"
    # Base URL of an OpenAI-compatible server. Empty = not running yet.
    llm_base_url: str = ""
    llm_token: str = ""
    llama_server_path: str = ""
    # Ollama is offered as an alternative engine when detected. Empty string disables detection.
    ollama_url: str = field(
        default_factory=lambda: os.environ.get("SCHOLARDESK_OLLAMA_URL", "http://127.0.0.1:11434")
    )

    @property
    def workspace_dir(self) -> Path:
        return self.data_dir / "workspaces" / self.workspace_id

    @property
    def vault_path(self) -> Path:
        return self.data_dir / "vault.json"

    @property
    def vault_enabled(self) -> bool:
        return self.vault_path.exists()

    @property
    def runtime_dir(self) -> Path:
        """Where the decrypted working copy lives while the vault is unlocked (wiped on lock)."""
        return self.data_dir / "runtime" / self.workspace_id

    @property
    def sealed_db_path(self) -> Path:
        return self.workspace_dir / "scholardesk.db.sealed"

    @property
    def db_path(self) -> Path:
        """The live database: in the workspace normally, in the private runtime folder when a vault is on."""
        return (
            self.runtime_dir / "scholardesk.db"
            if self.vault_enabled
            else self.workspace_dir / "scholardesk.db"
        )

    @property
    def models_dir(self) -> Path:
        return self.data_dir / "models"

    @property
    def packs_dir(self) -> Path:
        return self.data_dir / "packs"

    @property
    def config_path(self) -> Path:
        return self.data_dir / "config.json"

    def ensure_dirs(self) -> None:
        for sub in ("files/originals", "files/derived", "exports", "backups"):
            (self.workspace_dir / sub).mkdir(parents=True, exist_ok=True)
        self.models_dir.mkdir(parents=True, exist_ok=True)
        self.packs_dir.mkdir(parents=True, exist_ok=True)
