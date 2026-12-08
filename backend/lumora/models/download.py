"""Resumable, checksum-verified downloads and imports (IMPLEMENTATION §9.5).
Works on slow or flaky links: continues from a .part file with HTTP Range."""

from __future__ import annotations

import hashlib
import shutil
from collections.abc import Callable
from pathlib import Path

import httpx

CHUNK = 1024 * 256
ProgressCb = Callable[[int, int], None]  # (bytes_done, bytes_total)


class DownloadError(RuntimeError):
    pass


class ChecksumMismatch(DownloadError):
    pass


def sha256_file(path: Path, on_progress: ProgressCb | None = None) -> str:
    h = hashlib.sha256()
    total = path.stat().st_size
    done = 0
    with path.open("rb") as f:
        while block := f.read(CHUNK * 4):
            h.update(block)
            done += len(block)
            if on_progress:
                on_progress(done, total)
    return h.hexdigest()


def download_file(
    client: httpx.Client,
    url: str,
    dest: Path,
    *,
    expected_sha256: str | None = None,
    on_progress: ProgressCb | None = None,
    should_cancel: Callable[[], bool] | None = None,
    max_retries: int = 4,
) -> Path:
    """Download `url` to `dest`. Resumes `dest.part`, retries dropped connections, verifies sha256."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_name(dest.name + ".part")
    attempt = 0
    while True:
        have = part.stat().st_size if part.exists() else 0
        headers = {"Range": f"bytes={have}-"} if have else {}
        try:
            with client.stream("GET", url, headers=headers) as r:
                if r.status_code == 416:  # already complete on the server side
                    break
                if r.status_code not in (200, 206):
                    raise DownloadError(f"download failed: HTTP {r.status_code} for {url}")
                if r.status_code == 200 and have:  # server ignored Range: start over
                    have = 0
                    part.unlink(missing_ok=True)
                length = r.headers.get("Content-Length")
                total = have + int(length) if length else 0
                mode = "ab" if have else "wb"
                done = have
                with part.open(mode) as f:
                    for chunk in r.iter_bytes(CHUNK):
                        if should_cancel and should_cancel():
                            raise DownloadError("cancelled")
                        f.write(chunk)
                        done += len(chunk)
                        if on_progress:
                            on_progress(done, total or done)
            break
        except (httpx.TransportError, httpx.RemoteProtocolError) as exc:
            attempt += 1
            if attempt > max_retries:
                raise DownloadError(f"connection lost and retries exhausted: {exc}") from exc
    if expected_sha256:
        actual = sha256_file(part)
        if actual.lower() != expected_sha256.lower():
            part.unlink(missing_ok=True)
            raise ChecksumMismatch(
                f"checksum mismatch for {dest.name}: expected {expected_sha256[:12]}…, got {actual[:12]}…"
            )
    part.replace(dest)
    return dest


def copy_with_progress(src: Path, dest: Path, on_progress: ProgressCb | None = None) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    total = src.stat().st_size
    done = 0
    tmp = dest.with_name(dest.name + ".part")
    with src.open("rb") as fi, tmp.open("wb") as fo:
        while block := fi.read(CHUNK * 4):
            fo.write(block)
            done += len(block)
            if on_progress:
                on_progress(done, total)
    shutil.copystat(src, tmp)
    tmp.replace(dest)


def is_gguf(path: Path) -> bool:
    try:
        with path.open("rb") as f:
            return f.read(4) == b"GGUF"
    except OSError:
        return False
