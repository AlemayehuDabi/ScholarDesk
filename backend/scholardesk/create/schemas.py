"""JSON schemas the model must follow when writing documents. Built from the block registry, so a block type
registered with writable=True is automatically something the model can write."""

from __future__ import annotations

import copy
from typing import Any

from scholardesk.docmodel.blocks import BLOCKS

SLIDE_BLOCKS = ("bullets", "paragraph", "table", "chart", "quote")
SLIDE_LAYOUTS = [
    "title",
    "title_bullets",
    "two_column",
    "image_text",
    "chart",
    "quote",
    "section_header",
    "table",
]


def _inline(schema: dict[str, Any], defs: dict[str, Any]) -> Any:
    if isinstance(schema, dict):
        if "$ref" in schema:
            return _inline(copy.deepcopy(defs[schema["$ref"].split("/")[-1]]), defs)
        return {
            k: _inline(v, defs) for k, v in schema.items() if k not in ("$defs", "title", "default")
        }
    if isinstance(schema, list):
        return [_inline(x, defs) for x in schema]
    return schema


def block_schema(key: str) -> dict[str, Any]:
    """Schema of one block type without `id` (the app assigns ids) and with $refs inlined."""
    raw = BLOCKS.get(key).model_json_schema()
    s = _inline(raw, raw.get("$defs", {}))
    s["properties"].pop("id", None)
    s["required"] = [r for r in s.get("required", []) if r != "id"]
    if "type" in s["properties"]:
        s["required"] = sorted({*s["required"], "type"})
    return s  # type: ignore[no-any-return]


def writer_schema(*, slide: bool) -> dict[str, Any]:
    keys = [
        k
        for k in (SLIDE_BLOCKS if slide else [e.key for e in BLOCKS.find(writable=True)])
        if k in BLOCKS
    ]
    props: dict[str, Any] = {
        "blocks": {
            "type": "array",
            "minItems": 1,
            "maxItems": 14,
            "items": {"anyOf": [block_schema(k) for k in keys]},
        }
    }
    required = ["blocks"]
    if slide:
        props["notes"] = {"type": "string"}
        required.append("notes")
    return {"type": "object", "properties": props, "required": required}


def outline_schema(*, slide: bool, min_sections: int, max_sections: int) -> dict[str, Any]:
    item: dict[str, Any] = {
        "type": "object",
        "properties": {
            "title": {"type": "string"},
            "level": {"type": "integer", "enum": [1, 2, 3]},
            "intent": {"type": "string"},
        },
        "required": ["title", "level", "intent"],
    }
    if slide:
        item["properties"]["layout"] = {"type": "string", "enum": SLIDE_LAYOUTS}
        item["required"].append("layout")
    return {
        "type": "object",
        "properties": {
            "title": {"type": "string"},
            "subtitle": {"type": "string"},
            "sections": {
                "type": "array",
                "minItems": min_sections,
                "maxItems": max_sections,
                "items": item,
            },
        },
        "required": ["title", "sections"],
    }
