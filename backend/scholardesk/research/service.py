"""Online research: search, metadata lookup, open-access download. Every request goes through OnlineGate
(purpose "research"), so with the online switch off nothing here can reach the internet."""

from __future__ import annotations

import json
import shutil
import tempfile
import threading
import time
import uuid
from pathlib import Path
from typing import Any

import httpx

from scholardesk.api.deps import AppContext
from scholardesk.errors import UserError
from scholardesk.ingest import pipeline
from scholardesk.jobs.manager import JobCancelled, JobContext, now_iso
from scholardesk.llm.client import Cancelled
from scholardesk.research import (
    PDF_RESOLVERS,
    PROVIDERS,
    PaperMeta,
    ProviderContext,
    autodiscover,
    norm_doi,
    title_key,
    to_csl,
)
from scholardesk.settings_store import load_app_settings

MAX_PDF_BYTES = 120 * 1024 * 1024
DEFAULT_PROVIDERS = ("openalex", "semantic_scholar", "crossref", "arxiv", "pubmed")


class ResearchError(UserError):
    pass


def _provider_context(ctx: AppContext) -> ProviderContext:
    return ProviderContext(email=load_app_settings(ctx.settings).contact_email.strip())


def _http(ctx: AppContext) -> httpx.Client:
    """The only way this package reaches the network. Raises OnlineDisabled when the switch is off."""
    email = _provider_context(ctx).email
    ua = f"ScholarDesk/0.1 (+mailto:{email})" if email else "ScholarDesk/0.1"
    client: httpx.Client = ctx.services["gate"].client(
        "research",
        timeout=25.0,
        headers={"User-Agent": ua},
        transport=ctx.services.get("research_transport"),  # tests inject a fake internet here
    )
    return client


_last_call: dict[str, float] = {}
_pace_lock = threading.Lock()


def _pace(ctx: AppContext, key: str, min_interval: float) -> None:
    """Respect providers' rate limits (arXiv asks for one request every 3 seconds)."""
    if min_interval <= 0 or ctx.services.get("research_no_pacing"):
        return
    with _pace_lock:
        wait = _last_call.get(key, 0.0) + min_interval - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        _last_call[key] = time.monotonic()


def providers_info() -> list[dict[str, Any]]:
    autodiscover()
    return [
        {"key": e.key, "label": e.label, "needsKey": bool(e.meta.get("needs_key"))}
        for e in sorted(PROVIDERS.entries(), key=lambda x: (-x.priority, x.key))
    ]


def merge(papers: list[PaperMeta]) -> list[PaperMeta]:
    """One entry per paper across providers (by DOI, else normalised title), keeping the richest data."""
    by_key: dict[str, PaperMeta] = {}
    order: list[str] = []
    for p in papers:
        key = norm_doi(p.doi) or "t:" + title_key(p.title)
        if key not in by_key:
            by_key[key] = p.model_copy(update={"sources": [p.source]})
            order.append(key)
            continue
        have = by_key[key]
        for f in ("abstract", "venue", "year", "doi", "url", "pdf_url", "cited_by"):
            if not getattr(have, f) and getattr(p, f):
                setattr(have, f, getattr(p, f))
        if len(p.authors) > len(have.authors):
            have.authors = p.authors
        if p.source not in have.sources:
            have.sources.append(p.source)
    return [by_key[k] for k in order]


def search(
    ctx: AppContext,
    query: str,
    providers: list[str] | None = None,
    limit: int = 10,
    *,
    raise_if_offline: bool = False,
) -> dict[str, Any]:
    """{papers, errors}. One provider being down never loses the others' results."""
    autodiscover()
    keys = providers or [k for k in DEFAULT_PROVIDERS if k in PROVIDERS]
    unknown = [k for k in keys if k not in PROVIDERS]
    if unknown:
        raise ResearchError(f"Unknown provider {unknown[0]!r}.")
    pc = _provider_context(ctx)
    found: list[PaperMeta] = []
    errors: dict[str, str] = {}
    unreachable = 0
    with _http(ctx) as http:
        for key in keys:
            entry = PROVIDERS.entry(key)
            _pace(ctx, key, float(entry.meta.get("min_interval_s", 0.0)))
            try:
                found += PROVIDERS.create(key).search(http, query, limit, pc)
            except httpx.HTTPStatusError as exc:
                errors[key] = f"{entry.label} answered with an error ({exc.response.status_code})."
            except httpx.HTTPError:
                errors[key] = f"Could not reach {entry.label}."
                unreachable += 1
            except (ValueError, KeyError, TypeError):
                errors[key] = f"{entry.label} sent something unexpected."
    if raise_if_offline and unreachable == len(
        keys
    ):  # the queue treats "nothing reachable" as no connection
        raise httpx.ConnectError("No provider could be reached")
    return {
        "papers": [{**p.model_dump(), "csl": to_csl(p)} for p in merge(found)],
        "errors": errors,
        # True when no provider could be reached (no internet): the UI keeps working and offers the fetch queue.
        "offline": bool(keys) and unreachable == len(keys),
    }


def lookup(ctx: AppContext, doi: str | None = None, title: str | None = None) -> PaperMeta | None:
    """Complete citation details from a DOI (Crossref first) or, failing that, a title."""
    autodiscover()
    pc = _provider_context(ctx)
    d = norm_doi(doi)
    with _http(ctx) as http:
        if d:
            for key in ("crossref", "openalex", "semantic_scholar"):
                if key in PROVIDERS and hasattr(PROVIDERS.get(key), "lookup"):
                    try:
                        hit = PROVIDERS.create(key).lookup(http, d, pc)
                    except (httpx.HTTPError, ValueError, KeyError):
                        continue
                    if hit:
                        return hit  # type: ignore[no-any-return]
            return None
        if title:
            try:
                results = PROVIDERS.create("crossref").search(http, title, 3, pc)
            except (httpx.HTTPError, ValueError, KeyError):
                return None
            want = title_key(title)
            return next((r for r in results if title_key(r.title) == want), None)
    return None


def resolve_pdf(ctx: AppContext, meta: PaperMeta) -> str | None:
    """A legal open-access PDF address, or None. Never guesses and never uses shadow libraries."""
    autodiscover()
    pc = _provider_context(ctx)
    with _http(ctx) as http:
        for e in sorted(PDF_RESOLVERS.entries(), key=lambda x: -x.priority):
            try:
                url: str | None = PDF_RESOLVERS.create(e.key).resolve(http, meta, pc)
            except (httpx.HTTPError, ValueError, KeyError):
                continue
            if url:
                return url
    return None


def _safe_name(meta: PaperMeta) -> str:
    stem = "".join(c if c.isalnum() or c in " -_" else "" for c in meta.title)[:80].strip()
    return (stem or "paper") + ".pdf"


def download(
    ctx: AppContext, job: JobContext, meta: PaperMeta, collection_id: str | None = None
) -> dict[str, Any]:
    """Open-access PDF -> library (as source 'online', with its citation data). Returns the doc id and the
    ingest job that indexes it."""
    job.progress(0.05, "Looking for a free copy")
    url = resolve_pdf(ctx, meta)
    if not url:
        raise ResearchError("No free (open-access) copy of this paper was found.")
    tmp_dir = Path(tempfile.mkdtemp(dir=ctx.settings.workspace_dir))
    tmp = tmp_dir / _safe_name(meta)
    try:
        with _http(ctx) as http, http.stream("GET", url) as r:
            if r.status_code != 200:
                raise ResearchError(f"The download failed (HTTP {r.status_code}).")
            total = int(r.headers.get("content-length") or 0)
            if total > MAX_PDF_BYTES:
                raise ResearchError("That file is too large to download here.")
            done = 0
            with tmp.open("wb") as f:
                for chunk in r.iter_bytes(1 << 16):
                    done += len(chunk)
                    if done > MAX_PDF_BYTES:
                        raise ResearchError("That file is too large to download here.")
                    f.write(chunk)
                    job.progress(0.1 + 0.8 * (done / total if total else 0.5), "Downloading")
        with tmp.open("rb") as f:
            if f.read(5) != b"%PDF-":
                raise ResearchError(
                    "The link did not give a PDF file (it may need a login), so nothing was saved."
                )
        doc_id, duplicate = pipeline.register_file(ctx, tmp, tmp.name, collection_id)
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)
    ctx.db.execute(
        "UPDATE library_docs SET source='online', title=COALESCE(?, title), csl_json=? WHERE id=?",
        (meta.title, json.dumps(to_csl(meta)), doc_id),
    )
    ingest_job = (
        None
        if duplicate
        else ctx.jobs.submit("library.ingest", lambda jc: pipeline.ingest(ctx, jc, doc_id)).id
    )
    job.progress(1.0, "Added to your library")
    return {"docId": doc_id, "jobId": ingest_job, "duplicate": duplicate, "title": meta.title}


# -- fetch queue ("fetch once, study forever") ---------------------------------------------------------------
def enqueue(ctx: AppContext, kind: str, payload: dict[str, Any]) -> dict[str, Any]:
    if kind not in ("search", "download"):
        raise ResearchError(f"Unknown queue item kind {kind!r}.")
    qid = uuid.uuid4().hex
    ctx.db.execute(
        "INSERT INTO fetch_queue(id,kind,payload_json,status,created_at,updated_at) VALUES(?,?,?,?,?,?)",
        (qid, kind, json.dumps(payload), "pending", now_iso(), now_iso()),
    )
    return queue_item(ctx, qid)


def queue_item(ctx: AppContext, qid: str) -> dict[str, Any]:
    r = ctx.db.one("SELECT * FROM fetch_queue WHERE id=?", (qid,))
    if r is None:
        raise ResearchError("That queue item does not exist.")
    return _item(r)


def _item(r: Any) -> dict[str, Any]:
    return {
        "id": r["id"],
        "kind": r["kind"],
        "payload": json.loads(r["payload_json"] or "{}"),
        "status": r["status"],
        "error": r["error"],
        "result": json.loads(r["result_json"]) if r["result_json"] else None,
        "attempts": r["attempts"],
        "createdAt": r["created_at"],
    }


def queue_list(ctx: AppContext) -> list[dict[str, Any]]:
    return [_item(r) for r in ctx.db.query("SELECT * FROM fetch_queue ORDER BY created_at")]


def queue_pending(ctx: AppContext) -> int:
    r = ctx.db.one("SELECT COUNT(*) AS n FROM fetch_queue WHERE status='pending'")
    return int(r["n"]) if r else 0


def queue_remove(ctx: AppContext, qid: str) -> None:
    ctx.db.execute("DELETE FROM fetch_queue WHERE id=?", (qid,))


def run_queue(ctx: AppContext, job: JobContext) -> dict[str, Any]:
    """Process pending items in order. A network failure stops the run and leaves the rest pending (try
    again when the connection is back); any other failure marks just that item as an error."""
    pending = ctx.db.query("SELECT * FROM fetch_queue WHERE status='pending' ORDER BY created_at")
    done = failed = 0
    stopped = False
    for n, r in enumerate(pending):
        job.progress(n / max(1, len(pending)), f"Item {n + 1} of {len(pending)}")
        payload = json.loads(r["payload_json"] or "{}")
        ctx.db.execute(
            "UPDATE fetch_queue SET status='running', attempts=attempts+1, updated_at=? WHERE id=?",
            (now_iso(), r["id"]),
        )
        try:
            if r["kind"] == "search":
                result = search(
                    ctx,
                    payload["query"],
                    payload.get("providers"),
                    payload.get("limit", 10),
                    raise_if_offline=True,
                )
            else:
                meta = PaperMeta.model_validate(payload["paper"])
                result = download(ctx, job, meta, payload.get("collection_id"))
        except httpx.TransportError:
            ctx.db.execute(
                "UPDATE fetch_queue SET status='pending', updated_at=? WHERE id=?",
                (now_iso(), r["id"]),
            )
            stopped = True
            break
        except (JobCancelled, Cancelled):
            # Stopped by the person: the item waits for the next run instead of counting as failed.
            ctx.db.execute(
                "UPDATE fetch_queue SET status='pending', updated_at=? WHERE id=?",
                (now_iso(), r["id"]),
            )
            raise
        except Exception as exc:  # noqa: BLE001 - one bad item must not block the others
            msg = str(exc) if isinstance(exc, UserError | PermissionError) else "This item failed."
            ctx.db.execute(
                "UPDATE fetch_queue SET status='error', error=?, updated_at=? WHERE id=?",
                (msg, now_iso(), r["id"]),
            )
            failed += 1
            continue
        ctx.db.execute(
            "UPDATE fetch_queue SET status='done', error=NULL, result_json=?, updated_at=? WHERE id=?",
            (json.dumps(result), now_iso(), r["id"]),
        )
        done += 1
    job.progress(1.0, "Done")
    return {"done": done, "failed": failed, "offline": stopped, "remaining": queue_pending(ctx)}
