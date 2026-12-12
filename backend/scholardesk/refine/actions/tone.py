from __future__ import annotations

from scholardesk.refine.actions import QUICK_ACTIONS


@QUICK_ACTIONS.register("formalize", label="Make it formal", priority=50)
class Formalize:
    def instruction(self, params: dict[str, str]) -> str:
        return "Rewrite in a formal, academic tone: no contractions, no slang, precise vocabulary. Keep the meaning."


@QUICK_ACTIONS.register("simplify", label="Simplify", priority=40)
class Simplify:
    def instruction(self, params: dict[str, str]) -> str:
        return "Rewrite in simpler words and shorter sentences so a school student can follow it. Keep the meaning and the key terms."
