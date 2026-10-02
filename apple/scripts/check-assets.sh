#!/bin/sh
# Plan 204: the Apple app compiles design/generated/apple by reference, so it
# must never build against stale tokens or icons. Regenerates both in memory
# and fails, naming the file, if anything differs from design/tokens.json.
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"
npm run --silent tokens:check
npm run --silent icons:check
