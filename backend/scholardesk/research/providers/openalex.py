from __future__ import annotations

from typing import Any

import httpx

from scholardesk.research import PROVIDERS, PaperMeta, ProviderContext, clean, norm_doi

API = "https://api.openalex.org/works"


def _abstract(inv: dict[str, list[int]] | None) -> str | None:
    if not inv:
        return None
    words: dict[int, str] = {}
    for w, positions in inv.items():
        for p in positions:
            words[p] = w
    return " ".join(words[i] for i in sorted(words))


def parse(w: dict[str, Any]) -> PaperMeta:
    loc = w.get("best_oa_location") or {}
    src = (w.get("primary_location") or {}).get("source") or {}
    return PaperMeta(
        id=f"openalex:{str(w.get('id', '')).rsplit('/', 1)[-1]}",
        title=clean(w.get("display_name") or w.get("title")) or "Untitled",
        authors=[
            a["author"]["display_name"]
            for a in w.get("authorships", [])
            if a.get("author", {}).get("display_name")
        ],
        year=w.get("publication_year"),
        venue=src.get("display_name"),
        doi=norm_doi(w.get("doi")),
        abstract=_abstract(w.get("abstract_inverted_index")),
        url=loc.get("landing_page_url") or w.get("doi") or w.get("id"),
        pdf_url=loc.get("pdf_url") if (w.get("open_access") or {}).get("is_oa") else None,
        source="openalex",
        cited_by=w.get("cited_by_count"),
    )


@PROVIDERS.register("openalex", label="OpenAlex", needs_key=False, priority=90)
class OpenAlex:
    def search(
        self, http: httpx.Client, query: str, limit: int, ctx: ProviderContext
    ) -> list[PaperMeta]:
        params: dict[str, Any] = {"search": query, "per-page": min(limit, 50)}
        if ctx.email:
            params["mailto"] = ctx.email
        r = http.get(API, params=params)
        r.raise_for_status()
        return [parse(w) for w in r.json().get("results", [])]

    def lookup(self, http: httpx.Client, doi: str, ctx: ProviderContext) -> PaperMeta | None:
        params = {"mailto": ctx.email} if ctx.email else {}
        r = http.get(f"{API}/doi:{doi}", params=params)
        return parse(r.json()) if r.status_code == 200 else None
