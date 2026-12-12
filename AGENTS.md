# Rules for AI coding assistants (ScholarDesk)

Read `docs/PRODUCT.md`, `docs/IMPLEMENTATION.md` and `docs/DECISIONS.md` first (local-only, not committed).

1. One task = one focused change. Use the milestone checklist item as the title.
2. Contracts are law: the Document schema, DB schema and API change only with a decision recorded in `docs/DECISIONS.md`, plus a migration and a regenerated client (`pnpm api:gen`).
3. No prompts in code. Prompts live in `backend/scholardesk/prompts/` and have eval cases in `evals/`.
4. The LLM never writes files directly: LLM → schema-validated JSON → DocOps → renderers.
5. Offline by default. Any new network call goes through `OnlineGate` and has a test proving it is blocked when offline.
6. Every UI string is translated (`en`, `fr`, `ar`); every layout works in RTL (use logical CSS: `ms-`, `me-`, `ps-`, `pe-`).
7. Every AI action is undoable and shows progress.
8. Tests are required: unit tests for logic, golden tests for renderers, eval cases for prompts.
9. Python: typed (mypy strict), ruff-formatted, pydantic models for all I/O. TypeScript: strict, no `any`, features under `features/<area>/`.
10. Never block the UI: anything over ~300 ms is a job with progress.
11. **Extension points are registries** (`scholardesk/registry.py`): LLM backends, embedders, file parsers, OCR engines, renderers, themes, research providers, citation styles, chat modes, quick actions and API routers. Adding a provider/vendor = one new module with a `@REGISTRY.register(...)` decorator; never edit core code or add `if provider == ...` branches. Registries are validated against a Protocol and discovered with `autodiscover()` or `scholardesk.<name>` entry points.
12. Everything installs repo-locally. Use `source scripts/dev-env.sh`; never install globally.
13. When unsure: implement the simplest version that meets the acceptance criteria and note open questions.
