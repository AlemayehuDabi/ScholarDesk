#!/usr/bin/env bash
# Fetch llama-server (and optionally a small dev model) into .tools/ -- repo-local, gitignored.
#   scripts/fetch-binaries.sh            llama-server only
#   scripts/fetch-binaries.sh --model    also a ~1 GB dev model for spikes/evals
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/dev-env.sh
LLAMA_TAG="${LLAMA_TAG:-b13077}"
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64)  ASSET="llama-$LLAMA_TAG-bin-ubuntu-x64.tar.gz" ;;
  Linux-aarch64) ASSET="llama-$LLAMA_TAG-bin-ubuntu-arm64.tar.gz" ;;
  Darwin-arm64)  ASSET="llama-$LLAMA_TAG-bin-macos-arm64.tar.gz" ;;
  Darwin-x86_64) ASSET="llama-$LLAMA_TAG-bin-macos-x64.tar.gz" ;;
  *) echo "unsupported platform for this helper (see CI scripts for Windows)"; exit 1 ;;
esac
DEST="$SCHOLARDESK_TOOLS/llama"
if [ ! -x "$DEST/llama-server" ] && ! find "$DEST" -name llama-server -type f 2>/dev/null | grep -q .; then
  mkdir -p "$DEST"
  echo "==> downloading $ASSET"
  curl -fL --retry 3 -o "$SCHOLARDESK_CACHE/$ASSET" \
    "https://github.com/ggml-org/llama.cpp/releases/download/$LLAMA_TAG/$ASSET"
  tar -xzf "$SCHOLARDESK_CACHE/$ASSET" -C "$DEST" --strip-components=1 2>/dev/null || tar -xzf "$SCHOLARDESK_CACHE/$ASSET" -C "$DEST"
fi
find "$DEST" -name llama-server -type f | head -1
if [ "${1:-}" = "--model" ]; then
  mkdir -p "$SCHOLARDESK_TOOLS/models"
  M="$SCHOLARDESK_TOOLS/models/Qwen3-1.7B-Q4_K_M.gguf"
  [ -f "$M" ] || curl -fL --retry 3 -o "$M" \
    "https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf"
  echo "$M"
fi
