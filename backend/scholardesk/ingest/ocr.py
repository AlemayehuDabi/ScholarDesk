"""OCR engines (registry). RapidOCR lives in an optional component (D-010): it is imported lazily and
the engine reports itself unavailable when the component is not installed, so text documents never need it."""

from __future__ import annotations

import io
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from scholardesk.config import Settings
from scholardesk.ingest.registry import OCR_ENGINES


@dataclass
class OcrLine:
    text: str
    box: tuple[float, float, float, float]  # normalised to the image (0..1)


def add_component_paths(settings: Settings) -> list[str]:
    """Make installed optional components importable: data_dir/components/<name>/site-packages."""
    added: list[str] = []
    root = settings.data_dir / "components"
    if root.is_dir():
        for sp in sorted(root.glob("*/site-packages")):
            if str(sp) not in sys.path:
                sys.path.insert(0, str(sp))
                added.append(str(sp))
    return added


@OCR_ENGINES.register("rapidocr", label="RapidOCR (offline)", priority=10, component="ocr")
class RapidOcrEngine:
    name = "rapidocr"

    def __init__(self) -> None:
        self._engine: Any | None = None

    @staticmethod
    def available() -> bool:
        try:
            import rapidocr_onnxruntime  # noqa: F401

            return True
        except Exception:  # noqa: BLE001 - missing component or broken native lib
            return False

    def ocr_image(self, png_bytes: bytes) -> list[OcrLine]:
        import numpy as np
        from PIL import Image

        if self._engine is None:
            from rapidocr_onnxruntime import RapidOCR

            self._engine = RapidOCR()
        img = Image.open(io.BytesIO(png_bytes)).convert("RGB")
        w, h = img.size
        result, _ = self._engine(np.array(img))
        lines: list[OcrLine] = []
        for pts, text, _score in result or []:
            xs, ys = [p[0] for p in pts], [p[1] for p in pts]
            lines.append(OcrLine(str(text), (min(xs) / w, min(ys) / h, max(xs) / w, max(ys) / h)))
        return lines


def get_ocr_engine() -> Any | None:
    """The best available OCR engine instance, or None."""
    for entry in OCR_ENGINES.entries():
        cls = entry.obj
        if cls.available():
            return cls()
    return None


def ocr_status() -> dict[str, Any]:
    return {
        "available": get_ocr_engine() is not None,
        "engines": [
            {"key": e.key, "label": e.label, "available": bool(e.obj.available())}
            for e in OCR_ENGINES.entries()
        ],
    }


def _unused(_: Path) -> None:  # keeps Path import for type consumers
    return None
