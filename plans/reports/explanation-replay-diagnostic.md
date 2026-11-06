# Explanation replay — diagnostic gap, not a claimed engine fix

The earlier full-suite failure reached the same-seed Calls equality assertion
in `generate.test.ts`. Its log retains different Call arrays but no solver-stage
statuses or model hashes. It therefore establishes a mismatch, not its cause.

A later observation-only replay retained the original input, default shared
solver, time limits and gap. All twelve stages reported optimal. The two
seed-1 requests, LPs and Calls matched; seed 2 produced different Calls.
All three suggestions passed independent Hard-rule validation. The retained
evidence belongs to that earlier diagnostic, not a fresh run of this branch.

The stage-status guard tested locally after that diagnostic was absent from
the uploaded candidate. This change restores it to
[`generate.test.ts`](../../packages/engine/test/generate.test.ts):

- Require exactly cover, strict and soft, each optimal, for initial generation
  and each Explanation before comparing Calls.
- On failure, include the operation, stage/status, solver detail, objective
  and duration. Non-optimality fails the test; it is never counted as a pass or
  evidence of a deterministic-replay defect.
- Forward the original model, objective, rows and options to `defaultSolver()`.
  Preserve the existing Calls assertions, Hard-rule validation and test budget.

No production engine code, solver settings, fixture or golden changes.
The original mismatch remains **unclassified and open**: the successful
diagnostic cannot retroactively prove time-limit, shared load or another cause
in a run that did not capture it. A future mismatch with all stages optimal
requires retaining exact inputs, results, model/options hashes and environment
before deciding a correction. iPhone acceptance and App Store NO-GO are unchanged.

## Separate duty-hours browser failure

The [hosted Chromium duty-hours check](https://github.com/FaisalPixels/evenrota/actions/runs/42151449502/job/127681049236)
failed because generation returned “Good, not proven best (time limit)” where
the existing test requires “Best possible”. The job recorded 203 passed,
4 skipped and 1 failed. Web/engine gates passed. This is a different failure
from the historical same-seed Explanation mismatch.

The test exercises a fresh random generation seed. Its retained artifact
contains the status text, but not that seed or the stage reports, so an exact
replay of the failed solve is unavailable. The base's browser job passed;
neither that pass nor the absence of production changes proves this failure
preexisting or caused by runner load.

[`duty-hours.spec.ts`](../../apps/web/e2e/duty-hours.spec.ts) now attaches the
invented pre-generation Department record and saved generated Month, including
the seed, stage statuses, objectives and durations when present, before the
unchanged status assertion. It also records content hashes, browser/Node
versions, platform, architecture, time zone, project, worker/retry index and
the CI commit when available. Missing saved generation data remains explicit;
these records are not LP/model hashes or proof of the timeout's cause.

No seed is fixed, solver budget increased, status requirement weakened, or
retry added. A later passing run would not explain this failed run.
