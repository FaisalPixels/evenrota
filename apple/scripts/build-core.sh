#!/bin/sh
# Plan 204 step 2: builds the Evenrota core into apple/.build-out/core
# (git-ignored; an Xcode build phase copies it into the app bundle as core/):
#   core.js     one ES module, run as the engine's Web Worker (esbuild)
#   host.html   the hidden host page, its inline script pinned by a CSP hash
#   highs.wasm  the patched HiGHS from packages/highs-wasm (plan 204a)
# Then checks determinism: a second build must give the same bytes, and the
# copied wasm must match packages/highs-wasm/wasm/CHECKSUMS.txt.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
apple=$(cd "$here/.." && pwd)
root=$(cd "$apple/.." && pwd)
out="$apple/.build-out/core"
esbuild="$root/node_modules/.bin/esbuild"
[ -x "$esbuild" ] || { echo "error: $esbuild is missing; run npm ci at the repository root" >&2; exit 1; }

build() {
  dest=$1
  mkdir -p "$dest"
  "$esbuild" "$apple/core/entry.ts" --bundle --format=esm --platform=browser \
    --target=safari26 --external:'node:*' --minify --legal-comments=eof \
    --outfile="$dest/core.js" --log-level=warning
  cp "$root/packages/highs-wasm/wasm/highs.wasm" "$dest/highs.wasm"
  # The CSP allows exactly the host page's inline script, by its SHA-256.
  node -e '
    const fs = require("node:fs"), crypto = require("node:crypto");
    const [src, dst] = process.argv.slice(1);
    const html = fs.readFileSync(src, "utf8");
    const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    const hash = crypto.createHash("sha256").update(script, "utf8").digest("base64");
    fs.writeFileSync(dst, html.replace("__HOST_SCRIPT_SHA256__", hash));
  ' "$apple/core/host.html" "$dest/host.html"
}

rm -rf "$out"
build "$out"
again=$(mktemp -d "${TMPDIR:-/tmp}/evenrota-core.XXXXXX")
build "$again"
for f in core.js host.html highs.wasm; do
  cmp -s "$out/$f" "$again/$f" || { echo "error: $f differs between two builds (not deterministic)" >&2; rm -rf "$again"; exit 1; }
done
rm -rf "$again"

recorded=$(awk '$2 == "highs.wasm" { print $1 }' "$root/packages/highs-wasm/wasm/CHECKSUMS.txt")
copied=$(shasum -a 256 "$out/highs.wasm" | awk '{ print $1 }')
[ "$recorded" = "$copied" ] || { echo "error: highs.wasm $copied does not match the recorded $recorded" >&2; exit 1; }

echo "core built into ${out#$root/} (deterministic: two builds byte-identical)"
for f in core.js host.html highs.wasm; do
  printf '  %-10s %9s bytes  sha256 %s\n' "$f" "$(wc -c < "$out/$f" | tr -d ' ')" "$(shasum -a 256 "$out/$f" | awk '{ print $1 }')"
done
echo "  highs.wasm matches packages/highs-wasm/wasm/CHECKSUMS.txt"
