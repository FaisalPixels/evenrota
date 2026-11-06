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
