from __future__ import annotations

from scholardesk.llm.prompts import LANGUAGE_NAMES
from scholardesk.refine.actions import QUICK_ACTIONS


@QUICK_ACTIONS.register("translate", label="Translate", needs=("language",), priority=30)
class Translate:
    def instruction(self, params: dict[str, str]) -> str:
        code = params.get("language", "en")
        return f"Translate into {LANGUAGE_NAMES.get(code, code)}. Keep the meaning, the formatting marks and any [@cite:...] markers exactly."


@QUICK_ACTIONS.register("fix_grammar", label="Fix grammar", priority=45)
class FixGrammar:
    def instruction(self, params: dict[str, str]) -> str:
        return "Fix spelling, grammar and punctuation only. Do not change the wording, style or meaning otherwise."
