from __future__ import annotations

from typing import Any

import httpx

from scholardesk.research import PROVIDERS, PaperMeta, ProviderContext, clean, norm_doi

API = "https://api.crossref.org/works"


def parse(i: dict[str, Any]) -> PaperMeta:
    parts = ((i.get("issued") or i.get("published") or {}).get("date-parts") or [[None]])[0]
    authors = [
        " ".join(x for x in (a.get("given"), a.get("family")) if x) or a.get("name", "")
        for a in i.get("author", [])
    ]
    return PaperMeta(
        id=f"crossref:{i.get('DOI', '')}",
        title=clean((i.get("title") or ["Untitled"])[0]) or "Untitled",
        authors=[a for a in authors if a],
        year=parts[0] if parts and isinstance(parts[0], int) else None,
        venue=(i.get("container-title") or [None])[0],
        doi=norm_doi(i.get("DOI")),
        abstract=clean(i.get("abstract")),
        url=i.get("URL"),
        pdf_url=None,  # Crossref says nothing reliable about open access: Unpaywall decides
        source="crossref",
        cited_by=i.get("is-referenced-by-count"),
    )


@PROVIDERS.register("crossref", label="Crossref", needs_key=False, priority=70)
class Crossref:
    def search(
        self, http: httpx.Client, query: str, limit: int, ctx: ProviderContext
    ) -> list[PaperMeta]:
        params: dict[str, Any] = {"query": query, "rows": min(limit, 50)}
        if ctx.email:
            params["mailto"] = ctx.email
        r = http.get(API, params=params)
        r.raise_for_status()
        return [parse(i) for i in r.json().get("message", {}).get("items", [])]

    def lookup(self, http: httpx.Client, doi: str, ctx: ProviderContext) -> PaperMeta | None:
        params = {"mailto": ctx.email} if ctx.email else {}
        r = http.get(f"{API}/{doi}", params=params)
        return parse(r.json()["message"]) if r.status_code == 200 else None
