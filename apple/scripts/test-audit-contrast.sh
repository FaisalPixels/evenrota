#!/bin/sh
# Host-only H2 tests. Compiles the same image measurer used by UITestSupport;
# never builds, boots or tests a simulator.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
apple=$(cd "$here/.." && pwd)
out="$apple/.build-out/audit-contrast-host"
bundle="$out/AuditContrastHostTests.xctest"
mkdir -p "$bundle/Contents/MacOS"
cat > "$bundle/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>CFBundleExecutable</key><string>AuditContrastHostTests</string><key>CFBundleIdentifier</key><string>com.evenrota.host.AuditContrastTests</string><key>CFBundlePackageType</key><string>BNDL</string></dict></plist>
PLIST
developer=$(xcode-select -p)
frameworks="$developer/Platforms/MacOSX.platform/Developer/Library/Frameworks"
libraries="$developer/Platforms/MacOSX.platform/Developer/usr/lib"
xcrun --sdk macosx swiftc -emit-library -module-name AuditContrastHostTests \
    -F "$frameworks" -I "$libraries" -L "$libraries" \
    -Xlinker -rpath -Xlinker "$frameworks" -Xlinker -rpath -Xlinker "$libraries" \
    "$apple/TestShared/AuditContrast.swift" "$apple/EvenrotaTests/AuditContrastTests.swift" \
    -o "$bundle/Contents/MacOS/AuditContrastHostTests"
xcrun xctest "$bundle"
