from __future__ import annotations

import json
import threading
import time
from collections.abc import Iterator, Sequence
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from scholardesk.api.app import build_context, create_app
from scholardesk.config import Settings
from scholardesk.docmodel.model import DocSettings, Document, Section, parse_block
from scholardesk.docmodel.store import DocumentStore
from scholardesk.llm.client import Message
from scholardesk.llm.testing import ScriptedLLM
from scholardesk.refine.actions import QUICK_ACTIONS, available_actions, instruction_for
from scholardesk.refine.controls import Controls

from .conftest import TOKEN

A = "/api/v1"


# -- fixtures --------------------------------------------------------------------------------------------
def make_doc(kind: str = "report") -> Document:
    def blk(i: str, text: str) -> Any:
        return parse_block({"id": i, "type": "paragraph", "text": text})

    return Document(
        id="d1",
        kind=kind,  # type: ignore[arg-type]
        title="Photosynthesis",
        language="en",
        settings=DocSettings(),
        sections=[
            Section(
                id="s1",
                title="Intro",
                level=1,
                status="done",
                blocks=[
                    blk("a1", "Plants make sugar from light. [@cite:r1]"),
                    blk("a2", "The **light** reactions come first and they need water."),
                    blk("a3", "The Calvin cycle then fixes carbon dioxide into sugar."),
                    parse_block(
                        {"id": "a4", "type": "bullets", "items": ["light", "water", "co2"]}
                    ),
                ],
            ),
            Section(
                id="s2",
                title="Method",
                level=1,
                status="done",
                blocks=[
                    blk("b1", "We measured oxygen output with a probe."),
                    blk("b2", "Each trial lasted ten minutes."),
                ],
            ),
        ],
    )


@pytest.fixture()
def api(tmp_path: Path) -> Iterator[TestClient]:
    ctx = build_context(Settings(data_dir=tmp_path / "d", token=TOKEN))
    with TestClient(create_app(ctx=ctx), headers={"Authorization": f"Bearer {TOKEN}"}) as c:
        c.ctx = ctx  # type: ignore[attr-defined]
        yield c


def store(api: TestClient) -> DocumentStore:
    return DocumentStore(api.ctx.db)  # type: ignore[attr-defined]


def use(api: TestClient, llm: ScriptedLLM) -> ScriptedLLM:
    api.ctx.services["llm"].set(llm, ctx_size=4096)  # type: ignore[attr-defined]
    return llm


def wait(c: TestClient, job_id: str) -> dict[str, Any]:
    end = time.monotonic() + 60
    while time.monotonic() < end:
        j: dict[str, Any] = c.get(f"{A}/jobs/{job_id}").json()
        if j["status"] in {"done", "error", "cancelled"}:
            return j
        time.sleep(0.03)
    raise TimeoutError


def block_in_prompt(ms: Sequence[Message]) -> dict[str, Any]:
    text = ms[0]["content"]
    marker = "The block to rewrite, as JSON: "
    line = text[text.index(marker) + len(marker) :].splitlines()[0]
    data: dict[str, Any] = json.loads(line)
    return data


def rewrite(fn: Any = None) -> Any:
    """A model that rewrites the one block it is shown (upper-cases its text) unless `fn` says otherwise."""

    def reply(ms: Sequence[Message]) -> dict[str, Any]:
        b = block_in_prompt(ms)
        if fn:
            return fn(b)  # type: ignore[no-any-return]
        if "items" in b:
            b["items"] = [i.upper() for i in b["items"]]
        else:
            b["text"] = b["text"].upper()
        return {"blocks": [b]}

    return reply


def refine(api: TestClient, doc_id: str, **body: Any) -> dict[str, Any]:
    r = api.post(f"{A}/documents/{doc_id}/refine", json=body)
    assert r.status_code == 200, r.text
    return wait(api, r.json()["jobId"])


def sel(*ids: str, section: str = "s1", snippet: str | None = None) -> dict[str, Any]:
    return {"sectionId": section, "blockIds": list(ids), "snippet": snippet}


def texts(doc: Document) -> dict[str, str]:
    return {b.id: b.plain_text() for s in doc.sections for b in s.blocks}


# -- quick actions registry and controls -----------------------------------------------------------------
def test_quick_actions_are_a_registry_with_the_seven_from_the_spec() -> None:
    keys = {a["key"] for a in available_actions()}
    assert keys >= {
        "shorten",
        "expand",
        "formalize",
        "simplify",
        "translate",
        "add_example",
        "fix_grammar",
    }
    assert next(a for a in available_actions() if a["key"] == "translate")["needs"] == ["language"]
    assert "French" in instruction_for("translate", {"language": "fr"})
    assert "half" in instruction_for("shorten")


def test_a_new_quick_action_is_one_registered_class() -> None:
    with QUICK_ACTIONS.temporary():

        @QUICK_ACTIONS.register("make_funnier", label="Make it funnier")
        class Funny:
            def instruction(self, params: dict[str, str]) -> str:
                return "Add light humour."

        assert instruction_for("make_funnier") == "Add light humour."
        assert "make_funnier" in {a["key"] for a in available_actions()}
    assert "make_funnier" not in {a["key"] for a in available_actions()}


def test_controls_only_describe_what_was_changed() -> None:
    assert Controls().describe() == "" and not Controls().active
    text = Controls(formality=2, length=-1, level="school").describe()
    assert "very formal" in text and "two thirds" in text and "high-school" in text
    assert (
        Controls(length=1).describe().startswith("Length:")
        and "Tone" not in Controls(length=1).describe()
    )


# -- propose: only the selection is sent and changed ------------------------------------------------------
def test_refine_changes_only_the_selected_blocks_and_writes_nothing(api: TestClient) -> None:
    doc = store(api).create(make_doc())
    llm = use(api, ScriptedLLM().when("You edit one block", rewrite()))
    j = refine(api, doc.id, selection=sel("a2", "a3"), instruction="Make it LOUD")
    assert j["status"] == "done", j
    r = j["result"]
    assert [c["blockId"] for c in r["changes"]] == ["a2", "a3"] and r["baseVersion"] == 1
    assert (
        r["changes"][0]["after"][0]["text"].startswith("THE **LIGHT**")
        and r["changes"][0]["before"]["id"] == "a2"
    )
    assert r["changes"][0]["inline"], "a word-level diff is provided for the review screen"
    assert len(llm.calls) == 2  # one call per selected block, none for the others
    assert store(api).head(doc.id) == 1 and texts(store(api).get(doc.id)) == texts(
        doc
    )  # a proposal is a dry run


def test_unselected_text_never_reaches_the_model_beyond_short_neighbour_context(
    api: TestClient,
) -> None:
    long_far = "Far away sentence " * 40
    d = make_doc()
    d.sections[1].blocks.append(parse_block({"id": "b3", "type": "paragraph", "text": long_far}))
    doc = store(api).create(d)
    llm = use(api, ScriptedLLM().when("You edit one block", rewrite()))
    refine(api, doc.id, selection=sel("b1", section="s2"), instruction="Shorten")
    prompt = llm.calls[0]["messages"][0]["content"]
    assert (
        "We measured oxygen" in prompt
        and "Plants make sugar" not in prompt
        and "Far away" not in prompt
    )
    assert "Each trial lasted ten minutes." in prompt  # the next block is shown as context only


def test_instructions_controls_and_actions(api: TestClient) -> None:
    doc = store(api).create(make_doc())
    llm = use(api, ScriptedLLM().when("You edit one block", rewrite()))
    refine(
        api,
        doc.id,
        selection=sel("a1"),
        action="translate",
        params={"language": "fr"},
        controls={"formality": 2, "level": "expert"},
    )
    p = llm.calls[0]["messages"][0]["content"]
    assert (
        "Translate into French" in p
        and "very formal" in p
        and "PhD" in p
        and "Write in English" in p
    )
    refine(
        api, doc.id, selection=sel("a1"), controls={"length": -2}
    )  # controls alone are a valid request
    assert "a third" in llm.calls[1]["messages"][0]["content"]


def test_an_empty_request_or_unknown_action_is_rejected(api: TestClient) -> None:
    doc = store(api).create(make_doc())
    use(api, ScriptedLLM())
    assert (
        api.post(f"{A}/documents/{doc.id}/refine", json={"selection": sel("a1")}).status_code == 422
    )
    assert (
        api.post(
            f"{A}/documents/{doc.id}/refine", json={"selection": sel("a1"), "action": "nope"}
        ).status_code
        == 422
    )
    assert (
        api.post(
            f"{A}/documents/nope/refine", json={"selection": sel("a1"), "instruction": "x"}
        ).status_code
        == 404
    )


def test_a_stale_selection_and_a_missing_model_are_readable_errors(api: TestClient) -> None:
    doc = store(api).create(make_doc())
    j = refine(api, doc.id, selection=sel("a1"), instruction="Shorten")
    assert j["status"] == "error" and "No model is active" in j["error"]
    use(api, ScriptedLLM())
    j = refine(api, doc.id, selection=sel("ghost"), instruction="Shorten")
    assert j["status"] == "error" and "Select it again" in j["error"]
    j = refine(api, doc.id, selection=sel("a1", section="nope"), instruction="Shorten")
    assert j["status"] == "error" and "no longer exists" in j["error"]


def test_bad_model_output_skips_that_block_and_keeps_the_others(api: TestClient) -> None:
    doc = store(api).create(make_doc())

    def flaky(b: dict[str, Any]) -> dict[str, Any]:
        if "Calvin" in b["text"]:
            return {
                "blocks": [{"type": "paragraph", "text": "x", "bogus": 1}]
            }  # violates the schema
        return {"blocks": [{**b, "text": b["text"] + " More."}]}

    use(api, ScriptedLLM().when("You edit one block", rewrite(flaky)))
    r = refine(api, doc.id, selection=sel("a2", "a3"), instruction="Add")["result"]
    assert [c["blockId"] for c in r["changes"]] == ["a2"]
    assert r["skipped"] == [
        {"blockId": "a3", "reason": "failed", "error": r["skipped"][0]["error"]}
    ]


def test_identical_output_is_reported_as_unchanged_and_images_are_not_text(api: TestClient) -> None:
    d = make_doc()
    d.sections[0].blocks.append(
        parse_block({"id": "img", "type": "image", "assetId": "x", "alt": "a plant"})
    )
    doc = store(api).create(d)
    use(api, ScriptedLLM().when("You edit one block", rewrite(lambda b: {"blocks": [b]})))
    r = refine(api, doc.id, selection=sel("a2", "img"), instruction="Fix")["result"]
    assert r["changes"] == [] and {s["blockId"]: s["reason"] for s in r["skipped"]} == {
        "a2": "unchanged",
        "img": "not_text",
    }


def test_citations_can_be_kept_but_never_invented(api: TestClient) -> None:
    doc = store(api).create(make_doc())
    use(
        api,
        ScriptedLLM().when(
            "You edit one block",
            rewrite(
                lambda b: {
                    "blocks": [
                        {**b, "text": "Sugar from light [@cite:r1] and more [@cite:made_up]."}
                    ]
                }
            ),
        ),
    )
    c = refine(api, doc.id, selection=sel("a1"), instruction="Rewrite")["result"]["changes"][0]
    assert (
        c["after"][0]["text"] == "Sugar from light [@cite:r1] and more ."
        and c["droppedCitations"] == []
    )
    use(
        api,
        ScriptedLLM().when(
            "You edit one block", rewrite(lambda b: {"blocks": [{**b, "text": "No citation now."}]})
        ),
    )
    c = refine(api, doc.id, selection=sel("a1"), instruction="Rewrite")["result"]["changes"][0]
    assert c["droppedCitations"] == ["r1"]  # the review screen warns when a citation would be lost


def test_a_selected_passage_changes_only_that_passage(api: TestClient) -> None:
    doc = store(api).create(make_doc())
    llm = use(
        api,
        ScriptedLLM().when(
            "Rewrite ONLY this selected passage", {"replacement": "need water and light"}
        ),
    )
    snippet = "they need water"
    c = refine(api, doc.id, selection=sel("a2", snippet=snippet), instruction="Reword")["result"][
        "changes"
    ][0]
    assert c["after"][0]["text"] == "The **light** reactions come first and need water and light."
    assert "Selected passage: they need water" in llm.calls[0]["messages"][0][
        "content"
    ] and llm.calls[0]["schema"]["required"] == ["replacement"]
    # a selection that cannot be located in the stored text (it crosses formatting) refines the whole block
    use(api, ScriptedLLM().when("You edit one block", rewrite()))
    c = refine(
        api, doc.id, selection=sel("a2", snippet="light reactions come"), instruction="Reword"
    )["result"]["changes"][0]
    assert c["snippetFallback"] is True and c["after"][0]["text"].isupper()


def test_the_model_may_split_a_block_but_extra_blocks_get_new_ids(api: TestClient) -> None:
    doc = store(api).create(make_doc())
    two = lambda b: {"blocks": [{**b, "text": "First."}, {"type": "paragraph", "text": "Second."}]}  # noqa: E731
    use(api, ScriptedLLM().when("You edit one block", rewrite(two)))
    r = refine(api, doc.id, selection=sel("a3"), instruction="Split")["result"]
    after = r["changes"][0]["after"]
    assert (
        after[0]["id"] == "a3"
        and len(after) == 2
        and after[1]["id"] not in {"a1", "a2", "a3", "a4"}
    )
    api.post(
        f"{A}/documents/{doc.id}/refine/apply",
        json={
            "selection": r["selection"],
            "changes": [{"blockId": "a3", "after": after}],
            "base_version": 1,
        },
    ).raise_for_status()
    ids = [b.id for b in store(api).get(doc.id).section("s1").blocks]  # type: ignore[union-attr]
    assert ids == ["a1", "a2", "a3", after[1]["id"], "a4"]


def test_slides_may_only_receive_slide_blocks(api: TestClient) -> None:
    d = make_doc("slides")
    doc = store(api).create(d)
    llm = use(api, ScriptedLLM().when("You edit one block", rewrite()))
    refine(api, doc.id, selection=sel("a1"), instruction="Shorter")
    allowed = {
        o["properties"]["type"]["const"]
        if "const" in o["properties"]["type"]
        else o["properties"]["type"]["enum"][0]
        for o in llm.calls[0]["schema"]["properties"]["blocks"]["items"]["anyOf"]
    }
    assert allowed == {"bullets", "paragraph", "heading", "table", "chart", "quote"}  # D-024


# -- accept: scope, versions, undo -------------------------------------------------------------------------
def accept(
    api: TestClient, doc_id: str, proposal: dict[str, Any], only: list[str] | None = None
) -> Any:
    changes = [
        {"blockId": c["blockId"], "after": c["after"]}
        for c in proposal["changes"]
        if only is None or c["blockId"] in only
    ]
    return api.post(
        f"{A}/documents/{doc_id}/refine/apply",
        json={
            "selection": proposal["selection"],
            "changes": changes,
            "base_version": proposal["baseVersion"],
        },
    )


def test_accepting_changes_only_selected_blocks_as_one_ai_version_that_undo_reverts(
    api: TestClient,
) -> None:
    doc = store(api).create(make_doc())
    use(api, ScriptedLLM().when("You edit one block", rewrite()))
    proposal = refine(api, doc.id, selection=sel("a2", "a3"), instruction="Loud")["result"]
    r = accept(api, doc.id, proposal, only=["a3"])  # the user rejects a2 and accepts a3
    assert r.status_code == 200
    new = store(api).get(doc.id)
    old = texts(doc)
    now = texts(new)
    assert {k for k in now if now[k] != old[k]} == {"a3"} and new.version == 2
    assert (
        next(v for v in store(api).versions(doc.id) if v["version"] == 2)["author"] == "ai:refine"
    )
    undone = api.post(f"{A}/documents/{doc.id}/undo").json()
    assert undone["changed"] and texts(Document.model_validate(undone["document"])) == old


def test_apply_refuses_anything_outside_the_selection(api: TestClient) -> None:
    doc = store(api).create(make_doc())
    bad = {
        "selection": sel("a2"),
        "changes": [
            {"blockId": "a3", "after": [{"id": "a3", "type": "paragraph", "text": "HACKED"}]}
        ],
    }
    r = api.post(f"{A}/documents/{doc.id}/refine/apply", json=bad)
    assert r.status_code == 422 and "outside the selected text" in r.json()["detail"]
    other_section = {
        "selection": sel("a2"),
        "changes": [
            {"blockId": "b1", "after": [{"id": "b1", "type": "paragraph", "text": "HACKED"}]}
        ],
    }
    assert api.post(f"{A}/documents/{doc.id}/refine/apply", json=other_section).status_code == 422
    swapped = {
        "selection": sel("a2"),
        "changes": [
            {"blockId": "a2", "after": [{"id": "a3", "type": "paragraph", "text": "HACKED"}]}
        ],
    }
    assert api.post(f"{A}/documents/{doc.id}/refine/apply", json=swapped).status_code == 422
    dup = {
        "selection": sel("a2"),
        "changes": [{"blockId": "a2", "after": [{"type": "paragraph", "text": "x"}]}] * 2,
    }
    assert api.post(f"{A}/documents/{doc.id}/refine/apply", json=dup).status_code == 422
    assert store(api).head(doc.id) == 1 and texts(store(api).get(doc.id)) == texts(doc)


def test_apply_detects_that_the_document_changed_meanwhile(api: TestClient) -> None:
    doc = store(api).create(make_doc())
    use(api, ScriptedLLM().when("You edit one block", rewrite()))
    proposal = refine(api, doc.id, selection=sel("a2"), instruction="Loud")["result"]
    store(api).apply(doc.id, [{"op": "set_meta", "patch": {"title": "Changed"}}])
    assert accept(api, doc.id, proposal).status_code == 409


def test_refine_works_on_a_branch_without_touching_main(api: TestClient) -> None:
    s = store(api)
    doc = s.create(make_doc())
    s.create_branch(doc.id, "try")
    use(api, ScriptedLLM().when("You edit one block", rewrite()))
    proposal = refine(api, doc.id, selection=sel("a2"), instruction="Loud", branch="try")["result"]
    r = api.post(
        f"{A}/documents/{doc.id}/refine/apply",
        json={
            "selection": proposal["selection"],
            "changes": [{"blockId": "a2", "after": proposal["changes"][0]["after"]}],
            "branch": "try",
        },
    )
    assert (
        r.status_code == 200
        and texts(s.get(doc.id, branch="try"))["a2"].isupper()
        and not texts(s.get(doc.id))["a2"].isupper()
    )


# -- proofread -----------------------------------------------------------------------------------------------
def proof_doc() -> Document:
    d = make_doc()
    d.sections[0].blocks[0] = parse_block(
        {
            "id": "a1",
            "type": "paragraph",
            "text": "Plants maek sugar from light. [@cite:r1] The the cycle runs.",
        }
    )
    d.sections[0].blocks[3] = parse_block(
        {"id": "a4", "type": "bullets", "items": ["lite is needed", "water"]}
    )
    return d


def proof_reply(ms: Sequence[Message]) -> dict[str, Any]:
    text = ms[0]["content"]
    if "maek" in text:
        return {
            "suggestions": [
                {
                    "original": "maek",
                    "suggestion": "make",
                    "reason": "Spelling.",
                    "kind": "spelling",
                },
                {
                    "original": "The the",
                    "suggestion": "The",
                    "reason": "Repeated word.",
                    "kind": "repetition",
                },
                {
                    "original": "not in the text",
                    "suggestion": "x",
                    "reason": "invented",
                    "kind": "grammar",
                },
                {
                    "original": "sugar from light. [@cite:r1]",
                    "suggestion": "sugar from light.",
                    "reason": "drops a citation",
                    "kind": "clarity",
                },
                {
                    "original": "maek sugar",
                    "suggestion": "make sugar",
                    "reason": "overlaps the first",
                    "kind": "spelling",
                },
            ]
        }
    if "lite" in text:
        return {
            "suggestions": [
                {
                    "original": "lite",
                    "suggestion": "light",
                    "reason": "Spelling.",
                    "kind": "spelling",
                }
            ]
        }
    return {"suggestions": []}


def proofread(api: TestClient, doc_id: str, **body: Any) -> dict[str, Any]:
    return wait(api, api.post(f"{A}/documents/{doc_id}/proofread", json=body).json()["jobId"])


def test_proofread_only_offers_suggestions_that_match_the_real_text(api: TestClient) -> None:
    doc = store(api).create(proof_doc())
    llm = use(api, ScriptedLLM().when("You proofread", proof_reply))
    j = proofread(api, doc.id)
    assert j["status"] == "done", j
    got = {(s["blockId"], s["index"], s["original"]) for s in j["result"]["suggestions"]}
    assert got == {("a1", None, "maek"), ("a1", None, "The the"), ("a4", 0, "lite")}
    assert j["result"]["checked"] == len(llm.calls) and j["result"]["baseVersion"] == 1
    assert all(s["reason"] and s["kind"] for s in j["result"]["suggestions"])
    assert store(api).head(doc.id) == 1  # nothing is written until the user accepts


def test_proofread_can_be_limited_to_some_sections(api: TestClient) -> None:
    doc = store(api).create(proof_doc())
    llm = use(api, ScriptedLLM().when("You proofread", proof_reply))
    proofread(api, doc.id, section_ids=["s2"])
    assert all("maek" not in c["messages"][0]["content"] for c in llm.calls) and len(llm.calls) == 2


def test_accepting_some_suggestions_is_one_undoable_version(api: TestClient) -> None:
    s = store(api)
    doc = s.create(proof_doc())
    use(api, ScriptedLLM().when("You proofread", proof_reply))
    sug = proofread(api, doc.id)["result"]["suggestions"]
    pick = [
        x for x in sug if x["original"] in ("maek", "lite")
    ]  # the user rejects the third suggestion
    r = api.post(
        f"{A}/documents/{doc.id}/proofread/apply",
        json={
            "accept": [
                {k: x[k] for k in ("blockId", "index", "original", "suggestion")} for x in pick
            ],
            "base_version": 1,
        },
    )
    assert r.status_code == 200 and r.json()["applied"] == 2 and r.json()["skipped"] == []
    new = s.get(doc.id)
    assert (
        new.section("s1").blocks[0].text.startswith("Plants make sugar")
        and "The the" in new.section("s1").blocks[0].text
    )  # type: ignore[union-attr]
    assert new.section("s1").blocks[3].items == ["light is needed", "water"]  # type: ignore[union-attr]
    assert new.version == 2 and s.versions(doc.id)[0]["author"] == "ai:proofread"
    assert texts(
        Document.model_validate(api.post(f"{A}/documents/{doc.id}/undo").json()["document"])
    ) == texts(doc)


def test_a_suggestion_that_no_longer_matches_is_skipped_not_guessed(api: TestClient) -> None:
    s = store(api)
    doc = s.create(proof_doc())
    s.apply(
        doc.id,
        [
            {
                "op": "replace_block",
                "sectionId": "s1",
                "blockId": "a1",
                "block": {"type": "paragraph", "text": "Plants make sugar."},
            }
        ],
    )
    r = api.post(
        f"{A}/documents/{doc.id}/proofread/apply",
        json={"accept": [{"blockId": "a1", "original": "maek", "suggestion": "make"}]},
    )
    assert r.status_code == 422 and "no longer match" in r.json()["detail"]
    r = api.post(
        f"{A}/documents/{doc.id}/proofread/apply",
        json={
            "accept": [
                {"blockId": "a1", "original": "maek", "suggestion": "make"},
                {"blockId": "a4", "index": 0, "original": "lite", "suggestion": "light"},
            ]
        },
    )
    assert (
        r.status_code == 200
        and r.json()["applied"] == 1
        and r.json()["skipped"] == [{"blockId": "a1", "original": "maek"}]
    )


def test_proofread_conflict_and_empty_document(api: TestClient) -> None:
    s = store(api)
    doc = s.create(proof_doc())
    s.apply(doc.id, [{"op": "set_meta", "patch": {"title": "New"}}])
    r = api.post(
        f"{A}/documents/{doc.id}/proofread/apply",
        json={
            "accept": [{"blockId": "a1", "original": "maek", "suggestion": "make"}],
            "base_version": 1,
        },
    )
    assert r.status_code == 409
    empty = s.create(Document(id="e1", kind="report", title="Empty", language="en", sections=[]))
    use(api, ScriptedLLM())
    assert "no text to check" in proofread(api, empty.id)["error"]


def test_the_model_failing_on_one_block_does_not_fail_the_pass(api: TestClient) -> None:
    doc = store(api).create(proof_doc())

    def reply(ms: Sequence[Message]) -> dict[str, Any]:
        if "maek" in ms[0]["content"]:
            raise_llm()
        return {"suggestions": []}

    from scholardesk.llm.client import LLMError

    def raise_llm() -> None:
        raise LLMError("boom")

    use(api, ScriptedLLM().when("You proofread", reply))
    j = proofread(api, doc.id)
    assert j["status"] == "done" and j["result"]["failed"] == 1 and j["result"]["suggestions"] == []


def test_refine_prompts_exist_with_eval_cases() -> None:
    cases = json.loads((Path(__file__).parents[2] / "evals" / "refine" / "cases.json").read_text())
    assert {c["prompt"] for c in cases} == {"refine_block", "proofread"}
    assert (
        sum(c["prompt"] == "refine_block" for c in cases) >= 3
        and sum(c["prompt"] == "proofread" for c in cases) >= 2
    )


def test_a_rewrite_about_something_else_is_flagged_as_drift(api: TestClient) -> None:
    doc = store(api).create(make_doc())
    off_topic = rewrite(
        lambda b: {
            "blocks": [{**b, "text": "Mountains rise slowly because tectonic plates collide."}]
        }
    )
    use(api, ScriptedLLM().when("You edit one block", off_topic))
    c = refine(api, doc.id, selection=sel("a3"), instruction="Shorten")["result"]["changes"][0]
    assert c["drift"] is True
    use(
        api,
        ScriptedLLM().when(
            "You edit one block",
            rewrite(
                lambda b: {"blocks": [{**b, "text": "La photosynthèse transforme la lumière."}]}
            ),
        ),
    )
    c = refine(api, doc.id, selection=sel("a3"), action="translate", params={"language": "fr"})[
        "result"
    ]["changes"][0]
    assert "drift" not in c  # a translation legitimately shares no words


def test_a_snippet_reply_that_repeats_the_surrounding_text_is_discarded(api: TestClient) -> None:
    doc = store(api).create(make_doc())
    bad = "need water. The **light** reactions come first and they need water and light"
    use(api, ScriptedLLM().when("Rewrite ONLY this selected passage", {"replacement": bad}))
    r = refine(api, doc.id, selection=sel("a2", snippet="they need water"), instruction="Reword")[
        "result"
    ]
    assert (
        r["changes"] == []
        and r["skipped"][0]["reason"] == "failed"
        and "outside the selection" in r["skipped"][0]["error"]
    )


def test_an_echoed_block_is_retried_once_with_a_firmer_request(api: TestClient) -> None:
    doc = store(api).create(make_doc())
    replies = [
        lambda b: {"blocks": [b]},
        lambda b: {"blocks": [{**b, "text": "Plants make sugar."}]},
    ]
    use(api, ScriptedLLM().when("You edit one block", lambda ms: rewrite(replies.pop(0))(ms)))
    r = refine(api, doc.id, selection=sel("a1"), instruction="Shorten")["result"]
    assert [c["after"][0]["text"] for c in r["changes"]] == ["Plants make sugar."] and r[
        "skipped"
    ] == []


@pytest.mark.parametrize(
    ("path", "prompt", "body"),
    [
        ("refine", "You edit one block", {"selection": sel("a1"), "instruction": "Shorten"}),
        ("proofread", "", {"section_ids": None}),
    ],
)
def test_stopping_an_edit_or_a_check_ends_it_without_a_result(
    api: TestClient, path: str, prompt: str, body: dict[str, Any]
) -> None:
    doc = store(api).create(make_doc())
    asked, answer = threading.Event(), threading.Event()

    def slow(_: Sequence[Message]) -> dict[str, Any]:
        asked.set()
        assert answer.wait(20)
        return {"blocks": [{"type": "paragraph", "text": "Too late."}], "suggestions": []}

    llm = use(api, ScriptedLLM().when(prompt, slow))
    job = api.post(f"{A}/documents/{doc.id}/{path}", json=body).json()["jobId"]
    assert asked.wait(20)
    api.post(f"{A}/jobs/{job}/cancel")
    answer.set()
    done = wait(api, job)
    assert done["status"] == "cancelled" and done["result"] is None
    assert len(llm.calls) == 1  # nothing more was asked of the model
    assert llm.calls[0]["stoppable"]  # and a real model is interrupted, not waited for
