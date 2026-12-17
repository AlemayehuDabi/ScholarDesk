"""Rebuild the bundled CJK and Devanagari fonts in backend/scholardesk/fonts (run by a maintainer).

Noto Sans CJK is ~32 MB for all regions, too big to ship. This cuts one static Regular per region
(SC, JP, KR) down to the characters in each country's standard legacy set (GB 2312, JIS X 0208, KS X 1001) plus
ASCII, punctuation, kana and fullwidth forms: ~2-3 MB per file and everyday text renders. Source fonts come from the
Noto project (SIL OFL 1.1), e.g. the `google-noto-sans-cjk-vf-fonts` package.

Usage: python scripts/build-cjk-fonts.py /path/to/NotoSansCJK-VF.ttc /path/to/NotoSansDevanagari[wght].ttf
"""

from __future__ import annotations

import shutil
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTCollection, TTFont
from fontTools.varLib import instancer

OUT = Path(__file__).resolve().parent.parent / "backend" / "scholardesk" / "fonts"


def legacy_chars(codec: str, lead: range, trail: range) -> set[int]:
    out: set[int] = set()
    for a in lead:
        for b in trail:
            try:
                s = bytes([a, b]).decode(codec)
            except UnicodeDecodeError:
                continue
            if len(s) == 1:
                out.add(ord(s))
    return out


COMMON = set(range(0x20, 0x7F)) | set(range(0xA0, 0x100)) | set(range(0x2000, 0x2070)) | set(range(0x3000, 0x3100)) | set(range(0xFF00, 0xFFF0))
REGIONS = {
    "SC": COMMON | legacy_chars("gb2312", range(0xA1, 0xF8), range(0xA1, 0xFF)),
    "JP": COMMON | legacy_chars("shift_jis", range(0x81, 0xEF), range(0x40, 0xFD)),
    "KR": COMMON | legacy_chars("euc_kr", range(0xA1, 0xFE), range(0xA1, 0xFF)) | set(range(0x3130, 0x3190)) | set(range(0xAC00, 0xD7A4)),
}


def mark_regular(font: TTFont, region: str) -> None:
    """Pinning the axis leaves the names and weight class of the thinnest master; say Regular/400 instead."""
    font["OS/2"].usWeightClass = 400
    names = {1: f"Noto Sans CJK {region}", 2: "Regular", 4: f"Noto Sans CJK {region} Regular",
             6: f"NotoSansCJK{region.lower()}-Regular"}
    for rec in list(font["name"].names):
        if rec.nameID in names:
            rec.string = names[rec.nameID]
        elif rec.nameID in (16, 17, 25):
            font["name"].names.remove(rec)


def build(collection: Path) -> None:
    """Subset first (the variable fonts hold ~65k glyphs), then pin the weight: much faster than the reverse."""
    for font in TTCollection(str(collection)).fonts:
        region = font["name"].getDebugName(1).rsplit(" ", 1)[-1]
        if region not in REGIONS:
            continue
        opts = subset.Options()
        opts.layout_features = ["*"]
        opts.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
        sub = subset.Subsetter(opts)
        sub.populate(unicodes=REGIONS[region])
        sub.subset(font)
        # Regular only: Typst picks the nearest weight, so bold headings still render (just not heavier).
        regular = instancer.instantiateVariableFont(font, {"wght": 400}, inplace=True)
        mark_regular(regular, region)
        target = OUT / f"NotoSansCJK{region}-Regular.otf"
        regular.save(target)
        print(target.name, round(target.stat().st_size / 1e6, 2), "MB", flush=True)


if __name__ == "__main__":
    build(Path(sys.argv[1]))
    shutil.copy(sys.argv[2], OUT / Path(sys.argv[2]).name)

