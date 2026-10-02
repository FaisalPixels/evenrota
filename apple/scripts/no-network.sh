#!/bin/sh
# Plan 204, gate l (and the airplane-mode substitute for gate k): the app makes
# no network connections. On one simulator, it launches the Debug app's engine
# check (warm-up, then a generate), and while it runs samples
# `lsof -i -a -p <pid>` on the app and on every WebKit WebContent and
# Networking process of that simulator. Expects 0 Internet sockets, and a
# scheme log where every load served or allowed is evenrota-core://.
#
#   apple/scripts/no-network.sh ["<device type name>@<os>"]   (default: iPhone SE (3rd generation)@27.0)
# Run apple/scripts/build.sh first (Debug: the engine check is debug-only).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
apple=$(cd "$here/.." && pwd)
out="$apple/.build-out"
spec=${1:-"iPhone SE (3rd generation)@27.0"}
app="$out/dd-build/Build/Products/Debug-iphonesimulator/Evenrota.app"
bundle=com.faisalpixels.evenrota
[ -d "$app" ] || { echo "error: $app is missing; run apple/scripts/build.sh first" >&2; exit 1; }

trap 'xcrun simctl shutdown all >/dev/null 2>&1 || true' EXIT
udid=$(python3 "$here/sim.py" udid "${spec%@*}" "${spec##*@}")
echo "device: $spec ($udid)"
python3 "$here/sim.py" boot "$udid"
xcrun simctl terminate "$udid" "$bundle" >/dev/null 2>&1 || true
xcrun simctl install "$udid" "$app"
data=$(xcrun simctl get_app_container "$udid" "$bundle" data)
report="$data/Documents/engine-check.json"
rm -f "$report"

pid=$(xcrun simctl launch "$udid" "$bundle" -EvenrotaEngineCheck autorun | awk -F': ' '{ print $2 }')
echo "app pid: $pid"
max_app=0; max_wc=0; max_net=0; samples=0; seen_wc=""; seen_net=""
count() { lsof -nP -i -a -p "$1" 2>/dev/null | awk 'NR > 1' | wc -l | tr -d ' '; }
# A control: lsof must be able to read these processes at all (open files of any kind).
inspectable() { [ "$(lsof -nP -p "$1" 2>/dev/null | awk 'NR > 1' | wc -l | tr -d ' ')" -gt 0 ]; }
readable=0
deadline=$(( $(date +%s) + 120 ))
done_at=0
while [ "$(date +%s)" -lt "$deadline" ]; do
  n=$(count "$pid"); [ "$n" -gt "$max_app" ] && max_app=$n
  inspectable "$pid" && readable=$((readable + 1))
  for p in $(python3 "$here/sim.py" children "$udid" com.apple.WebKit.WebContent); do
    seen_wc="$seen_wc $p"; n=$(count "$p"); [ "$n" -gt "$max_wc" ] && max_wc=$n
    inspectable "$p" && readable=$((readable + 1))
  done
  for p in $(python3 "$here/sim.py" children "$udid" com.apple.WebKit.Networking); do
    seen_net="$seen_net $p"; n=$(count "$p"); [ "$n" -gt "$max_net" ] && max_net=$n
  done
  samples=$((samples + 1))
  if [ -f "$report" ]; then
    [ "$done_at" -eq 0 ] && done_at=$(date +%s)
    # keep sampling for 3 s after the check has finished
    [ $(( $(date +%s) - done_at )) -ge 3 ] && break
  fi
  sleep 0.2
done
xcrun simctl terminate "$udid" "$bundle" >/dev/null 2>&1 || true
[ -f "$report" ] || { echo "error: the engine check did not finish within 120 s" >&2; exit 1; }

uniq_list() { echo "$1" | tr ' ' '\n' | awk 'NF' | sort -un | tr '\n' ' '; }
echo "samples: $samples (lsof could read the processes' open files in $readable process samples)"
[ "$readable" -gt 0 ] || { echo "error: lsof could not read the app's processes, so 0 sockets proves nothing" >&2; exit 1; }
echo "Internet sockets (max): app $max_app; WebContent $max_wc (pids $(uniq_list "$seen_wc")); Networking $max_net (pids $(uniq_list "$seen_net"))"
python3 - "$report" "$max_app" "$max_wc" "$max_net" <<'PY'
import json, sys
report = json.load(open(sys.argv[1]))
sockets = [int(x) for x in sys.argv[2:5]]
log = report.get("schemeLog", [])
loads = [e for e in log if e["kind"] in ("served", "navigationAllowed", "pageResource")]
schemes = sorted({e["url"].split(":", 1)[0] for e in loads})
print(f"engine check: {report.get('phase')} (status {report.get('status')}, {report.get('calls')} Calls, "
      f"warm-up {report.get('warmupMs', 0):.0f} ms, generate {report.get('generateMs', 0):.0f} ms)")
print("scheme log:")
for e in log:
    print(f"  {e['kind']:<18} {e['url']} {e['detail']}")
print(f"schemes loaded: {', '.join(schemes) or 'none'}")
print(f"denied: {len(report.get('denied', []))}")
for e in report.get("denied", []):
    print(f"  {e['kind']} {e['url']}")
ok = report.get("phase") == "passed" and schemes == ["evenrota-core"] and sum(sockets) == 0
print("no-network: PASS (0 sockets, only evenrota-core://)" if ok else "no-network: FAIL")
sys.exit(0 if ok else 1)
PY
