from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from pydantic import ValidationError

from scholardesk.docmodel.blocks import BLOCKS, cites_in, strip_markup
from scholardesk.docmodel.diff import diff_documents, inline_diff
from scholardesk.docmodel.model import Document, Section, parse_block
from scholardesk.docmodel.ops import OpError, apply_ops, parse_ops
from scholardesk.docmodel.store import ConflictError, DocumentStore, NotFound
from scholardesk.errors import UserError
from scholardesk.storage.db import Database


def para(id_: str, text: str) -> dict[str, Any]:
    return {"id": id_, "type": "paragraph", "text": text}


def sample() -> Document:
    return Document(
        id="d1",
        title="Report",
        language="en",
        sections=[
            Section(
                id="s1",
                title="Intro",
                status="done",
                blocks=[
                    parse_block(para("b1", "First paragraph.")),
                    parse_block(para("b2", "Second one.")),
                ],
            ),
            Section(
                id="s2",
                title="Body",
                status="done",
                blocks=[parse_block({"id": "b3", "type": "bullets", "items": ["a", "b"]})],
            ),
        ],
    )


@pytest.fixture()
def store(tmp_path: Path) -> DocumentStore:
    db = Database(tmp_path / "t.db")
    db.migrate()
    return DocumentStore(db)


# -- schema ---------------------------------------------------------------------------------------------
def test_every_contract_block_type_is_registered() -> None:
    assert set(BLOCKS.keys()) == {
        "paragraph",
        "heading",
        "bullets",
        "quote",
        "table",
        "chart",
        "diagram",
        "image",
        "callout",
        "equation",
        "page_break",
    }
    assert {e.key for e in BLOCKS.find(writable=True)} >= {
        "paragraph",
        "bullets",
        "table",
        "chart",
        "callout",
    }


def test_blocks_reject_unknown_types_and_extra_fields() -> None:
    for bad in (
        {"type": "video"},
        {"type": "paragraph", "text": "x", "color": "red"},
        {"type": "heading", "level": 9, "text": "x"},
        {"type": "callout", "variant": "danger", "text": "x"},
        {"type": "chart", "chart": {"type": "radar"}},
    ):
        with pytest.raises(ValidationError):
            parse_block(bad)


def test_documents_round_trip_through_json_and_reject_extras() -> None:
    d = sample()
    again = Document.model_validate_json(d.model_dump_json())
    assert again == d and again.sections[0].blocks[0].type == "paragraph"
    with pytest.raises(ValidationError):
        Document.model_validate({**d.model_dump(), "surprise": 1})
    with pytest.raises(ValidationError):
        Document.model_validate({**d.model_dump(), "kind": "poster"})


def test_a_new_block_type_is_one_registered_class_and_documents_accept_it() -> None:
    from typing import Literal

    from scholardesk.docmodel.blocks import _Block
    from scholardesk.docmodel.model import refresh_models

    with BLOCKS.temporary():

        @BLOCKS.register("divider", label="Divider")
        class DividerBlock(_Block):
            type: Literal["divider"] = "divider"
            style: str = "line"

        refresh_models()
        d = Document.model_validate(
            {"sections": [{"id": "s", "blocks": [{"type": "divider", "style": "dots"}]}]}
        )
        assert d.sections[0].blocks[0].type == "divider"  # type: ignore[union-attr]
    refresh_models()  # back to the built-in set
    with pytest.raises(ValidationError):
        Document.model_validate({"sections": [{"id": "s", "blocks": [{"type": "divider"}]}]})


def test_rich_text_helpers() -> None:
    assert strip_markup("**bold** and *it* and `code` [@cite:r1]") == "bold and it and code"
    assert cites_in("see [@cite:r1] and [@cite:ref-2]") == ["r1", "ref-2"]
    d = sample()
    assert d.word_count() == 6 and "First paragraph." in d.sections[0].blocks[0].plain_text()


# -- ops --------------------------------------------------------------------------------------------------
def ops(*raw: dict[str, Any]) -> list[Any]:
    return parse_ops(list(raw))


def test_block_operations() -> None:
    d = sample()
    out = apply_ops(
        d,
        ops(
            {
                "op": "replace_block",
                "sectionId": "s1",
                "blockId": "b1",
                "block": {"type": "paragraph", "text": "Rewritten."},
            },
            {
                "op": "insert_block",
                "sectionId": "s1",
                "afterBlockId": "b1",
                "block": para("b4", "Inserted."),
            },
            {
                "op": "insert_block",
                "sectionId": "s1",
                "afterBlockId": None,
                "block": para("b0", "Top."),
            },
            {"op": "delete_block", "sectionId": "s1", "blockId": "b2"},
        ),
    )
    assert [b.id for b in out.sections[0].blocks] == ["b0", "b1", "b4"]
    assert out.sections[0].blocks[1].text == "Rewritten."  # type: ignore[union-attr]
    assert d.sections[0].blocks[0].text == "First paragraph."  # type: ignore[union-attr]  # the original is untouched


def test_replace_block_keeps_the_block_identity_even_if_the_new_block_has_another_id() -> None:
    out = apply_ops(
        sample(),
        ops({"op": "replace_block", "sectionId": "s1", "blockId": "b1", "block": para("zzz", "x")}),
    )
    assert out.sections[0].blocks[0].id == "b1"


def test_section_operations_and_moves() -> None:
    out = apply_ops(
        sample(),
        ops(
            {
                "op": "insert_section",
                "afterSectionId": "s1",
                "section": {"id": "s3", "title": "Middle", "level": 2},
            },
            {"op": "move_section", "sectionId": "s2", "toIndex": 0},
            {
                "op": "move_block",
                "sectionId": "s1",
                "blockId": "b2",
                "toSectionId": "s2",
                "toIndex": 0,
            },
        ),
    )
    assert [s.id for s in out.sections] == ["s2", "s1", "s3"]
    assert [b.id for b in out.section("s2").blocks] == ["b2", "b3"]  # type: ignore[union-attr]
    out2 = apply_ops(
        out,
        ops(
            {"op": "delete_section", "sectionId": "s3"},
            {
                "op": "replace_section",
                "section": {"id": "s1", "title": "Renamed", "status": "done"},
            },
        ),
    )
    assert [s.id for s in out2.sections] == ["s2", "s1"] and out2.section("s1").title == "Renamed"  # type: ignore[union-attr]


def test_meta_and_bibliography_operations() -> None:
    out = apply_ops(
        sample(),
        ops(
            {
                "op": "set_meta",
                "patch": {
                    "title": "New",
                    "themeId": "minimal",
                    "settings": {"tone": "formal", "targetWords": 500},
                },
            },
            {"op": "set_meta", "patch": {"settings": {"citationStyle": "apa"}}},
            {"op": "set_bibliography", "bibliography": [{"id": "r1", "csl": {"title": "A paper"}}]},
        ),
    )
    assert out.title == "New" and out.themeId == "minimal"
    assert (
        out.settings.tone == "formal"
        and out.settings.citationStyle == "apa"
        and out.settings.targetWords == 500
    )  # merged
    assert out.bibliography[0].id == "r1"


@pytest.mark.parametrize(
    "bad,needle",
    [
        (
            {
                "op": "replace_block",
                "sectionId": "nope",
                "blockId": "b1",
                "block": {"type": "paragraph"},
            },
            "no section",
        ),
        (
            {
                "op": "replace_block",
                "sectionId": "s1",
                "blockId": "nope",
                "block": {"type": "paragraph"},
            },
            "no block",
        ),
        ({"op": "insert_block", "sectionId": "s1", "block": {"type": "video"}}, "invalid block"),
        ({"op": "insert_block", "sectionId": "s1", "block": para("b3", "dup id")}, "share the id"),
        ({"op": "insert_section", "section": {"id": "s1", "title": "dup"}}, "same id"),
        ({"op": "set_meta", "patch": {"kind": "slides"}}, "cannot be changed"),
        ({"op": "set_meta", "patch": {"settings": {"tone": "sarcastic"}}}, ""),
        ({"op": "delete_block", "sectionId": "s2", "blockId": "b1"}, "no block"),
    ],
)
def test_invalid_operations_are_rejected_with_clear_errors(
    bad: dict[str, Any], needle: str
) -> None:
    with pytest.raises(OpError) as e:
        apply_ops(sample(), ops(bad))
    assert needle in str(e.value) and "Change 1" in str(e.value)


def test_unknown_op_is_rejected_at_parse_time() -> None:
    with pytest.raises(OpError, match="Change 2"):
        parse_ops([{"op": "set_meta", "patch": {}}, {"op": "explode"}])


def test_ops_are_atomic_one_bad_op_changes_nothing() -> None:
    d = sample()
    with pytest.raises(OpError):
        apply_ops(
            d,
            ops(
                {"op": "delete_block", "sectionId": "s1", "blockId": "b1"},
                {"op": "delete_block", "sectionId": "s1", "blockId": "nope"},
            ),
        )
    assert [b.id for b in d.sections[0].blocks] == ["b1", "b2"]


# -- store: versions ---------------------------------------------------------------------------------------
def test_create_and_apply_creates_versions_with_ops_recorded(store: DocumentStore) -> None:
    d = store.create(sample(), project_id=None)
    assert d.version == 1 and store.head("d1") == 1
    v2 = store.apply(
        "d1",
        [
            {
                "op": "replace_block",
                "sectionId": "s1",
                "blockId": "b1",
                "block": {"type": "paragraph", "text": "v2"},
            }
        ],
        author="ai:refine",
    )
    assert v2.version == 2 and store.get("d1").sections[0].blocks[0].text == "v2"  # type: ignore[union-attr]
    assert store.get("d1", version=1).sections[0].blocks[0].text == "First paragraph."  # type: ignore[union-attr]
    vs = store.versions("d1")
    assert (
        [v["version"] for v in vs] == [2, 1]
        and vs[0]["author"] == "ai:refine"
        and vs[0]["summary"] == {"replace_block": 1}
    )
    assert store.list_documents()[0]["head_version"] == 2


def test_stale_writes_are_rejected_not_silently_overwritten(store: DocumentStore) -> None:
    store.create(sample())
    store.apply("d1", [{"op": "set_meta", "patch": {"title": "A"}}], base_version=1)
    with pytest.raises(ConflictError, match="changed"):
        store.apply("d1", [{"op": "set_meta", "patch": {"title": "B"}}], base_version=1)
    assert store.get("d1").title == "A"


def test_a_failed_apply_writes_no_version(store: DocumentStore) -> None:
    store.create(sample())
    with pytest.raises(OpError):
        store.apply("d1", [{"op": "delete_block", "sectionId": "s1", "blockId": "nope"}])
    assert store.head("d1") == 1 and len(store.versions("d1")) == 1


def test_consecutive_user_edits_are_coalesced_but_ai_edits_never_are(store: DocumentStore) -> None:
    store.create(sample())
    for t in ("a", "ab", "abc"):
        store.apply(
            "d1",
            [
                {
                    "op": "replace_block",
                    "sectionId": "s1",
                    "blockId": "b1",
                    "block": {"type": "paragraph", "text": t},
                }
            ],
            coalesce=True,
        )
    assert store.head("d1") == 2  # three keystroke-saves, one version
    assert store.get("d1").sections[0].blocks[0].text == "abc"  # type: ignore[union-attr]
    store.apply(
        "d1", [{"op": "set_meta", "patch": {"title": "AI"}}], author="ai:write", coalesce=True
    )
    store.apply(
        "d1", [{"op": "set_meta", "patch": {"title": "AI 2"}}], author="ai:write", coalesce=True
    )
    assert (
        store.head("d1") == 4
    )  # every AI change is its own version (always individually undoable)


def test_undo_and_redo_walk_history_without_rewriting_it(store: DocumentStore) -> None:
    store.create(sample())
    for t in ("one", "two", "three"):
        store.apply("d1", [{"op": "set_meta", "patch": {"title": t}}], author="ai:x")
    assert store.get("d1").title == "three"
    assert store.undo("d1").title == "two"  # type: ignore[union-attr]
    assert store.undo("d1").title == "one"  # type: ignore[union-attr]  # consecutive undos keep going back
    assert store.redo("d1").title == "two"  # type: ignore[union-attr]
    assert store.undo("d1").title == "one"  # type: ignore[union-attr]
    assert store.undo("d1").title == "Report"  # type: ignore[union-attr]
    assert store.undo("d1") is None or store.undo("d1").title == "Report"  # type: ignore[union-attr]
    assert len(store.versions("d1")) > 4  # nothing was deleted: undo/redo are new versions
    assert store.get("d1", version=4).title == "three"  # the old snapshots are all still there


def test_redo_is_only_available_right_after_an_undo(store: DocumentStore) -> None:
    store.create(sample())
    store.apply("d1", [{"op": "set_meta", "patch": {"title": "x"}}])
    assert store.redo("d1") is None
    store.undo("d1")
    store.apply(
        "d1", [{"op": "set_meta", "patch": {"title": "y"}}]
    )  # a new edit clears the redo chain
    assert store.redo("d1") is None


def test_revert_to_any_version(store: DocumentStore) -> None:
    store.create(sample())
    store.apply("d1", [{"op": "set_meta", "patch": {"title": "v2"}}], author="ai:x")
    store.apply("d1", [{"op": "set_meta", "patch": {"title": "v3"}}], author="ai:x")
    r = store.revert("d1", 1)
    assert r.title == "Report" and r.version == 4
    assert store.versions("d1")[0]["kind"] == "revert"
    with pytest.raises(NotFound):
        store.revert("d1", 99)


def test_unknown_document_and_version_errors(store: DocumentStore) -> None:
    with pytest.raises(NotFound):
        store.get("nope")
    store.create(sample())
    with pytest.raises(NotFound):
        store.get("d1", version=7)


# -- branches ----------------------------------------------------------------------------------------------
def test_branches_let_you_try_a_rewrite_without_losing_the_original(store: DocumentStore) -> None:
    store.create(sample())
    store.create_branch("d1", "bolder")
    store.apply(
        "d1",
        [
            {
                "op": "replace_block",
                "sectionId": "s1",
                "blockId": "b1",
                "block": {"type": "paragraph", "text": "A bolder opening!"},
            }
        ],
        author="ai:refine",
        branch="bolder",
    )
    assert store.get("d1", branch="bolder").sections[0].blocks[0].text == "A bolder opening!"  # type: ignore[union-attr]
    assert store.get("d1").sections[0].blocks[0].text == "First paragraph."  # type: ignore[union-attr]  # main untouched
    assert {b["name"] for b in store.branches("d1")} == {"main", "bolder"}
    d = diff_documents(store.get("d1"), store.get("d1", branch="bolder"))
    assert d["summary"]["changed"] == 1
    merged = store.merge_branch("d1", "bolder")
    assert (
        merged.sections[0].blocks[0].text == "A bolder opening!"
        and store.get("d1").sections[0].blocks[0].text == "A bolder opening!"
    )  # type: ignore[union-attr]
    assert [b["name"] for b in store.branches("d1")] == ["main"]
    assert store.versions("d1")[0]["kind"] == "merge"


def test_branch_rules(store: DocumentStore) -> None:
    store.create(sample())
    store.create_branch("d1", "alt")
    for bad in ("main", "", "has/slash", "x" * 50):
        with pytest.raises(UserError):
            store.create_branch("d1", bad)
    with pytest.raises(UserError, match="already exists"):
        store.create_branch("d1", "alt")
    with pytest.raises(NotFound):
        store.head("d1", "missing")
    with pytest.raises(UserError, match="cannot be deleted"):
        store.delete_branch("d1", "main")
    store.create_branch("d1", "from-v1", from_version=1)
    store.delete_branch("d1", "alt")
    assert {b["name"] for b in store.branches("d1")} == {"main", "from-v1"}


def test_deleting_a_document_removes_versions_and_branches(store: DocumentStore) -> None:
    store.create(sample())
    store.create_branch("d1", "alt")
    store.delete("d1")
    assert store.db.one("SELECT COUNT(*) AS n FROM doc_versions")["n"] == 0  # type: ignore[index]
    assert store.db.one("SELECT COUNT(*) AS n FROM doc_branches")["n"] == 0  # type: ignore[index]


# -- diff --------------------------------------------------------------------------------------------------
def test_inline_word_diff() -> None:
    segs = inline_diff("the quick brown fox", "the slow brown fox jumps")
    assert (
        {"op": "delete", "text": "quick"} in segs
        and {"op": "insert", "text": "slow"} in segs
        and {"op": "insert", "text": "jumps"} in segs
    )
    assert inline_diff("same", "same") == [{"op": "equal", "text": "same"}]


def test_block_diff_reports_added_removed_changed_moved_and_meta() -> None:
    a = sample()
    b = apply_ops(
        a,
        ops(
            {
                "op": "replace_block",
                "sectionId": "s1",
                "blockId": "b1",
                "block": {"type": "paragraph", "text": "First paragraph, improved."},
            },
            {"op": "delete_block", "sectionId": "s1", "blockId": "b2"},
            {"op": "insert_block", "sectionId": "s2", "block": para("b9", "Brand new.")},
            {"op": "move_section", "sectionId": "s2", "toIndex": 0},
            {"op": "set_meta", "patch": {"title": "Renamed"}},
        ),
    )
    d = diff_documents(a, b)
    by_block = {x["blockId"]: x for s in d["sections"] for x in s["blocks"]}
    assert (
        by_block["b1"]["status"] == "changed"
        and {"op": "insert", "text": "improved."} in by_block["b1"]["inline"]
        or by_block["b1"]["inline"]
    )
    assert (
        by_block["b2"]["status"] == "removed"
        and by_block["b9"]["status"] == "added"
        and by_block["b3"]["status"] == "unchanged"
    )
    assert d["meta"]["title"] == ["Report", "Renamed"] and d["from"] == 1
    assert {s["sectionId"]: s["status"] for s in d["sections"]}["s2"] in ("changed", "moved")
    assert d["summary"] == {"added": 1, "removed": 1, "changed": 1, "moved": 0}


def test_identical_documents_have_an_empty_diff() -> None:
    d = diff_documents(sample(), sample())
    assert d["meta"] == {} and d["summary"] == {"added": 0, "removed": 0, "changed": 0, "moved": 0}
    assert all(s["status"] == "unchanged" for s in d["sections"])
    assert json.dumps(d)


def test_committed_json_schema_matches_the_models() -> None:
    """The Document schema is a contract: changing a model or block means regenerating the file
    (python -m scholardesk.docmodel.schema) and recording the decision in DECISIONS.md."""
    from scholardesk.docmodel.schema import SCHEMA_PATH, document_json_schema, render

    assert SCHEMA_PATH.exists(), "run: python -m scholardesk.docmodel.schema"
    assert SCHEMA_PATH.read_text() == render(), (
        "document.schema.json is stale: run python -m scholardesk.docmodel.schema"
    )
    schema = document_json_schema()
    kinds = {
        b["properties"]["type"]["const"]
        for b in schema["properties"]["sections"]["items"]["properties"]["blocks"]["items"]["oneOf"]
    }
    assert kinds == set(BLOCKS.keys())
    assert {o["properties"]["op"]["const"] for o in schema["$defs"]["DocOp"]["oneOf"]} >= {
        "replace_block",
        "insert_block",
        "delete_block",
        "replace_section",
        "move_section",
        "set_meta",
    }


def test_history_says_what_each_version_changed(store: DocumentStore) -> None:
    """The history list reads "Slide 2 edited", not "Edited" twenty times."""
    store.create(sample())
    ids = [s.id for s in store.get("d1").sections]

    def did(*ops: dict[str, Any], author: str = "user") -> tuple[str, list[int], str | None]:
        store.apply("d1", list(ops), author=author)
        c = store.versions("d1")[0]["change"]
        return c["what"], c["at"], c["name"]

    def section(sid: str, **patch: Any) -> dict[str, Any]:
        s = store.get("d1").section(sid)
        assert s is not None
        return {"op": "replace_section", "section": {**s.model_dump(), **patch}}

    chart = {
        "type": "chart",
        "chart": {"type": "bar", "categories": ["a"], "series": [{"name": "s", "values": [1]}]},
    }
    new = {"id": "n1", "title": "New", "level": 1, "blocks": []}
    assert store.versions("d1")[0]["change"]["what"] == "nothing"
    assert did(section(ids[0], title="Renamed")) == ("edited", [1], None)
    assert did(section(ids[1], notes="Say this")) == ("notes", [2], None)
    assert did(section(ids[1], layout="quote")) == ("layout", [2], "quote")
    assert did(section(ids[1], layout="table", notes="And this")) == ("edited", [2], None)
    assert did({"op": "insert_block", "sectionId": ids[0], "block": {"id": "c1", **chart}}) == (
        "chart",
        [1],
        None,
    )
    assert did({"op": "insert_section", "afterSectionId": ids[0], "section": new}) == (
        "added",
        [2],
        None,
    )
    assert did({"op": "move_section", "sectionId": "n1", "toIndex": 0}) == ("moved", [1], None)
    assert did({"op": "delete_section", "sectionId": "n1"}) == ("removed", [1], "New")
    assert did({"op": "set_meta", "patch": {"themeId": "atlas"}}) == ("theme", [], "atlas")
    assert did({"op": "set_meta", "patch": {"title": "T2"}}) == ("title", [], None)
    assert did({"op": "set_meta", "patch": {"settings": {"tone": "formal"}}}) == (
        "settings",
        [],
        None,
    )
    store.undo("d1")
    last = store.versions("d1")
    assert (last[0]["kind"], last[0]["change"]["what"], last[0]["back_to"]) == (
        "undo",
        "settings",
        last[2]["version"],
    )
    store.revert("d1", 1)
    assert store.versions("d1")[0]["back_to"] == 1


def test_moving_one_part_names_only_that_part() -> None:
    from scholardesk.docmodel.diff import _moved

    assert _moved([0, 1, 2, 3]) == []
    assert _moved([3, 0, 1, 2]) == [0]
    assert _moved([1, 2, 3, 0]) == [3]
    assert len(_moved([3, 2, 1, 0])) == 3
