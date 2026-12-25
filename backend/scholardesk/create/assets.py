"""Pictures in written documents (D-024).

An image block stores only an `assetId`. The picture itself is a row in `doc_assets` plus a content-addressed
file next to the library originals (`asset-<sha256>.<ext>`), so the vault encrypts it, backups carry it, and
the same photo used twice is stored once. Uploads are checked with Pillow (only real PNG, JPEG, GIF or WebP
pictures are accepted) and normalised to PNG or JPEG, because those are what Word, PowerPoint and Typst
can all embed.

Renderers never touch the database: they get an `AssetResolver`, so rendering stays a pure function of the
document. Template samples (`sample:<name>`) resolve to pictures bundled with the app."""

from __future__ import annotations

import hashlib
import io
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

from PIL import Image, UnidentifiedImageError

from scholardesk.errors import UserError
from scholardesk.ingest.pipeline import originals_dir
from scholardesk.jobs.manager import now_iso
from scholardesk.vault.files import plain_path, store_original

SAMPLES_DIR = Path(__file__).resolve().parent / "samples"
SAMPLE_PREFIX = "sample:"
MAX_BYTES = 25 * 1024 * 1024
MAX_SIDE = (
    3200  # larger pictures are scaled down: plenty for a full-screen slide, and exports stay small
)
ACCEPTED = {"PNG", "JPEG", "GIF", "WEBP", "MPO"}


class AssetError(UserError):
    pass


@dataclass(frozen=True)
class Asset:
    id: str
    mime: str
    width: int
    height: int
    path: Path  # a readable (decrypted, when the vault is on) file

    @property
    def ext(self) -> str:
        return ".png" if self.mime == "image/png" else ".jpg"

    def data(self) -> bytes:
        return self.path.read_bytes()


class AssetResolver(Protocol):
    def get(self, asset_id: str) -> Asset | None: ...


class NoAssets:
    """For renders without pictures (tests, plain previews): every image shows its placeholder."""

    def get(self, asset_id: str) -> Asset | None:
        return None


def sample_names() -> list[str]:
    return sorted(p.stem for p in SAMPLES_DIR.glob("*.jpg"))


class SampleAssets:
    """The pictures bundled with templates, addressed as `sample:<name>`."""

    def get(self, asset_id: str) -> Asset | None:
        if not asset_id.startswith(SAMPLE_PREFIX):
            return None
        name = asset_id[len(SAMPLE_PREFIX) :]
        if name not in sample_names():
            return None
        path = SAMPLES_DIR / f"{name}.jpg"
        with Image.open(path) as im:
            w, h = im.size
        return Asset(asset_id, "image/jpeg", w, h, path)


class DocAssets:
    """A document's own pictures, read from the database. Template samples resolve too, so a template preview
    and a document made from it look the same."""

    def __init__(self, ctx: Any, doc_id: str) -> None:
        self.ctx, self.doc_id = ctx, doc_id
        self.samples = SampleAssets()

    def get(self, asset_id: str) -> Asset | None:
        if asset_id.startswith(SAMPLE_PREFIX):
            return self.samples.get(asset_id)
        r = self.ctx.db.one(
            "SELECT id, mime, width, height, file_path FROM doc_assets WHERE id=? AND doc_id=?",
            (asset_id, self.doc_id),
        )
        if r is None:
            return None
        path = plain_path(self.ctx, r["file_path"])
        if not path.is_file():
            return None
        return Asset(r["id"], r["mime"], int(r["width"]), int(r["height"]), path)


def normalise(data: bytes) -> tuple[bytes, str, int, int]:
    """Check that `data` is a picture and return (bytes, mime, width, height) as PNG or JPEG."""
    if len(data) > MAX_BYTES:
        raise AssetError("That picture is larger than 25 MB.")
    try:
        with Image.open(io.BytesIO(data)) as probe:
            probe.verify()
        im = Image.open(io.BytesIO(data))
        fmt = im.format or ""
        im.load()
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise AssetError(
            "That file is not a picture ScholarDesk can use (PNG, JPEG, GIF or WebP)."
        ) from exc
    if fmt not in ACCEPTED:
        raise AssetError("That file is not a picture ScholarDesk can use (PNG, JPEG, GIF or WebP).")
    changed = max(im.size) > MAX_SIDE
    if changed:
        im.thumbnail((MAX_SIDE, MAX_SIDE))
    if not changed and fmt in ("JPEG", "PNG"):
        return data, "image/jpeg" if fmt == "JPEG" else "image/png", im.width, im.height
    out = io.BytesIO()
    if fmt in ("JPEG", "MPO"):
        im.convert("RGB").save(out, "JPEG", quality=88, optimize=True)
        return out.getvalue(), "image/jpeg", im.width, im.height
    png: Image.Image = im if im.mode in ("RGB", "RGBA", "L", "LA") else im.convert("RGBA")
    png.save(out, "PNG", optimize=True)  # GIF (first frame), WebP and scaled-down PNGs
    return out.getvalue(), "image/png", im.width, im.height


def add_asset(ctx: Any, doc_id: str, data: bytes, name: str | None = None) -> dict[str, Any]:
    """Store a picture for a document and return its description (id, mime, size)."""
    body, mime, w, h = normalise(data)
    digest = hashlib.sha256(body).hexdigest()
    ext = ".png" if mime == "image/png" else ".jpg"
    dest = originals_dir(ctx) / f"asset-{digest}{ext}"
    tmp = ctx.settings.workspace_dir / f".asset-{uuid.uuid4().hex}{ext}"
    try:
        tmp.write_bytes(body)
        store_original(ctx, tmp, dest)  # plain, or encrypted when the vault is on
    finally:
        tmp.unlink(missing_ok=True)
    asset_id = uuid.uuid4().hex
    ctx.db.execute(
        "INSERT INTO doc_assets(id,doc_id,sha256,mime,width,height,file_path,name,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
        (asset_id, doc_id, digest, mime, w, h, str(dest), (name or "")[:200] or None, now_iso()),
    )
    return {"id": asset_id, "mime": mime, "width": w, "height": h, "name": name}


def list_assets(ctx: Any, doc_id: str) -> list[dict[str, Any]]:
    return [
        {
            "id": r["id"],
            "mime": r["mime"],
            "width": r["width"],
            "height": r["height"],
            "name": r["name"],
        }
        for r in ctx.db.query(
            "SELECT id, mime, width, height, name FROM doc_assets WHERE doc_id=? ORDER BY created_at",
            (doc_id,),
        )
    ]
