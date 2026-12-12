"""Model catalog: a data file shipped with the app and overridable from the data dir so the
list can be refreshed without a new release (IMPLEMENTATION §9.5)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, Field, computed_field

PACKAGED = Path(__file__).resolve().parent.parent / "catalog"


class ExtraFile(BaseModel):
    url: str
    filename: str
    sha256: str | None = None
    size_bytes: int = 0


class CatalogModel(BaseModel):
    id: str
    kind: Literal["chat", "embedding"] = "chat"
    name: str
    family: str = ""
    params: str = ""
    quant: str = ""
    file_url: str
    filename: str
    sha256: str | None = None
    size_bytes: int = 0
    context: int = 4096
    min_ram_gb: float = 4
    tier: Literal["lite", "standard", "pro"] = "lite"
    default_for_tier: bool = False
    license: str = ""
    license_url: str = ""
    chat_template_kwargs: dict[str, Any] = Field(default_factory=dict)
    languages: list[str] = Field(default_factory=list)
    verified: bool = False
    notes: str = ""
    extra_files: list[ExtraFile] = Field(default_factory=list)

    @computed_field  # type: ignore[prop-decorator]
    @property
    def size_gb(self) -> float:
        return self.size_bytes / 1024**3


def load_catalog(data_dir: Path, name: str = "models.json") -> list[CatalogModel]:
    override = data_dir / "catalog" / name
    path = override if override.exists() else PACKAGED / name
    raw = json.loads(path.read_text())
    return [CatalogModel.model_validate(m) for m in raw["models"]]
