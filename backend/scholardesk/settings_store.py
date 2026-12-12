"""Reading and writing config.json (the user's settings)."""

from __future__ import annotations

from scholardesk.api.schemas import AppSettings
from scholardesk.config import Settings


def load_app_settings(settings: Settings) -> AppSettings:
    path = settings.config_path
    if path.exists():
        try:
            return AppSettings.model_validate_json(path.read_text())
        except Exception:  # corrupt file: defaults beat crashing on boot
            return AppSettings()
    return AppSettings()


def save_app_settings(settings: Settings, value: AppSettings) -> None:
    settings.config_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = settings.config_path.with_suffix(".tmp")
    tmp.write_text(value.model_dump_json(indent=2))
    tmp.replace(settings.config_path)
