#!/bin/sh
set -eu
here=$(cd "$(dirname "$0")" && pwd)
apple=$(cd "$here/.." && pwd)

: "${DEVELOPMENT_TEAM:?Set DEVELOPMENT_TEAM to your Apple Developer team ID}"
: "${APP_STORE_CONNECT_KEY_PATH:?Set APP_STORE_CONNECT_KEY_PATH to the team API key file path}"
: "${APP_STORE_CONNECT_KEY_ID:?Set APP_STORE_CONNECT_KEY_ID to the team API key ID}"
: "${APP_STORE_CONNECT_ISSUER_ID:?Set APP_STORE_CONNECT_ISSUER_ID to the team API key issuer ID}"
[ -f "$APP_STORE_CONNECT_KEY_PATH" ] && [ -r "$APP_STORE_CONNECT_KEY_PATH" ] || {
  echo "error: APP_STORE_CONNECT_KEY_PATH must name a readable file" >&2
  exit 1
}

set --
if [ -n "${BUILD_NUMBER:-}" ]; then
  case "$BUILD_NUMBER" in
    0*|*[!0-9]*) echo "error: BUILD_NUMBER must be a positive integer" >&2; exit 1 ;;
  esac
  set -- "CURRENT_PROJECT_VERSION=$BUILD_NUMBER"
fi

"$here/build-core.sh"
out="$apple/.build-out"
run=$(mktemp -d "$out/testflight.XXXXXX")
archive="$run/Evenrota.xcarchive"
options="$apple/Config/ExportOptions.plist"
if [ "$#" -gt 0 ]; then
  cp "$options" "$run/ExportOptions.plist"
  options="$run/ExportOptions.plist"
  /usr/bin/plutil -replace manageAppVersionAndBuildNumber -bool NO "$options"
fi

xcodebuild_authenticated() {
  xcodebuild "$@" -allowProvisioningUpdates \
    -authenticationKeyPath "$APP_STORE_CONNECT_KEY_PATH" \
    -authenticationKeyID "$APP_STORE_CONNECT_KEY_ID" \
    -authenticationKeyIssuerID "$APP_STORE_CONNECT_ISSUER_ID"
}

echo "archiving Evenrota (Release); output: ${run#$apple/}"
xcodebuild_authenticated archive -project "$apple/Evenrota.xcodeproj" -scheme Evenrota \
  -configuration Release -destination 'generic/platform=iOS' \
  -archivePath "$archive" -derivedDataPath "$out/dd-testflight" \
  "DEVELOPMENT_TEAM=$DEVELOPMENT_TEAM" "$@"

xcodebuild_authenticated -exportArchive -archivePath "$archive" \
  -exportOptionsPlist "$options" -exportPath "$run/upload"
