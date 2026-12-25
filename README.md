# ScholarDesk

A private study and writing studio that uses the internet when it is there and works fully offline when it is not. A local LLM runs on your computer: create documents,
refine them, and study your own files with page-cited answers. Online research is on by default and can be switched off in Settings. No account, no credits, no internet needed to write and study.

License: AGPL-3.0-or-later. User guide: [`guide/en`](guide/en/getting-started.md) · [Français](guide/fr/getting-started.md) · [العربية](guide/ar/getting-started.md) · [Español](guide/es/getting-started.md) · [Português](guide/pt-BR/getting-started.md) · [Deutsch](guide/de/getting-started.md) · [Türkçe](guide/tr/getting-started.md) · [Русский](guide/ru/getting-started.md) · [हिन्दी](guide/hi/getting-started.md) · [한국어](guide/ko/getting-started.md) · [简体中文](guide/zh-Hans/getting-started.md) · [日本語](guide/ja/getting-started.md). See also `CHANGELOG.md`, `NOTICE.md`.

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

### Review every page with and without data

```bash
scripts/seed-data.sh             # fill the dev data folder with sample data ("Biology 101")
scripts/clear-data.sh            # delete all user content again: every page shows its empty state
```

Both act on `.scholardesk-dev` (the folder `scripts/dev-backend.sh` uses); set `SCHOLARDESK_DATA_DIR` or pass
`--data-dir` to use another one. They print the folder first and refuse anything that is not an unlocked
ScholarDesk data folder (no database, or the encrypted vault is on).

- `seed-data.sh` adds 12 library files (PDF, PowerPoint, Word, EPUB, Markdown, a photo and one damaged file) that go
  through the real ingestion pipeline, highlights, 4 written documents with version history, 8 chats with page
  citations, 78 flashcards with a real FSRS schedule (about 12 due today, an 11-day streak), 4 quizzes with graded
  attempts, a literature matrix and references. The material is fictional; no language model is needed. Running it
  twice does nothing the second time; `--reset` clears first and seeds again. It also marks onboarding as done.
- `clear-data.sh` deletes library documents (rows, passages, vectors and files), collections, highlights, written
  documents and versions, chats, decks, cards, reviews, quizzes, attempts, matrices, references, the fetch queue,
  projects, exported files and job history. It keeps settings, models, the engine, knowledge packs, the embedding
  model and project backups. It lists what it will delete and asks you to type `clear` (or pass `--yes`).
  `--include-settings` also resets settings, so the first-launch onboarding shows again.

Reload the app after either command. Running them while the backend is up is safe for the database (SQLite WAL
with a 5 s write timeout); stopping the backend first gives the cleanest result.

Layout: `backend/` FastAPI sidecar · `apps/desktop/` Tauri + React · `apps/marketing/` website (Next.js) · `themes/` document themes ·
`catalog/` model and pack catalogs · `evals/` quality test sets · `scripts/` tooling.

Marketing site: after `source scripts/dev-env.sh`, run `pnpm --filter @scholardesk/marketing dev` (http://localhost:3100)
or `pnpm --filter @scholardesk/marketing build`, which writes a static site to `apps/marketing/out/`. It is UI only for
now: download, repository, licence and unwritten guide links are `#` placeholders listed in `PENDING` in
`apps/marketing/src/lib/routes.ts`.
