from __future__ import annotations

import xml.etree.ElementTree as ET
from typing import Any

import httpx

from scholardesk.research import PROVIDERS, PaperMeta, ProviderContext, clean, norm_doi

BASE = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils"


def parse_summary(uid: str, d: dict[str, Any]) -> PaperMeta:
    doi = next((a["value"] for a in d.get("articleids", []) if a.get("idtype") == "doi"), None)
    year = str(d.get("pubdate", ""))[:4]
    return PaperMeta(
        id=f"pubmed:{uid}",
        title=clean(d.get("title")) or "Untitled",
        authors=[a["name"] for a in d.get("authors", []) if a.get("name")],
        year=int(year) if year.isdigit() else None,
        venue=d.get("fulljournalname") or d.get("source"),
        doi=norm_doi(doi),
        url=f"https://pubmed.ncbi.nlm.nih.gov/{uid}/",
        source="pubmed",
    )


def parse_abstracts(xml: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for art in ET.fromstring(xml).iter("PubmedArticle"):
        uid = art.findtext(".//PMID") or ""
        text = " ".join("".join(t.itertext()) for t in art.iter("AbstractText"))
        if uid and text.strip():
            out[uid] = " ".join(text.split())
    return out


@PROVIDERS.register("pubmed", label="PubMed", needs_key=False, priority=50, min_interval_s=0.4)
class PubMed:
    def search(
        self, http: httpx.Client, query: str, limit: int, ctx: ProviderContext
    ) -> list[PaperMeta]:
        extra: dict[str, Any] = {"tool": "scholardesk"}
        if ctx.email:
            extra["email"] = ctx.email
        r = http.get(
            f"{BASE}/esearch.fcgi",
            params={
                "db": "pubmed",
                "term": query,
                "retmax": min(limit, 50),
                "retmode": "json",
                **extra,
            },
        )
        r.raise_for_status()
        ids: list[str] = r.json().get("esearchresult", {}).get("idlist", [])
        if not ids:
            return []
        s = http.get(
            f"{BASE}/esummary.fcgi",
            params={"db": "pubmed", "id": ",".join(ids), "retmode": "json", **extra},
        )
        s.raise_for_status()
        result = s.json().get("result", {})
        papers = [parse_summary(i, result[i]) for i in ids if i in result]
        try:  # abstracts are a nice-to-have: a failure here must not lose the search results
            f = http.get(
                f"{BASE}/efetch.fcgi",
                params={"db": "pubmed", "id": ",".join(ids), "retmode": "xml", **extra},
            )
            abstracts = parse_abstracts(f.text) if f.status_code == 200 else {}
        except (httpx.HTTPError, ET.ParseError):
            abstracts = {}
        for p in papers:
            p.abstract = abstracts.get(p.id.split(":", 1)[1])
        return papers
