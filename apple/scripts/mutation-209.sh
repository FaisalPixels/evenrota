#!/bin/sh
# Plan 209's two mutation probes (done criteria). Each: mutate, run the
# parity test (expect the named failure), revert. Evidence to stdout.
set -eu
cd "$(dirname "$0")/../.."
LOCK="/Users/faisal/Rota app/.claude/worktrees/.simulator.lock"

echo "=== mutation 1: drop date from the request JSON Swift sends dayOffUnfillable ==="
python3 - <<'EOF'
import pathlib
p = pathlib.Path("apple/Evenrota/Inputs/InputsCore.swift")
t = p.read_text()
old = '("state", .raw(state)), ("departmentId", .string(dept)), ("month", .string(month)), ("request", request.json),'
# NOTE: dropping `status` proves nothing — buildDayOffValidateInputs matches
# on doctorId+date and force-sets approved, never reading status. Dropping
# `date` is the load-bearing probe: nothing matches, proposed equals
# baseline, and the step-33 unfillable golden fails.
new = '("state", .raw(state)), ("departmentId", .string(dept)), ("month", .string(month)), ("request", .object([("id", .string(request.id)), ("doctorId", .string(request.doctorId)), ("status", .string(request.status)), ("createdAt", .string(request.createdAt))])),'
assert old in t
p.write_text(t.replace(old, new))
EOF
set +e
lockf -k "$LOCK" ./apple/scripts/test.sh --device "iPhone SE (3rd generation)@26.0" --only EvenrotaTests/InputsParityTests > /tmp/209-mut1.log 2>&1
echo "exit $?"
set -e
grep -m1 -A3 "step 33" /tmp/209-mut1.log | head -8 || grep -m1 -A3 "differs from the web's" /tmp/209-mut1.log | head -8
git checkout -- apple/Evenrota/Inputs/InputsCore.swift

echo "=== mutation 2: commit an emptied cap draft as 0 (the core's adapter) ==="
python3 - <<'EOF'
import pathlib
p = pathlib.Path("apple/core/inputs.ts")
t = p.read_text()
old = "      const res = ops.setRequestCap(record, { raw: i.raw as string }, deps);"
new = "      // MUTATION: an emptied draft commits 0 instead of clearing the cap.\n      const res = ops.setRequestCap(record, { raw: (i.raw as string) === '' ? '0' : (i.raw as string) }, deps);"
assert old in t
p.write_text(t.replace(old, new))
EOF
set +e
lockf -k "$LOCK" ./apple/scripts/test.sh --device "iPhone SE (3rd generation)@26.0" --only EvenrotaTests/InputsParityTests > /tmp/209-mut2.log 2>&1
echo "exit $?"
set -e
grep -m1 -A3 "differs from the web's" /tmp/209-mut2.log | head -8 || tail -5 /tmp/209-mut2.log
git checkout -- apple/core/inputs.ts
apple/scripts/build-core.sh > /dev/null 2>&1 || true
echo done
