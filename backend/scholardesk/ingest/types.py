"""Shared ingestion types. Parsers produce a ParsedDoc; the chunker turns it into Chunks."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol, runtime_checkable

# A bounding box is normalised to the page: (x0, y0, x1, y1) in 0..1, origin top-left.
Box = tuple[float, float, float, float]


@dataclass
class Block:
    text: str
    page: int | None = None  # page (PDF/image) or slide number (PPTX); None for unpaginated formats
    bbox: Box | None = None
    heading_path: str = ""
    kind: str = "text"  # text | heading | table | notes


@dataclass
class ParsedDoc:
    title: str = ""
    blocks: list[Block] = field(default_factory=list)
    pages: int | None = None
    meta: dict[str, Any] = field(default_factory=dict)  # author, doi, year, ...
    warnings: list[str] = field(default_factory=list)
    paginated: bool = False
    unit: str = "section"  # what a "page" means: page | slide | section


@dataclass
class Chunk:
    ordinal: int
    text: str
    page_start: int | None
    page_end: int | None
    slide: int | None
    heading_path: str
    boxes: list[dict[str, Any]]  # [{"page": n, "box": [x0,y0,x1,y1]}]
    token_count: int


class OcrUnavailable(RuntimeError):
    """A page needs OCR but no OCR engine is installed (see D-010)."""


@dataclass
class ParseContext:
    ocr: Any | None = None  # an OcrEngine instance, if one is available
    progress: Any | None = None  # callable(fraction, message)

    def report(self, fraction: float, message: str = "") -> None:
        if self.progress:
            self.progress(fraction, message)


@runtime_checkable
class Parser(Protocol):
    def parse(self, path: Path, ctx: ParseContext) -> ParsedDoc: ...
