"""Update check (opt-in, manual): asks the releases page for `latest.json` and says whether a newer version
exists. It never downloads or installs anything; the user opens the download page."""

from __future__ import annotations

import os
import re
from typing import Any

import httpx

from scholardesk import __version__
from scholardesk.api.deps import AppContext
from scholardesk.errors import UserError

UPDATE_URL = os.environ.get(
    "SCHOLARDESK_UPDATE_URL",
    "https://github.com/scholardesk-app/scholardesk/releases/latest/download/latest.json",
)


class UpdateError(UserError):
    pass


def parse_version(v: str) -> tuple[int, ...]:
    return tuple(int(x) for x in re.findall(r"\d+", v.split("-")[0])[:4]) or (0,)


def is_newer(latest: str, current: str) -> bool:
    return parse_version(latest) > parse_version(current)


def check(ctx: AppContext) -> dict[str, Any]:
    try:
        with ctx.services["gate"].client(
            "download",
            user_initiated=True,
            timeout=10.0,
            transport=ctx.services.get("update_transport"),
        ) as http:
            r = http.get(UPDATE_URL)
    except httpx.HTTPError as exc:
        raise UpdateError("Could not reach the update server. Check your connection.") from exc
    if r.status_code != 200:
        raise UpdateError("The update server did not answer as expected.")
    try:
        data = r.json()
        latest = str(data["version"])
    except (ValueError, KeyError) as exc:
        raise UpdateError("The update information was not understood.") from exc
    return {
        "current": __version__,
        "latest": latest,
        "available": is_newer(latest, __version__),
        "notes": str(data.get("notes", ""))[:2000],
        "url": str(data.get("url", "")),
    }
