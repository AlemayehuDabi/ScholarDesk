"""Versioned document storage: snapshots, branches, undo/redo (IMPLEMENTATION §4.2, §5).

Every change creates a version (a full snapshot plus the ops that made it). History is never rewritten:
undo/redo/revert/merge are themselves new versions, so "undo any change" always works. Branches are named
pointers; `main` is documents.head_version."""

from __future__ import annotations

import json
import re
import uuid
from datetime import UTC, datetime
from typing import Any

from pydantic import BaseModel

from scholardesk.docmodel.diff import Outline, VersionChange, what_changed
from scholardesk.docmodel.model import Document, now_iso
from scholardesk.docmodel.ops import apply_ops, parse_ops, summarize_ops
from scholardesk.errors import UserError
from scholardesk.storage.db import Database

COALESCE_WINDOW_S = 30
_BRANCH = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 _-]{0,39}$")


class ConflictError(UserError):
    """The document changed since the client last read it."""


class NotFound(UserError):
    pass


class VersionInfo(BaseModel):
    """One entry of a document's history."""

    version: int
    author: str
    created_at: str
    kind: str
    branch: str
    parent: int | None = None
    summary: dict[str, int] = {}  # operations by name
    label: str = ""
    change: VersionChange = VersionChange()  # against its parent
    back_to: int | None = None  # the version this one went back to (restore, undo, redo)


class DocumentStore:
    def __init__(self, db: Database) -> None:
        self.db = db

    # -- reading ----------------------------------------------------------------------------------
    def _row(self, doc_id: str) -> Any:
        r = self.db.one("SELECT * FROM documents WHERE id=?", (doc_id,))
        if r is None:
            raise NotFound("That document does not exist.")
        return r

    def head(self, doc_id: str, branch: str = "main") -> int:
        if branch == "main":
            return int(self._row(doc_id)["head_version"])
        b = self.db.one(
            "SELECT version FROM doc_branches WHERE doc_id=? AND name=?", (doc_id, branch)
        )
        if b is None:
            raise NotFound(f"There is no branch called {branch!r}.")
        return int(b["version"])

    def _snapshot(self, doc_id: str, version: int) -> Document:
        r = self.db.one(
            "SELECT json FROM doc_versions WHERE doc_id=? AND version=?", (doc_id, version)
        )
        if r is None:
            raise NotFound(f"Version {version} does not exist.")
        return Document.model_validate_json(r["json"])

    def get(self, doc_id: str, version: int | None = None, branch: str = "main") -> Document:
        self._row(doc_id)
        return self._snapshot(doc_id, version if version is not None else self.head(doc_id, branch))

    def list_documents(self, project_id: str | None = None) -> list[dict[str, Any]]:
        rows = self.db.query(
            "SELECT id, project_id, kind, title, head_version, updated_at FROM documents "
            "WHERE (? IS NULL OR project_id=?) ORDER BY updated_at DESC",
            (project_id, project_id),
        )
        return [dict(r) for r in rows]

    # -- writing ----------------------------------------------------------------------------------
    def create(self, doc: Document, project_id: str | None = None) -> Document:
        doc = doc.model_copy(update={"version": 1, "updatedAt": now_iso()})
        with self.db.tx() as c:
            c.execute(
                "INSERT INTO documents(id,project_id,kind,title,head_version,updated_at) VALUES(?,?,?,?,?,?)",
                (doc.id, project_id, doc.kind, doc.title, 1, doc.updatedAt),
            )
            c.execute(
                "INSERT INTO doc_versions(doc_id,version,json,ops_json,author,created_at) VALUES(?,?,?,?,?,?)",
                (
                    doc.id,
                    1,
                    doc.model_dump_json(),
                    json.dumps({"kind": "create", "parent": None, "branch": "main"}),
                    "user",
                    now_iso(),
                ),
            )
        return doc

    def _next_version(self, doc_id: str) -> int:
        r = self.db.one("SELECT MAX(version) AS v FROM doc_versions WHERE doc_id=?", (doc_id,))
        return int(r["v"] or 0) + 1 if r else 1

    def _meta(self, doc_id: str, version: int) -> dict[str, Any]:
        r = self.db.one(
            "SELECT ops_json, author, created_at FROM doc_versions WHERE doc_id=? AND version=?",
            (doc_id, version),
        )
        if r is None:
            raise NotFound(f"Version {version} does not exist.")
        return {
            **json.loads(r["ops_json"] or "{}"),
            "_author": r["author"],
            "_created": r["created_at"],
        }

    def _write_version(
        self,
        doc: Document,
        author: str,
        meta: dict[str, Any],
        branch: str,
        project_touch: bool = True,
    ) -> Document:
        version = self._next_version(doc.id)
        doc = doc.model_copy(update={"version": version, "updatedAt": now_iso()})
        with self.db.tx() as c:
            c.execute(
                "INSERT INTO doc_versions(doc_id,version,json,ops_json,author,created_at) VALUES(?,?,?,?,?,?)",
                (
                    doc.id,
                    version,
                    doc.model_dump_json(),
                    json.dumps({**meta, "branch": branch}),
                    author,
                    now_iso(),
                ),
            )
            if branch == "main":
                c.execute(
                    "UPDATE documents SET head_version=?, title=?, updated_at=? WHERE id=?",
                    (version, doc.title, doc.updatedAt, doc.id),
                )
            else:
                c.execute(
                    "UPDATE doc_branches SET version=? WHERE doc_id=? AND name=?",
                    (version, doc.id, branch),
                )
                c.execute("UPDATE documents SET updated_at=? WHERE id=?", (doc.updatedAt, doc.id))
        return doc

    def apply(
        self,
        doc_id: str,
        ops: list[dict[str, Any]] | list[Any],
        *,
        author: str = "user",
        base_version: int | None = None,
        branch: str = "main",
        coalesce: bool = False,
    ) -> Document:
        """Apply ops atomically and create a version. `base_version` guards against lost updates."""
        current_v = self.head(doc_id, branch)
        if base_version is not None and base_version != current_v:
            raise ConflictError(
                f"This document changed (now version {current_v}). Reload and try again."
            )
        parsed = parse_ops(ops) if ops and isinstance(ops[0], dict) else list(ops)
        before = self._snapshot(doc_id, current_v)
        after = apply_ops(before, parsed)  # raises OpError: nothing is written
        raw_ops = [o.model_dump() for o in parsed]
        last = self._meta(doc_id, current_v)
        if coalesce and self._can_coalesce(last, author, branch):
            merged = {**last, "ops": last.get("ops", []) + raw_ops}
            merged.pop("_author", None)
            merged.pop("_created", None)
            after = after.model_copy(update={"version": current_v, "updatedAt": now_iso()})
            with (
                self.db.tx() as c
            ):  # fold consecutive user edits into one version instead of one per keystroke
                c.execute(
                    "UPDATE doc_versions SET json=?, ops_json=?, created_at=? WHERE doc_id=? AND version=?",
                    (after.model_dump_json(), json.dumps(merged), now_iso(), doc_id, current_v),
                )
                if branch == "main":
                    c.execute(
                        "UPDATE documents SET title=?, updated_at=? WHERE id=?",
                        (after.title, after.updatedAt, doc_id),
                    )
            return after
        return self._write_version(
            after,
            author,
            {"kind": "edit", "parent": current_v, "ops": raw_ops, "summary": summarize_ops(parsed)},
            branch,
        )

    @staticmethod
    def _can_coalesce(last: dict[str, Any], author: str, branch: str) -> bool:
        if (
            author != "user"
            or last.get("_author") != "user"
            or last.get("kind") != "edit"
            or last.get("branch") != branch
        ):
            return False
        try:
            age = (datetime.now(UTC) - datetime.fromisoformat(last["_created"])).total_seconds()
        except (KeyError, ValueError):
            return False
        return age <= COALESCE_WINDOW_S

    # -- history ----------------------------------------------------------------------------------
    def versions(self, doc_id: str) -> list[dict[str, Any]]:
        """The whole history, newest first, each entry with the main thing it changed."""
        self._row(doc_id)
        out = []
        seen: dict[int, Outline] = {}
        for r in self.db.query(
            "SELECT version, json, ops_json, author, created_at FROM doc_versions WHERE doc_id=? ORDER BY version",
            (doc_id,),
        ):
            m = json.loads(r["ops_json"] or "{}")
            now = seen[r["version"]] = Outline.of(json.loads(r["json"]))
            before = seen.get(m.get("parent") or 0)
            out.append(
                VersionInfo(
                    version=r["version"],
                    author=r["author"],
                    created_at=r["created_at"],
                    kind=m.get("kind", "edit"),
                    branch=m.get("branch", "main"),
                    parent=m.get("parent"),
                    summary=m.get("summary", {}),
                    label=m.get("label", ""),
                    change=what_changed(before, now) if before else VersionChange(),
                    back_to=m.get("revert_to") or m.get("content_of"),
                ).model_dump()
            )
        return out[::-1]

    def revert(
        self,
        doc_id: str,
        version: int,
        author: str = "user",
        kind: str = "revert",
        branch: str = "main",
    ) -> Document:
        """A new version whose content is an old snapshot (history is never rewritten)."""
        target = self._snapshot(doc_id, version)
        cur = self.head(doc_id, branch)
        return self._write_version(
            target, author, {"kind": kind, "parent": cur, "revert_to": version}, branch
        )

    def _cursor(self, doc_id: str, branch: str) -> tuple[int, dict[str, Any], list[int]]:
        """(head version, its metadata, redo stack). After an undo/redo, the head's *content* equals an
        older snapshot; the stack remembers which versions a redo should return to (most recent last)."""
        cur = self.head(doc_id, branch)
        meta = self._meta(doc_id, cur)
        if meta.get("kind") in ("undo", "redo"):
            return int(meta["content_of"]), meta, [int(x) for x in meta.get("stack", [])]
        return cur, meta, []

    def undo(self, doc_id: str, branch: str = "main") -> Document | None:
        """Step back one change. Repeated undos keep walking back; none of them delete anything."""
        head = self.head(doc_id, branch)
        content_of, _meta, stack = self._cursor(doc_id, branch)
        parent = self._meta(doc_id, content_of).get("parent")
        if parent is None:
            return None  # nothing before the first version
        target = self._snapshot(doc_id, int(parent))
        return self._write_version(
            target,
            "user",
            {
                "kind": "undo",
                "parent": head,
                "content_of": int(parent),
                "stack": [*stack, content_of],
            },
            branch,
        )

    def redo(self, doc_id: str, branch: str = "main") -> Document | None:
        head = self.head(doc_id, branch)
        meta = self._meta(doc_id, head)
        if meta.get("kind") not in ("undo", "redo"):
            return None  # a normal edit after an undo clears the redo chain
        stack = [int(x) for x in meta.get("stack", [])]
        if not stack:
            return None
        target_v = stack[-1]
        return self._write_version(
            self._snapshot(doc_id, target_v),
            "user",
            {"kind": "redo", "parent": head, "content_of": target_v, "stack": stack[:-1]},
            branch,
        )

    # -- branches ---------------------------------------------------------------------------------
    def branches(self, doc_id: str) -> list[dict[str, Any]]:
        self._row(doc_id)
        out = [{"name": "main", "version": self.head(doc_id)}]
        out += [
            {"name": r["name"], "version": r["version"]}
            for r in self.db.query(
                "SELECT name, version FROM doc_branches WHERE doc_id=? ORDER BY name", (doc_id,)
            )
        ]
        return out

    def create_branch(
        self, doc_id: str, name: str, from_version: int | None = None
    ) -> dict[str, Any]:
        self._row(doc_id)
        if name == "main" or not _BRANCH.match(name):
            raise UserError(
                "Branch names use letters, numbers, spaces, - and _ (and cannot be 'main')."
            )
        if self.db.one("SELECT 1 FROM doc_branches WHERE doc_id=? AND name=?", (doc_id, name)):
            raise UserError(f"A branch called {name!r} already exists.")
        v = from_version if from_version is not None else self.head(doc_id)
        self._snapshot(doc_id, v)  # must exist
        self.db.execute(
            "INSERT INTO doc_branches(doc_id,name,version) VALUES(?,?,?)", (doc_id, name, v)
        )
        return {"name": name, "version": v}

    def delete_branch(self, doc_id: str, name: str) -> None:
        if name == "main":
            raise UserError("The main branch cannot be deleted.")
        self.db.execute("DELETE FROM doc_branches WHERE doc_id=? AND name=?", (doc_id, name))

    def merge_branch(self, doc_id: str, name: str) -> Document:
        """Make `main` equal to the branch (a new main version) and drop the branch."""
        bv = self.head(doc_id, name)
        snap = self._snapshot(doc_id, bv)
        cur = self.head(doc_id)
        merged = self._write_version(
            snap,
            "user",
            {"kind": "merge", "parent": cur, "revert_to": bv, "label": f"merged {name}"},
            "main",
        )
        self.delete_branch(doc_id, name)
        return merged

    def delete(self, doc_id: str) -> None:
        self.db.execute(
            "DELETE FROM documents WHERE id=?", (doc_id,)
        )  # versions and branches cascade

    @staticmethod
    def new_id() -> str:
        return uuid.uuid4().hex[:12]
