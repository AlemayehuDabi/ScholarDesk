#!/usr/bin/env bash
# Run the backend for browser/dev use on a fixed port with a known dev token.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/dev-env.sh
export SCHOLARDESK_TOKEN="${SCHOLARDESK_TOKEN:-dev-token}"
export SCHOLARDESK_DATA_DIR="${SCHOLARDESK_DATA_DIR:-$SCHOLARDESK_ROOT/.scholardesk-dev}"
# Use the repo-local model engine if scripts/fetch-binaries.sh installed one.
if [ -z "${SCHOLARDESK_LLAMA_SERVER:-}" ] && [ -x "$SCHOLARDESK_ROOT/.tools/llama/llama-server" ]; then
  export SCHOLARDESK_LLAMA_SERVER="$SCHOLARDESK_ROOT/.tools/llama/llama-server"
fi
exec python -m scholardesk.main --port "${PORT:-8765}"
