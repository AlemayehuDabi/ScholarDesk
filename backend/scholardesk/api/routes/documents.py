"""Documents: create, edit via ops, versions, branches, generation (IMPLEMENTATION §6 Documents)."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from scholardesk.api.deps import Ctx
from scholardesk.api.registry import ROUTES, RouterSpec
from scholardesk.api.schemas import JobRef
from scholardesk.create import data as create_data
from scholardesk.create import pipeline
from scholardesk.create.templates import TEMPLATES, describe, template_to_document
from scholardesk.docmodel.diff import diff_documents
from scholardesk.docmodel.model import DocKind, DocSettings, Document
from scholardesk.docmodel.ops import apply_ops, parse_ops
from scholardesk.docmodel.store import DocumentStore, VersionInfo
from scholardesk.rag.retrieve import Scope
from scholardesk.settings_store import load_app_settings

router = APIRouter(tags=["documents"])
ROUTES.register("documents", RouterSpec(router), priority=30)


class CreateBody(BaseModel):
    kind: DocKind = "report"
    title: str | None = Field(default=None, max_length=200)
    template_id: str | None = None
    language: str | None = None
    theme_id: str | None = None
    settings: DocSettings | None = None
    project_id: str | None = None


class OpsBody(BaseModel):
    ops: list[dict[str, Any]] = Field(min_length=1, max_length=500)
    base_version: int | None = None
    branch: str = "main"
    coalesce: bool = False  # fold rapid user edits into one version (autosave)


class SourcesBody(BaseModel):
    doc_ids: list[str] | None = None
    collection_id: str | None = None


class OutlineBody(SourcesBody):
    request: str = Field(min_length=3, max_length=4000)


class GenerateBody(SourcesBody):
    section_ids: list[str] | None = None


class VersionBody(BaseModel):
    version: int


class BranchBody(BaseModel):
    name: str
    from_version: int | None = None


class DataBlockBody(BaseModel):
    section_id: str
    after_block_id: str | None = None
    kind: Literal["table", "chart"]
    text: str = Field(min_length=1, max_length=200_000)
    chart_type: Literal["bar", "line", "pie", "scatter"] = "bar"
    caption: str | None = None
    base_version: int | None = None
    dry_run: bool = False  # answer with the document as it would become, and save nothing


def _store(ctx: Ctx) -> DocumentStore:
    return pipeline.store_of(ctx)


def _scope(b: SourcesBody) -> Scope | None:
    return (
        Scope(doc_ids=b.doc_ids, collection_id=b.collection_id)
        if (b.doc_ids or b.collection_id)
        else None
    )


@router.get("/templates")
def templates() -> list[dict[str, Any]]:
    return [describe(e.obj) for e in TEMPLATES.entries()]


@router.post("/documents", response_model=Document, status_code=201)
def create(body: CreateBody, ctx: Ctx) -> Document:
    lang = body.language or load_app_settings(ctx.settings).language
    if body.template_id:
        if body.template_id not in TEMPLATES:
            raise HTTPException(404, "Unknown template")
        doc = template_to_document(TEMPLATES.get(body.template_id), language=lang, title=body.title)
    else:
        doc = Document(kind=body.kind, title=body.title or "Untitled", language=lang)
        doc = doc.model_copy(update={"themeId": doc.default_theme()})
    updates: dict[str, Any] = {}
    if body.theme_id:
        updates["themeId"] = body.theme_id
    if body.settings:
        updates["settings"] = body.settings
    return _store(ctx).create(doc.model_copy(update=updates), body.project_id)


@router.get("/documents")
def list_documents(ctx: Ctx, project_id: str | None = None) -> list[dict[str, Any]]:
    return _store(ctx).list_documents(project_id)


@router.get("/documents/{doc_id}", response_model=Document)
def get_document(
    doc_id: str, ctx: Ctx, version: int | None = None, branch: str = "main"
) -> Document:
    return _store(ctx).get(doc_id, version, branch)


@router.delete("/documents/{doc_id}")
def delete_document(doc_id: str, ctx: Ctx) -> dict[str, bool]:
    _store(ctx).delete(doc_id)
    return {"ok": True}


@router.post("/documents/{doc_id}/ops", response_model=Document)
def apply_ops_endpoint(doc_id: str, body: OpsBody, ctx: Ctx) -> Document:
    return _store(ctx).apply(
        doc_id,
        body.ops,
        author="user",
        base_version=body.base_version,
        branch=body.branch,
        coalesce=body.coalesce,
    )


@router.post("/documents/{doc_id}/outline", response_model=JobRef)
def outline(doc_id: str, body: OutlineBody, ctx: Ctx) -> JobRef:
    _store(ctx).head(doc_id)
    lang = load_app_settings(ctx.settings).language
    job = ctx.jobs.submit(
        "document.outline",
        lambda jc: pipeline.generate_outline(
            ctx, jc, doc_id, request=body.request, language=lang, scope=_scope(body)
        ),
    )
    return JobRef(jobId=job.id)


@router.post("/documents/{doc_id}/generate", response_model=JobRef)
def generate(doc_id: str, body: GenerateBody, ctx: Ctx) -> JobRef:
    _store(ctx).head(doc_id)
    lang = load_app_settings(ctx.settings).language
    job = ctx.jobs.submit(
        "document.generate",
        lambda jc: pipeline.generate_sections(
            ctx, jc, doc_id, language=lang, section_ids=body.section_ids, scope=_scope(body)
        ),
    )
    return JobRef(jobId=job.id)


@router.post("/documents/{doc_id}/blocks/from-data", response_model=Document)
def block_from_data(doc_id: str, body: DataBlockBody, ctx: Ctx) -> Document:
    """A table or chart block from pasted data/CSV, inserted as one undoable change."""
    block = (
        create_data.make_table(body.text, body.caption)
        if body.kind == "table"
        else create_data.make_chart(body.text, body.chart_type, body.caption)
    )
    op = {
        "op": "insert_block",
        "sectionId": body.section_id,
        "afterBlockId": body.after_block_id,
        "block": block,
    }
    store = _store(ctx)
    doc = store.get(doc_id)
    section = doc.section(body.section_id)
    if doc.kind == "slides" and section is not None and section.status == "outline":
        # a slide someone put data on is a written slide: the AI must not write over it later
        filled = apply_ops(doc, parse_ops([op])).section(body.section_id)
        assert filled is not None
        op = {"op": "replace_section", "section": {**filled.model_dump(), "status": "done"}}
    if body.dry_run:
        return apply_ops(doc, parse_ops([op]))
    return store.apply(doc_id, [op], author="user", base_version=body.base_version)


@router.post("/documents/{doc_id}/undo")
def undo(doc_id: str, ctx: Ctx) -> dict[str, Any]:
    d = _store(ctx).undo(doc_id)
    return {
        "changed": d is not None,
        "document": d.model_dump() if d else _store(ctx).get(doc_id).model_dump(),
    }


@router.post("/documents/{doc_id}/redo")
def redo(doc_id: str, ctx: Ctx) -> dict[str, Any]:
    d = _store(ctx).redo(doc_id)
    return {
        "changed": d is not None,
        "document": d.model_dump() if d else _store(ctx).get(doc_id).model_dump(),
    }


@router.post("/documents/{doc_id}/revert", response_model=Document)
def revert(doc_id: str, body: VersionBody, ctx: Ctx) -> Document:
    return _store(ctx).revert(doc_id, body.version)


@router.get("/documents/{doc_id}/versions", response_model=list[VersionInfo])
def versions(doc_id: str, ctx: Ctx) -> list[dict[str, Any]]:
    return _store(ctx).versions(doc_id)


@router.get("/documents/{doc_id}/diff")
def diff(
    doc_id: str, ctx: Ctx, a: int, b: int, branch_a: str | None = None, branch_b: str | None = None
) -> dict[str, Any]:
    s = _store(ctx)
    da = s.get(doc_id, version=None if branch_a else a, branch=branch_a or "main")
    db = s.get(doc_id, version=None if branch_b else b, branch=branch_b or "main")
    return diff_documents(da, db)


@router.get("/documents/{doc_id}/branches")
def branches(doc_id: str, ctx: Ctx) -> list[dict[str, Any]]:
    return _store(ctx).branches(doc_id)


@router.post("/documents/{doc_id}/branches", status_code=201)
def create_branch(doc_id: str, body: BranchBody, ctx: Ctx) -> dict[str, Any]:
    return _store(ctx).create_branch(doc_id, body.name, body.from_version)


@router.delete("/documents/{doc_id}/branches/{name}")
def delete_branch(doc_id: str, name: str, ctx: Ctx) -> dict[str, bool]:
    _store(ctx).delete_branch(doc_id, name)
    return {"ok": True}


@router.post("/documents/{doc_id}/branches/{name}/merge", response_model=Document)
def merge_branch(doc_id: str, name: str, ctx: Ctx) -> Document:
    return _store(ctx).merge_branch(doc_id, name)
