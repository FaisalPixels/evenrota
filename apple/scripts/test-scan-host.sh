#!/bin/sh
# No simulator. Compile the app's exact converter with the invented Round-4 raster.
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"
out=apple/.build-out/208-r7/host
mkdir -p "$out"
./apple/scripts/build-core.sh
xcrun swiftc -parse-as-library -target "$(uname -m)-apple-macos26.0" \
  apple/Evenrota/Setup/ScanRecognizer.swift apple/scripts/invented-scan-image.swift \
  apple/scripts/scan-host.swift -o "$out/scan-host"
if [ "$#" -gt 0 ]; then
  "$out/scan-host" "$out/pages.json" "$1"
else
  "$out/scan-host" "$out/pages.json"
fi
npx tsx apple/scripts/scan-host-parse.mts "$out/pages.json"
