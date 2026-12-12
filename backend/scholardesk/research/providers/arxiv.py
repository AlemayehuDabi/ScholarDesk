from __future__ import annotations

import xml.etree.ElementTree as ET

import httpx

from scholardesk.research import PROVIDERS, PaperMeta, ProviderContext, clean, norm_doi

API = "https://export.arxiv.org/api/query"
NS = {"a": "http://www.w3.org/2005/Atom", "x": "http://arxiv.org/schemas/atom"}


def parse(xml: str) -> list[PaperMeta]:
    out: list[PaperMeta] = []
    for e in ET.fromstring(xml).findall("a:entry", NS):
        abs_url = (e.findtext("a:id", "", NS) or "").strip()
        arxiv_id = abs_url.rsplit("/abs/", 1)[-1]
        pdf = next(
            (k.get("href") for k in e.findall("a:link", NS) if k.get("title") == "pdf"), None
        ) or (abs_url.replace("/abs/", "/pdf/") if abs_url else None)
        published = e.findtext("a:published", "", NS) or ""
        out.append(
            PaperMeta(
                id=f"arxiv:{arxiv_id}",
                title=clean(e.findtext("a:title", "", NS)) or "Untitled",
                authors=[n.text.strip() for n in e.findall("a:author/a:name", NS) if n.text],
                year=int(published[:4]) if published[:4].isdigit() else None,
                venue="arXiv",
                doi=norm_doi(e.findtext("x:doi", None, NS)),
                abstract=clean(e.findtext("a:summary", "", NS)),
                url=abs_url or None,
                pdf_url=pdf,  # arXiv is open access by definition
                source="arxiv",
            )
        )
    return out


@PROVIDERS.register("arxiv", label="arXiv", needs_key=False, priority=60, min_interval_s=3.0)
class Arxiv:
    def search(
        self, http: httpx.Client, query: str, limit: int, ctx: ProviderContext
    ) -> list[PaperMeta]:
        r = http.get(API, params={"search_query": f"all:{query}", "max_results": min(limit, 50)})
        r.raise_for_status()
        return parse(r.text)
