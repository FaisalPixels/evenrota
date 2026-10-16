#!/bin/sh
# R0 (issue 12/P5): apple/scripts/test-classes.txt is the one canonical
# --only class list. This check keeps it equal to the XCTestCase classes
# actually declared under the two test targets, so a new class cannot be
# silently omitted from every queue that reads the list.
#
#   apple/scripts/check-test-classes.sh           fail if the list is stale
#   apple/scripts/check-test-classes.sh --write   regenerate the list
set -eu
here=$(cd "$(dirname "$0")" && pwd)
apple=$(cd "$here/.." && pwd)
list="$here/test-classes.txt"

generate() {
  {
    echo "# Canonical simulator test classes (R0, issue 12/P5): one test.sh --only"
    echo "# argument per line. Queues read this file instead of hand-copying a"
    echo "# class list; add only genuinely new classes by regenerating:"
    echo "#   apple/scripts/check-test-classes.sh --write"
    echo "# check-test-classes.sh (in test.sh --preflight) fails when this file"
    echo "# and the XCTestCase classes under apple/EvenrotaTests and"
    echo "# apple/EvenrotaUITests disagree."
    for target in EvenrotaTests EvenrotaUITests; do
      grep -h "^final class .* XCTestCase" "$apple/$target"/*.swift \
        | sed -E "s/^final class ([A-Za-z0-9_]+):.*/$target\/\\1/"
    done | sort
  }
}

case ${1:-} in
  --write)
    generate > "$list"
    echo "test-classes.txt regenerated ($(grep -c "^Evenrota" "$list") classes)"
    ;;
  "")
    tmp=$(mktemp "${TMPDIR:-/tmp}/evenrota-test-classes.XXXXXX")
    trap 'rm -f "$tmp"' EXIT
    generate > "$tmp"
    if cmp -s "$tmp" "$list"; then
      echo "test-classes.txt current ($(grep -c "^Evenrota" "$list") classes)"
    else
      echo "error: apple/scripts/test-classes.txt is stale; regenerate with apple/scripts/check-test-classes.sh --write" >&2
      diff "$list" "$tmp" >&2 || true
      exit 1
    fi
    ;;
  *) echo "usage: check-test-classes.sh [--write]" >&2; exit 2 ;;
esac
