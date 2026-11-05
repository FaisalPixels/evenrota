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

FONTS="FoxitSans.pfb FoxitSansBold.pfb FoxitSansBoldItalic.pfb FoxitSansItalic.pfb"

build() {
  dest=$1
  mkdir -p "$dest" "$dest/pdf-fonts"
  # ./pdfjsBrowser is web-only (a Vite `?url` asset): the core always
  # injects its own pdf.js, so the lazy branch that loads it never runs
  # here and stays an unloaded external import.
  "$esbuild" "$apple/core/entry.ts" --bundle --format=esm --platform=browser \
    --target=safari26 --external:'node:*' --external:./pdfjsBrowser --loader:.ttf=dataurl --minify --legal-comments=eof \
    --outfile="$dest/core.js" --log-level=warning
  cp "$root/packages/highs-wasm/wasm/highs.wasm" "$dest/highs.wasm"
  # Plan 207 step 1: pdf.js reads text PDFs inside the core. The nested worker
  # script and the four BSD FoxitSans faces sit beside highs.wasm, served by
  # CoreSchemeHandler under the app scheme — never a network or CDN.
  # The nested pdf.js worker is a separate realm: give its decompression
  # streams the same feature-detected iterator shim, before library code.
  # An IIFE isolates minified identifiers from pdf.js's module scope.
  "$esbuild" "$apple/core/streamAsyncIterator.ts" --bundle --format=iife --platform=browser \
    --target=safari26 --minify --legal-comments=eof \
    --outfile="$dest/.pdf-stream-compat.mjs" --log-level=warning
  cat "$dest/.pdf-stream-compat.mjs" "$root/node_modules/pdfjs-dist/build/pdf.worker.min.mjs" > "$dest/pdf.worker.min.mjs"
  rm "$dest/.pdf-stream-compat.mjs"
  if ! node --check "$dest/pdf.worker.min.mjs" > "$dest/.worker-syntax.log" 2>&1; then
    echo "error: pdf.worker.min.mjs fails the JavaScript module syntax check" >&2
    exit 1
  fi
  rm "$dest/.worker-syntax.log"
  for f in $FONTS; do
    cp "$root/apps/web/public/pdf-fonts/$f" "$dest/pdf-fonts/$f"
  done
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
for f in core.js host.html highs.wasm pdf.worker.min.mjs $FONTS; do
  path=$f
  case $f in FoxitSans*.pfb) path="pdf-fonts/$f";; esac
  cmp -s "$out/$path" "$again/$path" || { echo "error: $path differs between two builds (not deterministic)" >&2; rm -rf "$again"; exit 1; }
done
rm -rf "$again"

recorded=$(awk '$2 == "highs.wasm" { print $1 }' "$root/packages/highs-wasm/wasm/CHECKSUMS.txt")
copied=$(shasum -a 256 "$out/highs.wasm" | awk '{ print $1 }')
[ "$recorded" = "$copied" ] || { echo "error: highs.wasm $copied does not match the recorded $recorded" >&2; exit 1; }

# The font faces must match the web's recorded checksums (no GPL bytes).
while read -r sha name; do
  case $sha in \#*|'') continue;; esac
  case $name in *.pfb) ;; *) continue;; esac
  copied=$(shasum -a 256 "$out/pdf-fonts/$name" | awk '{ print $1 }')
  [ "$sha" = "$copied" ] || { echo "error: pdf-fonts/$name $copied does not match the recorded $sha" >&2; exit 1; }
done < "$root/apps/web/public/pdf-fonts/checksums.txt"

echo "core built into ${out#$root/} (deterministic: two builds byte-identical)"
for f in core.js host.html highs.wasm pdf.worker.min.mjs; do
  printf '  %-20s %9s bytes  sha256 %s\n' "$f" "$(wc -c < "$out/$f" | tr -d ' ')" "$(shasum -a 256 "$out/$f" | awk '{ print $1 }')"
done
for f in $FONTS; do
  printf '  %-20s %9s bytes  sha256 %s\n' "pdf-fonts/$f" "$(wc -c < "$out/pdf-fonts/$f" | tr -d ' ')" "$(shasum -a 256 "$out/pdf-fonts/$f" | awk '{ print $1 }')"
done
echo "  highs.wasm matches packages/highs-wasm/wasm/CHECKSUMS.txt"
echo "  pdf-fonts match apps/web/public/pdf-fonts/checksums.txt"
