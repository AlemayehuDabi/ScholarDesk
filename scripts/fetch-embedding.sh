#!/usr/bin/env bash
# Fetch the multilingual embedding model (MIT) into .tools/ for development and tests (D-003).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/dev-env.sh
D="$SCHOLARDESK_TOOLS/models/embeddings/multilingual-e5-small"
mkdir -p "$D"
B=https://huggingface.co/intfloat/multilingual-e5-small/resolve/main
VARIANT="${1:-model_qint8_avx512_vnni.onnx}"
[ -f "$D/tokenizer.json" ] || curl -fL --retry 5 -C - -o "$D/tokenizer.json" "$B/onnx/tokenizer.json"
if [ ! -f "$D/model.onnx" ]; then
  # resumable: re-run the script to continue after a dropped connection
  curl -fL --retry 8 --retry-delay 3 --retry-all-errors -C - -o "$D/model.onnx.part" "$B/onnx/$VARIANT"
  mv -f "$D/model.onnx.part" "$D/model.onnx"
fi
ls -la "$D"
