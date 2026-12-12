"""The search (embedding) model as a downloadable component (D-003/D-004). Until it is installed the
built-in keyword embedder keeps search working; installing it re-indexes the library automatically."""

from __future__ import annotations

import shutil
from typing import Any

from pydantic import BaseModel

from scholardesk.api.deps import AppContext
from scholardesk.embeddings import HashingEmbedder, select_embedder
from scholardesk.embeddings.onnx_e5 import MODEL_DIR_NAME, model_dir
from scholardesk.errors import UserError
from scholardesk.ingest.pipeline import reindex_all
from scholardesk.jobs.manager import JobContext
from scholardesk.models.catalog import CatalogModel, load_catalog
from scholardesk.models.download import ChecksumMismatch, DownloadError, download_file


class EmbeddingError(UserError):
    pass


class EmbeddingStatus(BaseModel):
    installed: bool
    active_model: str
    download_id: str | None = None
    size_bytes: int = 0
    license: str = ""


def _entry(ctx: AppContext) -> CatalogModel | None:
    return next((m for m in load_catalog(ctx.settings.data_dir) if m.kind == "embedding"), None)


def status(ctx: AppContext) -> EmbeddingStatus:
    e = _entry(ctx)
    d = model_dir(ctx.settings)
    return EmbeddingStatus(
        installed=(d / "model.onnx").is_file() and (d / "tokenizer.json").is_file(),
        active_model=ctx.services["embedder"].model_id,
        download_id=e.id if e else None,
        size_bytes=(e.size_bytes + sum(f.size_bytes for f in e.extra_files)) if e else 0,
        license=e.license if e else "",
    )


def switch_embedder(ctx: AppContext, job: JobContext | None = None) -> dict[str, Any]:
    """Adopt the best installed embedder; if the vector space changed, rebuild vectors."""
    try:
        new = select_embedder(ctx.settings)
    except Exception as exc:  # noqa: BLE001 - a corrupt model file must not break search
        d = model_dir(ctx.settings)
        shutil.rmtree(d, ignore_errors=True)
        ctx.services["embedder"] = HashingEmbedder()
        raise EmbeddingError(
            "The search model could not be loaded, so it was removed. Please download it again."
        ) from exc
    ctx.services["embedder"] = new
    changed = ctx.db.ensure_vec_table(new.model_id, new.dim)
    reindexed = 0
    if changed and job is not None:
        reindexed = reindex_all(ctx, _Sub(job))["chunks"]
    return {"model": new.model_id, "reindexed": reindexed}


class _Sub:
    """Maps a nested job's 0..1 progress onto the last 20% of the outer job."""

    def __init__(self, job: JobContext) -> None:
        self.job = job
        self.cancelled = False

    def progress(self, fraction: float, message: str = "") -> None:
        self.job.progress(0.8 + 0.2 * fraction, message or "Re-indexing your library")


def download(ctx: AppContext, job: JobContext) -> dict[str, Any]:
    e = _entry(ctx)
    if e is None:
        raise EmbeddingError("No search model is listed in the catalog.")
    files = [
        (e.file_url, e.filename, e.sha256, e.size_bytes),
        *[(f.url, f.filename, f.sha256, f.size_bytes) for f in e.extra_files],
    ]
    total = sum(s for *_, s in files) or 1
    done_before = 0
    dest_dir = ctx.settings.models_dir / "embeddings" / MODEL_DIR_NAME
    gate = ctx.services["gate"]
    with gate.client("download", user_initiated=True, timeout=60.0) as http:
        for url, name, sha, size in files:
            base = done_before

            def on_progress(d: int, t: int, base: int = base) -> None:
                job.progress(
                    0.8 * (base + d) / total,
                    f"Downloading the search model ({(base + d) / 1e6:.0f} MB)",
                )

            try:
                download_file(
                    http,
                    url,
                    dest_dir / name,
                    expected_sha256=sha,
                    on_progress=on_progress,
                    should_cancel=lambda: job.cancelled,
                )
            except ChecksumMismatch as exc:
                raise EmbeddingError(str(exc)) from exc
            except DownloadError as exc:
                raise EmbeddingError(str(exc)) from exc
            done_before += size
    job.progress(0.8, "Loading the search model")
    return switch_embedder(ctx, job)
