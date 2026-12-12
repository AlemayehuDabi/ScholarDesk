"""Refine and proofread evals against the active model (IMPLEMENTATION §11: refine-scope adherence).

    cd backend && PYTHONPATH=.. python -m evals.refine.run [--model path/to/model.gguf]

Needs a running llama-server (see scripts/dev-backend.sh); prints one line per case and a pass count."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

from scholardesk.docmodel.blocks import CITE_MARKER
from scholardesk.llm.prompts import render
from scholardesk.refine.pipeline import SNIPPET_SCHEMA, refine_schema
from scholardesk.refine.proofread import SCHEMA as PROOF_SCHEMA

CASES = Path(__file__).parent / "cases.json"


def run_case(llm: Any, case: dict[str, Any]) -> tuple[bool, str]:
    exp = case["expect"]
    if case["prompt"] == "proofread":
        out = llm.json(
            [
                {
                    "role": "system",
                    "content": render("proofread", language="en", text=case["text"]),
                },
                {"role": "user", "content": "Proofread it."},
            ],
            PROOF_SCHEMA,
            max_tokens=500,
        )["suggestions"]
        if exp.get("originals_in_text") and any(s["original"] not in case["text"] for s in out):
            return False, "suggestion quotes text that is not there"
        if len(out) < exp.get("min_suggestions", 0) or len(out) > exp.get("max_suggestions", 99):
            return False, f"{len(out)} suggestions"
        return True, f"{len(out)} suggestions"
    block = case["block"]
    snippet = case.get("snippet", "")
    system = render(
        "refine_block",
        language="en",
        doc_title="Eval",
        section_title="Eval",
        instruction=case["instruction"],
        controls="",
        before="",
        after="",
        block_json=json.dumps(block),
        slide=False,
        snippet=snippet,
    )
    messages = [{"role": "system", "content": system}, {"role": "user", "content": "Do it now."}]
    if snippet:
        rep = llm.json(messages, SNIPPET_SCHEMA, max_tokens=400)["replacement"]
        text = block["text"].replace(snippet, rep, 1)
        ok = (
            text.count("Water enters the roots.") == 1
            and text.count("Sugar is stored as starch.") == 1
        )
        return ok, text
    text = llm.json(messages, refine_schema(slide=False), max_tokens=800)["blocks"][0].get(
        "text", ""
    )
    low = text.lower()
    if len(text.split()) > exp.get("max_words", 10_000):
        return False, f"{len(text.split())} words: {text}"
    if any(m.lower() not in low for m in exp.get("must_contain", [])):
        return False, text
    if any(m.lower() in low for m in exp.get("must_not_contain", [])):
        return False, text
    if exp.get("must_contain_any") and not any(m in low for m in exp["must_contain_any"]):
        return False, text
    if exp.get("no_new_citations") and set(CITE_MARKER.findall(text)) - set(
        CITE_MARKER.findall(block["text"])
    ):
        return False, text
    return True, text


def main() -> int:
    from scholardesk.api.app import build_context
    from scholardesk.config import Settings

    ctx = build_context(Settings())
    llm = ctx.services["llm"]
    if not llm.ready:
        print("No model is active. Start one in the app or via scripts/dev-backend.sh first.")
        return 2
    passed = 0
    cases = json.loads(CASES.read_text())
    for case in cases:
        ok, detail = run_case(llm, case)
        passed += ok
        print(f"{'PASS' if ok else 'FAIL'} {case['id']}: {detail[:120]}")
    print(f"{passed}/{len(cases)} passed")
    return 0 if passed == len(cases) else 1


if __name__ == "__main__":
    sys.exit(main())
