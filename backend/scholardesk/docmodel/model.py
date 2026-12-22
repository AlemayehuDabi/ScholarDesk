"""The Document model (IMPLEMENTATION §4). Generated and edited documents are stored as Document JSON;
renderers turn it into files and the LLM only ever produces schema-validated pieces of it."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, field_validator

from scholardesk.docmodel import blocks as _blocks
from scholardesk.docmodel.blocks import (  # noqa: F401  (re-exported)
    BLOCKS,
    CalloutBlock,
    ChartBlock,
    DiagramBlock,
    EquationBlock,
    HeadingBlock,
    ImageBlock,
    PageBreakBlock,
    ParagraphBlock,
    QuoteBlock,
    TableBlock,
    new_id,
)

DocKind = Literal[
    "report",
    "essay",
    "slides",
    "cv",
    "letter",
    "notes",
    "lesson_plan",
    "proposal",
    "minutes",
    "custom",
]
SlideLayout = Literal[
    "title",
    "title_bullets",
    "two_column",
    "image_text",
    "chart",
    "quote",
    "section_header",
    "table",
    # D-024: layouts that templates use; renderers read their content from the blocks (render/layouts.py)
    "agenda",
    "statement",
    "big_number",
    "kpis",
    "steps",
    "cards",
    "timeline",
    "image_full",
    "gallery",
    "closing",
]
SectionStatus = Literal["outline", "generating", "done"]

if (
    TYPE_CHECKING
):  # static checkers see the built-in union; at runtime the union comes from the registry
    Block = (
        ParagraphBlock
        | HeadingBlock
        | _blocks.BulletsBlock
        | QuoteBlock
        | TableBlock
        | ChartBlock
        | DiagramBlock
        | ImageBlock
        | CalloutBlock
        | EquationBlock
        | PageBreakBlock
    )
else:
    Block = Any  # validated late through the block registry (see Section._parse_blocks)


def now_iso() -> str:
    return datetime.now(UTC).isoformat()


class DocSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    citationStyle: Literal["apa", "mla", "ieee", "harvard"] | None = None
    readingLevel: Literal["school", "undergrad", "graduate", "expert"] | None = None
    tone: Literal["neutral", "formal", "friendly", "persuasive"] | None = None
    targetWords: int | None = Field(default=None, ge=50, le=100000)
    slideCount: int | None = Field(default=None, ge=1, le=100)


class Section(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(default_factory=new_id)
    title: str = ""
    level: Literal[1, 2, 3] = 1
    layout: SlideLayout | None = None  # slides only
    blocks: list[Block] = Field(default_factory=list)
    notes: str | None = None  # speaker notes (slides)
    status: SectionStatus = "outline"
    intent: str = ""  # one line on what this section should cover (outline); guides generation

    @field_validator("blocks", mode="before")
    @classmethod
    def _parse_blocks(cls, value: Any) -> Any:
        """Validate each block through the live registry, so block types registered later (plugins) are
        accepted without rebuilding the model."""
        if not isinstance(value, list):
            return value
        return [parse_block(b) if isinstance(b, dict) else b for b in value]


class CitationRef(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str
    libraryDocId: str | None = None
    csl: dict[str, Any] = Field(default_factory=dict)


class Document(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(default_factory=new_id)
    kind: DocKind = "report"
    title: str = "Untitled"
    subtitle: str | None = None
    authors: list[str] | None = None
    language: str = "en"
    themeId: str = "academic"
    settings: DocSettings = Field(default_factory=DocSettings)
    sections: list[Section] = Field(default_factory=list)
    bibliography: list[CitationRef] = Field(default_factory=list)
    version: int = 1
    updatedAt: str = Field(default_factory=now_iso)

    # -- helpers used across the backend ------------------------------------------------------------
    def section(self, section_id: str) -> Section | None:
        return next((s for s in self.sections if s.id == section_id), None)

    def all_block_ids(self) -> list[str]:
        return [b.id for s in self.sections for b in s.blocks]

    def word_count(self) -> int:
        return sum(len(b.plain_text().split()) for s in self.sections for b in s.blocks)

    def default_theme(self) -> str:
        return {"slides": "bold-pitch", "cv": "resume", "lesson_plan": "teacher"}.get(
            self.kind, self.themeId
        )


def refresh_models() -> None:
    """Forget the cached block validator (the next parse picks up newly registered block types)."""
    global _BLOCK_ADAPTER
    _BLOCK_ADAPTER = None


_BLOCK_ADAPTER: TypeAdapter[Any] | None = None
_BLOCK_KEYS: tuple[str, ...] = ()


def parse_block(data: dict[str, Any]) -> Any:
    """Validate one block dict against the registered block types."""
    global _BLOCK_ADAPTER, _BLOCK_KEYS
    keys = tuple(BLOCKS.keys())
    if _BLOCK_ADAPTER is None or keys != _BLOCK_KEYS:
        _BLOCK_ADAPTER = TypeAdapter(_blocks.build_block_union())
        _BLOCK_KEYS = keys
    return _BLOCK_ADAPTER.validate_python(data)
