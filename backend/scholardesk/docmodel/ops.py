"""Edit operations (IMPLEMENTATION §4.2). Every change, by the user or by the AI, is a list of DocOps
applied atomically: either all apply and a new version exists, or nothing changes."""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError

from scholardesk.docmodel.model import Document, Section, parse_block
from scholardesk.errors import UserError


class OpError(UserError):
    def __init__(self, index: int, message: str) -> None:
        super().__init__(f"Change {index + 1} could not be applied: {message}")
        self.index = index


class _Op(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ReplaceBlock(_Op):
    op: Literal["replace_block"] = "replace_block"
    sectionId: str
    blockId: str
    block: dict[str, Any]


class InsertBlock(_Op):
    op: Literal["insert_block"] = "insert_block"
    sectionId: str
    afterBlockId: str | None = None
    block: dict[str, Any]


class DeleteBlock(_Op):
    op: Literal["delete_block"] = "delete_block"
    sectionId: str
    blockId: str


class MoveBlock(_Op):
    op: Literal["move_block"] = "move_block"
    sectionId: str
    blockId: str
    toSectionId: str
    toIndex: int = Field(ge=0)


class ReplaceSection(_Op):
    op: Literal["replace_section"] = "replace_section"
    section: dict[str, Any]


class InsertSection(_Op):
    op: Literal["insert_section"] = "insert_section"
    afterSectionId: str | None = None
    section: dict[str, Any]


class DeleteSection(_Op):
    op: Literal["delete_section"] = "delete_section"
    sectionId: str


class MoveSection(_Op):
    op: Literal["move_section"] = "move_section"
    sectionId: str
    toIndex: int = Field(ge=0)


class SetMeta(_Op):
    op: Literal["set_meta"] = "set_meta"
    patch: dict[str, Any]


class SetBibliography(_Op):
    op: Literal["set_bibliography"] = "set_bibliography"
    bibliography: list[dict[str, Any]]


DocOp = Annotated[
    ReplaceBlock
    | InsertBlock
    | DeleteBlock
    | MoveBlock
    | ReplaceSection
    | InsertSection
    | DeleteSection
    | MoveSection
    | SetMeta
    | SetBibliography,
    Field(discriminator="op"),
]
_OPS: TypeAdapter[Any] = TypeAdapter(DocOp)
META_KEYS = {"title", "subtitle", "themeId", "settings", "language", "authors"}


def parse_ops(raw: list[dict[str, Any]]) -> list[Any]:
    out = []
    for i, r in enumerate(raw):
        try:
            out.append(_OPS.validate_python(r))
        except ValidationError as exc:
            raise OpError(i, exc.errors()[0]["msg"]) from exc
    return out


def _section(doc: Document, i: int, section_id: str) -> Section:
    s = doc.section(section_id)
    if s is None:
        raise OpError(i, f"there is no section {section_id!r}")
    return s


def _block_index(i: int, s: Section, block_id: str) -> int:
    for k, b in enumerate(s.blocks):
        if b.id == block_id:
            return k
    raise OpError(i, f"there is no block {block_id!r} in this section")


def _block(i: int, data: dict[str, Any]) -> Any:
    try:
        return parse_block(data)
    except ValidationError as exc:
        raise OpError(i, "invalid block: " + exc.errors()[0]["msg"]) from exc


def _section_obj(i: int, data: dict[str, Any]) -> Section:
    try:
        return Section.model_validate(data)
    except ValidationError as exc:
        raise OpError(i, "invalid section: " + exc.errors()[0]["msg"]) from exc


def apply_ops(doc: Document, ops: list[Any]) -> Document:
    """Pure and atomic: returns a new Document, or raises OpError and leaves `doc` untouched."""
    new = doc.model_copy(deep=True)
    for i, op in enumerate(ops):
        if isinstance(op, ReplaceBlock):
            s = _section(new, i, op.sectionId)
            k = _block_index(i, s, op.blockId)
            s.blocks[k] = _block(i, {**op.block, "id": op.blockId})  # the block keeps its identity
        elif isinstance(op, InsertBlock):
            s = _section(new, i, op.sectionId)
            b = _block(i, op.block)
            pos = 0 if op.afterBlockId is None else _block_index(i, s, op.afterBlockId) + 1
            s.blocks.insert(pos, b)
        elif isinstance(op, DeleteBlock):
            s = _section(new, i, op.sectionId)
            del s.blocks[_block_index(i, s, op.blockId)]
        elif isinstance(op, MoveBlock):
            src = _section(new, i, op.sectionId)
            dst = _section(new, i, op.toSectionId)
            blk = src.blocks.pop(_block_index(i, src, op.blockId))
            dst.blocks.insert(min(op.toIndex, len(dst.blocks)), blk)
        elif isinstance(op, ReplaceSection):
            sec = _section_obj(i, op.section)
            idx = next((k for k, s in enumerate(new.sections) if s.id == sec.id), None)
            if idx is None:
                raise OpError(i, f"there is no section {sec.id!r}")
            new.sections[idx] = sec
        elif isinstance(op, InsertSection):
            sec = _section_obj(i, op.section)
            pos = (
                0
                if op.afterSectionId is None
                else new.sections.index(_section(new, i, op.afterSectionId)) + 1
            )
            new.sections.insert(pos, sec)
        elif isinstance(op, DeleteSection):
            new.sections.remove(_section(new, i, op.sectionId))
        elif isinstance(op, MoveSection):
            sec = _section(new, i, op.sectionId)
            new.sections.remove(sec)
            new.sections.insert(min(op.toIndex, len(new.sections)), sec)
        elif isinstance(op, SetMeta):
            bad = set(op.patch) - META_KEYS
            if bad:
                raise OpError(i, f"{sorted(bad)[0]!r} cannot be changed this way")
            data = new.model_dump()
            data.update({k: v for k, v in op.patch.items() if k != "settings"})
            if "settings" in op.patch:
                data["settings"] = {**data["settings"], **op.patch["settings"]}
            try:
                updated = Document.model_validate(data)
            except ValidationError as exc:
                raise OpError(i, exc.errors()[0]["msg"]) from exc
            new = updated
        elif isinstance(op, SetBibliography):
            try:
                new = Document.model_validate({**new.model_dump(), "bibliography": op.bibliography})
            except ValidationError as exc:
                raise OpError(i, exc.errors()[0]["msg"]) from exc
    _check_unique(new, max(len(ops) - 1, 0))
    return new


def _check_unique(doc: Document, index: int) -> None:
    sec_ids = [s.id for s in doc.sections]
    if len(set(sec_ids)) != len(sec_ids):
        raise OpError(index, "two sections share the same id")
    ids = doc.all_block_ids()
    if len(set(ids)) != len(ids):
        dup = next(x for x in ids if ids.count(x) > 1)
        raise OpError(index, f"two blocks share the id {dup!r}")


def summarize_ops(ops: list[Any]) -> dict[str, int]:
    out: dict[str, int] = {}
    for o in ops:
        out[o.op] = out.get(o.op, 0) + 1
    return out
