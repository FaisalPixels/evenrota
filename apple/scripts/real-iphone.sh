#!/bin/sh
# Called by test.sh before any simulator setup/traps. No simulator interaction.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
apple=$(cd "$here/.." && pwd)
root=$(cd "$apple/.." && pwd)
mkdir -p "$apple/.build-out/real-iphone"
run=$(mktemp -d "$apple/.build-out/real-iphone/$(date +%Y%m%d-%H%M%S)-XXXXXX")
echo "real iPhone results: $run"

xcrun devicectl list devices --timeout 20 --json-output "$run/devices.json" > "$run/devices.log" 2>&1 || {
  cat "$run/devices.log" >&2; exit 1;
}
if [ -n "${1:-}" ]; then
  udid=$(python3 "$here/real-iphone.py" select "$run/devices.json" --device-id "$1")
else
  udid=$(python3 "$here/real-iphone.py" select "$run/devices.json")
fi

# These host checks take no extra solver runs. Do not regenerate any golden.
(cd "$root" && npx tsx packages/engine/bench/real-iphone.ts --check-fixture)
"$here/check-test-classes.sh"
"$here/check-assets.sh"
"$here/build-core.sh"

# Read the app target's effective team, including Signing.local.xcconfig or
# the team the owner selected in Xcode. Pass it to the hosted test target too.
xcodebuild -project "$apple/Evenrota.xcodeproj" -target Evenrota \
  -configuration Debug -showBuildSettings -json > "$run/build-settings.json" 2> "$run/build-settings.log" || {
    cat "$run/build-settings.log" >&2; echo "Could not read the app's build settings; results: $run" >&2; exit 1;
  }
team=$(python3 - "$run/build-settings.json" <<'PY'
import json, sys
settings = json.load(open(sys.argv[1]))
team = next((s['buildSettings'].get('DEVELOPMENT_TEAM', '').strip() for s in settings if s.get('target') == 'Evenrota'), '')
if not team:
    sys.exit('No Personal Team selected. Follow apple/REAL-IPHONE.md steps 5–7 in Xcode, then retry.')
print(team)
PY
)
revision=$(git -C "$root" rev-parse HEAD)
git -C "$root" status --porcelain > "$run/worktree-status.txt"
if [ -s "$run/worktree-status.txt" ]; then
  # The revision label below would not describe what is measured.
  echo "WARNING: uncommitted changes; this run is NOT the code at $revision (see $run/worktree-status.txt)" >&2
fi
xcodebuild -version > "$run/xcode-version.txt"
printf '%s\n' "$revision" > "$run/revision.txt"
# A run owns its derived data. Never reuse an xctestrun from another plan.
dd="$run/derived-data"
measurement='EvenrotaTests/WorstSeedTests/testRealIphoneMeasurement'
echo "building only $measurement for physical iPhone $udid"
xcodebuild build-for-testing -project "$apple/Evenrota.xcodeproj" -scheme EvenrotaMeasurement \
  -destination "platform=iOS,id=$udid" -destination-timeout 60 -derivedDataPath "$dd" \
  -only-testing:"$measurement" -parallel-testing-enabled NO -jobs 2 \
  -allowProvisioningUpdates -allowProvisioningDeviceRegistration "DEVELOPMENT_TEAM=$team" \
  -resultBundlePath "$run/build.xcresult" > "$run/build.log" 2>&1 || {
    tail -60 "$run/build.log" >&2; echo "See apple/REAL-IPHONE.md troubleshooting; results: $run" >&2; exit 1;
  }
python3 "$here/sim.py" warnings "$run/build.xcresult" > "$run/warnings.txt"

# Explicitly write the opt-in into the xctestrun. Mac environment variables
# alone are not a reliable transport to a physical iPhone's test process.
xctestrun=$(python3 "$here/real-iphone.py" configure-xctestrun "$dd/Build/Products" "$revision")
# The 30-minute allowance is a hang guard only (a locked phone suspends the
# app): 10 seeds x 3 stages at the unchanged 20 s limit is at most 10 minutes.
status=0
xcodebuild test-without-building -xctestrun "$xctestrun" \
  -destination "platform=iOS,id=$udid" -destination-timeout 60 \
  -only-testing:"$measurement" -parallel-testing-enabled NO -test-iterations 1 \
  -collect-test-diagnostics never -resultBundlePath "$run/measurement.xcresult" \
  -test-timeouts-enabled YES -maximum-test-execution-time-allowance 1800 \
  > "$run/measurement.log" 2>&1 || status=$?
# Export even when tests fail: the seed/stage and partial JSON must survive.
python3 "$here/real-iphone.py" export "$run/measurement.xcresult" "$run" || status=1
python3 "$here/sim.py" summary "$run/measurement.xcresult" > "$run/test-summary.txt" || status=1
cat "$run/test-summary.txt"
if [ "$status" -ne 0 ]; then
  echo "FAIL: send this results folder to the planner: $run" >&2
  exit 1
fi
echo "PASS: seeds 1–10, every stage optimal. Send $run to the planner."
echo "Memory: wasm linear memory (solver heap) plus host app footprint. See memoryLimitation for total-process limits."
