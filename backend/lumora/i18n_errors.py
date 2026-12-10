"""Error messages in the user's language. The backend raises English messages (readable in logs and tests);
at the edge (HTTP replies, job errors) they are translated from `catalog/errors.json`: exact messages first, then
patterns with parameters. A message with no translation is shown as written, never dropped."""

from __future__ import annotations

import json
import re
from functools import cache
from pathlib import Path
from typing import Any

CATALOG = Path(__file__).resolve().parent / "catalog" / "errors.json"


@cache
def _load() -> tuple[dict[str, dict[str, str]], list[tuple[re.Pattern[str], dict[str, str]]]]:
    data: dict[str, Any] = json.loads(CATALOG.read_text(encoding="utf-8"))
    return data["messages"], [(re.compile(p["re"], re.DOTALL), p) for p in data["patterns"]]


def translate(message: str, lang: str) -> str:
    if lang == "en" or not message:
        return message
    exact, patterns = _load()
    if (hit := exact.get(message)) and lang in hit:
        return hit[lang]
    for rx, p in patterns:
        m = rx.match(message)
        if m and lang in p:
            out = p[lang]
            for i, g in enumerate(m.groups(), 1):
                out = out.replace("{" + str(i) + "}", g)
            return out
    return message
