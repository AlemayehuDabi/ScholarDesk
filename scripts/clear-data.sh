#!/usr/bin/env bash
# Delete all user content (library, documents, chats, flashcards, quizzes, research, projects, ...) from the dev
# data folder so every page shows its empty state. Models, knowledge packs and settings are kept.
#
#   scripts/clear-data.sh                    shows what will be deleted and asks you to type 'clear'
#   scripts/clear-data.sh --yes              no question asked
#   scripts/clear-data.sh --include-settings also reset settings (the first-launch onboarding shows again)
#   scripts/clear-data.sh --help             all options
#
# Acts on the same folder as scripts/dev-backend.sh ($SCHOLARDESK_ROOT/.scholardesk-dev) unless you set
# SCHOLARDESK_DATA_DIR or pass --data-dir.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/dev-env.sh
export SCHOLARDESK_DATA_DIR="${SCHOLARDESK_DATA_DIR:-$SCHOLARDESK_ROOT/.scholardesk-dev}"
cd backend
exec python -m scholardesk.devdata.clear "$@"
