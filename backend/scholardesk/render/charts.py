"""Charts for DOCX/PDF/HTML: matplotlib styled with the theme (PPTX uses native charts instead)."""

from __future__ import annotations

import io
import math
import re
import threading
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib import font_manager  # noqa: E402

from scholardesk.docmodel.blocks import ChartSpec  # noqa: E402
from scholardesk.render.fonts import script_fonts  # noqa: E402
from scholardesk.themes import Theme  # noqa: E402

FONT_DIR = Path(__file__).resolve().parent.parent / "fonts"
_ARABIC = re.compile(r"[؀-ۿ]")
_registered = False
_drawing = threading.Lock()


def _register_fonts() -> None:
    global _registered
    if _registered:
        return
    for f in FONT_DIR.glob("*.ttf"):
        try:
            font_manager.fontManager.addfont(str(f))
        except Exception:  # noqa: BLE001 - a bad font file must not break rendering
            continue
    _registered = True


def shape(text: str) -> str:
    """Arabic text needs shaping and bidi reordering before matplotlib can draw it."""
    if not _ARABIC.search(text):
        return text
    try:
        import arabic_reshaper
        from bidi.algorithm import get_display

        return str(get_display(arabic_reshaper.reshape(text)))
    except Exception:  # noqa: BLE001
        return text


@dataclass(frozen=True)
class ChartStyle:
    """Colours and type for a chart that sits on a slide instead of a page (D-027)."""

    text: str
    muted: str
    rule: str
    bg: str
    size: float = 16.0  # points, at the figure's own size


def value_axis(spec: ChartSpec) -> tuple[float, float, float] | None:
    """(lowest, highest, step) of round numbers around the values, so every format shows the same scale."""
    values = [float(v) for s in spec.series for v in s.values if v is not None]
    if spec.type == "pie" or not values:
        return None
    lo, hi = min(values), max(values)
    if spec.type == "bar" or lo >= 0 and lo < hi * 0.5:
        lo, hi = min(0.0, lo), max(0.0, hi)
    span = (hi - lo) or abs(hi) or 1.0
    raw = span / 5
    base = 10 ** math.floor(math.log10(raw))
    step = next(m * base for m in (1, 2, 2.5, 5, 10) if m * base >= raw * 0.999)
    return math.floor(lo / step + 1e-9) * step, math.ceil(hi / step - 1e-9) * step, step


@lru_cache(maxsize=128)
def _drawn(
    theme: str,
    lang: str,
    chart: str,
    fmt: str,
    w: float,
    h: float,
    dpi: int,
    style: ChartStyle | None,
) -> bytes:
    """Drawing a chart takes about 0.2 s, and the canvas asks for the same one again after every keystroke."""
    renderer = ChartRenderer(Theme.model_validate_json(theme), lang)
    with (
        _drawing
    ):  # matplotlib's settings are global, and the canvas and an export may draw at the same time
        return renderer._draw(ChartSpec.model_validate_json(chart), fmt, w, h, dpi, style)


class ChartRenderer:
    def __init__(self, theme: Theme, lang: str = "en") -> None:
        _register_fonts()
        self.theme = theme
        self.lang = lang
        self.arabic = lang.startswith("ar")
        self.script_fonts = script_fonts(lang)

    def render(
        self,
        chart: ChartSpec | dict[str, Any],
        fmt: str = "png",
        width_in: float = 6.0,
        height_in: float = 3.3,
        dpi: int = 200,
        style: ChartStyle | None = None,
    ) -> bytes:
        spec = chart if isinstance(chart, ChartSpec) else ChartSpec.model_validate(chart)
        size = (round(width_in, 2), round(height_in, 2))
        return _drawn(
            self.theme.model_dump_json(), self.lang, spec.model_dump_json(), fmt, *size, dpi, style
        )

    def _draw(
        self, spec: ChartSpec, fmt: str, width_in: float, height_in: float, dpi: int,
        style: ChartStyle | None,
    ) -> bytes:  # fmt: skip
        c = self.theme.colors
        if style is not None:
            c = c.model_copy(
                update={
                    "text": style.text,
                    "heading": style.text,
                    "muted": style.muted,
                    "rule": style.rule,
                }
            )
        palette = c.chart
        family = [
            *([self.theme.fonts.arabicBody] if self.arabic else []),
            self.theme.fonts.body,
            self.theme.fonts.arabicBody,
            *self.script_fonts,
            "DejaVu Sans",
        ]
        with plt.rc_context(
            {
                "font.family": family,
                "font.size": style.size if style else 10.0,
                "text.color": c.text,
                "axes.labelcolor": c.text,
                "xtick.color": c.muted,
                "ytick.color": c.muted,
                "axes.edgecolor": c.rule,
                "figure.facecolor": c.bg if style is None else "none",
                "axes.facecolor": c.bg if style is None else "none",
                "svg.fonttype": "path",
                "svg.hashsalt": "scholardesk",  # deterministic element ids: same input, same bytes
            }
        ):
            fig, ax = plt.subplots(figsize=(width_in, height_in))
            cats = [shape(x) for x in spec.categories]
            series = spec.series
            if spec.type == "pie":
                vals = series[0].values if series else []
                ax.pie(
                    vals,
                    labels=cats[: len(vals)],
                    colors=palette[: len(vals)] * 3,
                    startangle=90,
                    wedgeprops={"edgecolor": c.bg if style is None else style.bg, "linewidth": 1.5},
                    textprops={"color": c.text},
                )
                ax.axis("equal")
            else:
                n = max(len(series), 1)
                x = list(range(len(cats)))
                width = (0.8 if style is None else min(0.8, 0.22 * n + 0.2)) / n
                for i, s in enumerate(series):
                    col = palette[i % len(palette)]
                    vals = s.values[: len(cats)]
                    label = shape(s.name)
                    if spec.type == "bar":
                        ax.bar(
                            [xi - width * n / 2 + width * (i + 0.5) for xi in x[: len(vals)]],
                            vals,
                            width=width * 0.92,
                            color=col,
                            label=label,
                        )
                    elif spec.type == "line":
                        ax.plot(
                            x[: len(vals)], vals, color=col, marker="o", linewidth=2, label=label
                        )
                    else:
                        ax.scatter(x[: len(vals)], vals, color=col, label=label, s=36)
                ax.set_xticks(x)
                ax.set_xticklabels(
                    cats,
                    rotation=0 if len(cats) < 8 else 35,
                    ha="center" if len(cats) < 8 else "right",
                )
                ax.spines[["top", "right"]].set_visible(False)
                ax.grid(axis="y", color=c.rule, alpha=0.5 if style is None else 1, linewidth=0.6)
                if style is not None and (scale := value_axis(spec)):
                    lo, hi, step = scale
                    ax.set_ylim(lo, hi + step * 0.04)
                    ax.set_yticks([lo + step * i for i in range(round((hi - lo) / step) + 1)])
                    ax.spines["left"].set_visible(False)
                    ax.tick_params(length=0)
                ax.set_axisbelow(True)
                if spec.xLabel:
                    ax.set_xlabel(shape(spec.xLabel))
                if spec.yLabel:
                    ax.set_ylabel(shape(spec.yLabel))
                if len(series) > 1 and style is None:
                    ax.legend(frameon=False, labelcolor=c.text)
                elif len(series) > 1:  # above the plot, so it never covers a bar
                    ax.legend(
                        frameon=False, labelcolor=c.text, loc="lower center", ncols=min(n, 4),
                        bbox_to_anchor=(0.5, 1.0), borderaxespad=0.6, borderpad=0,
                    )  # fmt: skip
            if spec.title and style is None:
                ax.set_title(shape(spec.title), color=c.heading)
            elif spec.title and style is not None:
                above = style.size * (2.5 if len(series) > 1 and spec.type != "pie" else 0.8)
                ax.set_title(
                    shape(spec.title), color=c.heading, fontsize=style.size * 1.1, pad=above
                )
            fig.tight_layout()
            buf = io.BytesIO()
            meta: dict[str, Any] = (
                {"Date": None} if fmt == "svg" else {"Software": None}
            )  # no timestamps: same input, same bytes
            fig.savefig(
                buf, format=fmt, dpi=dpi, facecolor=c.bg if style is None else "none", metadata=meta
            )
            plt.close(fig)
        return buf.getvalue()
