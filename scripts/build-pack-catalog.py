"""Rebuild backend/scholardesk/catalog/packs.json from the Kiwix download server (run by a maintainer, needs internet).

    python scripts/build-pack-catalog.py

Picks the newest build of each wanted pack, reads its size and published sha256. The app ships the result, so
users never need to reach the listing; if a URL later disappears the app says so and the pack can still be
imported from a file (USB)."""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import httpx

BASE = "https://download.kiwix.org/zim/wikipedia/"
OUT = Path(__file__).resolve().parent.parent / "backend" / "scholardesk" / "catalog" / "packs.json"
LANGS = {"en": "English", "fr": "Français", "ar": "العربية"}
# (slug, English label, description). `mini` editions hold the introduction of each article: small, no images.
WANTED = [
    ("top_mini", "Wikipedia essentials", "The most important articles (introductions only)."),
    ("medicine_mini", "Medicine and health", "Health, anatomy and medicine articles (introductions only)."),
    ("mathematics_mini", "Mathematics", "Mathematics articles (introductions only)."),
    ("physics_mini", "Physics", "Physics articles (introductions only)."),
    ("chemistry_mini", "Chemistry", "Chemistry articles (introductions only)."),
]


def main() -> int:
    with httpx.Client(timeout=60, follow_redirects=True) as http:
        listing = http.get(BASE).text
        packs = []
        for lang in LANGS:
            for slug, label, desc in WANTED:
                stem = f"wikipedia_{lang}_{slug}"
                found = sorted(set(re.findall(rf"{stem}_(\d{{4}}-\d{{2}})\.zim", listing)))
                if not found:
                    continue
                name = f"{stem}_{found[-1]}.zim"
                url = BASE + name
                head = http.head(url)
                size = int(head.headers.get("content-length", 0))
                sha = http.get(url + ".sha256").text.split()[0] if http.get(url + ".sha256").status_code == 200 else None
                packs.append(
                    {
                        "id": f"wikipedia-{lang}-{slug.replace('_mini', '').replace('_', '-')}",
                        "title": label,
                        "language": lang,
                        "language_name": LANGS[lang],
                        "description": desc,
                        "filename": name,
                        "url": url,
                        "size_bytes": size,
                        "sha256": sha,
                        "license": "CC BY-SA 4.0 (Wikipedia contributors)",
                        "license_url": "https://creativecommons.org/licenses/by-sa/4.0/",
                        "source": "Kiwix",
                    }
                )
                print(name, size, file=sys.stderr)
    OUT.write_text(json.dumps({"updated": found[-1] if packs else "", "packs": packs}, indent=2, ensure_ascii=False) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
