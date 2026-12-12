"""Research tools (PRODUCT 4.4/4.5): the literature matrix, table and reference extraction, multi-paper
synthesis (all local), and optional online search through registered providers (OnlineGate only)."""

from __future__ import annotations

import re
from typing import Any, Protocol, runtime_checkable

import httpx
from pydantic import BaseModel, Field

from scholardesk.registry import Registry, registry


class PaperMeta(BaseModel):
    """One paper as returned by any provider."""

    id: str  # "<provider>:<provider's id>"
    title: str
    authors: list[str] = Field(default_factory=list)
    year: int | None = None
    venue: str | None = None
    doi: str | None = None
    abstract: str | None = None
    url: str | None = None  # landing page
    pdf_url: str | None = None  # only ever an open-access file
    source: str = ""
    sources: list[str] = Field(default_factory=list)
    cited_by: int | None = None


class ProviderContext(BaseModel):
    """What a provider may use: a contact address for polite use of free APIs (never required)."""

    email: str = ""


@runtime_checkable
class ResearchProvider(Protocol):
    def search(
        self, http: httpx.Client, query: str, limit: int, ctx: ProviderContext
    ) -> list[PaperMeta]: ...


@runtime_checkable
class PdfResolver(Protocol):
    def resolve(self, http: httpx.Client, meta: PaperMeta, ctx: ProviderContext) -> str | None: ...


# New provider = one module in scholardesk/research/providers/ with @PROVIDERS.register("key", label="...").
# It may also define `lookup(http, doi, ctx) -> PaperMeta | None` for metadata lookup by DOI.
PROVIDERS: Registry[type[ResearchProvider]] = registry(
    "research_providers", protocol=ResearchProvider
)
PDF_RESOLVERS: Registry[type[PdfResolver]] = registry("pdf_resolvers", protocol=PdfResolver)

_TAGS = re.compile(r"<[^>]+>")


def clean(text: str | None) -> str | None:
    """Provider text without markup (Crossref abstracts are JATS XML) and with collapsed whitespace."""
    if not text:
        return None
    out = " ".join(_TAGS.sub(" ", text).split())
    return out or None


def norm_doi(doi: str | None) -> str | None:
    if not doi:
        return None
    d = re.sub(r"^(https?://(dx\.)?doi\.org/|doi:)", "", doi.strip(), flags=re.IGNORECASE).lower()
    return d or None


def title_key(title: str) -> str:
    return re.sub(r"\W+", " ", title.lower()).strip()


def to_csl(meta: PaperMeta) -> dict[str, Any]:
    """CSL-JSON, the format every citation style and the library's csl_json column use."""

    def person(name: str) -> dict[str, str]:
        if "," in name:
            fam, _, giv = name.partition(",")
            return {"family": fam.strip(), "given": giv.strip()}
        parts = name.split()
        return (
            {"family": parts[-1], "given": " ".join(parts[:-1])}
            if len(parts) > 1
            else {"literal": name}
        )

    csl: dict[str, Any] = {"type": "article-journal", "title": meta.title}
    if meta.authors:
        csl["author"] = [person(a) for a in meta.authors]
    if meta.year:
        csl["issued"] = {"date-parts": [[meta.year]]}
    if meta.venue:
        csl["container-title"] = meta.venue
    if meta.doi:
        csl["DOI"] = meta.doi
    if meta.url:
        csl["URL"] = meta.url
    if meta.abstract:
        csl["abstract"] = meta.abstract
    return csl


def autodiscover() -> None:
    PROVIDERS.autodiscover("scholardesk.research.providers")
