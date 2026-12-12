"""Reference extraction (PRODUCT 4.4): a paper's bibliography -> structured entries in the user's library.
Splitting is deterministic; the model only converts each raw entry to fields, and anything it returns is
validated (a DOI must look like a DOI, a year like a year)."""

from __future__ import annotations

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
from scholardesk.research import norm_doi, title_key

HEADING = re.compile(
    r"^\W*(references|reference list|bibliography|works cited|literature cited|références|bibliographie|المراجع|المصادر)\W*$",
    re.IGNORECASE,
)
DOI = re.compile(r"^10\.\d{4,9}/\S+$")
BATCH = 6
MAX_ENTRIES = 150
CSL_TYPES = ["article-journal", "book", "chapter", "paper-conference", "report", "webpage", "other"]
SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "entries": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "index": {"type": "integer"},
                    "title": {"type": "string"},
                    "authors": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "family": {"type": "string"},
                                "given": {"type": ["string", "null"]},
                            },
                            "required": ["family"],
                        },
                    },
                    "year": {"type": ["integer", "null"]},
                    "container": {"type": ["string", "null"]},
                    "doi": {"type": ["string", "null"]},
                    "type": {"type": "string", "enum": CSL_TYPES},
                },
                "required": ["index", "title"],
            },
        }
    },
    "required": ["entries"],
}


class ReferenceError_(UserError):
    pass


class ExtractBody(BaseModel):
    doc_id: str
    project_id: str | None = None


class RefBody(BaseModel):
    csl: dict[str, Any]
    project_id: str | None = None
    raw: str | None = Field(default=None, max_length=2000)


_HEAD_WORDS = r"references|reference list|bibliography|works cited|literature cited|références|bibliographie|المراجع|المصادر"
# a heading word followed by the start of a list: "[1]", "1.", or "Surname, I."; chunk text has its lines joined
_HEAD_IN_TEXT = re.compile(
    rf"(?:^|\s)(?:{_HEAD_WORDS})\s+(?=\[?1[\].)]\s|[A-ZÀ-ÖØ-Þ][\w'’\-]+,\s+[A-Z]\.|\[)",
    re.IGNORECASE,
)


def reference_text(ctx: AppContext, doc_id: str) -> str:
    """The text after the last 'References' heading, or '' when there is none."""
    chunks = ctx.db.query(
        "SELECT text, heading_path FROM chunks WHERE doc_id=? ORDER BY ordinal", (doc_id,)
    )
    texts = [c["text"] for c in chunks]
    for i in range(
        len(chunks) - 1, -1, -1
    ):  # the last heading: a table of contents mentions it first
        last = (chunks[i]["heading_path"] or "").split(" > ")[-1].strip()
        if HEADING.match(last):
            return "\n".join(texts[i : i + 80])
        ms = list(_HEAD_IN_TEXT.finditer(texts[i]))
        if ms:
            return "\n".join([texts[i][ms[-1].end() :], *texts[i + 1 : i + 80]])
    return ""


_NUMBER = re.compile(r"(?:^|\s)(?:\[(\d{1,3})\]|(\d{1,3})[.)])\s+(?=\S)")
_APA_START = re.compile(r"\s+(?=[A-ZÀ-ÖØ-Þ][\w'’\-]+,\s+[A-Z]\.)")


def _split_numbered(text: str) -> list[str]:
    """Entries numbered 1, 2, 3... ("[1]" or "1."), found even when the lines were joined into one paragraph.
    Only the next expected number counts, so a page range such as "22-30." is never mistaken for a number."""
    marks: list[tuple[int, int]] = []
    expect = 1
    for m in _NUMBER.finditer(text):
        n = int(m.group(1) or m.group(2))
        if n == expect:
            marks.append((m.start(), m.end()))
            expect += 1
    if len(marks) < 2:
        return []
    bounds = [*(m[0] for m in marks[1:]), len(text)]
    return [
        " ".join(text[start:end].split()) for (_, start), end in zip(marks, bounds, strict=True)
    ]


def _split_apa(text: str) -> list[str]:
    """Split one paragraph where a new "Surname, I." begins, but never inside an author list (after a
    comma, "&" or "and") and never right after a word like "et"."""
    parts: list[str] = []
    last = 0
    for m in _APA_START.finditer(text):
        before = text[last : m.start()].rstrip()
        if (
            not before
            or before[-1] in ",&;"
            or before.endswith((" and", " et", " und", " y", " et al"))
        ):
            continue
        parts.append(text[last : m.start()])
        last = m.end()
    parts.append(text[last:])
    return parts


def split_entries(text: str) -> list[str]:
    """Raw entries: numbered lists, else blank-line blocks, else APA-style author starts."""
    entries = _split_numbered(text)
    if not entries:
        blocks = [" ".join(b.split()) for b in re.split(r"\n\s*\n", text) if b.strip()]
        if len(blocks) < 3:
            blocks = [p for b in blocks or [" ".join(text.split())] for p in _split_apa(b)]
        entries = blocks
    return [e for e in entries if len(e) > 15]


def _valid(raw: dict[str, Any]) -> dict[str, Any] | None:
    title = " ".join(str(raw.get("title", "")).split())
    if len(title) < 3:
        return None
    csl: dict[str, Any] = {
        "type": raw.get("type") if raw.get("type") in CSL_TYPES else "other",
        "title": title,
    }
    authors = [
        {
            k: v
            for k, v in (
                ("family", a.get("family", "").strip()),
                ("given", (a.get("given") or "").strip()),
            )
            if v
        }
        for a in raw.get("authors") or []
    ]
    authors = [a for a in authors if a.get("family")]
    if authors:
        csl["author"] = authors
    y = raw.get("year")
    if isinstance(y, int) and 1000 <= y <= 2100:
        csl["issued"] = {"date-parts": [[y]]}
    if raw.get("container"):
        csl["container-title"] = str(raw["container"]).strip()
    d = norm_doi(raw.get("doi"))
    if d and DOI.match(d):
        csl["DOI"] = d
    return csl


def ground(csl: dict[str, Any], raw: str) -> dict[str, Any] | None:
    """Keep only what the raw entry really says: a DOI, year or author the model made up is dropped, and an
    entry whose title is mostly not in the raw text is rejected. Small models do invent details."""
    low = re.sub(r"\s+", "", raw.lower())
    words = [w for w in re.findall(r"\w+", csl["title"].lower()) if len(w) > 2]
    if words and sum(1 for w in words if w in raw.lower()) / len(words) < 0.6:
        return None
    out = dict(csl)
    if out.get("DOI") and re.sub(r"\s+", "", out["DOI"].lower()) not in low:
        del out["DOI"]
    year = ((out.get("issued") or {}).get("date-parts") or [[None]])[0][0]
    if year is not None and str(year) not in raw:
        out.pop("issued", None)
    if out.get("author"):
        out["author"] = [a for a in out["author"] if (a.get("family") or "").lower() in raw.lower()]
        if not out["author"]:
            del out["author"]
    if out.get("container-title") and out["container-title"].lower() not in raw.lower():
        del out["container-title"]
    return out


def parse_batch(llm: Any, language: str, batch: list[str]) -> list[tuple[int, dict[str, Any]]]:
    listing = "\n".join(f"{i}. {e}" for i, e in enumerate(batch))
    out = llm.json(
        [
            {
                "role": "system",
                "content": render("references_parse", language=language, entries=listing),
            },
            {"role": "user", "content": "Convert them now."},
        ],
        SCHEMA,
        max_tokens=260 * len(batch),
    )
    res = []
    for e in out["entries"]:
        i = e.get("index")
        csl = _valid(e)
        if isinstance(i, int) and 0 <= i < len(batch) and csl:
            csl = ground(csl, batch[i])
            if csl:
                res.append((i, csl))
    return res


def _same(a: dict[str, Any], b: dict[str, Any]) -> bool:
    da, db = norm_doi(a.get("DOI")), norm_doi(b.get("DOI"))
    return bool(da and db and da == db) or title_key(a.get("title", "")) == title_key(
        b.get("title", "")
    )


def in_library(ctx: AppContext, csl: dict[str, Any]) -> str | None:
    for r in ctx.db.query("SELECT id, title, csl_json FROM library_docs WHERE status='ready'"):
        other = json.loads(r["csl_json"]) if r["csl_json"] else {"title": r["title"] or ""}
        if other.get("title") and _same(csl, other):
            return str(r["id"])
    return None


def extract(ctx: AppContext, job: JobContext, body: ExtractBody, language: str) -> dict[str, Any]:
    llm = ctx.services["llm"]
    if not llm.ready:
        raise ReferenceError_("No model is active. Open Models and choose one first.")
    if ctx.db.one("SELECT 1 FROM library_docs WHERE id=?", (body.doc_id,)) is None:
        raise ReferenceError_("That document does not exist.")
    raw = split_entries(reference_text(ctx, body.doc_id))[:MAX_ENTRIES]
    if not raw:
        raise ReferenceError_("No reference list was found in this document.")
    have = [
        json.loads(r["csl_json"])
        for r in ctx.db.query("SELECT csl_json FROM refs WHERE source_doc_id=?", (body.doc_id,))
    ]
    added: list[dict[str, Any]] = []
    failed = skipped = 0
    for start in range(0, len(raw), BATCH):
        job.progress(
            0.03 + 0.94 * start / len(raw),
            f"Reading references {start + 1}–{min(start + BATCH, len(raw))} of {len(raw)}",
        )
        batch = raw[start : start + BATCH]
        try:
            parsed = parse_batch(llm, language, batch)
        except LLMError:
            failed += len(batch)
            continue
        failed += len(batch) - len(parsed)
        for i, csl in parsed:
            if any(_same(csl, h) for h in have):
                skipped += 1
                continue
            have.append(csl)
            rid = uuid.uuid4().hex
            csl["id"] = "ref-" + rid[:8]
            ctx.db.execute(
                "INSERT INTO refs(id,project_id,csl_json,source_doc_id,raw,doc_id,created_at) VALUES(?,?,?,?,?,?,?)",
                (
                    rid,
                    body.project_id,
                    json.dumps(csl),
                    body.doc_id,
                    batch[i],
                    in_library(ctx, csl),
                    now_iso(),
                ),
            )
            added.append({"id": rid, "csl": csl})
    job.progress(1.0, "Done")
    return {"found": len(raw), "added": len(added), "duplicates": skipped, "failed": failed}


def list_refs(
    ctx: AppContext, doc_id: str | None = None, project_id: str | None = None
) -> list[dict[str, Any]]:
    rows = ctx.db.query(
        "SELECT * FROM refs WHERE (? IS NULL OR source_doc_id=?) AND (? IS NULL OR project_id=?) ORDER BY created_at, rowid",
        (doc_id, doc_id, project_id, project_id),
    )
    return [
        {
            "id": r["id"],
            "csl": json.loads(r["csl_json"]),
            "sourceDocId": r["source_doc_id"],
            "raw": r["raw"],
            "libraryDocId": r["doc_id"],
            "createdAt": r["created_at"],
        }
        for r in rows
    ]


def add_ref(ctx: AppContext, body: RefBody) -> dict[str, Any]:
    if not body.csl.get("title"):
        raise ReferenceError_("A reference needs a title.")
    rid = uuid.uuid4().hex
    csl = {**body.csl, "id": "ref-" + rid[:8]}
    ctx.db.execute(
        "INSERT INTO refs(id,project_id,csl_json,raw,doc_id,created_at) VALUES(?,?,?,?,?,?)",
        (rid, body.project_id, json.dumps(csl), body.raw, in_library(ctx, csl), now_iso()),
    )
    return {"id": rid, "csl": csl}


# -- BibTeX (interoperability with Zotero and other managers) -------------------------------------------------------
_BIB_TYPES = {
    "article-journal": "article",
    "book": "book",
    "chapter": "incollection",
    "paper-conference": "inproceedings",
    "report": "techreport",
}


def _bib_escape(s: str) -> str:
    return (
        s.replace("\\", "\\textbackslash{}")
        .replace("{", "\\{")
        .replace("}", "\\}")
        .replace("&", "\\&")
        .replace("%", "\\%")
        .replace("#", "\\#")
    )


def to_bibtex(entries: list[dict[str, Any]]) -> str:
    used: set[str] = set()
    out = []
    for csl in entries:
        authors = csl.get("author") or []
        fam = (
            re.sub(
                r"\W+",
                "",
                (authors[0].get("family") or authors[0].get("literal") or "anon")
                if authors
                else "anon",
            ).lower()
            or "anon"
        )
        year = ((csl.get("issued") or {}).get("date-parts") or [[""]])[0][0]
        word = re.sub(r"\W+", "", (csl.get("title", "").split() or ["x"])[0]).lower()
        key = f"{fam}{year}{word}"
        n = 1
        while key in used:
            n += 1
            key = f"{fam}{year}{word}{n}"
        used.add(key)
        fields = {
            "author": " and ".join(
                f"{a.get('family', a.get('literal', ''))}, {a.get('given', '')}".rstrip(", ")
                for a in authors
            ),
            "title": csl.get("title", ""),
            "year": str(year or ""),
            "journal" if csl.get("type") == "article-journal" else "booktitle": csl.get(
                "container-title", ""
            ),
            "doi": csl.get("DOI", ""),
            "url": csl.get("URL", ""),
        }
        body = ",\n".join(f"  {k} = {{{_bib_escape(v)}}}" for k, v in fields.items() if v)
        out.append(f"@{_BIB_TYPES.get(csl.get('type', ''), 'misc')}{{{key},\n{body}\n}}")
    return "\n\n".join(out) + ("\n" if out else "")
