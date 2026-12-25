"""How wide and tall text will be on a slide, measured with the bundled fonts (D-027).

Every renderer gets its text sizes from here, so a slide wraps the same way on the canvas, in PDF, on the web and
in PowerPoint. Widths add up single characters: joined scripts (Arabic, Hindi) come out slightly too wide, never
too narrow, which is the safe side when the question is "does it fit?"."""

from __future__ import annotations

import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

from PIL import ImageFont

from scholardesk.render.richtext import parse_inline
from scholardesk.themes import Theme

FONT_DIR = Path(__file__).resolve().parent.parent / "fonts"
# Fonts the canvas loads from the app, so a slide looks the same on a computer that does not have them installed.
SCRIPT_FILES = {
    "zh": ("Noto Sans CJK SC", "NotoSansCJKSC-Regular.otf"),
    "ja": ("Noto Sans CJK JP", "NotoSansCJKJP-Regular.otf"),
    "ko": ("Noto Sans CJK KR", "NotoSansCJKKR-Regular.otf"),
}
_ITALIC = {"Noto Sans": "NotoSans-Italic[wght].ttf", "Noto Serif": "NotoSerif-Italic[wght].ttf"}
_FILES = {
    "Noto Sans": "NotoSans[wght].ttf",
    "Noto Serif": "NotoSerif[wght].ttf",
    "Noto Naskh Arabic": "NotoNaskhArabic[wght].ttf",
    "Noto Sans Arabic": "NotoSansArabic[wght].ttf",
    "Noto Sans Devanagari": "NotoSansDevanagari[wght].ttf",
}
_UNIT = 1000
# Characters that may start a new line without a space before them (Chinese, Japanese, Korean).
_CJK = "\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef"
_WORDS = re.compile(rf"[{_CJK}]|[^\s{_CJK}]+|\s+")
# Inside a word a line may also break after a hyphen before a letter ("two-photon") and after a dash.
_JOINTS = re.compile(r"(?<=\w-)(?=[^\W\d])|(?<=[–—])(?=\S)")


def _pieces(text: str) -> list[str]:
    return [part for word in _WORDS.findall(text) for part in _JOINTS.split(word) if part]


@lru_cache(maxsize=16)
def _font(family: str, bold: bool) -> Any:
    font = ImageFont.truetype(
        str(FONT_DIR / _FILES.get(family, _FILES["Noto Sans"])),
        _UNIT,
        layout_engine=ImageFont.Layout.BASIC,
    )
    font.set_variation_by_axes([700 if bold else 400])
    return font


@lru_cache(maxsize=8192)
def _advance(family: str, bold: bool, ch: str) -> float:
    return float(_font(family, bold).getlength(ch)) / _UNIT


@lru_cache(maxsize=16)
def natural_height(family: str) -> float:
    """The font's own line height in em (what "100 %" line spacing means in PowerPoint)."""
    asc, desc = _font(family, False).getmetrics()
    return float(asc + desc) / _UNIT


@lru_cache(maxsize=16)
def ascent(family: str) -> float:
    return float(_font(family, False).getmetrics()[0]) / _UNIT


def font_files(theme: Theme, language: str) -> list[tuple[str, str, bool]]:
    """(family, file, italic) of the bundled fonts a slide of this theme and language is set in."""
    f, lang = theme.fonts, language.split("-")[0].lower()
    families = [f.body, f.heading]
    if lang in ("ar", "fa", "ur", "he"):
        families += [f.arabicBody, f.arabicHeading]
    if lang == "hi":
        families.append("Noto Sans Devanagari")
    out = [(name, _FILES[name], False) for name in dict.fromkeys(families) if name in _FILES]
    out += [(name, _ITALIC[name], True) for name in dict.fromkeys(families) if name in _ITALIC]
    if lang in SCRIPT_FILES:
        out.append((*SCRIPT_FILES[lang], False))
    return out


def isolate(text: str) -> str:
    """Keep a Latin label such as "3-PGA" in its own order inside right-to-left text."""
    latin = any("a" <= c.lower() <= "z" for c in text)
    return f"\u200e{text}\u200e" if latin and not re.search("[\u0590-\u08ff]", text) else text


@dataclass
class Fit:
    size: float  # points
    gap: float  # space between paragraphs, em
    height: float  # inches used at that size and gap
    ok: bool  # False: it does not fit even at the smallest size


class Ruler:
    """Text measurements for one theme and language."""

    def __init__(self, theme: Theme, language: str, citations: Any = None) -> None:
        f = theme.fonts
        self.lang = language.split("-")[0].lower()
        self.arabic = self.lang in ("ar", "fa", "ur", "he")
        self.body = f.arabicBody if self.arabic else f.body
        self.heading = f.arabicHeading if self.arabic else f.heading
        self._latin = {False: f.body, True: f.heading}
        self._arabic = {False: f.arabicBody, True: f.arabicHeading}
        self.citations = citations
        tall, wide = self.arabic or self.lang == "hi", self.lang in ("zh", "ja", "ko")
        self.lh = 1.55 if tall else 1.4 if wide else 1.25  # line height, em
        self.lh_head = 1.4 if tall else 1.25 if wide else 1.1

    def _char(self, ch: str, heading: bool, bold: bool) -> float:
        o = ord(ch)
        if (
            o >= 0x2E80 and not 0xFB50 <= o <= 0xFEFF
        ):  # CJK is square; Arabic presentation forms are not
            return 1.0
        if 0x0600 <= o <= 0x08FF or 0xFB50 <= o <= 0xFEFF:
            return _advance(self._arabic[heading], bold, ch)
        if 0x0900 <= o <= 0x097F:
            return _advance("Noto Sans Devanagari", bold, ch)
        return _advance(self._latin[heading], bold, ch)

    def width(self, text: str, *, heading: bool = False, bold: bool = False) -> float:
        """Width in em, ignoring any inline markup."""
        return sum(self._char(c, heading, bold) for c in text)

    def _runs(self, text: str, bold: bool) -> list[tuple[str, bool]]:
        out = []
        for r in parse_inline(text):
            shown = r.text
            if r.cite:
                shown = (
                    self.citations.cite(r.cite) if self.citations is not None else "(Author, 2000)"
                )
            out.append((shown, bold or r.bold))
        return out

    def plain_width(self, text: str, *, heading: bool = False, bold: bool = False) -> float:
        return sum(self.width(t, heading=heading, bold=b) for t, b in self._runs(text, bold))

    def longest_word(self, text: str, *, heading: bool = False, bold: bool = False) -> float:
        """Width in em of the widest part that cannot be broken over two lines."""
        parts = [(w, b) for t, b in self._runs(text, bold) for w in _pieces(t)]
        return max((self.width(w, heading=heading, bold=b) for w, b in parts), default=0.0)

    def lines(
        self, text: str, size: float, w: float, *, heading: bool = False, bold: bool = False
    ) -> int:
        """Lines `text` takes at `size` points in a box `w` inches wide."""
        return self.wrap(text, size, w, heading=heading, bold=bold)[0]

    def wrap(
        self, text: str, size: float, w: float, *, heading: bool = False, bold: bool = False
    ) -> tuple[int, float]:
        """(lines, how full the last line is from 0 to 1)."""
        room = max(1.0, w * 72 / size * 0.985)
        total, last = 0, 1.0
        for line in (text or " ").split("\n"):
            n, x, space = 1, 0.0, 0.0
            for t, b in self._runs(line, bold):
                for word in _pieces(t):
                    adv = self.width(word, heading=heading, bold=b)
                    if word.isspace():
                        space = adv
                        continue
                    if x > 0 and x + space + adv > room:
                        n, x, space = n + 1, 0.0, 0.0
                    x += space + adv
                    space = 0.0
                    while x > room:  # one word longer than the line
                        n, x = n + 1, x - room
            total, last = total + n, x / room
        return total, last
