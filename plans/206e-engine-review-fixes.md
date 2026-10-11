# Plan 206e: engine fixes from the 2026-10-11 code review

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. The branch is `plan/206e-engine-review-fixes`, from `phase-2` (8b6e522), in the worktree `.claude/worktrees/plan-206e` (dependencies are installed; the private mapping is in place). **Do not push.**
>
> **Where you run (owner, 2026-10-11):** on this Mac, light checks only: `npm run typecheck`, `npm test` (engine and web unit tests), `npm run build -w @rota/web` and `npm run check:privacy`. No Playwright, no Xcode. Full e2e is "planner-cloud".
>
> **Drift check:**
> ```
> grep -q "buildModel(ctx, fixed, scope, { forceCover" packages/engine/src/generate.ts && grep -q "strict.values ?? cover.values" packages/engine/src/generate.ts && echo OK
> ```

## The one rule: `generate()` output must not change

The web and the Apple app must give **identical Calls** for the same input and seed (ADR 0002). So:
- **Step 0:** before any change, write a throwaway script, outside tracked paths, that runs `generate()` on the engine's test fixtures and the sample department for seeds 1–5. Save canonical JSON of every result: `calls`, `status`, and stage statuses and objectives rounded to 6 decimals.
- **Last step:** re-run it and show it is **byte-identical**.
- `whatWouldItTake` and error-path results may change; that is the point of steps 1–2. The time-limit and failure branches are only exercised by new tests.
- If anything else differs, STOP to the planner.

## Steps

1. **`whatWouldItTake` drops the seed** (`generate.ts` ~89). Pass `seed: input.options?.seed` to `buildModel`, as `generate` does (~43). Test: with a seed, the calls it suggests equal what the Draft would be after applying them and validating, and they stay the same across two runs.
2. **A failed Strict stage is reported as `time-limit`** (`solveStages`, ~144).
   - When `strict.status` is `error` or `infeasible`, the result is `status: 'failed'`, with the stage report kept. Do not silently fall back to the Cover stage's values.
   - `time-limit` stays for a genuine time limit that has an incumbent.
   - Check how the web shows `failed` (`apps/web/src/features/rota/*`). It must show a clear message, not a blank. Add or adjust the i18n text if needed.
   - Test with a fake solver that returns `error` for the Strict stage.
3. **An invalid month key fails with an opaque message** (`dates.ts` ~60). `monthDates('2026-13')` rolls over to `[]`, and then `context.ts` reads `dates[0]!`. Validate the month (01–12) and throw `Invalid month "2026-13"`, or report it through `checkDepartment` if that is the established path. Test it.
4. **No client-side timeout** (`apps/web/src/engine/client.ts`).
   - A request whose worker never answers hangs forever.
   - Add a per-request timeout: for `generate` and `whatWouldItTake`, 3 × the stage time limit + 30 s, using the same default the engine uses (20 s). Validation and the other kinds get 30 s.
   - On a timeout, reject with `Error('timeout')`, terminate and respawn the worker as `cancel()` does, and reject the other pending requests the same way.
   - The UI must show a message, not hang. Find where the existing `'cancelled'` rejection is handled and add `'timeout'` beside it.
   - Test with fake timers and a worker that never replies.
5. **Dead code in the fairness terms** (`model.ts` ~374, ~392): `countOf().value` is computed and never read. Remove the unused computation only. The byte-identical check proves nothing moved.
6. **Missing tests** (the review's "remaining" list):
   - (a) The same seed reproduces itself: two runs give identical calls.
   - (b) A tiny `stageTimeLimitSeconds` exercises the time-limit fallback branches.
   - (c) Degenerate inputs give a clear result, not a crash: 0 doctors, a month with 1 Slot, and `weekendDays: []`.
   - (d) `whatWouldItTake` on a Pinned slot-date (the `u === undefined` path).
7. **Investigate, with a test, a possible Night-Float block mismatch across months** (`context.ts` ~163–174). The report flags it as PLAUSIBLE only.
   - Build a Night-Float Slot that runs every day with `blockLength` 7. Validate March, and April with March as history, and see whether a block pair crossing the month boundary is checked differently in the two months.
   - **If confirmed:** do NOT change the model (that changes `generate()` output). Add a warning in `check.ts` naming the Slot ("Night-float blocks of N days don't line up with weeks; blocks crossing a month boundary may not be checked"), and record it for the owner in the report.
   - **If not confirmed:** keep the test and say so.
8. **The README is stale:** `packages/engine/README.md` says "38 tests". Update it to the real count, and document the `failed` status and the client timeout.
9. **Record:** add DECISIONS §48. It names the time-limit parity risk as a **checkpoint-2 gate**: a seeded generate on a real iPhone must reach `optimal` in every stage for the DMC-sized fixture, or the time limit or approach must be revisited before plan 210. No code change now. Add the 206e row to `plans/README.md` and write `plans/reports/206e.md` in the P23 format.

## Done when

- Every fix has a test that failed before it.
- `generate()` output is byte-identical on the step 0 corpus.
- Typecheck, unit tests, the web build (no new warnings) and `check:privacy` all pass.
- Gates a–c are shown with evidence where they apply. Engine dates are UTC day numbers, so run the new tests under both `TZ` values.
