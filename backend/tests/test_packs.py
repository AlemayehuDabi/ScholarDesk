from __future__ import annotations

import hashlib
import shutil
import time
from collections.abc import Iterator, Sequence
from pathlib import Path
from typing import Any

import httpx
import pytest
from evals.citations.build import build_pdf
from fastapi.testclient import TestClient

from scholardesk.api.app import build_context, create_app
from scholardesk.config import Settings
from scholardesk.llm.testing import ScriptedLLM
from scholardesk.packs import retrieve, store, zim
from scholardesk.packs.html import clean_text, extract
from scholardesk.rag.qa import NOT_COVERED

from .conftest import TOKEN
from .packs_fixture import make_zim

A = "/api/v1"


@pytest.fixture(scope="module")
def zim_file(tmp_path_factory: pytest.TempPathFactory) -> Path:
    return make_zim(tmp_path_factory.mktemp("zim") / "bio_test.zim")


@pytest.fixture()
def api(tmp_path: Path) -> Iterator[TestClient]:
    ctx = build_context(Settings(data_dir=tmp_path / "d", token=TOKEN))
    with TestClient(create_app(ctx=ctx), headers={"Authorization": f"Bearer {TOKEN}"}) as c:
        c.ctx, c.tmp = ctx, tmp_path  # type: ignore[attr-defined]
        yield c


def wait(c: TestClient, job_id: str) -> dict[str, Any]:
    end = time.monotonic() + 60
    while time.monotonic() < end:
        j: dict[str, Any] = c.get(f"{A}/jobs/{job_id}").json()
        if j["status"] in {"done", "error", "cancelled"}:
            return j
        time.sleep(0.03)
    raise TimeoutError


def install(api: TestClient, zim_file: Path, name: str = "bio_test.zim") -> None:
    shutil.copyfile(zim_file, api.ctx.settings.packs_dir / name)  # type: ignore[attr-defined]


# -- catalog ---------------------------------------------------------------------------------------------------------
def test_the_shipped_catalog_is_complete_and_points_at_kiwix() -> None:
    cat = store.catalog()
    assert (
        len(cat) >= 10
        and len({p["id"] for p in cat}) == len(cat)
        and len({p["filename"] for p in cat}) == len(cat)
    )
    for p in cat:
        assert p["url"].startswith("https://download.kiwix.org/zim/") and p["url"].endswith(
            p["filename"]
        )
        assert (
            p["language"] in ("en", "fr", "ar")
            and p["size_bytes"] > 1_000_000
            and len(p["sha256"]) == 64
        )
        assert p["license"] and p["title"] and p["description"]
    assert {p["language"] for p in cat} == {"en", "fr", "ar"}  # every UI language has packs
    assert (
        min(p["size_bytes"] for p in cat) < 30_000_000
    )  # and some are small enough for slow links


def test_catalog_view_marks_installed_and_what_fits_on_disk(
    api: TestClient, zim_file: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    first = store.catalog()[0]
    shutil.copyfile(zim_file, api.ctx.settings.packs_dir / first["filename"])  # type: ignore[attr-defined]
    view = {p["id"]: p for p in api.get(f"{A}/packs/catalog").json()}
    assert (
        view[first["id"]]["installed"] is True
        and view[store.catalog()[1]["id"]]["installed"] is False
    )
    monkeypatch.setattr(shutil, "disk_usage", lambda p: shutil._ntuple_diskusage(10**12, 0, 1000))
    assert not any(p["fits"] for p in api.get(f"{A}/packs/catalog").json())


# -- import / remove / read ----------------------------------------------------------------------------------------------
def test_import_from_a_usb_path_then_list_and_remove(api: TestClient, zim_file: Path) -> None:
    j = wait(api, api.post(f"{A}/packs/import", json={"path": str(zim_file)}).json()["jobId"])
    assert j["status"] == "done" and j["result"]["packId"] == "local-bio-test"
    [pack] = api.get(f"{A}/packs/installed").json()
    assert (
        pack["id"] == "local-bio-test"
        and pack["title"] == "Test pack"
        and pack["articles"] == 4
        and pack["fullText"]
        and pack["sizeBytes"] > 0
        and not pack["broken"]
    )
    again = wait(api, api.post(f"{A}/packs/import", json={"path": str(zim_file)}).json()["jobId"])
    assert again["status"] == "error" and "already installed" in again["error"]
    assert api.delete(f"{A}/packs/local-bio-test").json() == {"ok": True}
    assert api.get(f"{A}/packs/installed").json() == [] and not list(
        api.ctx.settings.packs_dir.glob("*")
    )  # type: ignore[attr-defined]
    assert api.delete(f"{A}/packs/local-bio-test").status_code == 422


def test_a_damaged_pack_file_is_listed_and_can_be_removed(api: TestClient) -> None:
    broken = api.ctx.settings.packs_dir / "half.zim"  # type: ignore[attr-defined]
    broken.write_bytes(b"cut off while it was being copied" * 50)
    [pack] = api.get(f"{A}/packs/installed").json()
    assert pack["id"] == "local-half" and pack["broken"]
    assert api.delete(f"{A}/packs/local-half").json() == {"ok": True}
    assert not broken.exists() and api.get(f"{A}/packs/installed").json() == []


def test_import_rejects_bad_files_and_relative_paths(api: TestClient, tmp_path: Path) -> None:
    junk = tmp_path / "junk.zim"
    junk.write_bytes(b"this is not a zim file" * 100)
    assert (
        "not a valid knowledge pack"
        in wait(api, api.post(f"{A}/packs/import", json={"path": str(junk)}).json()["jobId"])[
            "error"
        ]
    )
    txt = tmp_path / "notes.txt"
    txt.write_text("hello")
    assert (
        "Choose a .zim file"
        in wait(api, api.post(f"{A}/packs/import", json={"path": str(txt)}).json()["jobId"])[
            "error"
        ]
    )
    assert api.post(f"{A}/packs/import", json={"path": "pack.zim"}).status_code == 422
    assert list(api.ctx.settings.packs_dir.glob("*")) == []  # type: ignore[attr-defined]


def test_a_damaged_file_in_the_packs_folder_is_flagged_not_fatal(
    api: TestClient, zim_file: Path
) -> None:
    install(api, zim_file)
    (api.ctx.settings.packs_dir / "broken.zim").write_bytes(b"x" * 500)  # type: ignore[attr-defined]
    packs = {p["filename"]: p for p in api.get(f"{A}/packs/installed").json()}
    assert packs["broken.zim"]["broken"] is True and packs["bio_test.zim"]["broken"] is False


def test_articles_are_read_as_clean_sections(api: TestClient, zim_file: Path) -> None:
    install(api, zim_file)
    a = api.get(f"{A}/packs/local-bio-test/article", params={"path": "Photosynthesis"}).json()
    assert a["title"] == "Photosynthesis" and [s["heading"] for s in a["sections"]] == [
        "",
        "Light reactions",
    ]  # lead + one section, no "References"
    body = " ".join(s["text"] for s in a["sections"])
    assert (
        "thylakoid" in body
        and "var x" not in body
        and "[1]" not in body
        and "nobody should cite" not in body
    )
    redirected = api.get(
        f"{A}/packs/local-bio-test/article", params={"path": "Photosynthesis_(process)"}
    ).json()
    assert redirected["title"] == "Photosynthesis"  # redirects are followed
    assert api.get(f"{A}/packs/local-bio-test/article", params={"path": "Nope"}).status_code == 422
    assert api.get(f"{A}/packs/missing/article", params={"path": "x"}).status_code == 422
    hits = api.get(
        f"{A}/packs/local-bio-test/search", params={"q": "mitochondria cell energy"}
    ).json()
    assert [h["path"] for h in hits][:1] == ["Mitochondrion"]


def test_html_extraction_drops_boilerplate() -> None:
    html = (
        "<html><head><title>T</title><style>p{}</style></head><body><nav>menu</nav><h1>T</h1><p>Lead text[1].</p>"
        "<div class='navbox'>box</div><table><tr><td>cell</td></tr></table><h2>History</h2><p>Past.</p>"
        "<span class='mw-editsection'>[edit]</span><h2>External links</h2><p>links</p></body></html>"
    )
    title, secs = extract(html)
    assert title == "T" and [(s.heading, clean_text(s.text)) for s in secs] == [
        ("T", "Lead text."),
        ("History", "Past."),
    ]


# -- download ------------------------------------------------------------------------------------------------------------------
def test_download_verifies_the_checksum_and_needs_an_explicit_action(
    api: TestClient, zim_file: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    data = zim_file.read_bytes()
    entry = dict(
        store.catalog()[0],
        sha256=hashlib.sha256(data).hexdigest(),
        size_bytes=len(data),
        url="https://download.kiwix.org/zim/x/pack.zim",
        filename="pack.zim",
    )
    monkeypatch.setattr(store, "catalog", lambda: [entry])
    seen: list[httpx.Request] = []

    def server(r: httpx.Request) -> httpx.Response:
        seen.append(r)
        return httpx.Response(200, content=data, headers={"content-length": str(len(data))})

    api.ctx.services["download_transport"] = httpx.MockTransport(server)  # type: ignore[attr-defined]
    j = wait(api, api.post(f"{A}/packs/download", json={"id": entry["id"]}).json()["jobId"])
    assert (
        j["status"] == "done"
        and j["result"]["alreadyInstalled"] is False
        and seen[0].url.host == "download.kiwix.org"
    )
    assert [p["id"] for p in api.get(f"{A}/packs/installed").json()] == [entry["id"]]
    assert (
        wait(api, api.post(f"{A}/packs/download", json={"id": entry["id"]}).json()["jobId"])[
            "result"
        ]["alreadyInstalled"]
        is True
    )
    assert len(seen) == 1
    assert api.post(f"{A}/packs/download", json={"id": "nope"}).status_code == 404


def test_a_corrupt_download_is_rejected_and_nothing_is_left(
    api: TestClient, zim_file: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    data = zim_file.read_bytes()
    entry = dict(store.catalog()[0], sha256="0" * 64, size_bytes=len(data), filename="pack.zim")
    monkeypatch.setattr(store, "catalog", lambda: [entry])
    api.ctx.services["download_transport"] = httpx.MockTransport(
        lambda r: httpx.Response(200, content=data)
    )  # type: ignore[attr-defined]
    j = wait(api, api.post(f"{A}/packs/download", json={"id": entry["id"]}).json()["jobId"])
    assert j["status"] == "error" and list(api.ctx.settings.packs_dir.glob("*.zim")) == []  # type: ignore[attr-defined]


def test_not_enough_disk_space_is_a_clear_error(
    api: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(shutil, "disk_usage", lambda p: shutil._ntuple_diskusage(10**9, 0, 10**6))
    j = wait(
        api, api.post(f"{A}/packs/download", json={"id": store.catalog()[0]["id"]}).json()["jobId"]
    )
    assert j["status"] == "error" and "Not enough free disk space" in j["error"]


# -- retrieval ---------------------------------------------------------------------------------------------------------------------
class CountingEmbedder:
    def __init__(self, inner: Any) -> None:
        self.inner, self.model_id, self.dim, self.texts = inner, inner.model_id, inner.dim, []  # type: ignore[var-annotated]
        self.min_similarity = getattr(inner, "min_similarity", 0.99)

    def embed(self, texts: Sequence[str], kind: str = "passage") -> list[list[float]]:
        if kind == "passage":
            self.texts += list(texts)
        return self.inner.embed(texts, kind=kind)  # type: ignore[no-any-return]


def test_pack_retrieval_finds_the_right_article_and_embeds_only_what_it_needs(
    api: TestClient, zim_file: Path
) -> None:
    install(api, zim_file)
    emb = CountingEmbedder(api.ctx.services["embedder"])  # type: ignore[attr-defined]
    api.ctx.services["embedder"] = emb  # type: ignore[attr-defined]
    hits = retrieve.search_packs(api.ctx, "How do plants use sunlight to make sugar?")  # type: ignore[attr-defined]
    assert (
        hits
        and hits[0].doc_title == "Photosynthesis"
        and hits[0].pack_id == "local-bio-test"
        and hits[0].article_path == "Photosynthesis"
    )
    assert (
        hits[0].doc_id == "pack:local-bio-test"
        and "sunlight" in hits[0].text
        and hits[0].pack_title == "Test pack"
    )
    embedded = len(emb.texts)
    assert 0 < embedded <= 8  # a handful of passages, never the whole pack
    again = retrieve.search_packs(api.ctx, "How do plants use sunlight to make sugar?")  # type: ignore[attr-defined]
    assert len(emb.texts) == embedded and [h.chunk_id for h in again] == [
        h.chunk_id for h in hits
    ]  # cached: nothing re-embedded
    assert api.ctx.db.one("SELECT COUNT(*) AS n FROM pack_chunks")["n"] == embedded  # type: ignore[attr-defined]
    only = retrieve.search_packs(api.ctx, "mitochondria", ["nope"])  # type: ignore[attr-defined]
    assert only == []


def test_removing_a_pack_clears_its_cache(api: TestClient, zim_file: Path) -> None:
    install(api, zim_file)
    retrieve.search_packs(api.ctx, "photosynthesis sunlight")  # type: ignore[attr-defined]
    assert api.ctx.db.one("SELECT COUNT(*) AS n FROM pack_chunks")["n"] > 0  # type: ignore[attr-defined]
    api.delete(f"{A}/packs/local-bio-test")
    assert api.ctx.db.one("SELECT COUNT(*) AS n FROM pack_chunks")["n"] == 0  # type: ignore[attr-defined]


# -- grounded answers from packs ----------------------------------------------------------------------------------------------------
def chat(api: TestClient, scope: dict[str, Any]) -> str:
    return str(api.post(f"{A}/chats", json={"mode": "qa", "scope": scope}).json()["id"])


def ask(api: TestClient, cid: str, text: str) -> dict[str, Any]:
    return wait(api, api.post(f"{A}/chats/{cid}/messages", json={"text": text}).json()["jobId"])


def test_pack_grounded_answers_cite_the_pack_article(api: TestClient, zim_file: Path) -> None:
    install(api, zim_file)
    llm = ScriptedLLM().when(
        "Passages:", "Plants use sunlight, water and carbon dioxide to make sugar [1]."
    )
    api.ctx.services["llm"].set(llm)  # type: ignore[attr-defined]
    j = ask(
        api,
        chat(api, {"pack_ids": ["*"], "library": False}),
        "How do plants use sunlight to make sugar?",
    )
    assert j["status"] == "done", j
    c = j["result"]["citations"][0]
    assert (
        c["packId"] == "local-bio-test"
        and c["articlePath"] == "Photosynthesis"
        and c["title"] == "Photosynthesis"
        and c["label"].startswith("Test pack")
    )
    assert c["docId"] == "pack:local-bio-test" and "sunlight" in c["quote"]
    assert "Test pack" in llm.calls[0]["messages"][-1]["content"]


def test_a_question_the_packs_do_not_cover_is_refused_without_calling_the_model(
    api: TestClient, zim_file: Path
) -> None:
    install(api, zim_file)
    llm = ScriptedLLM()
    api.ctx.services["llm"].set(llm)  # type: ignore[attr-defined]
    j = ask(
        api,
        chat(api, {"pack_ids": ["*"], "library": False}),
        "Explain quantum cryptography key distribution protocols",
    )
    assert (
        j["result"]["content"] == NOT_COVERED["en"]
        and j["result"]["citations"] == []
        and llm.calls == []
    )


def test_packs_and_the_library_can_be_used_together(api: TestClient, zim_file: Path) -> None:
    install(api, zim_file)
    with build_pdf(api.tmp / "b.pdf").open("rb") as f:  # type: ignore[attr-defined]
        ref = api.post(f"{A}/library/upload", files={"file": ("b.pdf", f)}).json()
    wait(api, ref["jobId"])
    api.ctx.services["llm"].set(
        ScriptedLLM().when("Passages:", lambda ms: "Both sources agree [1][4].")
    )  # type: ignore[attr-defined]
    j = ask(
        api,
        chat(api, {"doc_ids": [ref["docId"]], "pack_ids": ["*"]}),
        "How do plants use photosynthesis, chlorophyll and light?",
    )
    cites = j["result"]["citations"]
    assert j["status"] == "done" and {bool(c.get("packId")) for c in cites} == {
        True,
        False,
    }  # one from each
    assert any(c["docId"] == ref["docId"] for c in cites)


def test_without_pack_scope_nothing_in_the_packs_folder_is_read(
    api: TestClient, zim_file: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    install(api, zim_file)
    monkeypatch.setattr(zim, "search", lambda *a, **k: pytest.fail("packs must not be touched"))
    api.ctx.services["llm"].set(ScriptedLLM())  # type: ignore[attr-defined]
    j = ask(api, chat(api, {}), "How do plants use sunlight?")
    assert j["status"] == "done" and "no ready documents" in j["result"]["content"].lower()
