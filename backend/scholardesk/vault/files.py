"""Original files and the vault. Call sites keep using the logical path stored in the database; when a vault is
on, the bytes on disk live in `<path>.enc` and a decrypted copy exists only in the private cache while unlocked."""

from __future__ import annotations

import shutil
from pathlib import Path
from typing import Any

from scholardesk.vault import crypto


def _vault(ctx: Any) -> Any | None:
    v = ctx.services.get("vault")
    return v if v is not None and v.enabled else None


def plain_path(ctx: Any, stored: str | Path) -> Path:
    """A readable path for a stored original. With a vault on, decrypts into the cache on first use."""
    path = Path(stored)
    v = _vault(ctx)
    if v is None:
        return path
    key = v.require_key()
    cached = v.cache / path.name
    if cached.exists():
        return Path(cached)
    enc = path.with_name(path.name + ".enc")
    if not enc.exists():
        return path  # not protected (for example added before the vault was turned on and not yet converted)
    v._private_runtime()
    crypto.unseal_file(enc, cached, key)
    return Path(cached)


def store_original(ctx: Any, src: Path, dest: Path) -> None:
    """Put a new original in place: plain when there is no vault, encrypted (plus a cache copy) when there is."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    v = _vault(ctx)
    if v is None:
        if not dest.exists():
            shutil.copyfile(src, dest)
        return
    key = v.require_key()
    enc = dest.with_name(dest.name + ".enc")
    if not enc.exists():
        crypto.seal_file(src, enc, key)
    v._private_runtime()
    cached = v.cache / dest.name
    if not cached.exists():
        shutil.copyfile(src, cached)
        cached.chmod(0o600)


def protect_existing(ctx: Any, path: Path) -> None:
    """A plain file was just written at `path` (for example by a restore): encrypt it when a vault is on."""
    v = _vault(ctx)
    if v is not None and path.is_file():
        v._protect_file(path, v.require_key())


def remove_original(ctx: Any, stored: str | Path) -> None:
    path = Path(stored)
    path.unlink(missing_ok=True)
    v = ctx.services.get("vault")
    if v is not None and v.enabled:
        crypto.wipe(path.with_name(path.name + ".enc"))
        crypto.wipe(v.cache / path.name)
