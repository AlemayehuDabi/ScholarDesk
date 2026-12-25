"""Themes, export formats, export jobs and downloads (IMPLEMENTATION §6 Export / Themes)."""

from __future__ import annotations

import re
import shutil
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, HTMLResponse
from pydantic import BaseModel

from scholardesk.api.deps import Ctx
from scholardesk.api.registry import ROUTES, RouterSpec
from scholardesk.api.schemas import JobRef
from scholardesk.create.assets import AssetError, DocAssets, SampleAssets, add_asset, list_assets
from scholardesk.create.templates import TEMPLATES, preview_document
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
                    "surface": t.slides.surface or t.colors.tableStripe,
                    "decor": t.slides.decor,
                    "radius": t.slides.radius,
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
        assets=DocAssets(ctx, doc_id),
    )
    return HTMLResponse(res.data.decode("utf-8"))


THUMB_CSS = (
    "html,body{margin:0;padding:0;background:transparent;overflow:hidden}"
    "main{padding:0!important;margin:0!important;max-width:none!important}"
    "header.cover{display:none}.slide{margin:0!important;max-width:none!important;border:0!important}"
)


@router.get("/templates/{template_id}/preview", response_class=HTMLResponse)
def template_preview(
    template_id: str, ctx: Ctx, theme_id: str | None = None, first: int | None = None
) -> HTMLResponse:
    """A template filled with its sample content and pictures, as HTML (D-024). `first` keeps only the first
    slides or sections, for gallery thumbnails."""
    if template_id not in TEMPLATES:
        raise HTTPException(404, "Unknown template")
    doc = preview_document(TEMPLATES.get(template_id))
    if first:
        doc = doc.model_copy(update={"sections": doc.sections[: max(1, min(first, 50))]})
    res = render_document(
        doc, "html", theme_id=theme_id, user_themes=user_themes_dir(ctx), assets=SampleAssets()
    )
    html = res.data.decode("utf-8")
    if first:  # a gallery thumbnail: only the slides or pages, edge to edge
        html = html.replace("</head>", f"<style>{THUMB_CSS}</style></head>", 1)
    return HTMLResponse(html)


@router.post("/documents/{doc_id}/assets")
def upload_asset(doc_id: str, ctx: Ctx, file: Annotated[UploadFile, File()]) -> dict[str, Any]:
    """Add a picture to a document. Returns its id, to put in an image block's `assetId`."""
    DocumentStore(ctx.db).head(doc_id)  # 404 for unknown documents
    data = file.file.read(25 * 1024 * 1024 + 1)
    try:
        return add_asset(ctx, doc_id, data, file.filename)
    except AssetError as exc:
        raise HTTPException(415, str(exc)) from exc


@router.get("/documents/{doc_id}/assets")
def document_assets(doc_id: str, ctx: Ctx) -> list[dict[str, Any]]:
    return list_assets(ctx, doc_id)


@router.get("/documents/{doc_id}/assets/{asset_id}")
def asset_file(doc_id: str, asset_id: str, ctx: Ctx) -> FileResponse:
    """The picture behind an image block (also `sample:<name>` pictures that come with templates)."""
    asset = DocAssets(ctx, doc_id).get(asset_id)
    if asset is None:
        raise HTTPException(404, "That picture does not exist")
    return FileResponse(
        asset.path, media_type=asset.mime, headers={"Cache-Control": "private, max-age=86400"}
    )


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
            assets=DocAssets(ctx, doc_id),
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
