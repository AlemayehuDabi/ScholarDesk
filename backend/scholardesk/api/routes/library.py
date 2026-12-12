"""Library, collections, annotations and search (IMPLEMENTATION §6 Library / Annotations)."""

from __future__ import annotations

import json
import shutil
import tempfile
import uuid
from pathlib import Path
from typing import Annotated, Any

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from scholardesk.api.deps import Ctx
from scholardesk.api.registry import ROUTES, RouterSpec
from scholardesk.ingest import pipeline
from scholardesk.ingest.ocr import ocr_status
from scholardesk.ingest.parsers.pdf import render_page_png
from scholardesk.ingest.registry import supported_extensions
from scholardesk.jobs.manager import now_iso
from scholardesk.rag.retrieve import Scope, hybrid_search
from scholardesk.vault.files import plain_path

router = APIRouter(tags=["library"])
ROUTES.register("library", RouterSpec(router), priority=45)


class CollectionBody(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    project_id: str | None = None


class DocLink(BaseModel):
    doc_id: str


class AnnotationBody(BaseModel):
    page: int | None = None
    rects: list[list[float]] = Field(default_factory=list)  # normalised [x0,y0,x1,y1]
    quote: str = ""
    note: str = ""
    color: str = "yellow"


class NotesBody(BaseModel):
    doc_ids: list[str] | None = None


def _doc(r: Any) -> dict[str, Any]:
    return {
        "id": r["id"],
        "title": r["title"],
        "original_name": r["original_name"],
        "mime": r["mime"],
        "pages": r["pages"],
        "status": r["status"],
        "error": r["error"],
        "warnings": json.loads(r["warnings"]) if r["warnings"] else [],
        "csl": json.loads(r["csl_json"]) if r["csl_json"] else None,
        "created_at": r["created_at"],
    }


@router.get("/library/supported")
def supported() -> dict[str, Any]:
    return {"extensions": supported_extensions(), "ocr": ocr_status()}


@router.post("/library/upload")
def upload(
    ctx: Ctx,
    file: Annotated[UploadFile, File()],
    collection_id: Annotated[str | None, Form()] = None,
) -> dict[str, Any]:
    name = Path(file.filename or "upload").name
    tmp_dir = Path(tempfile.mkdtemp(dir=ctx.settings.workspace_dir))
    tmp = tmp_dir / name
    try:
        with tmp.open("wb") as f:
            shutil.copyfileobj(file.file, f)
        try:
            doc_id, duplicate = pipeline.register_file(ctx, tmp, name, collection_id)
        except pipeline.IngestError as exc:
            raise HTTPException(415, str(exc)) from exc
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)
    if duplicate:
        return {"docId": doc_id, "jobId": None, "duplicate": True}
    job = ctx.jobs.submit("library.ingest", lambda jc: pipeline.ingest(ctx, jc, doc_id))
    return {"docId": doc_id, "jobId": job.id, "duplicate": False}


@router.get("/library/search")
def search(
    ctx: Ctx, q: str, collection_id: str | None = None, doc_id: str | None = None, limit: int = 8
) -> dict[str, Any]:
    r = hybrid_search(
        ctx,
        q,
        Scope(doc_ids=[doc_id] if doc_id else None, collection_id=collection_id),
        top_k=min(limit, 20),
    )
    return {
        "grounded": r.grounded,
        "hits": [
            {
                "chunkId": h.chunk_id,
                "docId": h.doc_id,
                "title": h.doc_title,
                "page": h.page_start,
                "pageEnd": h.page_end,
                "slide": h.slide,
                "heading": h.heading_path,
                "text": h.text[:400],
                "score": round(h.score, 5),
                "boxes": h.boxes,
            }
            for h in r.hits
        ],
    }


@router.get("/library")
def list_docs(ctx: Ctx, collection_id: str | None = None) -> list[dict[str, Any]]:
    if collection_id:
        rows = ctx.db.query(
            "SELECT d.* FROM library_docs d JOIN collection_docs cd ON cd.doc_id=d.id WHERE cd.collection_id=? ORDER BY d.created_at DESC",
            (collection_id,),
        )
    else:
        rows = ctx.db.query("SELECT * FROM library_docs ORDER BY created_at DESC")
    return [_doc(r) for r in rows]


def _row(ctx: Ctx, doc_id: str) -> Any:
    r = ctx.db.one("SELECT * FROM library_docs WHERE id=?", (doc_id,))
    if r is None:
        raise HTTPException(404, "Unknown document")
    return r


@router.get("/library/{doc_id}")
def get_doc(doc_id: str, ctx: Ctx) -> dict[str, Any]:
    return _doc(_row(ctx, doc_id))


@router.delete("/library/{doc_id}")
def delete_doc(doc_id: str, ctx: Ctx) -> dict[str, bool]:
    pipeline.delete_document(ctx, doc_id)
    return {"ok": True}


@router.post("/library/{doc_id}/reingest")
def reingest(doc_id: str, ctx: Ctx) -> dict[str, str]:
    _row(ctx, doc_id)
    job = ctx.jobs.submit("library.ingest", lambda jc: pipeline.ingest(ctx, jc, doc_id))
    return {"jobId": job.id}


@router.get("/library/{doc_id}/file")
def original(doc_id: str, ctx: Ctx) -> FileResponse:
    r = _row(ctx, doc_id)
    return FileResponse(
        plain_path(ctx, r["file_path"]), media_type=r["mime"], filename=r["original_name"] or None
    )


@router.get("/library/{doc_id}/pages/{n}")
def page_image(doc_id: str, n: int, ctx: Ctx, dpi: int = 110) -> FileResponse:
    """A PNG of one PDF page (cached) for viewers that cannot render PDFs themselves."""
    r = _row(ctx, doc_id)
    if r["mime"] != "application/pdf":
        raise HTTPException(400, "Only PDF pages can be rendered as images")
    out = ctx.settings.workspace_dir / "files" / "derived" / doc_id / f"p{n}-{dpi}.png"
    if not out.exists() and not render_page_png(plain_path(ctx, r["file_path"]), n, dpi, out):
        raise HTTPException(404, "No such page")
    return FileResponse(out, media_type="image/png")


@router.get("/library/{doc_id}/chunks")
def doc_chunks(doc_id: str, ctx: Ctx) -> list[dict[str, Any]]:
    _row(ctx, doc_id)
    rows = ctx.db.query(
        "SELECT id, ordinal, text, page_start, page_end, slide, heading_path, bbox_json FROM chunks WHERE doc_id=? ORDER BY ordinal",
        (doc_id,),
    )
    return [
        {
            "id": r["id"],
            "ordinal": r["ordinal"],
            "text": r["text"],
            "page": r["page_start"],
            "pageEnd": r["page_end"],
            "slide": r["slide"],
            "heading": r["heading_path"],
            "boxes": json.loads(r["bbox_json"] or "[]"),
        }
        for r in rows
    ]


# -- collections -------------------------------------------------------------------------------
@router.get("/collections")
def list_collections(ctx: Ctx, project_id: str | None = None) -> list[dict[str, Any]]:
    rows = ctx.db.query(
        "SELECT c.*, (SELECT COUNT(*) FROM collection_docs cd WHERE cd.collection_id=c.id) AS doc_count FROM collections c "
        "WHERE (? IS NULL OR c.project_id=?) ORDER BY c.created_at",
        (project_id, project_id),
    )
    return [
        {
            "id": r["id"],
            "name": r["name"],
            "project_id": r["project_id"],
            "doc_count": r["doc_count"],
        }
        for r in rows
    ]


@router.post("/collections", status_code=201)
def create_collection(body: CollectionBody, ctx: Ctx) -> dict[str, Any]:
    cid = uuid.uuid4().hex
    ctx.db.execute(
        "INSERT INTO collections(id,project_id,name,created_at) VALUES(?,?,?,?)",
        (cid, body.project_id, body.name.strip(), now_iso()),
    )
    return {"id": cid, "name": body.name.strip(), "project_id": body.project_id, "doc_count": 0}


@router.put("/collections/{cid}")
def rename_collection(cid: str, body: CollectionBody, ctx: Ctx) -> dict[str, bool]:
    if (
        ctx.db.execute(
            "UPDATE collections SET name=? WHERE id=?", (body.name.strip(), cid)
        ).rowcount
        == 0
    ):
        raise HTTPException(404, "Unknown collection")
    return {"ok": True}


@router.delete("/collections/{cid}")
def delete_collection(cid: str, ctx: Ctx) -> dict[str, bool]:
    ctx.db.execute("DELETE FROM collections WHERE id=?", (cid,))  # documents stay in the library
    return {"ok": True}


@router.post("/collections/{cid}/docs")
def add_to_collection(cid: str, body: DocLink, ctx: Ctx) -> dict[str, bool]:
    _row(ctx, body.doc_id)
    ctx.db.execute(
        "INSERT OR IGNORE INTO collection_docs(collection_id,doc_id) VALUES(?,?)",
        (cid, body.doc_id),
    )
    return {"ok": True}


@router.delete("/collections/{cid}/docs/{doc_id}")
def remove_from_collection(cid: str, doc_id: str, ctx: Ctx) -> dict[str, bool]:
    ctx.db.execute("DELETE FROM collection_docs WHERE collection_id=? AND doc_id=?", (cid, doc_id))
    return {"ok": True}


# -- annotations -------------------------------------------------------------------------------
def _ann(r: Any) -> dict[str, Any]:
    return {
        "id": r["id"],
        "doc_id": r["doc_id"],
        "page": r["page"],
        "rects": json.loads(r["rects_json"] or "[]"),
        "quote": r["quote"],
        "note": r["note"],
        "color": r["color"],
        "created_at": r["created_at"],
    }


@router.get("/library/{doc_id}/annotations")
def list_annotations(doc_id: str, ctx: Ctx) -> list[dict[str, Any]]:
    return [
        _ann(r)
        for r in ctx.db.query(
            "SELECT * FROM annotations WHERE doc_id=? ORDER BY page, created_at", (doc_id,)
        )
    ]


@router.post("/library/{doc_id}/annotations", status_code=201)
def create_annotation(doc_id: str, body: AnnotationBody, ctx: Ctx) -> dict[str, Any]:
    _row(ctx, doc_id)
    aid = uuid.uuid4().hex
    ctx.db.execute(
        "INSERT INTO annotations(id,doc_id,page,rects_json,quote,note,color,created_at) VALUES(?,?,?,?,?,?,?,?)",
        (
            aid,
            doc_id,
            body.page,
            json.dumps(body.rects),
            body.quote,
            body.note,
            body.color,
            now_iso(),
        ),
    )
    return _ann(ctx.db.one("SELECT * FROM annotations WHERE id=?", (aid,)))


@router.put("/annotations/{aid}")
def update_annotation(aid: str, body: AnnotationBody, ctx: Ctx) -> dict[str, Any]:
    if (
        ctx.db.execute(
            "UPDATE annotations SET note=?, color=? WHERE id=?", (body.note, body.color, aid)
        ).rowcount
        == 0
    ):
        raise HTTPException(404, "Unknown annotation")
    return _ann(ctx.db.one("SELECT * FROM annotations WHERE id=?", (aid,)))


@router.delete("/annotations/{aid}")
def delete_annotation(aid: str, ctx: Ctx) -> dict[str, bool]:
    ctx.db.execute("DELETE FROM annotations WHERE id=?", (aid,))
    return {"ok": True}


@router.post("/annotations/to-notes")
def to_notes(body: NotesBody, ctx: Ctx) -> dict[str, str]:
    """Highlights and annotations collected into Markdown study notes, grouped by document and page."""
    docs = ctx.db.query("SELECT id, title FROM library_docs ORDER BY title")
    lines: list[str] = []
    for d in docs:
        if body.doc_ids and d["id"] not in body.doc_ids:
            continue
        anns = ctx.db.query(
            "SELECT * FROM annotations WHERE doc_id=? ORDER BY page, created_at", (d["id"],)
        )
        if not anns:
            continue
        lines.append(f"## {d['title']}\n")
        page = object()
        for a in anns:
            if a["page"] != page:
                page = a["page"]
                if page is not None:
                    lines.append(f"**Page {page}**\n")
            if a["quote"]:
                lines.append("> " + a["quote"].replace("\n", " "))
            if a["note"]:
                lines.append(f"\n{a['note']}")
            lines.append("")
    return {"markdown": "# Study notes\n\n" + "\n".join(lines) if lines else ""}
