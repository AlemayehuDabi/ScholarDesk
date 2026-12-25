from __future__ import annotations

import functools
import time
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import httpx
import pymupdf
import pytest
from fastapi.testclient import TestClient

from scholardesk.api.app import build_context, create_app
from scholardesk.config import Settings
from scholardesk.research import PROVIDERS, PaperMeta, autodiscover, norm_doi, to_csl
from scholardesk.research.providers import arxiv, crossref, openalex, pubmed, semantic_scholar
from scholardesk.research.service import merge
from scholardesk.settings_store import load_app_settings, save_app_settings

from .conftest import TOKEN

A = "/api/v1"

OPENALEX = {
    "results": [
        {
            "id": "https://openalex.org/W1",
            "display_name": "Malaria vaccine efficacy in children",
            "publication_year": 2021,
            "doi": "https://doi.org/10.1000/Mal.1",
            "authorships": [
                {"author": {"display_name": "Ada Okafor"}},
                {"author": {"display_name": "Ben Mwangi"}},
            ],
            "primary_location": {"source": {"display_name": "The Lancet"}},
            "abstract_inverted_index": {
                "Vaccines": [0],
                "reduce": [1],
                "malaria": [2],
                "cases": [3],
            },
            "open_access": {"is_oa": True},
            "best_oa_location": {
                "pdf_url": "https://oa.example.org/mal1.pdf",
                "landing_page_url": "https://oa.example.org/mal1",
            },
            "cited_by_count": 42,
        }
    ]
}
S2 = {
    "data": [
        {
            "paperId": "abc",
            "title": "Malaria Vaccine Efficacy in Children",
            "authors": [{"name": "Ada Okafor"}],
            "year": 2021,
            "venue": "Lancet",
            "externalIds": {"DOI": "10.1000/MAL.1"},
            "abstract": "A longer abstract from Semantic Scholar about vaccines.",
            "openAccessPdf": {"url": "https://oa.example.org/mal1.pdf"},
            "url": "https://www.semanticscholar.org/paper/abc",
            "citationCount": 40,
        },
        {
            "paperId": "def",
            "title": "Bed nets and malaria",
            "authors": [],
            "year": 2019,
            "externalIds": {},
        },
    ]
}
ARXIV = """<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
<entry><id>http://arxiv.org/abs/2101.00001v1</id><published>2021-01-02T00:00:00Z</published><title>  Modelling malaria
 transmission </title><summary>We model it.</summary><author><name>Chen Li</name></author>
<link title="pdf" href="http://arxiv.org/pdf/2101.00001v1" rel="related" type="application/pdf"/><arxiv:doi>10.5555/arx.1</arxiv:doi></entry></feed>"""
CROSSREF = {
    "message": {
        "items": [
            {
                "DOI": "10.1000/mal.1",
                "title": ["Malaria vaccine efficacy in children"],
                "author": [{"given": "Ada", "family": "Okafor"}],
                "issued": {"date-parts": [[2021, 5]]},
                "container-title": ["The Lancet"],
                "abstract": "<jats:p>JATS <b>markup</b> abstract.</jats:p>",
                "URL": "https://doi.org/10.1000/mal.1",
                "is-referenced-by-count": 41,
            }
        ]
    }
}
PUBMED_SEARCH = {"esearchresult": {"idlist": ["111", "222"]}}
PUBMED_SUMMARY = {
    "result": {
        "111": {
            "title": "Vaccines and malaria.",
            "authors": [{"name": "Okafor A"}],
            "pubdate": "2020 Mar",
            "fulljournalname": "Malaria Journal",
            "articleids": [{"idtype": "doi", "value": "10.1186/mj.1"}],
        },
        "222": {
            "title": "Second paper",
            "authors": [],
            "pubdate": "2018",
            "source": "BMJ",
            "articleids": [],
        },
    }
}
PUBMED_FETCH = """<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>111</PMID><Article><Abstract>
<AbstractText Label="BACKGROUND">Malaria is serious.</AbstractText><AbstractText>Vaccines help.</AbstractText></Abstract></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>"""


@functools.cache
def pdf_bytes() -> bytes:
    d = pymupdf.open()
    d.new_page().insert_text(
        (72, 72), "Open access malaria paper. Vaccines reduce clinical malaria in children."
    )
    return bytes(d.tobytes())


class Internet:
    """A fake internet: records every request and answers by host."""

    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []
        self.down: set[str] = set()
        self.offline = False
        self.pdf: Callable[[httpx.Request], httpx.Response] = lambda r: httpx.Response(
            200, content=pdf_bytes(), headers={"content-type": "application/pdf"}
        )
        self.unpaywall: dict[str, Any] = {
            "best_oa_location": {"url_for_pdf": "https://oa.example.org/unpaywall.pdf"}
        }

    def __call__(self, r: httpx.Request) -> httpx.Response:
        self.requests.append(r)
        if self.offline:
            raise httpx.ConnectError("no connection", request=r)
        host, path = r.url.host, r.url.path
        if host in self.down:
            return httpx.Response(503)
        if host == "api.openalex.org":
            return httpx.Response(200, json=OPENALEX)
        if host == "api.semanticscholar.org":
            return httpx.Response(200, json=S2)
        if host == "export.arxiv.org":
            return httpx.Response(200, text=ARXIV)
        if host == "api.crossref.org":
            if path.startswith("/works/10.1000"):
                return httpx.Response(200, json={"message": CROSSREF["message"]["items"][0]})
            return httpx.Response(200, json=CROSSREF)
        if host == "eutils.ncbi.nlm.nih.gov":
            if "esearch" in path:
                return httpx.Response(200, json=PUBMED_SEARCH)
            if "esummary" in path:
                return httpx.Response(200, json=PUBMED_SUMMARY)
            return httpx.Response(200, text=PUBMED_FETCH)
        if host == "api.unpaywall.org":
            return httpx.Response(200, json=self.unpaywall)
        if host == "oa.example.org" and path.endswith(".pdf"):
            return self.pdf(r)
        return httpx.Response(404)

    def hosts(self) -> list[str]:
        return [r.url.host for r in self.requests]


@pytest.fixture()
def net() -> Internet:
    return Internet()


@pytest.fixture()
def api(tmp_path: Path, net: Internet) -> Iterator[TestClient]:
    ctx = build_context(Settings(data_dir=tmp_path / "d", token=TOKEN))
    ctx.services["research_transport"] = httpx.MockTransport(net)
    ctx.services["research_no_pacing"] = True
    with TestClient(create_app(ctx=ctx), headers={"Authorization": f"Bearer {TOKEN}"}) as c:
        c.ctx = ctx  # type: ignore[attr-defined]
        yield c


def set_online(api: TestClient, on: bool, email: str = "") -> None:
    ctx = api.ctx  # type: ignore[attr-defined]
    save_app_settings(
        ctx.settings,
        load_app_settings(ctx.settings).model_copy(
            update={"online_enabled": on, "contact_email": email}
        ),
    )


def wait(c: TestClient, job_id: str) -> dict[str, Any]:
    end = time.monotonic() + 60
    while time.monotonic() < end:
        j: dict[str, Any] = c.get(f"{A}/jobs/{job_id}").json()
        if j["status"] in {"done", "error", "cancelled"}:
            return j
        time.sleep(0.03)
    raise TimeoutError


# -- the boundary: online off means nothing leaves the machine -------------------------------------------------
GATED = [
    ("POST", "/online/search", {"query": "malaria"}),
    ("POST", "/online/lookup", {"doi": "10.1000/mal.1"}),
    ("POST", "/online/fetch", {"paper": {"id": "x", "title": "T"}}),
    ("GET", "/online/queue", None),
    ("POST", "/online/queue", {"kind": "search", "payload": {"query": "x"}}),
    ("DELETE", "/online/queue/abc", None),
    ("POST", "/online/queue/run", None),
]


def test_every_online_route_is_403_while_the_switch_is_off_and_nothing_goes_out(
    api: TestClient, net: Internet, no_outbound_network: list[str]
) -> None:
    set_online(api, False)
    for method, path, body in GATED:
        r = api.request(method, f"{A}{path}", json=body)
        assert r.status_code == 403, (method, path, r.text)
        assert "switched off" in r.json()["detail"]
    s = api.get(f"{A}/online/status").json()
    assert s["enabled"] is False and {p["key"] for p in s["providers"]} >= {
        "openalex",
        "semantic_scholar",
        "arxiv",
        "crossref",
        "pubmed",
    }
    assert net.requests == [] and no_outbound_network == [] and api.ctx.services["gate"].log == []  # type: ignore[attr-defined]


def test_the_gate_blocks_research_code_even_if_called_directly(
    api: TestClient, net: Internet
) -> None:
    from scholardesk.net import OnlineDisabled
    from scholardesk.research import service

    set_online(api, False)
    with pytest.raises(OnlineDisabled):
        service.search(api.ctx, "malaria")  # type: ignore[attr-defined]
    assert net.requests == []
    set_online(api, True)
    assert service.search(api.ctx, "malaria")["papers"]  # type: ignore[attr-defined]
    set_online(api, False)  # switching off again takes effect at once
    with pytest.raises(OnlineDisabled):
        service.search(api.ctx, "malaria")  # type: ignore[attr-defined]


# -- providers ---------------------------------------------------------------------------------------------------
def test_each_provider_parses_its_own_format() -> None:
    o = openalex.parse(OPENALEX["results"][0])
    assert (o.title, o.year, o.doi, o.venue, o.authors) == (
        "Malaria vaccine efficacy in children",
        2021,
        "10.1000/mal.1",
        "The Lancet",
        ["Ada Okafor", "Ben Mwangi"],
    )
    assert (
        o.abstract == "Vaccines reduce malaria cases"
        and o.pdf_url == "https://oa.example.org/mal1.pdf"
        and o.cited_by == 42
    )
    s = semantic_scholar.parse(S2["data"][0])
    assert s.doi == "10.1000/mal.1" and s.pdf_url and s.source == "semantic_scholar"
    a = arxiv.parse(ARXIV)[0]
    assert (
        a.title == "Modelling malaria transmission"
        and a.year == 2021
        and a.doi == "10.5555/arx.1"
        and a.pdf_url.endswith("2101.00001v1")
        and a.id == "arxiv:2101.00001v1"
    )
    c = crossref.parse(CROSSREF["message"]["items"][0])
    assert (
        c.abstract == "JATS markup abstract." and c.year == 2021 and c.pdf_url is None
    )  # Crossref never claims open access
    p = pubmed.parse_summary("111", PUBMED_SUMMARY["result"]["111"])
    assert p.year == 2020 and p.doi == "10.1186/mj.1" and p.url.endswith("/111/")
    assert pubmed.parse_abstracts(PUBMED_FETCH) == {"111": "Malaria is serious. Vaccines help."}


def test_provider_registry_takes_a_new_provider_as_one_class() -> None:
    autodiscover()
    with PROVIDERS.temporary():

        @PROVIDERS.register("core", label="CORE", needs_key=True)
        class Core:
            def search(
                self, http: httpx.Client, query: str, limit: int, ctx: Any
            ) -> list[PaperMeta]:
                return [PaperMeta(id="core:1", title=f"About {query}", source="core")]

        assert PROVIDERS.create("core").search(None, "x", 1, None)[0].title == "About x"  # type: ignore[arg-type]
    assert "core" not in PROVIDERS


def test_merge_dedupes_by_doi_or_title_and_keeps_the_richest_data() -> None:
    a = PaperMeta(id="a:1", title="Same Paper", doi="10.1/X", source="a", authors=["A"])
    b = PaperMeta(
        id="b:1",
        title="Same paper!",
        doi="https://doi.org/10.1/x",
        source="b",
        abstract="Has abstract",
        authors=["A", "B"],
        pdf_url="https://oa/x.pdf",
    )
    c = PaperMeta(id="c:1", title="Untitled thing", source="c")
    d = PaperMeta(id="d:1", title="untitled   THING", source="d", year=2020)
    out = merge([a, b, c, d])
    assert len(out) == 2
    assert (
        out[0].abstract == "Has abstract"
        and out[0].authors == ["A", "B"]
        and out[0].pdf_url
        and out[0].sources == ["a", "b"]
    )
    assert out[1].year == 2020 and norm_doi("DOI:10.1/ABC") == "10.1/abc"


def test_csl_conversion_has_what_citation_styles_need() -> None:
    csl = to_csl(
        PaperMeta(
            id="x",
            title="T",
            authors=["Ada Okafor", "Smith, John"],
            year=2021,
            venue="J",
            doi="10.1/x",
        )
    )
    assert (
        csl["author"]
        == [{"family": "Okafor", "given": "Ada"}, {"family": "Smith", "given": "John"}]
        and csl["issued"] == {"date-parts": [[2021]]}
        and csl["DOI"] == "10.1/x"
    )


# -- search / lookup ---------------------------------------------------------------------------------------------
def test_search_merges_providers_and_reports_the_ones_that_failed(
    api: TestClient, net: Internet
) -> None:
    set_online(api, True, email="me@example.org")
    net.down.add("api.semanticscholar.org")
    r = api.post(f"{A}/online/search", json={"query": "malaria vaccine", "limit": 5})
    assert r.status_code == 200
    body = r.json()
    titles = [p["title"] for p in body["papers"]]
    assert (
        "Malaria vaccine efficacy in children" in titles
        and "Modelling malaria transmission" in titles
    )
    top = next(p for p in body["papers"] if p["doi"] == "10.1000/mal.1")
    assert set(top["sources"]) >= {"openalex", "crossref", "pubmed"} or set(top["sources"]) >= {
        "openalex",
        "crossref",
    }
    assert (
        top["abstract"] and top["pdf_url"] and top["csl"]["DOI"] == "10.1000/mal.1"
    )  # ready to save as a reference
    assert (
        list(body["errors"]) == ["semantic_scholar"]
        and "error (503)" in body["errors"]["semantic_scholar"]
    )
    assert set(net.hosts()) <= {
        "api.openalex.org",
        "api.semanticscholar.org",
        "api.crossref.org",
        "export.arxiv.org",
        "eutils.ncbi.nlm.nih.gov",
    }


def test_search_can_pick_providers_and_sends_a_polite_user_agent(
    api: TestClient, net: Internet
) -> None:
    set_online(api, True, email="me@example.org")
    api.post(
        f"{A}/online/search", json={"query": "malaria", "providers": ["openalex"]}
    ).raise_for_status()
    assert net.hosts() == ["api.openalex.org"]
    r = net.requests[0]
    assert (
        "mailto:me@example.org" in r.headers["user-agent"]
        and r.url.params["mailto"] == "me@example.org"
    )
    set_online(api, True, email="")
    net.requests.clear()
    api.post(
        f"{A}/online/search", json={"query": "malaria", "providers": ["openalex"]}
    ).raise_for_status()
    assert (
        "mailto" not in net.requests[0].url.params
        and "@" not in net.requests[0].headers["user-agent"]
    )
    assert (
        api.post(f"{A}/online/search", json={"query": "malaria", "providers": ["nope"]}).status_code
        == 422
    )


def test_an_unreachable_provider_is_reported_not_raised(api: TestClient, net: Internet) -> None:
    set_online(api, True)
    net.offline = True
    body = api.post(f"{A}/online/search", json={"query": "malaria"}).json()
    assert (
        body["papers"] == []
        and len(body["errors"]) == 5
        and all("Could not reach" in m for m in body["errors"].values())
    )


def test_search_says_offline_when_no_provider_is_reachable_and_one_is_enough_to_stay_online(
    api: TestClient, net: Internet
) -> None:
    assert api.get(f"{A}/online/status").json()["enabled"] is True  # online first (D-023)
    net.offline = True
    body = api.post(f"{A}/online/search", json={"query": "malaria"}).json()
    assert body["offline"] is True and body["papers"] == []
    net.offline = False
    ok = api.post(f"{A}/online/search", json={"query": "malaria"}).json()
    assert ok["offline"] is False and ok["papers"]


def test_metadata_lookup_by_doi_and_by_title(api: TestClient) -> None:
    set_online(api, True)
    r = api.post(f"{A}/online/lookup", json={"doi": "https://doi.org/10.1000/MAL.1"}).json()
    assert (
        r["paper"]["title"] == "Malaria vaccine efficacy in children"
        and r["csl"]["DOI"] == "10.1000/mal.1"
    )
    by_title = api.post(
        f"{A}/online/lookup", json={"title": "Malaria vaccine efficacy in children"}
    ).json()
    assert by_title["paper"]["doi"] == "10.1000/mal.1"
    assert api.post(f"{A}/online/lookup", json={"title": "A title nobody wrote"}).status_code == 404
    assert api.post(f"{A}/online/lookup", json={}).status_code == 422


# -- open-access download -------------------------------------------------------------------------------------------
def paper(**over: Any) -> dict[str, Any]:
    return PaperMeta(
        id="openalex:W1",
        title="Malaria vaccine efficacy in children",
        authors=["Ada Okafor"],
        year=2021,
        doi="10.1000/mal.1",
        pdf_url="https://oa.example.org/mal1.pdf",
        source="openalex",
        **over,
    ).model_dump()


def test_open_access_pdf_goes_into_the_library_with_its_citation_data(
    api: TestClient, net: Internet
) -> None:
    set_online(api, True)
    j = wait(api, api.post(f"{A}/online/fetch", json={"paper": paper()}).json()["jobId"])
    assert j["status"] == "done", j
    res = j["result"]
    assert wait(api, res["jobId"])["status"] == "done"
    doc = next(d for d in api.get(f"{A}/library").json() if d["id"] == res["docId"])
    assert doc["status"] == "ready" and doc["title"] == "Malaria vaccine efficacy in children"
    assert doc["csl"]["DOI"] == "10.1000/mal.1" and doc["csl"]["author"] == [
        {"family": "Okafor", "given": "Ada"}
    ]
    row = api.ctx.db.one("SELECT source FROM library_docs WHERE id=?", (res["docId"],))  # type: ignore[attr-defined]
    assert row["source"] == "online"
    again = wait(api, api.post(f"{A}/online/fetch", json={"paper": paper()}).json()["jobId"])
    assert again["result"]["duplicate"] is True and again["result"]["docId"] == res["docId"]


def test_download_uses_unpaywall_only_when_the_search_gave_no_link_and_an_email_exists(
    api: TestClient, net: Internet
) -> None:
    set_online(api, True, email="")
    no_link = paper()
    no_link["pdf_url"] = None
    j = wait(api, api.post(f"{A}/online/fetch", json={"paper": no_link}).json()["jobId"])
    assert (
        j["status"] == "error" and "No free (open-access) copy" in j["error"]
    )  # no email: Unpaywall is not even asked
    assert "api.unpaywall.org" not in net.hosts()
    set_online(api, True, email="me@example.org")
    j = wait(api, api.post(f"{A}/online/fetch", json={"paper": no_link}).json()["jobId"])
    assert (
        j["status"] == "done"
        and "api.unpaywall.org" in net.hosts()
        and net.requests[-1].url.path == "/unpaywall.pdf"
    )


def test_a_download_that_is_not_a_pdf_or_fails_is_refused(api: TestClient, net: Internet) -> None:
    set_online(api, True)
    net.pdf = lambda r: httpx.Response(
        200, content=b"<html>please log in</html>", headers={"content-type": "text/html"}
    )
    j = wait(api, api.post(f"{A}/online/fetch", json={"paper": paper()}).json()["jobId"])
    assert j["status"] == "error" and "did not give a PDF" in j["error"]
    net.pdf = lambda r: httpx.Response(403)
    j = wait(api, api.post(f"{A}/online/fetch", json={"paper": paper()}).json()["jobId"])
    assert j["status"] == "error" and "HTTP 403" in j["error"]
    net.pdf = lambda r: httpx.Response(
        200, content=b"%PDF-1.4", headers={"content-length": str(500 * 1024 * 1024)}
    )
    j = wait(api, api.post(f"{A}/online/fetch", json={"paper": paper()}).json()["jobId"])
    assert j["status"] == "error" and "too large" in j["error"]
    assert api.get(f"{A}/library").json() == []  # nothing half-saved


# -- fetch queue ---------------------------------------------------------------------------------------------------
def test_the_queue_waits_for_a_connection_then_fetches_and_keeps_results(
    api: TestClient, net: Internet
) -> None:
    set_online(api, True)
    q1 = api.post(
        f"{A}/online/queue",
        json={"kind": "search", "payload": {"query": "malaria vaccine", "providers": ["openalex"]}},
    ).json()
    q2 = api.post(
        f"{A}/online/queue", json={"kind": "download", "payload": {"paper": paper()}}
    ).json()
    assert [q["status"] for q in api.get(f"{A}/online/queue").json()] == [
        "pending",
        "pending",
    ] and q1["attempts"] == 0
    assert api.get(f"{A}/online/status").json()["pending"] == 2
    net.offline = True  # no connection: the run stops and everything stays queued
    j = wait(api, api.post(f"{A}/online/queue/run").json()["jobId"])
    assert j["result"] == {"done": 0, "failed": 0, "offline": True, "remaining": 2}
    assert all(q["status"] == "pending" for q in api.get(f"{A}/online/queue").json())
    net.offline = False  # connection is back
    j = wait(api, api.post(f"{A}/online/queue/run").json()["jobId"])
    assert j["result"] == {"done": 2, "failed": 0, "offline": False, "remaining": 0}
    items = {q["id"]: q for q in api.get(f"{A}/online/queue").json()}
    assert items[q1["id"]]["status"] == "done" and items[q1["id"]]["result"]["papers"]
    assert items[q2["id"]]["status"] == "done" and items[q2["id"]]["result"]["docId"]
    assert api.delete(f"{A}/online/queue/{q1['id']}").json() == {"ok": True}
    assert len(api.get(f"{A}/online/queue").json()) == 1


def test_one_failing_queue_item_does_not_block_the_others(api: TestClient, net: Internet) -> None:
    set_online(api, True)
    bad = paper()
    bad["pdf_url"] = None  # no email set: no open-access copy can be found
    api.post(f"{A}/online/queue", json={"kind": "download", "payload": {"paper": bad}})
    api.post(
        f"{A}/online/queue",
        json={"kind": "search", "payload": {"query": "malaria", "providers": ["openalex"]}},
    )
    j = wait(api, api.post(f"{A}/online/queue/run").json()["jobId"])
    assert j["result"]["done"] == 1 and j["result"]["failed"] == 1
    states = {q["kind"]: q for q in api.get(f"{A}/online/queue").json()}
    assert (
        states["download"]["status"] == "error"
        and "No free" in states["download"]["error"]
        and states["search"]["status"] == "done"
    )
    assert (
        api.post(f"{A}/online/queue", json={"kind": "nonsense", "payload": {}}).status_code == 422
    )


def test_switching_online_off_stops_a_queue_run_from_touching_the_network(
    api: TestClient, net: Internet
) -> None:
    set_online(api, True)
    api.post(f"{A}/online/queue", json={"kind": "search", "payload": {"query": "malaria"}})
    set_online(api, False)
    from scholardesk.research import service

    j = api.ctx.jobs.submit("t", lambda jc: service.run_queue(api.ctx, jc))  # type: ignore[attr-defined]
    done = wait(api, j.id)
    assert (
        done["result"]["failed"] == 1 and net.requests == []
    )  # refused by the gate, queue item marked as an error
