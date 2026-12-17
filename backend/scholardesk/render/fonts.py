"""Font fallbacks for scripts the theme fonts do not cover (Chinese, Japanese, Korean, Hindi).

The PDF and chart renderers use only the bundled fonts (see `fonts/`), so a document in any language looks the
same on every computer. A document's own language picks the right regional CJK shapes first."""

from __future__ import annotations

from scholardesk.languages import resolve

_CJK = {"zh-Hans": "Noto Sans CJK SC", "ja": "Noto Sans CJK JP", "ko": "Noto Sans CJK KR"}
_DEVANAGARI = "Noto Sans Devanagari"


def script_fonts(lang: str) -> list[str]:
    """Fallback families for `lang`: its own script's font first, then the others (mixed-language text)."""
    own = resolve(lang)
    cjk = [_CJK[own]] if own in _CJK else []
    cjk += [f for code, f in _CJK.items() if code != own]
    devanagari = [_DEVANAGARI]
    return [*devanagari, *cjk] if own == "hi" else [*cjk, *devanagari]
