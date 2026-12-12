from __future__ import annotations

from typing import Any

import httpx

from scholardesk.research import PROVIDERS, PaperMeta, ProviderContext, clean, norm_doi

API = "https://api.semanticscholar.org/graph/v1/paper"
FIELDS = "title,authors,year,venue,externalIds,abstract,openAccessPdf,url,citationCount"


def parse(p: dict[str, Any]) -> PaperMeta:
    ids = p.get("externalIds") or {}
    return PaperMeta(
        id=f"semantic_scholar:{p.get('paperId', '')}",
        title=clean(p.get("title")) or "Untitled",
        authors=[a["name"] for a in p.get("authors", []) if a.get("name")],
        year=p.get("year"),
        venue=p.get("venue") or None,
        doi=norm_doi(ids.get("DOI")),
        abstract=clean(p.get("abstract")),
        url=p.get("url"),
        pdf_url=(p.get("openAccessPdf") or {}).get("url") or None,
        source="semantic_scholar",
        cited_by=p.get("citationCount"),
    )


@PROVIDERS.register("semantic_scholar", label="Semantic Scholar", needs_key=False, priority=80)
class SemanticScholar:
    def search(
        self, http: httpx.Client, query: str, limit: int, ctx: ProviderContext
    ) -> list[PaperMeta]:
        r = http.get(
            f"{API}/search", params={"query": query, "limit": min(limit, 100), "fields": FIELDS}
        )
        r.raise_for_status()
        return [parse(p) for p in r.json().get("data", [])]

    def lookup(self, http: httpx.Client, doi: str, ctx: ProviderContext) -> PaperMeta | None:
        r = http.get(f"{API}/DOI:{doi}", params={"fields": FIELDS})
        return parse(r.json()) if r.status_code == 200 else None
