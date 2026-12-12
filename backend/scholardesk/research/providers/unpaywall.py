"""Finds a legal open-access PDF for a DOI. Needs a contact email (the service requires one), taken from
the user's optional setting; without it nothing is looked up."""

from __future__ import annotations

import httpx

from scholardesk.research import PDF_RESOLVERS, PaperMeta, ProviderContext


@PDF_RESOLVERS.register("unpaywall", label="Unpaywall", priority=50)
class Unpaywall:
    def resolve(self, http: httpx.Client, meta: PaperMeta, ctx: ProviderContext) -> str | None:
        if not meta.doi or not ctx.email:
            return None
        r = http.get(f"https://api.unpaywall.org/v2/{meta.doi}", params={"email": ctx.email})
        if r.status_code != 200:
            return None
        loc = r.json().get("best_oa_location") or {}
        return loc.get("url_for_pdf") or None
