"""Quick actions: one-click refinements (shorten, expand, formalize...). A quick action is a registered
class that turns itself into an instruction for the refine prompt, so adding one is one new module:

    @QUICK_ACTIONS.register("make_funnier", label="Make it funnier")
    class MakeFunnier:
        def instruction(self, params: dict[str, str]) -> str:
            return "Make the text lighter and a little humorous. Keep the facts."

Metadata: `label` (English fallback; the UI translates `refine.actions.<key>`), `needs` (parameter names the
UI must ask for, e.g. ("language",)), `types` (block types it applies to; default: text blocks)."""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from scholardesk.registry import Registry, registry

TEXT_TYPES = ("paragraph", "heading", "quote", "callout", "bullets")


@runtime_checkable
class QuickAction(Protocol):
    def instruction(self, params: dict[str, str]) -> str: ...


QUICK_ACTIONS: Registry[type[QuickAction]] = registry("quick_actions", protocol=QuickAction)


def available_actions() -> list[dict[str, object]]:
    QUICK_ACTIONS.autodiscover("scholardesk.refine.actions")
    return [
        {
            "key": e.key,
            "label": e.label,
            "needs": list(e.meta.get("needs", ())),
            "types": list(e.meta.get("types", TEXT_TYPES)),
        }
        for e in sorted(QUICK_ACTIONS.entries(), key=lambda x: (-x.priority, x.key))
    ]


def instruction_for(key: str, params: dict[str, str] | None = None) -> str:
    QUICK_ACTIONS.autodiscover("scholardesk.refine.actions")
    return QUICK_ACTIONS.create(key).instruction(params or {})  # type: ignore[no-any-return]
