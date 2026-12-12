#!/usr/bin/env bash
# Source this file:  source scripts/dev-env.sh
# Keeps every toolchain, runtime and cache inside this repository (nothing global).
_SCHOLARDESK_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export SCHOLARDESK_ROOT="$_SCHOLARDESK_ROOT"
export SCHOLARDESK_TOOLS="$SCHOLARDESK_ROOT/.tools"
export SCHOLARDESK_CACHE="$SCHOLARDESK_ROOT/.cache"

# Python via uv (managed CPython lives in .tools/python)
export UV_CACHE_DIR="$SCHOLARDESK_CACHE/uv"
export UV_PYTHON_INSTALL_DIR="$SCHOLARDESK_TOOLS/python"
export UV_PYTHON_PREFERENCE=only-managed
export UV_PROJECT_ENVIRONMENT="$SCHOLARDESK_ROOT/backend/.venv"
export UV_LINK_MODE=copy
export PIP_CACHE_DIR="$SCHOLARDESK_CACHE/pip"

# Node tooling caches
export npm_config_cache="$SCHOLARDESK_CACHE/npm"
export PLAYWRIGHT_BROWSERS_PATH="$SCHOLARDESK_TOOLS/playwright"

# Rust toolchain
export RUSTUP_HOME="$SCHOLARDESK_TOOLS/rustup"
export CARGO_HOME="$SCHOLARDESK_TOOLS/cargo"

# Misc caches so nothing is written to $HOME
export XDG_CACHE_HOME="$SCHOLARDESK_CACHE/xdg"
export MPLCONFIGDIR="$SCHOLARDESK_CACHE/matplotlib"
export HF_HOME="$SCHOLARDESK_CACHE/huggingface"

export PATH="$SCHOLARDESK_TOOLS/bin:$CARGO_HOME/bin:$SCHOLARDESK_ROOT/backend/.venv/bin:$SCHOLARDESK_ROOT/node_modules/.bin:$SCHOLARDESK_ROOT/apps/desktop/node_modules/.bin:$PATH"
