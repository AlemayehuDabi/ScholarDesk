"""Installed packs: catalog, download, import from a file (USB), remove."""

from __future__ import annotations

import json
import re
import shutil
from collections.abc import Callable
from pathlib import Path
from typing import Any

from scholardesk.api.deps import AppContext
from scholardesk.jobs.manager import JobContext
from scholardesk.models.download import download_file, sha256_file
from scholardesk.packs import zim
from scholardesk.packs.zim import PackError

CATALOG = Path(__file__).resolve().parent.parent / "catalog" / "packs.json"
DISK_MARGIN = 1.1


def catalog() -> list[dict[str, Any]]:
    data = json.loads(CATALOG.read_text(encoding="utf-8"))
    return list(data["packs"])


def _slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", Path(name).stem.lower()).strip("-") or "pack"


def pack_id_for(filename: str) -> str:
    """Catalog packs keep their catalog id; anything else (imported) gets an id from its file name."""
    for p in catalog():
        if p["filename"] == filename:
            return str(p["id"])
    return "local-" + _slug(filename)


def installed(ctx: AppContext) -> list[dict[str, Any]]:
    out = []
    for f in sorted(ctx.settings.packs_dir.glob("*.zim")):
        try:
            meta = zim.metadata(f)
        except PackError:
            out.append(
                {
                    "id": pack_id_for(f.name),
                    "filename": f.name,
                    "title": f.name,
                    "broken": True,
                    "sizeBytes": f.stat().st_size,
                }
            )
            continue
        pid = pack_id_for(f.name)
        cat = next((p for p in catalog() if p["id"] == pid), None)
        out.append(
            {
                "id": pid,
                "filename": f.name,
                "title": (cat or {}).get("title") or meta["title"] or f.stem,
                "language": (cat or {}).get("language") or meta["language"],
                "description": (cat or {}).get("description") or meta["description"],
                "articles": meta["articles"],
                "fullText": meta["fulltext"],
                "sizeBytes": f.stat().st_size,
                "broken": False,
            }
        )
    return out


def catalog_view(ctx: AppContext) -> list[dict[str, Any]]:
    have = {p["id"] for p in installed(ctx)}
    free = shutil.disk_usage(ctx.settings.packs_dir).free
    return [
        {**p, "installed": p["id"] in have, "fits": free >= p["size_bytes"] * DISK_MARGIN}
        for p in catalog()
    ]


def path_of(ctx: AppContext, pack_id: str) -> Path:
    for p in installed(ctx):
        if p["id"] == pack_id and not p.get("broken"):
            return Path(ctx.settings.packs_dir / p["filename"])
    raise PackError("That knowledge pack is not installed.")


def download(ctx: AppContext, job: JobContext, pack_id: str) -> dict[str, Any]:
    entry = next((p for p in catalog() if p["id"] == pack_id), None)
    if entry is None:
        raise PackError("Unknown knowledge pack.")
    dest = ctx.settings.packs_dir / entry["filename"]
    if dest.exists():
        return {"packId": pack_id, "alreadyInstalled": True}
    free = shutil.disk_usage(ctx.settings.packs_dir).free
    if free < entry["size_bytes"] * DISK_MARGIN:
        need = entry["size_bytes"] / 1e9
        raise PackError(f"Not enough free disk space: this pack needs about {need:.1f} GB.")
    job.progress(0.01, f"Downloading {entry['title']}")

    def on_progress(done: int, total: int) -> None:
        job.progress(
            0.02 + 0.9 * (done / total if total else 0.0),
            f"{done / 1e6:.0f} of {total / 1e6:.0f} MB",
        )

    with ctx.services["gate"].client(
        "download",
        user_initiated=True,
        timeout=60.0,
        transport=ctx.services.get("download_transport"),  # tests inject a fake server here
    ) as http:
        download_file(
            http,
            entry["url"],
            dest,
            expected_sha256=entry.get("sha256"),
            on_progress=on_progress,
            should_cancel=lambda: job.cancelled,
        )
    job.progress(0.96, "Checking the pack")
    try:
        zim.metadata(dest)
    except PackError:
        dest.unlink(missing_ok=True)
        raise
    job.progress(1.0, "Installed")
    return {"packId": pack_id, "alreadyInstalled": False}


def import_file(ctx: AppContext, job: JobContext, src: Path) -> dict[str, Any]:
    """Copy a .zim from a USB stick or another folder into the packs folder."""
    if not src.is_file() or src.suffix.lower() != ".zim":
        raise PackError("Choose a .zim file.")
    zim.metadata(src)  # raises PackError if it is not a valid pack
    dest = ctx.settings.packs_dir / src.name
    if dest.exists():
        raise PackError("A pack with this file name is already installed.")
    free = shutil.disk_usage(ctx.settings.packs_dir).free
    if free < src.stat().st_size * DISK_MARGIN:
        raise PackError("Not enough free disk space for this file.")
    tmp = dest.with_name(dest.name + ".part")
    total = src.stat().st_size
    done = 0
    try:
        with src.open("rb") as fi, tmp.open("wb") as fo:
            while block := fi.read(1 << 20):
                fo.write(block)
                done += len(block)
                job.progress(
                    0.95 * done / total, f"Copying {done / 1e6:.0f} of {total / 1e6:.0f} MB"
                )
        tmp.replace(dest)
    finally:
        tmp.unlink(missing_ok=True)
    return {"packId": pack_id_for(dest.name), "filename": dest.name}


def remove(ctx: AppContext, pack_id: str) -> None:
    # A damaged file is listed as broken and cannot be read, but deleting it is the way out.
    pack = next((p for p in installed(ctx) if p["id"] == pack_id), None)
    if pack is None:
        raise PackError("That knowledge pack is not installed.")
    path = Path(ctx.settings.packs_dir / pack["filename"])
    zim.close_zim(path)
    path.unlink()
    ctx.db.execute("DELETE FROM pack_chunks WHERE pack_id=?", (pack_id,))


def verify(
    ctx: AppContext, pack_id: str, on_progress: Callable[[int, int], None] | None = None
) -> bool:
    """Compare a catalog pack's file with its published checksum."""
    entry = next((p for p in catalog() if p["id"] == pack_id), None)
    if entry is None or not entry.get("sha256"):
        return True
    return bool(sha256_file(path_of(ctx, pack_id), on_progress) == entry["sha256"])
