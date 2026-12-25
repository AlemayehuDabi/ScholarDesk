"""Themes (IMPLEMENTATION §9.1). A theme is a data file of design tokens (theme.json); renderers read the
tokens, so a theme is shared by every format. THEMES is a registry: ship a theme by adding a directory with a
theme.json (the bundled ones, user brand kits from the data dir, or a plugin)."""

from __future__ import annotations

import json
import re
from pathlib import Path
from threading import Lock
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from scholardesk.errors import UserError
from scholardesk.registry import Registry, registry

BUNDLED = Path(__file__).resolve().parent
_HEX = re.compile(r"^#[0-9a-fA-F]{6}$")


class _M(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Callouts(_M):
    info: str
    warning: str
    tip: str


class Colors(_M):
    bg: str
    text: str
    muted: str
    accent: str
    accent2: str
    heading: str
    rule: str
    tableHeader: str
    tableHeaderText: str
    tableStripe: str
    codeBg: str
    callout: Callouts
    chart: list[str] = Field(min_length=6)


class Fonts(_M):
    body: str
    heading: str
    mono: str
    arabicBody: str
    arabicHeading: str


class Sizes(_M):
    body: float
    h1: float
    h2: float
    h3: float
    caption: float
    small: float
    lineHeight: float
    paragraphSpacing: float


class Page(_M):
    size: Literal["a4", "us-letter"] = "a4"
    margins: list[float] = Field(min_length=4, max_length=4)  # top, right, bottom, left (mm)
    columns: int = Field(default=1, ge=1, le=2)


class DocOptions(_M):
    coverPage: bool = False
    toc: bool = False
    numberedHeadings: bool = False
    headerFooter: bool = True
    headingStyle: Literal["plain", "rule", "bar"] = "rule"
    titleAlign: Literal["left", "center"] = "left"


class SlideOptions(_M):
    bg: str
    text: str
    title: str
    accent: str
    accentBar: Literal["left", "top", "none"] = "left"
    titleSize: float = 34
    bodySize: float = 24
    titleAlign: Literal["left", "center"] = "left"
    titleBlock: bool = False  # title on a full-width colour block (Bold Pitch)
    # D-024: decoration primitives. Every theme is drawn from the same few shapes, so a new look is data, not code.
    surface: str | None = None  # card and panel fill; None = colors.tableStripe
    decor: Literal[
        "none", "circle", "quarter", "band", "frame", "grid", "dots", "orbs", "rules"
    ] = "none"
    decorColor: str | None = None  # None = colors.accent2
    kicker: bool = False  # small numbered label above slide titles ("02")
    titleCase: Literal["none", "upper"] = "none"
    titleRule: bool = False  # short accent rule under titles
    radius: float = Field(default=8, ge=0, le=40)  # corner radius of cards and images, in points
    cardStyle: Literal["fill", "outline", "line"] = "fill"
    imageShape: Literal["rect", "rounded", "circle", "arch"] = "rect"
    scrim: float = Field(default=0.55, ge=0, le=0.9)  # darkening behind text on full-bleed images


class Theme(_M):
    id: str
    name: str
    description: str = ""
    bestFor: str = ""
    kinds: list[str] = Field(default_factory=list)
    colors: Colors
    fonts: Fonts
    sizes: Sizes
    page: Page
    doc: DocOptions
    slides: SlideOptions

    def color_values(self) -> list[str]:
        """Every field that must be a #rrggbb colour (checked by name, so a bad value cannot hide)."""
        c = self.colors
        out = [
            c.bg,
            c.text,
            c.muted,
            c.accent,
            c.accent2,
            c.heading,
            c.rule,
            c.tableHeader,
            c.tableHeaderText,
            c.tableStripe,
            c.codeBg,
            c.callout.info,
            c.callout.warning,
            c.callout.tip,
            *c.chart,
        ]
        sl = self.slides
        extra = [x for x in (sl.surface, sl.decorColor) if x is not None]
        return out + [sl.bg, sl.text, sl.title, sl.accent, *extra]

    def validate_colors(self) -> None:
        bad = [v for v in self.color_values() if not _HEX.match(v)]
        if bad:
            raise ValueError(f"theme {self.id}: invalid colour {bad[0]!r} (use #rrggbb)")


THEMES: Registry[Theme] = registry("themes")


def contrast_ratio(a: str, b: str) -> float:
    """WCAG contrast ratio of two #rrggbb colours."""

    def channel(c: float) -> float:
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4

    def lum(h: str) -> float:
        r, g, bl = (int(h[i : i + 2], 16) / 255 for i in (1, 3, 5))
        return float(0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(bl))

    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return float((la + 0.05) / (lb + 0.05))


def load_theme_file(path: Path) -> Theme:
    theme = Theme.model_validate(json.loads(path.read_text(encoding="utf-8")))
    theme.validate_colors()
    return theme


def register_theme_dir(root: Path, *, replace: bool = False) -> list[str]:
    """Register every <root>/<id>/theme.json. Returns the ids registered."""
    ids: list[str] = []
    if not root.is_dir():
        return ids
    for f in sorted(root.glob("*/theme.json")):
        t = load_theme_file(f)
        THEMES.register(t.id, t, replace=replace, label=t.name, bestFor=t.bestFor)
        ids.append(t.id)
    return ids


_LOADING = Lock()


def ensure_themes(extra_dir: Path | None = None) -> None:
    with _LOADING:  # the first requests of a session come at the same time; each needs all themes
        if "academic" not in THEMES:
            register_theme_dir(BUNDLED)
        if extra_dir is not None:
            register_theme_dir(extra_dir, replace=True)


def get_theme(theme_id: str, extra_dir: Path | None = None) -> Theme:
    ensure_themes(extra_dir)
    if theme_id not in THEMES:
        raise UserError(
            f"Unknown theme {theme_id!r}. Available: {', '.join(sorted(THEMES.keys()))}."
        )
    return THEMES.get(theme_id)
