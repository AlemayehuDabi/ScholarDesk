"""The open-access link the search provider itself reported (OpenAlex, Semantic Scholar, arXiv)."""

from __future__ import annotations

import httpx

from scholardesk.research import PDF_RESOLVERS, PaperMeta, ProviderContext


@PDF_RESOLVERS.register("direct", label="Link from the search result", priority=100)
class Direct:
    def resolve(self, http: httpx.Client, meta: PaperMeta, ctx: ProviderContext) -> str | None:
        return meta.pdf_url
