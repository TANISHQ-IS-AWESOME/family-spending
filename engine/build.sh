#!/bin/sh
# Rebuilds everything in vendor/reader/ from the published PP-OCRv6 models and reader.c.
# Needs: npm, python3 with numpy, onnx and onnxruntime, and clang with the wasm32 target (plus lld).
#   sh engine/build.sh          the models and the engine
#   sh engine/build.sh engine   only the engine (after changing reader.c)
set -e
cd "$(dirname "$0")"; OUT="$(cd ../vendor/reader && pwd)"
if [ "$1" != engine ]; then
  T="$(mktemp -d)"
  for M in tiny@0.1.0 small@0.3.4; do D="$T/${M%@*}"; mkdir -p "$D"; (cd "$D" && npm pack --silent "@arcships/light-ocr-model-ppocrv6-$M" >/dev/null && tar xzf ./*.tgz); done
  cp "$T/tiny/package/bundle/det/inference.onnx" "$T/det-tiny.onnx"
  python3 trim.py "$T/small/package" "$T/rec-small.onnx"
  python3 export.py "$T" "$OUT"
  rm -rf "$T"
fi
W="clang --target=wasm32 -O3 -ffast-math -fno-math-errno -nostdlib -mbulk-memory -fno-exceptions -Wl,--no-entry -Wl,--strip-all -Wl,-z,stack-size=262144 -Wl,--export-memory -Wall -Wno-unused-function"
$W -msimd128 -mrelaxed-simd -DMR=4 -o "$OUT/reader-fma.wasm" reader.c
$W -msimd128 -o "$OUT/reader-simd.wasm" reader.c
$W -o "$OUT/reader-plain.wasm" reader.c
chmod 644 "$OUT"/*
ls -l "$OUT" | awk '{print $5, $9}'
