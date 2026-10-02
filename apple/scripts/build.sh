#!/bin/sh
# Plan 204: builds the Evenrota app for the iOS Simulator from clean, after
# building the engine core, and prints the build's warning count (gate g:
# it must be 0; the app target also treats Swift and C warnings as errors).
#
#   apple/scripts/build.sh                      Debug (has the engine check)
#   apple/scripts/build.sh --configuration Release
set -eu
here=$(cd "$(dirname "$0")" && pwd)
apple=$(cd "$here/.." && pwd)
configuration=Debug
if [ "${1:-}" = "--configuration" ]; then configuration=$2; fi
out="$apple/.build-out"
mkdir -p "$out"

"$here/build-core.sh"

result="$out/build-$configuration.xcresult"
rm -rf "$result"
log="$out/build-$configuration.log"
echo "building Evenrota ($configuration, generic iOS Simulator); log: ${log#$apple/}"
status=0
xcodebuild clean build -project "$apple/Evenrota.xcodeproj" -scheme Evenrota -configuration "$configuration" \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "$out/dd-build" \
  -resultBundlePath "$result" > "$log" 2>&1 || status=$?
python3 "$here/sim.py" warnings "$result" > "$out/warnings.txt"
count=$(head -n 1 "$out/warnings.txt")
echo "warnings: $count"
tail -n +2 "$out/warnings.txt"
if [ "$status" -ne 0 ]; then
  grep -E "error: " "$log" | sort -u | head -20
  echo "error: the build failed (xcodebuild exit $status)" >&2
  exit "$status"
fi
app="$out/dd-build/Build/Products/$configuration-iphonesimulator/Evenrota.app"
echo "app: ${app#$apple/}"
[ "$count" = "0" ] || { echo "error: the build has $count warnings; gate g needs 0" >&2; exit 1; }
