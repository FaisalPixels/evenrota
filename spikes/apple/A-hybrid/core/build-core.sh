#!/bin/sh
# Builds option A's core into spikes/apple/.build-out/A-core (never committed):
# core.js (one ES module: the engine, migrate, parseRotaGrid), highs.wasm, host.html.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../../../.." && pwd)
out="$root/spikes/apple/.build-out/A-core"
mkdir -p "$out"
"$root/node_modules/.bin/esbuild" "$here/entry.ts" --bundle --format=esm --platform=browser \
  --target=safari26 --external:'node:*' --minify --legal-comments=none \
  --outfile="$out/core.js" --log-level=warning
cp "$root/node_modules/highs/build/highs.wasm" "$out/highs.wasm"
cp "$here/host.html" "$out/host.html"
ls -l "$out"
