"""Literature matrix (PRODUCT 4.4): one row per paper, one column per question, each cell traced to a page of
the paper. All local. A row that fails does not stop the others."""

from __future__ import annotations

import csv
import io
import json
import re
import uuid
from typing import Any

from pydantic import BaseModel, Field

from scholardesk.api.deps import AppContext
from scholardesk.errors import UserError
from scholardesk.jobs.manager import JobContext, now_iso
from scholardesk.llm.client import LLMError
from scholardesk.llm.prompts import render
from scholardesk.rag.cite import numbered_context
from scholardesk.rag.retrieve import Scope, hybrid_search

DEFAULT_COLUMNS = [
    {"key": "question", "label": "Research question"},
    {"key": "method", "label": "Method"},
    {"key": "sample", "label": "Sample"},
    {"key": "findings", "label": "Key findings"},
    {"key": "limitations", "label": "Limitations"},
]
MAX_PASSAGES = 8
NOT_REPORTED = "Not reported"


class MatrixError(UserError):
    pass


class Column(BaseModel):
    key: str = Field(pattern=r"^[a-z][a-z0-9_]{0,23}$")
    label: str = Field(min_length=1, max_length=80)


class MatrixBody(BaseModel):
    name: str = Field(default="Literature matrix", max_length=120)
    doc_ids: list[str] = Field(min_length=1, max_length=40)
    columns: list[Column] | None = Field(default=None, min_length=1, max_length=10)
    project_id: str | None = None


class CellBody(BaseModel):
    doc_id: str
    key: str
    text: str = Field(max_length=2000)


def row_schema(columns: list[dict[str, str]], n_passages: int) -> dict[str, Any]:
    cell = {
        "type": "object",
        "properties": {
            "text": {"type": "string"},
            "source": {"type": ["integer", "null"], "minimum": 1, "maximum": max(1, n_passages)},
        },
        "required": ["text", "source"],
    }
    return {
        "type": "object",
        "properties": {c["key"]: cell for c in columns},
        "required": [c["key"] for c in columns],
    }


def _authors(csl: dict[str, Any] | None) -> str:
    people = (csl or {}).get("author") or []
    return "; ".join(
        p.get("literal") or " ".join(x for x in (p.get("given"), p.get("family")) if x)
        for p in people
    )


def _year(csl: dict[str, Any] | None) -> int | None:
    try:
        return int(((csl or {}).get("issued") or {}).get("date-parts", [[None]])[0][0])
    except (TypeError, ValueError, IndexError):
        return None


def build_row(
    ctx: AppContext, doc_id: str, columns: list[dict[str, str]], language: str
) -> dict[str, Any]:
    """One paper -> {docId, title, authors, year, cells{key:{text,page}}} or with 'error'."""
    d = ctx.db.one("SELECT title, csl_json, status FROM library_docs WHERE id=?", (doc_id,))
    if d is None or d["status"] != "ready":
        raise MatrixError("That paper is not ready yet. Wait for it to finish indexing.")
    csl = json.loads(d["csl_json"]) if d["csl_json"] else None
    row: dict[str, Any] = {
        "docId": doc_id,
        "title": d["title"] or "",
        "authors": _authors(csl),
        "year": _year(csl),
        "cells": {},
    }
    query = (
        " ".join(c["label"] for c in columns) + " abstract methods results conclusion limitations"
    )
    hits = hybrid_search(ctx, query, Scope(doc_ids=[doc_id]), top_k=MAX_PASSAGES).hits
    first = ctx.db.one("SELECT * FROM chunks WHERE doc_id=? ORDER BY ordinal LIMIT 1", (doc_id,))
    if first and all(
        h.chunk_id != first["id"] for h in hits
    ):  # the opening usually holds the abstract
        from scholardesk.rag.retrieve import _load_hits

        opening = _load_hits(ctx, [first["id"]]).get(first["id"])
        if opening:
            hits = [opening, *hits[: MAX_PASSAGES - 1]]
    if not hits:
        raise MatrixError("No readable text was found in this paper.")
    system = render(
        "matrix_row",
        language=language,
        title=d["title"] or "this paper",
        columns="\n".join(f"- {c['key']}: {c['label']}" for c in columns),
    )
    user = "Passages:\n\n" + numbered_context(hits, max_chars=1100) + "\n\nFill the columns now."
    out = ctx.services["llm"].json(
        [{"role": "system", "content": system}, {"role": "user", "content": user}],
        row_schema(columns, len(hits)),
        max_tokens=140 * len(columns) + 120,
    )
    for c in columns:
        cell = out[c["key"]]
        n = cell.get("source")
        h = hits[n - 1] if isinstance(n, int) and 1 <= n <= len(hits) else None
        row["cells"][c["key"]] = {
            "text": str(cell["text"]).strip() or NOT_REPORTED,
            "page": (h.page_start if h and h.page_start is not None else (h.slide if h else None)),
        }
    return row


def _save(ctx: AppContext, mid: str, columns: list[Any], rows: list[Any]) -> None:
    ctx.db.execute(
        "UPDATE matrices SET columns_json=?, rows_json=? WHERE id=?",
        (json.dumps(columns), json.dumps(rows), mid),
    )


def create_matrix(
    ctx: AppContext, job: JobContext, body: MatrixBody, language: str
) -> dict[str, Any]:
    llm = ctx.services["llm"]
    if not llm.ready:
        raise MatrixError("No model is active. Open Models and choose one first.")
    columns = [c.model_dump() for c in body.columns] if body.columns else list(DEFAULT_COLUMNS)
    if len({c["key"] for c in columns}) != len(columns):
        raise MatrixError("Two columns have the same name.")
    mid = uuid.uuid4().hex
    ctx.db.execute(
        "INSERT INTO matrices(id,project_id,name,columns_json,rows_json,created_at) VALUES(?,?,?,?,?,?)",
        (mid, body.project_id, body.name, json.dumps(columns), "[]", now_iso()),
    )
    rows: list[dict[str, Any]] = []
    for n, doc_id in enumerate(dict.fromkeys(body.doc_ids)):
        job.progress(0.02 + 0.96 * n / len(body.doc_ids), f"Paper {n + 1} of {len(body.doc_ids)}")
        try:
            row = build_row(ctx, doc_id, columns, language)
        except (LLMError, MatrixError) as exc:
            title = ctx.db.one("SELECT title FROM library_docs WHERE id=?", (doc_id,))
            row = {
                "docId": doc_id,
                "title": title["title"] if title else "",
                "authors": "",
                "year": None,
                "cells": {},
                "error": str(exc),
            }
        rows.append(row)
        _save(ctx, mid, columns, rows)
        job.op({"op": "matrix_row", "matrixId": mid, "row": row})
    job.progress(1.0, "Done")
    return {"matrixId": mid, "rows": len(rows), "failed": sum(1 for r in rows if "error" in r)}


def get_matrix(ctx: AppContext, mid: str) -> dict[str, Any]:
    r = ctx.db.one("SELECT * FROM matrices WHERE id=?", (mid,))
    if r is None:
        raise MatrixError("That matrix does not exist.")
    return {
        "id": r["id"],
        "name": r["name"] or "Literature matrix",
        "projectId": r["project_id"],
        "columns": json.loads(r["columns_json"] or "[]"),
        "rows": json.loads(r["rows_json"] or "[]"),
        "createdAt": r["created_at"],
    }


def list_matrices(ctx: AppContext) -> list[dict[str, Any]]:
    out = []
    for r in ctx.db.query(
        "SELECT id,name,rows_json,created_at FROM matrices ORDER BY created_at DESC"
    ):
        out.append(
            {
                "id": r["id"],
                "name": r["name"] or "Literature matrix",
                "rows": len(json.loads(r["rows_json"] or "[]")),
                "createdAt": r["created_at"],
            }
        )
    return out


def edit_cell(ctx: AppContext, mid: str, body: CellBody) -> dict[str, Any]:
    m = get_matrix(ctx, mid)
    row = next((r for r in m["rows"] if r["docId"] == body.doc_id), None)
    if row is None or body.key not in {c["key"] for c in m["columns"]}:
        raise MatrixError("That cell does not exist.")
    row.setdefault("cells", {})[body.key] = {
        **row["cells"].get(body.key, {}),
        "text": body.text,
        "edited": True,
    }
    row.pop("error", None)
    _save(ctx, mid, m["columns"], m["rows"])
    return m


def delete_matrix(ctx: AppContext, mid: str) -> None:
    ctx.db.execute("DELETE FROM matrices WHERE id=?", (mid,))


def regenerate_row(
    ctx: AppContext, job: JobContext, mid: str, doc_id: str, language: str
) -> dict[str, Any]:
    m = get_matrix(ctx, mid)
    job.progress(0.1, "Reading the paper")
    row = build_row(ctx, doc_id, m["columns"], language)
    rows = [row if r["docId"] == doc_id else r for r in m["rows"]]
    if all(r["docId"] != doc_id for r in m["rows"]):
        rows.append(row)
    _save(ctx, mid, m["columns"], rows)
    job.progress(1.0, "Done")
    return row


# -- export ------------------------------------------------------------------------------------------------------
def _cell_text(cell: dict[str, Any] | None) -> str:
    if not cell:
        return ""
    page = f" (p. {cell['page']})" if cell.get("page") else ""
    return f"{cell.get('text', '')}{page}"


def table_rows(m: dict[str, Any]) -> tuple[list[str], list[list[str]]]:
    header = ["Paper", "Authors", "Year", *[c["label"] for c in m["columns"]]]
    rows = []
    for r in m["rows"]:
        cells = [_cell_text(r.get("cells", {}).get(c["key"])) for c in m["columns"]]
        if r.get("error"):
            cells[0] = f"[{r['error']}]"
        rows.append([r.get("title", ""), r.get("authors", ""), str(r.get("year") or ""), *cells])
    return header, rows


def export_csv(m: dict[str, Any]) -> bytes:
    header, rows = table_rows(m)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(header)
    w.writerows(rows)
    return buf.getvalue().encode(
        "utf-8-sig"
    )  # the BOM makes Excel read accents and Arabic correctly


def export_xlsx(m: dict[str, Any]) -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font

    header, rows = table_rows(m)
    wb = Workbook()
    ws = wb.active
    ws.title = re.sub(r"[\[\]:*?/\\]", " ", m["name"])[:31] or "Matrix"
    ws.append(header)
    for r in rows:
        ws.append(r)
    for c in ws[1]:
        c.font = Font(bold=True)
    ws.freeze_panes = "B2"
    for i, col in enumerate(ws.columns):
        ws.column_dimensions[col[0].column_letter].width = 34 if i >= 3 else (36 if i == 0 else 16)
        for cell in col:
            cell.alignment = Alignment(wrap_text=True, vertical="top")
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
