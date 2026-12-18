"""Charts for DOCX/PDF/HTML: matplotlib styled with the theme (PPTX uses native charts instead)."""

from __future__ import annotations

import io
import re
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


class ChartRenderer:
    def __init__(self, theme: Theme, lang: str = "en") -> None:
        _register_fonts()
        self.theme = theme
        self.arabic = lang.startswith("ar")
        self.script_fonts = script_fonts(lang)

    def render(
        self,
        chart: ChartSpec | dict[str, Any],
        fmt: str = "png",
        width_in: float = 6.0,
        height_in: float = 3.3,
        dpi: int = 200,
    ) -> bytes:
        spec = chart if isinstance(chart, ChartSpec) else ChartSpec.model_validate(chart)
        c = self.theme.colors
        palette = c.chart
        family = [
            self.theme.fonts.arabicBody if self.arabic else self.theme.fonts.body,
            self.theme.fonts.arabicBody,
            *self.script_fonts,
            "DejaVu Sans",
        ]
        with plt.rc_context(
            {
                "font.family": family,
                "text.color": c.text,
                "axes.labelcolor": c.text,
                "xtick.color": c.muted,
                "ytick.color": c.muted,
                "axes.edgecolor": c.rule,
                "figure.facecolor": c.bg,
                "axes.facecolor": c.bg,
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
                    wedgeprops={"edgecolor": c.bg, "linewidth": 1.5},
                    textprops={"color": c.text},
                )
                ax.axis("equal")
            else:
                n = max(len(series), 1)
                x = list(range(len(cats)))
                width = 0.8 / n
                for i, s in enumerate(series):
                    col = palette[i % len(palette)]
                    vals = s.values[: len(cats)]
                    label = shape(s.name)
                    if spec.type == "bar":
                        ax.bar(
                            [xi - 0.4 + width * (i + 0.5) for xi in x[: len(vals)]],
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
                ax.grid(axis="y", color=c.rule, alpha=0.5, linewidth=0.6)
                ax.set_axisbelow(True)
                if spec.xLabel:
                    ax.set_xlabel(shape(spec.xLabel))
                if spec.yLabel:
                    ax.set_ylabel(shape(spec.yLabel))
                if len(series) > 1:
                    ax.legend(frameon=False, labelcolor=c.text)
            if spec.title:
                ax.set_title(shape(spec.title), color=c.heading)
            fig.tight_layout()
            buf = io.BytesIO()
            meta: dict[str, Any] = (
                {"Date": None} if fmt == "svg" else {"Software": None}
            )  # no timestamps: same input, same bytes
            fig.savefig(buf, format=fmt, dpi=dpi, facecolor=c.bg, metadata=meta)
            plt.close(fig)
        return buf.getvalue()
