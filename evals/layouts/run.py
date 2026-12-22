"""Slide layout evals against the active model (D-024): does the section writer fill each template layout in the
shape its renderer reads (render/layouts.py)?

    cd backend && PYTHONPATH=.. python -m evals.layouts.run

Needs a running llama-server (see scripts/dev-backend.sh); prints one line per case and a pass count. `check` is
also used by the unit tests with fixed answers, so the expectations stay honest."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

from scholardesk.create.schemas import writer_schema
from scholardesk.docmodel.blocks import new_id
from scholardesk.docmodel.model import Section, parse_block
from scholardesk.llm.prompts import render
from scholardesk.render.layouts import read_slide

CASES = Path(__file__).parent / "cases.json"


def check(case: dict[str, Any], blocks: list[dict[str, Any]]) -> tuple[bool, str]:
    exp = case["expect"]
    parsed = [parse_block({**b, "id": new_id()}) for b in blocks]
    sc = read_slide(
        Section(id=new_id(), title=case["title"], layout=case["layout"], blocks=parsed), 2
    )
    n = len(sc.items)
    if "min_items" in exp and not exp["min_items"] <= n <= exp["max_items"]:
        return False, f"{n} items"
    if exp.get("all_heads") and not all(
        it.head and it.body or case["layout"] == "kpis" and it.head for it in sc.items
    ):
        return False, "items without a bold head"
    if exp.get("number") and not (sc.number and any(c.isdigit() for c in sc.number)):
        return False, "no number heading"
    if exp.get("headings") and sum(b["type"] == "heading" for b in blocks) != exp["headings"]:
        return False, "wrong number of headings"
    if exp.get("no_images") and any(b["type"] == "image" for b in blocks):
        return False, "added a picture"
    words = sum(
        len(b.get("text", "").split()) + sum(len(str(i).split()) for i in b.get("items", []))
        for b in blocks
    )
    if "max_words" in exp and words > exp["max_words"]:
        return False, f"{words} words"
    lead = sc.quote.text if sc.quote else sc.lead
    if exp.get("lead") and not lead:
        return False, "no lead line"
    if "max_lead_words" in exp and (not lead or len(lead.split()) > exp["max_lead_words"]):
        return False, "statement missing or too long"
    return True, f"{n} items, {words} words"


def run_case(llm: Any, case: dict[str, Any]) -> tuple[bool, str]:
    system = render(
        "section_write",
        language="en",
        kind="slides",
        doc_title="Eval deck",
        section_title=case["title"],
        intent=case["intent"],
        outline=case["title"],
        previous="",
        target_words=120,
        tone="neutral",
        reading_level="undergrad",
        slide=True,
        layout=case["layout"],
        has_sources=False,
    )
    out = llm.json(
        [
            {"role": "system", "content": system},
            {"role": "user", "content": "Write this part now."},
        ],
        writer_schema(slide=True),
        max_tokens=800,
    )
    return check(case, out["blocks"])


def main() -> int:
    from scholardesk.api.app import build_context
    from scholardesk.config import Settings

    ctx = build_context(Settings())
    llm = ctx.services["llm"]
    if not llm.ready:
        print("No model is active. Start one in the app or via scripts/dev-backend.sh first.")
        return 2
    cases = json.loads(CASES.read_text())
    passed = 0
    for case in cases:
        ok, why = run_case(llm, case)
        passed += ok
        print(f"{'PASS' if ok else 'FAIL'} {case['id']}: {why}")
    print(f"{passed}/{len(cases)} passed")
    return 0 if passed == len(cases) else 1


if __name__ == "__main__":
    sys.exit(main())
