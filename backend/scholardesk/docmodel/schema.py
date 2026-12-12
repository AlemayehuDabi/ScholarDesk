"""The Document JSON Schema (IMPLEMENTATION §3: schemas/document.schema.json), generated from the models and
the block registry so it can never drift from the code. A test fails if the committed file is stale."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from scholardesk.docmodel.blocks import BLOCKS
from scholardesk.docmodel.model import Document
from scholardesk.docmodel.ops import _OPS

SCHEMA_PATH = Path(__file__).resolve().parent.parent / "schemas" / "document.schema.json"


def _inline(node: Any, defs: dict[str, Any]) -> Any:
    if isinstance(node, dict):
        if "$ref" in node:
            return _inline(defs[node["$ref"].split("/")[-1]], defs)
        return {k: _inline(v, defs) for k, v in node.items() if k not in ("$defs", "title")}
    if isinstance(node, list):
        return [_inline(x, defs) for x in node]
    return node


def document_json_schema() -> dict[str, Any]:
    schema = Document.model_json_schema()
    defs = schema.get("$defs", {})
    blocks = []
    for e in BLOCKS.entries():
        raw = e.obj.model_json_schema()
        blocks.append(_inline(raw, raw.get("$defs", {})))
    out: dict[str, Any] = _inline(schema, defs)
    out["properties"]["sections"]["items"]["properties"]["blocks"] = {
        "type": "array",
        "items": {"oneOf": blocks, "discriminator": {"propertyName": "type"}},
    }
    ops_raw = _OPS.json_schema()
    out["$defs"] = {"DocOp": _inline(ops_raw, ops_raw.get("$defs", {}))}
    out["$schema"] = "https://json-schema.org/draft/2020-12/schema"
    out["title"] = "ScholarDesk Document"
    return out


def render() -> str:
    return json.dumps(document_json_schema(), indent=2, sort_keys=True, ensure_ascii=False) + "\n"


if __name__ == "__main__":
    SCHEMA_PATH.parent.mkdir(parents=True, exist_ok=True)
    SCHEMA_PATH.write_text(render())
    print(f"wrote {SCHEMA_PATH}")
