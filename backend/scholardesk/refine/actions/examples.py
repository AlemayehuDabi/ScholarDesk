from __future__ import annotations

from scholardesk.refine.actions import QUICK_ACTIONS


@QUICK_ACTIONS.register("add_example", label="Add an example", priority=20)
class AddExample:
    def instruction(self, params: dict[str, str]) -> str:
        return "Keep the text and add one short, concrete, everyday example that illustrates the idea. Do not invent statistics, names of studies or quotations."
