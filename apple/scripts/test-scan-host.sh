#!/bin/sh
# No simulator. Live host Vision and the app's exact converter, including V4.
# --check checks the recorded UI observations; --record refreshes that fixture.
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"
mode=--check
input=""
case ${1:-} in
  --check|--record) mode=$1; shift ;;
esac
if [ "$#" -gt 0 ]; then input=$1; shift; fi
[ "$#" -eq 0 ] || { echo 'usage: test-scan-host.sh [--check|--record] [invented-june.png]' >&2; exit 2; }
out=apple/.build-out/scan-host
mkdir -p "$out"
./apple/scripts/build-core.sh
xcrun swiftc -parse-as-library -target "$(uname -m)-apple-macos26.0" \
  apple/Evenrota/Setup/ScanRecognizer.swift apple/scripts/invented-scan-image.swift \
  apple/scripts/scan-host.swift -o "$out/scan-host"
if [ -n "$input" ]; then
  "$out/scan-host" "$out/pages.json" "$input"
else
  "$out/scan-host" "$out/pages.json"
fi
npx tsx apple/scripts/scan-host-parse.mts "$out/pages.json"
xcrun swiftc -parse-as-library apple/scripts/invented-scan-ui.swift -o "$out/invented-scan-ui"
"$out/invented-scan-ui" "$out/invented-april-ui.png"
fixture=apple/Fixtures/ScanObservations/invented-april-ui.json
if [ "$mode" = --check ]; then
  "$out/scan-host" --record-ui "$out/invented-april-ui.png" "$out/invented-april-ui.json" "$out/ui-pages.json" "$fixture"
else
  "$out/scan-host" --record-ui "$out/invented-april-ui.png" "$out/invented-april-ui.json" "$out/ui-pages.json"
fi
python3 apple/scripts/check-scan-observations.py "$mode" "$out/invented-april-ui.json" \
  "$fixture"
"$out/scan-host" --convert-recorded "$fixture" "$out/recorded-ui-pages.json"
for zone in Asia/Riyadh America/New_York; do
  TZ="$zone" npx tsx apple/scripts/scan-host-parse.mts "$out/recorded-ui-pages.json" --ui
done
