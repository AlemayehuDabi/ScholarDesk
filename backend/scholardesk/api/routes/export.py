"""Themes, export formats, export jobs and downloads (IMPLEMENTATION §6 Export / Themes)."""

from __future__ import annotations

import re
import shutil
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse, HTMLResponse
from pydantic import BaseModel

from scholardesk.api.deps import Ctx
from scholardesk.api.registry import ROUTES, RouterSpec
from scholardesk.api.schemas import JobRef
from scholardesk.docmodel.store import DocumentStore
from scholardesk.errors import UserError
from scholardesk.render import RenderError, formats_for, render_document
from scholardesk.themes import THEMES, ensure_themes

router = APIRouter(tags=["export"])
ROUTES.register("export", RouterSpec(router), priority=31)
_SAFE = re.compile(r"^[\w][\w .\-]{0,150}$", re.UNICODE)


class ExportBody(BaseModel):
    format: str
    theme_id: str | None = None
    citation_style: Literal["apa", "mla", "ieee", "harvard"] | None = None
    version: int | None = None
    branch: str = "main"


class CopyBody(BaseModel):
    dest: str


def user_themes_dir(ctx: Ctx) -> Path:
    return ctx.settings.data_dir / "themes"


def exports_dir(ctx: Ctx) -> Path:
    return ctx.settings.workspace_dir / "exports"


@router.get("/themes")
def themes(ctx: Ctx) -> list[dict[str, Any]]:
    ensure_themes(user_themes_dir(ctx))
    out = []
    for e in THEMES.entries():
        t = e.obj
        out.append(
            {
                "id": t.id,
                "name": t.name,
                "description": t.description,
                "bestFor": t.bestFor,
                "kinds": t.kinds,
                "colors": {
                    "bg": t.colors.bg,
                    "text": t.colors.text,
                    "accent": t.colors.accent,
                    "heading": t.colors.heading,
                    "chart": t.colors.chart,
                },
                "slides": {
                    "bg": t.slides.bg,
                    "text": t.slides.text,
                    "title": t.slides.title,
                    "accent": t.slides.accent,
                    "titleBlock": t.slides.titleBlock,
                },
                "fonts": {"body": t.fonts.body, "heading": t.fonts.heading},
            }
        )
    return out


@router.get("/export/formats")
def formats(kind: str = "report") -> list[dict[str, Any]]:
    from scholardesk.render import available_formats

    available_formats()
    return formats_for(kind)


@router.get("/documents/{doc_id}/preview", response_class=HTMLResponse)
def preview(
    doc_id: str,
    ctx: Ctx,
    theme_id: str | None = None,
    version: int | None = None,
    branch: str = "main",
    citation_style: str | None = None,
) -> HTMLResponse:
    """The document as HTML in a theme. Pure rendering: switching theme never calls the AI."""
    doc = DocumentStore(ctx.db).get(doc_id, version, branch)
    res = render_document(
        doc,
        "html",
        theme_id=theme_id,
        user_themes=user_themes_dir(ctx),
        citation_style=citation_style,
    )
    return HTMLResponse(res.data.decode("utf-8"))


@router.post("/documents/{doc_id}/export", response_model=JobRef)
def export(doc_id: str, body: ExportBody, ctx: Ctx) -> JobRef:
    store = DocumentStore(ctx.db)
    store.head(doc_id)  # 404 early for unknown documents

    def run(job: Any) -> dict[str, Any]:
        job.progress(0.1, "Preparing the document")
        doc = store.get(doc_id, body.version, body.branch)
        job.progress(0.3, f"Creating {body.format.upper()}")
        res = render_document(
            doc,
            body.format,
            theme_id=body.theme_id,
            user_themes=user_themes_dir(ctx),
            citation_style=body.citation_style,
        )
        out = exports_dir(ctx)
        out.mkdir(parents=True, exist_ok=True)
        stem, ext = Path(res.filename).stem, Path(res.filename).suffix
        name = f"{stem}-v{doc.version}-{body.theme_id or doc.themeId}{ext}"
        (out / name).write_bytes(res.data)
        job.progress(1.0, "Done")
        return {
            "file": name,
            "filename": res.filename,
            "bytes": len(res.data),
            "mime": res.mime,
            "format": res.format,
            "warnings": res.warnings,
        }

    return JobRef(jobId=ctx.jobs.submit("document.export", run).id)


def _file(ctx: Ctx, name: str) -> Path:
    if not _SAFE.match(name) or ".." in name:
        raise HTTPException(400, "Invalid file name")
    p = exports_dir(ctx) / name
    if not p.is_file():
        raise HTTPException(404, "That export no longer exists")
    return p


@router.get("/exports/{name}")
def download(name: str, ctx: Ctx) -> FileResponse:
    p = _file(ctx, name)
    from scholardesk.render import RENDERERS

    RENDERERS.autodiscover("scholardesk.render.formats")
    mime = next(
        (e.meta["mime"] for e in RENDERERS.entries() if e.meta["ext"] == p.suffix),
        "application/octet-stream",
    )
    return FileResponse(p, media_type=mime, filename=p.name)


@router.post("/exports/{name}/copy")
def copy(name: str, body: CopyBody, ctx: Ctx) -> dict[str, str]:
    """Save a finished export where the user chose (the desktop app's Save-as dialog supplies the path)."""
    src = _file(ctx, name)
    dest = Path(body.dest)
    if not dest.is_absolute() or dest.is_dir() or not dest.parent.is_dir():
        raise UserError("Choose a file name in an existing folder.")
    shutil.copyfile(src, dest)
    return {"saved": str(dest)}


__all__ = ["router", "RenderError"]
