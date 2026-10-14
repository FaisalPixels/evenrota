#!/bin/sh
# Lock-free V4 proof: build the actual Release app without booting a simulator.
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"
out=apple/.build-out/208-r11
dd=apple/.build-out/dd-208-release
mkdir -p "$out"
xcodebuild build -project apple/Evenrota.xcodeproj -scheme Evenrota -configuration Release \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "$dd" \
  > "$out/release-build.log" 2>&1 || { tail -n 60 "$out/release-build.log"; exit 1; }
app="$dd/Build/Products/Release-iphonesimulator/Evenrota.app"
python3 - "$app" <<'PY'
from pathlib import Path
import plistlib
import sys

app = Path(sys.argv[1])
info = plistlib.loads((app / "Info.plist").read_bytes())
binary = app / info["CFBundleExecutable"]
assert binary.is_file(), "actual Release executable must exist"
for path in [binary, *app.rglob("*.dylib")]:
    assert b"EvenrotaScanRecordedObservations" not in path.read_bytes(), path
assert not (app / "scan-observations").exists(), "DEBUG fixture must be absent from Release"
print(f"V4 Release exclusion PASS: argument absent from {binary} and all app dylibs; fixture absent")
PY
