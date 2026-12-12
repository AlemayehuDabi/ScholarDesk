from __future__ import annotations

from scholardesk.refine.actions import QUICK_ACTIONS


@QUICK_ACTIONS.register("shorten", label="Shorten", priority=70)
class Shorten:
    def instruction(self, params: dict[str, str]) -> str:
        return "Make it about half as long. Keep every key fact and the original meaning; cut filler and repetition."


@QUICK_ACTIONS.register("expand", label="Expand", priority=60)
class Expand:
    def instruction(self, params: dict[str, str]) -> str:
        return "Make it about twice as long by explaining and developing the ideas that are already there. Do not add new facts, numbers or sources."
