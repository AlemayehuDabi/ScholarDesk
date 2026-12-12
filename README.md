# ScholarDesk

A private, offline study and writing studio. A local LLM runs on your computer: create documents,
refine them, and study your own files with page-cited answers. No account, no credits, no internet needed.

License: AGPL-3.0-or-later. User guide: [`guide/en`](guide/en/getting-started.md) · [Français](guide/fr/getting-started.md) · [العربية](guide/ar/getting-started.md). See also `CHANGELOG.md`, `NOTICE.md`.

## Development (everything installs inside this repo)

```bash
scripts/bootstrap.sh            # uv + Python 3.12 + backend deps + node deps (repo-local)
scripts/bootstrap.sh --rust     # also a repo-local Rust toolchain (for the Tauri shell)
source scripts/dev-env.sh       # activate repo-local PATH/caches in your shell

scripts/dev-backend.sh          # backend on 127.0.0.1:8765 (token: dev-token)
pnpm dev                        # UI in the browser at http://127.0.0.1:1420

cd backend && pytest            # backend tests
pnpm test && pnpm typecheck     # frontend tests
python scripts/export_openapi.py && pnpm --filter @scholardesk/desktop api:gen   # regenerate the TS client
```

Layout: `backend/` FastAPI sidecar · `apps/desktop/` Tauri + React · `themes/` document themes ·
`catalog/` model and pack catalogs · `evals/` quality test sets · `scripts/` tooling.
