#!/usr/bin/env bash
# Source this file:  source scripts/dev-env.sh
# Keeps every toolchain, runtime and cache inside this repository (nothing global).
_LUMORA_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export LUMORA_ROOT="$_LUMORA_ROOT"
export LUMORA_TOOLS="$LUMORA_ROOT/.tools"
export LUMORA_CACHE="$LUMORA_ROOT/.cache"

# Python via uv (managed CPython lives in .tools/python)
export UV_CACHE_DIR="$LUMORA_CACHE/uv"
export UV_PYTHON_INSTALL_DIR="$LUMORA_TOOLS/python"
export UV_PYTHON_PREFERENCE=only-managed
export UV_PROJECT_ENVIRONMENT="$LUMORA_ROOT/backend/.venv"
export UV_LINK_MODE=copy
export PIP_CACHE_DIR="$LUMORA_CACHE/pip"

# Node tooling caches
export npm_config_cache="$LUMORA_CACHE/npm"
export PLAYWRIGHT_BROWSERS_PATH="$LUMORA_TOOLS/playwright"

# Rust toolchain
export RUSTUP_HOME="$LUMORA_TOOLS/rustup"
export CARGO_HOME="$LUMORA_TOOLS/cargo"

# Misc caches so nothing is written to $HOME
export XDG_CACHE_HOME="$LUMORA_CACHE/xdg"
export MPLCONFIGDIR="$LUMORA_CACHE/matplotlib"
export HF_HOME="$LUMORA_CACHE/huggingface"

export PATH="$LUMORA_TOOLS/bin:$CARGO_HOME/bin:$LUMORA_ROOT/backend/.venv/bin:$LUMORA_ROOT/node_modules/.bin:$LUMORA_ROOT/apps/desktop/node_modules/.bin:$PATH"
