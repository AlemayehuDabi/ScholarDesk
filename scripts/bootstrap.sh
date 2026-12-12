#!/usr/bin/env bash
# One-shot, repo-local setup. Installs nothing globally.
#   scripts/bootstrap.sh            python + node deps
#   scripts/bootstrap.sh --rust     also install a repo-local Rust toolchain
#   scripts/bootstrap.sh --browsers also install Playwright's Chromium (repo-local)
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
# shellcheck disable=SC1091
source scripts/dev-env.sh
mkdir -p "$SCHOLARDESK_TOOLS/bin" "$SCHOLARDESK_CACHE"

if [ ! -x "$SCHOLARDESK_TOOLS/bin/uv" ]; then
  echo "==> installing uv into .tools/"
  python3 -m venv "$SCHOLARDESK_TOOLS/uv-venv"
  "$SCHOLARDESK_TOOLS/uv-venv/bin/pip" install -q --no-cache-dir uv
  ln -sf "$SCHOLARDESK_TOOLS/uv-venv/bin/uv" "$SCHOLARDESK_TOOLS/bin/uv"
fi

echo "==> python 3.12 + backend dependencies (backend/.venv)"
uv python install 3.12
(cd backend && uv sync --all-extras)

echo "==> node dependencies (node_modules, store in .cache/pnpm-store)"
pnpm install

for arg in "$@"; do
  case "$arg" in
    --rust)
      if [ ! -x "$CARGO_HOME/bin/cargo" ]; then
        echo "==> installing Rust toolchain into .tools/"
        curl -fsSL https://sh.rustup.rs | sh -s -- -y --no-modify-path --profile minimal
      fi ;;
    --browsers) pnpm exec playwright install chromium ;;
  esac
done
echo "Done. Activate with:  source scripts/dev-env.sh"
