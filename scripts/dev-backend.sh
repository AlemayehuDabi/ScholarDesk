#!/usr/bin/env bash
# Run the backend for browser/dev use on a fixed port with a known dev token.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/dev-env.sh
export LUMORA_TOKEN="${LUMORA_TOKEN:-dev-token}"
export LUMORA_DATA_DIR="${LUMORA_DATA_DIR:-$LUMORA_ROOT/.lumora-dev}"
exec python -m lumora.main --port "${PORT:-8765}"
