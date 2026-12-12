"""Block types (IMPLEMENTATION §4.1). Every block type is registered in BLOCKS, so a new one (callout
variants, a new embed...) is one class with @BLOCKS.register("key"); renderers and the editor look blocks
up through the registry instead of switching on a fixed list."""

from __future__ import annotations

import re
import uuid
from typing import Annotated, Any, Literal, Protocol, Union, runtime_checkable

from pydantic import BaseModel, ConfigDict, Field

from scholardesk.registry import Registry, registry

CITE_MARKER = re.compile(r"\[@cite:([A-Za-z0-9_-]+)\]")
_MARKUP = re.compile(r"(\*\*|\*|`)")


def new_id() -> str:
    return uuid.uuid4().hex[:12]


def strip_markup(text: str) -> str:
    """RichText (**bold**, *italic*, `code`, [@cite:id]) as plain text, for word counts, search and diffs."""
    return _MARKUP.sub("", CITE_MARKER.sub("", text)).strip()


def cites_in(text: str) -> list[str]:
    return CITE_MARKER.findall(text)


@runtime_checkable
class BlockLike(Protocol):
    def plain_text(self) -> str: ...


class _Block(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(default_factory=new_id)

    def plain_text(self) -> str:
        return ""

    def rich_fields(self) -> list[str]:
        """Names of fields holding RichText (where [@cite:..] markers may appear)."""
        return []


BLOCKS: Registry[type[_Block]] = registry("block_types", protocol=BlockLike)


@BLOCKS.register("paragraph", label="Paragraph", writable=True)
class ParagraphBlock(_Block):
    type: Literal["paragraph"] = "paragraph"
    text: str = ""

    def plain_text(self) -> str:
        return strip_markup(self.text)


@BLOCKS.register("heading", label="Heading", writable=True)
class HeadingBlock(_Block):
    type: Literal["heading"] = "heading"
    level: Literal[1, 2, 3] = 2
    text: str = ""

    def plain_text(self) -> str:
        return strip_markup(self.text)


@BLOCKS.register("bullets", label="List", writable=True)
class BulletsBlock(_Block):
    type: Literal["bullets"] = "bullets"
    ordered: bool = False
    items: list[str] = Field(default_factory=list)

    def plain_text(self) -> str:
        return "\n".join(strip_markup(i) for i in self.items)


@BLOCKS.register("quote", label="Quote", writable=True)
class QuoteBlock(_Block):
    type: Literal["quote"] = "quote"
    text: str = ""
    source: str | None = None

    def plain_text(self) -> str:
        return strip_markup(self.text)


@BLOCKS.register("table", label="Table", writable=True)
class TableBlock(_Block):
    type: Literal["table"] = "table"
    caption: str | None = None
    header: list[str] = Field(default_factory=list)
    rows: list[list[str]] = Field(default_factory=list)

    def plain_text(self) -> str:
        return "\n".join(" | ".join(r) for r in [self.header, *self.rows])


class ChartSeries(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str
    values: list[float]


class ChartSpec(BaseModel):
    model_config = ConfigDict(extra="forbid")
    type: Literal["bar", "line", "pie", "scatter"] = "bar"
    title: str | None = None
    xLabel: str | None = None
    yLabel: str | None = None
    categories: list[str] = Field(default_factory=list)
    series: list[ChartSeries] = Field(default_factory=list)


@BLOCKS.register("chart", label="Chart", writable=True)
class ChartBlock(_Block):
    type: Literal["chart"] = "chart"
    caption: str | None = None
    chart: ChartSpec = Field(default_factory=ChartSpec)

    def plain_text(self) -> str:
        return (
            (self.caption or self.chart.title or "chart")
            + ": "
            + ", ".join(s.name for s in self.chart.series)
        )


@BLOCKS.register("diagram", label="Diagram (Mermaid)")
class DiagramBlock(_Block):
    type: Literal["diagram"] = "diagram"
    caption: str | None = None
    mermaid: str = ""

    def plain_text(self) -> str:
        return self.caption or "diagram"


@BLOCKS.register("image", label="Image")
class ImageBlock(_Block):
    type: Literal["image"] = "image"
    assetId: str = ""
    caption: str | None = None
    alt: str = ""

    def plain_text(self) -> str:
        return self.alt or self.caption or "image"


@BLOCKS.register("callout", label="Callout", writable=True)
class CalloutBlock(_Block):
    type: Literal["callout"] = "callout"
    variant: Literal["info", "warning", "tip"] = "info"
    text: str = ""

    def plain_text(self) -> str:
        return strip_markup(self.text)


@BLOCKS.register("equation", label="Equation", writable=True)
class EquationBlock(_Block):
    type: Literal["equation"] = "equation"
    latex: str = ""

    def plain_text(self) -> str:
        return self.latex


@BLOCKS.register("page_break", label="Page break")
class PageBreakBlock(_Block):
    type: Literal["page_break"] = "page_break"


def rich_text_fields(block: _Block) -> list[str]:
    """Which attributes of a block carry RichText. Declared per type so citation collection is generic."""
    return {
        "paragraph": ["text"],
        "heading": ["text"],
        "quote": ["text"],
        "callout": ["text"],
        "bullets": ["items"],
    }.get(getattr(block, "type", ""), [])


def block_text_with_markers(block: _Block) -> str:
    """All RichText of a block as one string, markers intact (used to find [@cite:..])."""
    out: list[str] = []
    for f in rich_text_fields(block):
        v: Any = getattr(block, f)
        out += v if isinstance(v, list) else [v]
    return "\n".join(out)


def build_block_union() -> Any:
    """The discriminated union of every registered block type. Rebuilt after plugins register new ones."""
    classes = tuple(e.obj for e in BLOCKS.entries())
    return Annotated[Union[classes], Field(discriminator="type")]  # noqa: UP007 - dynamic union
