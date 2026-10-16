#!/bin/sh
# Step zero for every fresh worktree (R0, issue 11): a new worktree does not
# typecheck until its dependencies are installed and the deterministic core
# is built; before this script that step lived in builders' heads.
#
#   scripts/bootstrap-worktree.sh
#
# Installs dependencies (npm ci --ignore-scripts; skipped when node_modules
# is already present), builds the deterministic Apple core, then runs
# check:schema. Exits non-zero at the first failure.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"

if [ -d node_modules ]; then
  echo "bootstrap: node_modules present, skipping npm ci (delete it to force a clean install)"
else
  echo "bootstrap: installing dependencies (npm ci --ignore-scripts)"
  npm ci --ignore-scripts
fi

echo "bootstrap: building the deterministic core"
apple/scripts/build-core.sh

echo "bootstrap: checking the schema pins"
npm run --silent check:schema

echo "bootstrap: done; this worktree is ready (run npm run typecheck next if wanted)"
