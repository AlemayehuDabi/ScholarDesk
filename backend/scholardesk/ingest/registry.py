"""Parser and OCR registries. Adding a file format = one module in scholardesk/ingest/parsers/ with
@PARSERS.register("name", exts=(...), mimes=(...)). Adding an OCR engine = one class in scholardesk/ingest/ocr.py."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from scholardesk.registry import Registry, registry

PARSERS: Registry[Any] = registry("parsers")
OCR_ENGINES: Registry[Any] = registry("ocr_engines")

MIME_BY_EXT = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".epub": "application/epub+zip",
    ".txt": "text/plain",
    ".md": "text/markdown",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
}


def find_parser(path: Path) -> tuple[str, Any] | None:
    PARSERS.autodiscover("scholardesk.ingest.parsers")
    entry = PARSERS.best(ext=path.suffix.lower())
    return (entry.key, entry.obj) if entry else None


def supported_extensions() -> list[str]:
    PARSERS.autodiscover("scholardesk.ingest.parsers")
    return sorted({e for ent in PARSERS.entries() for e in ent.meta.get("exts", ())})
