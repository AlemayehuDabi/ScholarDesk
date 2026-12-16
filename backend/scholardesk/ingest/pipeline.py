"""Ingestion job (IMPLEMENTATION §8.1): hash -> dedupe -> copy -> parse (+OCR) -> chunk -> embed -> ready."""

from __future__ import annotations

import hashlib
import json
import re
import shutil
import uuid
from pathlib import Path
from typing import Any

from scholardesk.api.deps import AppContext
from scholardesk.embeddings import pack
from scholardesk.errors import UserError
from scholardesk.ingest.chunker import chunk_document
from scholardesk.ingest.ocr import get_ocr_engine
from scholardesk.ingest.registry import MIME_BY_EXT, find_parser, supported_extensions
from scholardesk.ingest.types import OcrUnavailable, ParseContext, ParsedDoc
from scholardesk.jobs.manager import JobContext, ProgressSink, now_iso
from scholardesk.vault.files import plain_path, remove_original, store_original

_DOI = re.compile(r"\b(10\.\d{4,9}/[^\s\"<>]+)", re.I)
EMBED_BATCH = 16


class IngestError(UserError):
    pass


def sha256_of(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while block := f.read(1 << 20):
            h.update(block)
    return h.hexdigest()


def originals_dir(ctx: AppContext) -> Path:
    return ctx.settings.workspace_dir / "files" / "originals"


def register_file(
    ctx: AppContext, src: Path, original_name: str, collection_id: str | None = None
) -> tuple[str, bool]:
    """Copy `src` into the workspace and create the library row. Returns (doc_id, duplicate)."""
    ext = Path(original_name).suffix.lower()
    if find_parser(Path(original_name)) is None:
        raise IngestError(
            f"Files of type '{ext or 'unknown'}' are not supported. Supported: {', '.join(supported_extensions())}"
        )
    digest = sha256_of(src)
    existing = ctx.db.one("SELECT id FROM library_docs WHERE sha256=?", (digest,))
    if existing:
        if collection_id:
            ctx.db.execute(
                "INSERT OR IGNORE INTO collection_docs(collection_id,doc_id) VALUES(?,?)",
                (collection_id, existing["id"]),
            )
        return str(existing["id"]), True
    dest = originals_dir(ctx) / f"{digest}{ext}"
    store_original(ctx, src, dest)  # plain, or encrypted when the vault is on
    doc_id = uuid.uuid4().hex
    ctx.db.execute(
        "INSERT INTO library_docs(id,title,file_path,mime,sha256,status,source,original_name,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
        (
            doc_id,
            Path(original_name).stem,
            str(dest),
            MIME_BY_EXT.get(ext, "application/octet-stream"),
            digest,
            "queued",
            "upload",
            original_name,
            now_iso(),
        ),
    )
    if collection_id:
        ctx.db.execute(
            "INSERT OR IGNORE INTO collection_docs(collection_id,doc_id) VALUES(?,?)",
            (collection_id, doc_id),
        )
    return doc_id, False


def _set_status(ctx: AppContext, doc_id: str, status: str, error: str | None = None) -> None:
    ctx.db.execute("UPDATE library_docs SET status=?, error=? WHERE id=?", (status, error, doc_id))


def drop_chunks(ctx: AppContext, doc_id: str) -> None:
    """Delete a document's chunks AND their vectors (the vector table has no cascade)."""
    ids = [r["id"] for r in ctx.db.query("SELECT id FROM chunks WHERE doc_id=?", (doc_id,))]
    with ctx.db.tx() as c:
        if ctx.db.vec_loaded:
            for cid in ids:
                c.execute("DELETE FROM chunk_vecs WHERE chunk_id=?", (cid,))
        c.execute("DELETE FROM chunks WHERE doc_id=?", (doc_id,))


def _csl(doc: ParsedDoc, title: str) -> dict[str, Any]:
    csl: dict[str, Any] = {
        "type": "article-journal" if doc.meta.get("doi") else "document",
        "title": title,
    }
    if doc.meta.get("author"):
        csl["author"] = [
            {"literal": a.strip()}
            for a in re.split(r"[;&]|\band\b", str(doc.meta["author"]))
            if a.strip()
        ]
    if doc.meta.get("doi"):
        csl["DOI"] = doc.meta["doi"]
    if doc.meta.get("year"):
        csl["issued"] = {"date-parts": [[doc.meta["year"]]]}
    return csl


def ingest(ctx: AppContext, job: JobContext, doc_id: str) -> dict[str, Any]:
    row = ctx.db.one("SELECT * FROM library_docs WHERE id=?", (doc_id,))
    if row is None:
        raise IngestError("That document no longer exists.")
    path = plain_path(ctx, row["file_path"])
    try:
        found = find_parser(Path(row["original_name"] or path.name))
        if found is None:
            raise IngestError("This file type is not supported.")
        _, parser_cls = found
        _set_status(ctx, doc_id, "parsing")
        job.progress(0.02, "Reading the document")
        pctx = ParseContext(
            ocr=get_ocr_engine(), progress=lambda f, m: job.progress(0.02 + 0.45 * f, m)
        )
        try:
            parsed: ParsedDoc = parser_cls().parse(path, pctx)
        except OcrUnavailable as exc:
            raise IngestError(str(exc)) from exc
        except Exception as exc:  # noqa: BLE001 - corrupt/encrypted files must not crash the app
            raise IngestError(
                f"This file could not be read ({type(exc).__name__}). It may be damaged or password protected."
            ) from exc
        if parsed.meta.get("ocr_pages"):
            _set_status(ctx, doc_id, "ocr")
        chunks = chunk_document(parsed)
        if not chunks:
            hint = f" {parsed.warnings[0]}." if parsed.warnings else ""
            raise IngestError("No readable text was found in this document." + hint)
        job.progress(0.5, "Indexing")
        # Papers fetched online arrive with authoritative citation data from the provider: keep it.
        known = row["csl_json"] if row["source"] == "online" and row["csl_json"] else None
        # Parsers fall back to the file's stem when a file has no embedded title, but the stored copy is
        # named by its hash: use the name the user gave the file instead.
        parsed_title = "" if parsed.title == path.stem else parsed.title
        title = row["title"] if known else (parsed_title or row["title"])
        drop_chunks(ctx, doc_id)  # re-ingest replaces old chunks and their vectors
        with ctx.db.tx() as c:
            ids = []
            for ch in chunks:
                cid = uuid.uuid4().hex
                ids.append(cid)
                c.execute(
                    "INSERT INTO chunks(id,doc_id,ordinal,text,page_start,page_end,slide,heading_path,bbox_json,token_count) VALUES(?,?,?,?,?,?,?,?,?,?)",
                    (
                        cid,
                        doc_id,
                        ch.ordinal,
                        ch.text,
                        ch.page_start,
                        ch.page_end,
                        ch.slide,
                        ch.heading_path,
                        json.dumps(ch.boxes),
                        ch.token_count,
                    ),
                )
        _set_status(ctx, doc_id, "embedding")
        _embed_chunks(
            ctx, job, [(cid, ch.text) for cid, ch in zip(ids, chunks, strict=True)], 0.5, 0.97
        )
        ctx.db.execute(
            "UPDATE library_docs SET title=?, pages=?, csl_json=?, warnings=?, status='ready', error=NULL WHERE id=?",
            (
                title,
                parsed.pages,
                known or json.dumps(_csl(parsed, title)),
                json.dumps(parsed.warnings) if parsed.warnings else None,
                doc_id,
            ),
        )
        job.progress(1.0, "Ready")
        return {
            "docId": doc_id,
            "chunks": len(chunks),
            "pages": parsed.pages,
            "warnings": parsed.warnings,
        }
    except BaseException as exc:
        if isinstance(exc, Exception):
            drop_chunks(ctx, doc_id)
            _set_status(
                ctx,
                doc_id,
                "error",
                str(exc) if isinstance(exc, UserError) else f"{type(exc).__name__}: {exc}",
            )
        else:  # cancelled
            _set_status(ctx, doc_id, "queued")
        raise


def _embed_chunks(
    ctx: AppContext, job: ProgressSink, items: list[tuple[str, str]], lo: float, hi: float
) -> None:
    embedder = ctx.services["embedder"]
    for start in range(0, len(items), EMBED_BATCH):
        batch = items[start : start + EMBED_BATCH]
        vecs = embedder.embed([t for _, t in batch], kind="passage")
        with ctx.db.tx() as c:
            for (cid, _), v in zip(batch, vecs, strict=True):
                c.execute("DELETE FROM chunk_vecs WHERE chunk_id=?", (cid,))
                c.execute("INSERT INTO chunk_vecs(chunk_id, embedding) VALUES(?,?)", (cid, pack(v)))
        job.progress(
            lo + (hi - lo) * min(1.0, (start + len(batch)) / len(items)),
            f"Indexing {min(start + len(batch), len(items))} of {len(items)} passages",
        )


def reindex_all(ctx: AppContext, job: ProgressSink) -> dict[str, int]:
    """Re-embed every chunk after the embedding model changed (D-003)."""
    rows = ctx.db.query("SELECT id, text FROM chunks ORDER BY rowid")
    _embed_chunks(ctx, job, [(r["id"], r["text"]) for r in rows], 0.0, 1.0)
    return {"chunks": len(rows)}


def delete_document(ctx: AppContext, doc_id: str) -> None:
    row = ctx.db.one("SELECT file_path, sha256 FROM library_docs WHERE id=?", (doc_id,))
    if row is None:
        return
    drop_chunks(ctx, doc_id)
    ctx.db.execute("DELETE FROM library_docs WHERE id=?", (doc_id,))  # cascades annotations, links
    remove_original(ctx, row["file_path"])
    shutil.rmtree(ctx.settings.workspace_dir / "files" / "derived" / doc_id, ignore_errors=True)
