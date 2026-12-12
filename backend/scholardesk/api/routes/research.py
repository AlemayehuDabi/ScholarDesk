"""Research tools on the user's own papers (PRODUCT 4.4). Fully local: nothing here touches the network."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel

from scholardesk.api.deps import Ctx
from scholardesk.api.registry import ROUTES, RouterSpec
from scholardesk.api.routes.export import exports_dir
from scholardesk.api.schemas import JobRef
from scholardesk.research import matrix, references, synthesis, tables
from scholardesk.settings_store import load_app_settings
from scholardesk.vault.files import plain_path

router = APIRouter(tags=["research"])
ROUTES.register("research", RouterSpec(router), priority=34)


class FileFormat(BaseModel):
    format: str = "csv"


def _write_export(ctx: Ctx, stem: str, ext: str, data: bytes) -> dict[str, Any]:
    """Save a generated file to the workspace exports folder; the app then saves a copy where the user
    chooses (the same save flow as document exports, `/exports/{name}/copy`)."""
    safe = re.sub(r"[^\w .\-]", "", stem, flags=re.UNICODE).strip()[:80] or "export"
    name = f"{safe}{ext}"
    out = exports_dir(ctx)
    out.mkdir(parents=True, exist_ok=True)
    (out / name).write_bytes(data)
    return {"file": name, "filename": name, "bytes": len(data), "format": ext.lstrip(".")}


def _lang(ctx: Ctx) -> str:
    return load_app_settings(ctx.settings).language


# -- literature matrix ----------------------------------------------------------------------------------------
@router.get("/research/matrix/defaults")
def matrix_defaults() -> list[dict[str, str]]:
    return matrix.DEFAULT_COLUMNS


@router.post("/research/matrix", response_model=JobRef)
def matrix_create(body: matrix.MatrixBody, ctx: Ctx) -> JobRef:
    lang = _lang(ctx)
    return JobRef(
        jobId=ctx.jobs.submit(
            "research.matrix", lambda jc: matrix.create_matrix(ctx, jc, body, lang)
        ).id
    )


@router.get("/research/matrices")
def matrix_list(ctx: Ctx) -> list[dict[str, Any]]:
    return matrix.list_matrices(ctx)


@router.get("/research/matrices/{mid}")
def matrix_get(mid: str, ctx: Ctx) -> dict[str, Any]:
    return matrix.get_matrix(ctx, mid)


@router.put("/research/matrices/{mid}/cell")
def matrix_cell(mid: str, body: matrix.CellBody, ctx: Ctx) -> dict[str, Any]:
    return matrix.edit_cell(ctx, mid, body)


@router.post("/research/matrices/{mid}/rows/{doc_id}/regenerate", response_model=JobRef)
def matrix_regenerate(mid: str, doc_id: str, ctx: Ctx) -> JobRef:
    matrix.get_matrix(ctx, mid)
    lang = _lang(ctx)
    return JobRef(
        jobId=ctx.jobs.submit(
            "research.matrix_row", lambda jc: matrix.regenerate_row(ctx, jc, mid, doc_id, lang)
        ).id
    )


@router.delete("/research/matrices/{mid}")
def matrix_delete(mid: str, ctx: Ctx) -> dict[str, bool]:
    matrix.delete_matrix(ctx, mid)
    return {"ok": True}


@router.get("/research/matrices/{mid}/export")
def matrix_export(mid: str, ctx: Ctx, format: str = "csv") -> Response:
    m = matrix.get_matrix(ctx, mid)
    name = "".join(c if c.isalnum() or c in " -_" else "" for c in m["name"]).strip() or "matrix"
    if format == "csv":
        return Response(
            matrix.export_csv(m),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{name}.csv"'},
        )
    if format == "xlsx":
        return Response(
            matrix.export_xlsx(m),
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="{name}.xlsx"'},
        )
    raise HTTPException(422, "Choose csv or xlsx.")


@router.post("/research/matrices/{mid}/export-file")
def matrix_export_file(mid: str, body: FileFormat, ctx: Ctx) -> dict[str, Any]:
    m = matrix.get_matrix(ctx, mid)
    if body.format == "csv":
        return _write_export(ctx, m["name"], ".csv", matrix.export_csv(m))
    if body.format == "xlsx":
        return _write_export(ctx, m["name"], ".xlsx", matrix.export_xlsx(m))
    raise HTTPException(422, "Choose csv or xlsx.")


# -- synthesis ---------------------------------------------------------------------------------------------------
@router.post("/research/synthesis", response_model=JobRef)
def synthesis_start(body: synthesis.SynthesisBody, ctx: Ctx) -> JobRef:
    lang = _lang(ctx)
    return JobRef(
        jobId=ctx.jobs.submit(
            "research.synthesis", lambda jc: synthesis.synthesize(ctx, jc, body, lang)
        ).id
    )


# -- tables ------------------------------------------------------------------------------------------------------
def _pdf(ctx: Ctx, doc_id: str) -> Path:
    r = ctx.db.one("SELECT file_path, mime FROM library_docs WHERE id=?", (doc_id,))
    if r is None:
        raise HTTPException(404, "Unknown document")
    if r["mime"] != "application/pdf":
        raise HTTPException(422, "Table extraction works on PDF files.")
    return plain_path(ctx, r["file_path"])


@router.post("/library/{doc_id}/tables/extract", response_model=JobRef)
def tables_extract(doc_id: str, ctx: Ctx) -> JobRef:
    path = _pdf(ctx, doc_id)

    def run(jc: Any) -> dict[str, Any]:
        jc.progress(0.1, "Looking for tables")
        found = tables.extract_tables(path)
        jc.progress(1.0, "Done")
        return {"tables": found}

    return JobRef(jobId=ctx.jobs.submit("research.tables", run).id)


@router.get("/library/{doc_id}/tables/{page}/{index}/csv")
def table_csv(doc_id: str, page: int, index: int, ctx: Ctx) -> Response:
    found = [t for t in tables.extract_tables(_pdf(ctx, doc_id), [page]) if t["index"] == index]
    if not found:
        raise HTTPException(404, "There is no such table on that page.")
    return Response(
        tables.to_csv(found[0]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="table-p{page}-{index + 1}.csv"'},
    )


# -- references ---------------------------------------------------------------------------------------------------
@router.post("/research/references/extract", response_model=JobRef)
def refs_extract(body: references.ExtractBody, ctx: Ctx) -> JobRef:
    lang = _lang(ctx)
    return JobRef(
        jobId=ctx.jobs.submit(
            "research.references", lambda jc: references.extract(ctx, jc, body, lang)
        ).id
    )


@router.get("/research/references")
def refs_list(
    ctx: Ctx, doc_id: str | None = None, project_id: str | None = None
) -> list[dict[str, Any]]:
    return references.list_refs(ctx, doc_id, project_id)


@router.post("/research/references", status_code=201)
def refs_add(body: references.RefBody, ctx: Ctx) -> dict[str, Any]:
    return references.add_ref(ctx, body)


@router.delete("/research/references/{rid}")
def refs_delete(rid: str, ctx: Ctx) -> dict[str, bool]:
    ctx.db.execute("DELETE FROM refs WHERE id=?", (rid,))
    return {"ok": True}


@router.get("/research/references/export")
def refs_export(
    ctx: Ctx, format: str = "bibtex", doc_id: str | None = None, project_id: str | None = None
) -> Response:
    entries = [r["csl"] for r in references.list_refs(ctx, doc_id, project_id)]
    if format == "bibtex":
        return Response(
            references.to_bibtex(entries),
            media_type="application/x-bibtex; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="references.bib"'},
        )
    if format == "csl":
        import json

        return Response(
            json.dumps(entries, indent=2, ensure_ascii=False),
            media_type="application/json",
            headers={"Content-Disposition": 'attachment; filename="references.json"'},
        )
    raise HTTPException(422, "Choose bibtex or csl.")


@router.post("/research/references/export-file")
def refs_export_file(
    body: FileFormat, ctx: Ctx, doc_id: str | None = None, project_id: str | None = None
) -> dict[str, Any]:
    entries = [r["csl"] for r in references.list_refs(ctx, doc_id, project_id)]
    if body.format == "bibtex":
        return _write_export(
            ctx, "references", ".bib", references.to_bibtex(entries).encode("utf-8")
        )
    if body.format == "csl":
        import json

        return _write_export(
            ctx,
            "references",
            ".json",
            json.dumps(entries, indent=2, ensure_ascii=False).encode("utf-8"),
        )
    raise HTTPException(422, "Choose bibtex or csl.")


@router.post("/library/{doc_id}/tables/{page}/{index}/export-file")
def table_export_file(doc_id: str, page: int, index: int, ctx: Ctx) -> dict[str, Any]:
    found = [t for t in tables.extract_tables(_pdf(ctx, doc_id), [page]) if t["index"] == index]
    if not found:
        raise HTTPException(404, "There is no such table on that page.")
    return _write_export(ctx, f"table-p{page}-{index + 1}", ".csv", tables.to_csv(found[0]))
