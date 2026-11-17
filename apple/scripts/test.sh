#!/bin/sh
# Plan 204: the Apple test run (gates g, h, i, j).
#   1. check-assets.sh: design tokens and icons are current;
#   2. build-core.sh: the engine core, deterministic;
#   3. the nine make-*.mts --check (reference, backup, setup, inputs, import,
#      scan, Rota, generation and acceptance): the fixtures are current;
#   4. check:schema: every schema-bump pin agrees (R0, issue 3), and
#      check-test-classes.sh: the canonical --only list is current (issue 12);
#   5. test-scan-host.sh --check: the host scan parity check;
#   6. one build for testing, with its warning count;
#   7. unit and UI tests on each device, one simulator booted at a time,
#      with test timeouts on: a one-hour hang guard per test, which is also
#      what lets an accessibility audit run longer than XCTest's 15 s
#      default (AuditBudget in UITestSupport.swift);
#      each missing simulator is created by name. Screenshots and results go
#      to apple/.build-out/results/<run>/ (git-ignored).
#      After each device, the web checks every backup that device's tests
#      exported (make-backup-goldens.mts --verify, plan 205: Apple → web).
#   8. every simulator is shut down at the end.
#
#   apple/scripts/test.sh                         the full matrix below
#   apple/scripts/test.sh --preflight             steps 1-5 only, no simulator (R0/P2)
#   apple/scripts/test.sh --device "iPhone SE (3rd generation)@27.0" [--device …]
#   apple/scripts/test.sh --only EvenrotaTests/WorstSeedTests [--only …]
#   apple/scripts/test.sh --real-device           only the opt-in physical-iPhone measurement
#   apple/scripts/test.sh --device-id <UDID>       choose a physical iPhone explicitly
#   apple/scripts/test.sh --probe                 also run the throttling probe (minutes)
set -eu
here=$(cd "$(dirname "$0")" && pwd)
apple=$(cd "$here/.." && pwd)
root=$(cd "$apple/.." && pwd)
out="$apple/.build-out"

# iPhone-only acceptance; iOS 26.5 is the minimum (owner decision D6).
DEFAULT_DEVICES="iPhone SE (3rd generation)@26.5
iPhone 17 Pro Max@27.0"

devices=""
device_count=0
only=""
probe=0
preflight=0
real_device=0
device_id=""
measure=0
while [ $# -gt 0 ]; do
  case $1 in
    --device) devices="${devices:+$devices
}$2"; device_count=$((device_count + 1)); shift 2 ;;
    --only) only="$only -only-testing:$2"; shift 2 ;;
    --real-device) real_device=1; shift ;;
    --device-id) [ $# -ge 2 ] || { echo "--device-id needs a UDID" >&2; exit 2; }; real_device=1; device_id=$2; shift 2 ;;
    --measure) measure=1; shift ;;
    --probe) probe=1; shift ;;
    --preflight) preflight=1; shift ;;
    *) echo "unknown argument $1" >&2; exit 2 ;;
  esac
done
# Dispatch BEFORE installing the simulator shutdown trap or preflight.
if [ "$real_device" = 1 ]; then
  if [ -n "$devices$only" ] || [ "$probe" = 1 ] || [ "$preflight" = 1 ] || [ "$measure" = 1 ]; then
    echo "--real-device/--device-id cannot be combined with simulator options or --preflight" >&2
    exit 2
  fi
  mkdir -p "$out/real-iphone"
  exec "$here/real-iphone.sh" "$device_id"
fi
if [ "$measure" = 1 ] && { [ "$device_count" -ne 1 ] || [ "$only" != " -only-testing:EvenrotaTests/WorstSeedTests/testRealIphoneMeasurement" ] || [ "$probe" = 1 ] || [ "$preflight" = 1 ]; }; then
  echo "--measure requires one explicit --device and --only EvenrotaTests/WorstSeedTests/testRealIphoneMeasurement" >&2
  exit 2
fi
[ -n "$devices" ] || devices=$DEFAULT_DEVICES
# Plan 208's opt-in scan image: when set, it must be a readable file. Unset,
# it reaches the runner as "" and the scan tests name it (scanMediaPath).
if [ -n "${EVENROTA_SCAN_MEDIA+set}" ] && { [ ! -f "$EVENROTA_SCAN_MEDIA" ] || [ ! -r "$EVENROTA_SCAN_MEDIA" ]; }; then
  echo "EVENROTA_SCAN_MEDIA must name a readable image file (make one with apple/scripts/invented-scan-ui.swift): '$EVENROTA_SCAN_MEDIA'" >&2
  exit 2
fi

# Preflight (R0/P2): the host-only steps, in order, stopping at the first
# failure (set -e). Builders run this before any simulator queue is written
# and paste its output into the report; a stale golden or schema pin then
# costs seconds here instead of a refused phone run.
preflight() {
  python3 "$here/test-iphone-targets.py"
  python3 "$here/check-iphone-targets.py"
  "$here/check-assets.sh"
  "$here/build-core.sh"
  (cd "$root" && npx tsx apple/scripts/make-reference.mts --check)
  (cd "$root" && npx tsx apple/scripts/make-backup-goldens.mts --check)
  (cd "$root" && npx tsx apple/scripts/make-setup-goldens.mts --check)
  (cd "$root" && npx tsx apple/scripts/make-inputs-goldens.mts --check)
  (cd "$root" && npx tsx apple/scripts/make-import-goldens.mts --check)
  (cd "$root" && npx tsx apple/scripts/make-scan-goldens.mts --check)
  (cd "$root" && npx tsx apple/scripts/make-rota-goldens.mts --check)
  (cd "$root" && npx tsx apple/scripts/make-rota-generation-goldens.mts --check)
  (cd "$root" && npx tsx apple/scripts/make-acceptance-fixture.mts --check)
  (cd "$root" && npm run --silent check:schema)
  "$here/check-test-classes.sh"
  "$here/test-scan-host.sh" --check
}

if [ "$preflight" = 1 ]; then
  preflight
  echo "preflight passed (iPhone targets, assets, core, nine fixtures, check:schema, scan-host; no simulator)"
  exit 0
fi

booted_udids="$out/booted-udids.txt"
: > "$booted_udids"
# This Mac can be shared by several sessions: only shut down the simulators
# this script booted, never `shutdown all`.
shutdown_booted() {
  while IFS= read -r u; do
    [ -n "$u" ] && xcrun simctl shutdown "$u" >/dev/null 2>&1 || true
  done < "$booted_udids"
}
trap shutdown_booted EXIT

run="$out/results/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$run"
echo "results: ${run#$apple/}"

preflight

echo "building for testing"
dd="$out/dd-test"
rm -rf "$run/build.xcresult"
build_status=0
xcodebuild build-for-testing -project "$apple/Evenrota.xcodeproj" -scheme Evenrota \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "$dd" \
  -resultBundlePath "$run/build.xcresult" > "$run/build.log" 2>&1 || build_status=$?
printf '%s\n' "$build_status" > "$run/build.exit-code.txt"
if [ "$build_status" -ne 0 ]; then
  grep -E "error: " "$run/build.log" | sort -u | head -20
  exit 1
fi
python3 "$here/sim.py" warnings "$run/build.xcresult" > "$run/warnings.txt"
echo "build for testing: $(head -n 1 "$run/warnings.txt") warnings"

echo "$devices" | while IFS= read -r spec; do
  [ -n "$spec" ] || continue
  name=${spec%@*}
  os=${spec##*@}
  udid=$(python3 "$here/sim.py" udid "$name" "$os")
  label=$(echo "$name-$os" | tr ' ()' '_--')
  echo "== $name, iOS $os ($udid)"
  python3 "$here/sim.py" boot "$udid"
  echo "$udid" >> "$booted_udids"
  xcrun simctl ui "$udid" appearance light
  # Plan 208's opt-in invented image, provided by the isolated scan queue.
  if [ -n "${EVENROTA_SCAN_MEDIA:-}" ]; then
    xcrun simctl addmedia "$udid" "$EVENROTA_SCAN_MEDIA"
  fi
  scan_probe=""
  if [ -n "${EVENROTA_SCAN_MEDIA:-}" ]; then
    python3 "$here/scan-socket-probe.py" "$udid" "$run/$label.scan-sockets.json" > "$run/$label.scan-sockets.log" 2>&1 &
    scan_probe=$!
  fi
  test_status=0
  TEST_RUNNER_EVENROTA_IPHONE_MEASURE=$measure TEST_RUNNER_EVENROTA_MEASURE_REVISION="$(git -C "$root" rev-parse HEAD)" TEST_RUNNER_EVENROTA_RESULTS_DIR="$run/json" TEST_RUNNER_EVENROTA_PROBE=$probe TEST_RUNNER_EVENROTA_SCAN_MEDIA="${EVENROTA_SCAN_MEDIA:-}" \
    xcodebuild test-without-building -project "$apple/Evenrota.xcodeproj" -scheme Evenrota \
    -destination "platform=iOS Simulator,id=$udid" -derivedDataPath "$dd" $only \
    -test-timeouts-enabled YES -default-test-execution-time-allowance 3600 \
    -collect-test-diagnostics never -resultBundlePath "$run/$label.xcresult" > "$run/$label.log" 2>&1 || test_status=$?
  printf '%s\n' "$test_status" > "$run/$label.exit-code.txt"
  if [ -n "$scan_probe" ]; then
    touch "$run/$label.scan-sockets.stop"
    if wait "$scan_probe"; then :; else echo "$label (scan sockets)" >> "$run/failed.txt"; fi
    cat "$run/$label.scan-sockets.log"
  fi
  if python3 "$here/sim.py" summary "$run/$label.xcresult" > "$run/$label.summary.txt"; then :; else echo "$label" >> "$run/failed.txt"; fi
  cat "$run/$label.summary.txt" | tee -a "$run/summary.txt"
  grep -h "AUDIT-ISSUE" "$run/$label.log" | sed 's/^/  /' | sort -u || true
  # Apple → web: the web's parseBackup() reads every backup this device exported.
  exports="$run/exports/$(echo "$name-$os" | tr ' ' '_')"
  if [ -d "$exports" ]; then
    if (cd "$root" && npx tsx apple/scripts/make-backup-goldens.mts --verify "$exports") > "$run/$label.verify.txt" 2>&1; then :; else echo "$label (web verify)" >> "$run/failed.txt"; fi
    sed 's/^/  /' "$run/$label.verify.txt"
  elif [ -z "$only" ]; then
    echo "  FAILED: no backup exports from this device for the web to verify"
    echo "$label (no exports)" >> "$run/failed.txt"
  fi
  shots=$(python3 "$here/sim.py" screenshots "$run/$label.xcresult" "$run/screenshots/$label" 2>/dev/null || echo 0)
  echo "  screenshots: $shots in ${run#$apple/}/screenshots/$label"
  xcrun simctl shutdown "$udid" >/dev/null 2>&1 || true
done

shutdown_booted
if [ -f "$run/failed.txt" ]; then
  echo "FAILED on: $(tr '\n' ' ' < "$run/failed.txt")" >&2
  exit 1
fi
echo "all devices passed"
