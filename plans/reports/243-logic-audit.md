# Report 243 — Logic audit

## Status

**Evidence provenance:** Earlier all-seven results, priorities (a) and (b), and pre-existing milestone gates below are reported evidence from their recorded runs, not independently re-established in priority (c). Priority-(c) results, including the rerun of the 100-case suite, are observations for the listed inputs only, not general guarantees.

The original audit was developed on `audit/engine-logic`, based on `d9b9fd2f0e6c3e89f414c5a364635190aab7314e`; checks used isolated Node v22.23.5 at `/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin/node`. Follow-up route and UI regressions are on `devin/1794939612-logic-audit-followup`, which merges the then-current `origin/phase-2` at `1adb7a5e4e628437799687bfc86af788ce221fc2`.

The all-seven weekend crash is fixed. The independent 100-case audit, fixed-seed determinism, Opening Balance/history/FTE targets, and current weekend/Holiday accounting are covered. Other fairness and degenerate-input audit remains unfinished; see Remaining audit. The original all-seven implementation did not edit Swift or golden files. The follow-up branch also contains upstream `phase-2` changes merged from its base; no golden data was regenerated, and no native/Xcode checks were run.

The all-seven policy was implemented under the parent's provisional approval; owner confirmation was not a blocker.

Implementation commits remain separate:

- Engine: `759173a00a048579ecf069cdf9c863d016c01398`.
- Shared setup and legacy backup/export tests: `56137ed9254056b70415529b069fb9684cf651bf`.
- Core Rota-view compatibility fallback: `14ef729533b04ffcfc8157e38de6aa74f8090885`.
- Independent checker and generated tests: `90703451c0e0727d979fe98d97ab51769a7215b0`.

## Finding #1 — all-seven weekend configuration crashes validation and generation

**Severity: crash; fixed.** Before the fix, `weekendDays: [0, 1, 2, 3, 4, 5, 6]` made `validateRota` and `generate` scan backward in `weekendKey` until the date parser threw `Not a YYYY-MM-DD date: "999-12-31"`. This was a long, unbounded scan, not an infinite loop. The bounded validation regression uses one invented Doctor, Grade, Slot, and January 2027 Rota. Its baseline stack was:

```text
Error: Not a YYYY-MM-DD date: "999-12-31"
    at toDayNumber (src/dates.ts:29:17)
    at weekdayOf (src/dates.ts:49:13)
    at MonthContext.isWeekend (src/context.ts:134:33)
    at weekendKey (src/fairness.ts:143:14)
    at groupWeekends (src/fairness.ts:401:15)
    at fairnessPlan (src/fairness.ts:219:20)
    at evaluateMonth (src/validate.ts:234:16)
    at validateRota (src/validate.ts:39:10)
```

Reachability was checked: `WeekdayPicker` exposes seven independent checkboxes (`apps/web/src/features/setup/WeekdayPicker.tsx:14–24`), and `setWeekendDays` stored their selection without an all-seven guard. The Rota validation path dispatches through `useRotaMonth` and the engine worker to `validateRota`; generation reaches the same `fairnessPlan` through `addFairnessTerms` (`packages/engine/src/model.ts:594`).

The engine now exports pure `weekendDaysProblem`, reports the problem from `checkDepartment`, and refuses all-seven input before validation/generation scans or solving with `Weekend days must leave at least one non-weekend day.` `weekendKey` is bounded to seven backward checks and returns `undefined` if no episode start exists. `[]` still means no weekend days; duplicates retain membership semantics.

`setWeekendDays` rejects all seven before changing state. `DepartmentStep` shows the catalogue-backed inline alert for an attempted selection or invalid legacy state and permits deselection. Legacy backup migration, parsing, serialization, and export still preserve stored Calls. `apple/core/rota.ts` returns the specified decodable validation placeholder and invalid-only top-level `validationError`, while retaining shown Calls, Slots, and Slot-derived capacity; unsafe edit/make-change/publish/undo actions are gated. Valid views omit `validationError` to preserve existing output.

**Native follow-up owned by the parent:** Swift must display `validationError` and suppress placeholder-success/validated presentation for an invalid legacy view. No Swift code was edited. `DepartmentStep` was tested with RTL tests/lint but not visually verified.

## Follow-up — validation-route and rendered repair regressions

`apps/web/src/features/rota/rota-core.test.ts` covers the all-seven legacy Department on every listed validation-facing core route. With real monthly Calls, `runFairnessView`, eligible published `compareView`, `compareReview` and `compareUseDraft` with current tokens, `runInputs('dayOffUnfillable')` with a matching pending request, and Rota candidates, edit preview/commit, publish preview/commit, and explanation preview/commit all throw exactly `Weekend days must leave at least one non-weekend day.` Their states are deeply frozen and remain equal to saved copies; no date-parser error occurs. Empty Fairness separately returns empty `rows` and `year` without validation. Ineligible Compare with a Draft Call separately returns `eligible: false` and `metrics: null` without validation. Fairness therefore refuses when Calls require validation, and eligible published Compare refuses when its Rota requires validation; the empty/ineligible paths retain their existing behavior.

`apps/web/src/App.legacy-weekend.test.tsx` exercises the rendered `/rota/2026-04` screen with a legacy all-seven Department and an existing Call. The real engine `validateRota` is delegated through the test EngineClient: Rota displays the validation error while preserving the Doctor in the cell. The test navigates to Department setup, deselects Wednesday, and returns to Rota; normal validation completes, the status count reflects its real result, the Call remains in its cell, and the validation error disappears. This RTL regression is not visual verification.

After merging `origin/phase-2`, focused results were:

```text
rota-core.test.ts: Test Files  1 passed (1); Tests  62 passed (62)
App.legacy-weekend.test.tsx: Test Files  1 passed (1); Tests  1 passed (1)
npm run typecheck -w @rota/web: Exit code 0
npm run lint:rtl -w @rota/web: RTL lint passed: no physical-direction classes or CSS properties found.
```

Before the fix, the empty and duplicate probes returned:

```text
{"weekendDays":[],"validation":"returned","fairnessWeekend":0,"generationStatus":"optimal","generatedCalls":5,"warnings":[]}
{"weekendDays":[5,6,6],"validation":"returned","fairnessWeekend":1,"generationStatus":"optimal","generatedCalls":5,"warnings":[]}
```

After the fix, the explicit boundary suite passed:

```text
✓ test/logic-audit-weekend-boundary.test.ts > bounded all-seven weekend regression > detects all seven distinct valid weekdays and reports the setup problem 2ms
✓ test/logic-audit-weekend-boundary.test.ts > bounded all-seven weekend regression > refuses all-seven in every public validation and generation entry before scanning 91ms
✓ test/logic-audit-weekend-boundary.test.ts > bounded all-seven weekend regression > keeps empty and duplicate weekday membership semantics unchanged 1ms
Test Files  1 passed (1)
     Tests  3 passed (3)
```

## Independent audit

`packages/engine/test/logic-audit-support.ts` implements direct UTC accounting without importing engine validation, context, date, or fairness helpers. `logic-audit.test.ts` checks 100 deterministic invented Department/seed cases (`271_828 + index * 103`, indices 0–99) with a 0.2-second stage budget, including demand and shortage reconciliation, Call eligibility, intervals, explicit Hard rest/Post-call behavior, shortage reason text, and current weekend/Holiday fairness fields. The generated names use `Example General Hospital: General Surgery (invented)`. The suite asserts nonzero successful Rotas, generated Calls, shortages, counting weekend Calls, and counting Holiday Calls.

Final focused output:

```text
Audited 100 deterministic Department/seed cases: 100 successful, 5299 generated Calls, 1905 reported shortages, 1365 counting weekend Calls, 153 counting Holiday Calls.
Test Files  1 passed (1)
     Tests  3 passed (3)
```

The initial focused run exposed a missing reason on the synthetic Strict/Hard fixture shortages; the test fixture now supplies neutral reason text. No production change was needed for that test-only issue.

### Remaining audit

The generated cases vary 2 Grades, 1–3 Slots, 0–10 Doctors, 1–3 demand, all 28/29/30/31-day month lengths, active dates, Leave, pending/approved day-off requests, exclusions, blocked weekdays, Holidays, and a previous-month history Call on the final day of December. The following targeted expectations remain **not yet audited**: broader fairness measures beyond the finite `priorTotal`, `priorWeekend`, `priorHoliday`, `total`, `availableDays`, and `targetTotal` fields checked in the Opening Balance audit; and other malformed setup refusals. Count fields are required nonnegative; legacy `targetTotal` is required finite but may be negative and is not clamped. Repeat-input/seed determinism with tied alternatives is covered below; fairness-equity expectations for symmetric ties remain unaudited. Zero-Slot/zero-Doctor, over-demand, all-Leave, reversed active-date, and malformed-count behavior is recorded below. Current weekend/Holiday accounting and the all-seven setup refusal are covered separately. No result is claimed for the remaining areas.

## Required milestone gates

All commands ran with Node v22.23.5. All five exited 0; no gate failures. Exact result lines:

```text
TZ=UTC npm test
> @rota/engine@0.1.0 test
> vitest run
 Test Files  20 passed (20)
      Tests  365 passed (365)

> @rota/web@0.1.0 test
> node scripts/build-tokens.mjs --check && node scripts/build-icons.mjs --check && vitest run
tokens:check: 33 generated files match design/tokens.json.
icons:check: 17 generated brand files match.
 Test Files  138 passed (138)
      Tests  1554 passed (1554)

npm run typecheck
> typecheck
> npm run typecheck --workspaces --if-present
> @rota/engine@0.1.0 typecheck
> tsc --noEmit
> @rota/web@0.1.0 typecheck
> tsc --noEmit
Exit code 0

npm run check:schema
check:schema — current schema N=11 (from apps/web/src/state/types.ts)
  ok  TS source literal matches the imported SCHEMA_VERSION
  ok  SCHEMA_VERSION is a positive integer
  ok  Swift DocumentStore.schemaVersion equals SCHEMA_VERSION
  ok  DocumentSession.emptyState literal found
  ok  Swift emptyState bytes equal JSON.stringify(emptyState())
  ok  future fixture apple/EvenrotaTests/Fixtures/backup-v12.json exists
  ok  future fixture outer version is N+1
  ok  future fixture inner version is N+1
  ok  BackupFileTests newer-schema test found
  ok  BackupFileTests versionTooNew(<n>) all equal 12
  ok  BackupFileTests Data("<n>".utf8) version inputs all equal 12
  ok  BackupFileTests backup-v<n>.json fixture all equal 12
  ok  BackupFileTests "(version <n>;" message all equal 12
  ok  BackupFileTests "up to version <n>)" message all equal 11
  ok  BackupFileTests newer-schema test pins or derives its versions
  ok  web backup tests derive too-new from SCHEMA_VERSION + 1
  ok  web backup tests pass no bare integer to backupText()/tooNew()
  ok  frozen old-reader SCHEMA_VERSION shadows are all below N
  ok  BackupUITests envelope pins equal N
  ok  BackupFile.swift names no version other than N
check:schema passed at schema 11.

npm run lint:rtl -w @rota/web
> @rota/web@0.1.0 lint:rtl
> node scripts/check-rtl.mjs
RTL lint passed: no physical-direction classes or CSS properties found.

npm run web:build
> web:build
> npm run build -w @rota/web
> @rota/web@0.1.0 build
> tsc --noEmit && vite build
✓ 2145 modules transformed.
✓ built in 440ms
```

The production build also printed twice: `[plugin rolldown:vite-resolve] Module "node:module" has been externalized for browser compatibility, imported by "/Users/devin/repos/evenrota-logic-audit/packages/highs-wasm/wasm/highs.mjs".` It also printed the non-fatal `(!) Some chunks are larger than 500 kB after minification.` advisory. No golden check/regeneration, native check, or visual check was run.

## Fixed-seed determinism audit (priority a)

Started from clean follow-up branch HEAD `7826846031db58ecf5fe8df3e139ac47bb7735c8`. `packages/engine/test/logic-audit-determinism.test.ts` builds 20 feasible invented Departments across 28-, 29-, 30-, and 31-day months. Exact seeds are `24_300 + index * 97` for index 0–19: 24300, 24397, 24494, 24591, 24688, 24785, 24882, 24979, 25076, 25173, 25270, 25367, 25464, 25561, 25658, 25755, 25852, 25949, 26046, 26143. The cases contain 1–3 Slots, one- and two-Doctor cell demands, and 2 additional equally eligible Doctors beyond total daily demand. For every exact Department/seed input, it calls real `generate` three times, requires all stages to finish `optimal` with nonempty, fully staffed results, runs the independent checker, and compares `JSON.stringify(result.calls)` byte-for-byte. All 60 replay generations were optimal and independently valid; their outputs contained 4,500 Calls total, with no mismatches.

The recorded invocation was `npm run test -w @rota/engine -- --run test/logic-audit-determinism.test.ts --silent=false --reporter=verbose` (Node v22.23.5). The documented repeatability evidence is `packages/engine/README.md`'s Variety guidance and `GenerateOptions.seed` documentation in `packages/engine/src/types.ts`, plus the existing same-seed replay test in `packages/engine/test/generate.test.ts`. They do not promise Doctor- or Slot-array permutation invariance; the README's ordering note concerns `Slot.gradeIds` preference. No permutation-invariance requirement was found, so the test does not assert permutation equality. On the tied-alternative three-Slot case 3 (seed 24591), reversing Doctor order changed the canonical sorted Call identities, and reversing Slot order independently also changed them. This is observed input-order sensitivity, not a defect under the documented contract; identical input/seed replay remained byte-identical.

Exact focused output:

```text
Fixed-seed determinism audit: 20 Department/seed cases, 60 replay generations, 4500 Calls across replay outputs; all repeated Call arrays were byte-identical. Permutation probe case 3 (seed 24591): reversed Doctors canonical identities different, reversed Slots canonical identities different.
Test Files  1 passed (1)
     Tests  1 passed (1)

npm run typecheck -w @rota/engine
> @rota/engine@0.1.0 typecheck
> tsc --noEmit
Exit code: 0

npm run check:schema
check:schema passed at schema 11.

npm run web:build
✓ 2145 modules transformed.
✓ built in 322ms
```

The web build also emitted the non-fatal `node:module` externalization notices twice and the existing large-chunk advisory; the command exited 0.

## Opening Balance, history and FTE target audit (priority b)

`packages/engine/test/logic-audit-fairness-ledger.test.ts` builds one-Grade Departments with an ordinary daily Call Slot, explicit current Calls, and UTC-only expected-value arithmetic. The oracle does not import production fairness, context, or date helpers. It independently derives Training Year starts, month lengths, weekend episodes, holiday counts, the history cutoff, active-date availability, and one-decimal legacy targets. For every Doctor and scenario it checks exact `priorTotal`, `priorWeekend`, `priorHoliday`, current `total`, `availableDays`, and `targetTotal`; all checked counts/targets are finite, count fields are nonnegative, and `targetTotal` is deliberately allowed to be negative.

For each measure `m ∈ {total, weekend, holiday}`, let `H_m` be counted history in the Training Year, `H_m^cut` the counted part through `openingTotalsThrough`, `H_m^later = H_m - H_m^cut`, and `O_m` the Opening Balance. When carry-over is enabled and the cutoff is eligible (not before the Training Year), the independent equation is `prior_m = H_m + max(0, O_m - H_m^cut) = max(H_m^cut, O_m) + H_m^later`; with carry-over off, `prior_m = 0`. This is max-not-sum through the cutoff plus later history.

For target allocation, `targetAvailability_d` counts active dates from the Training Year start when carry-over is on, otherwise from the current month start, through the current month end. `FTE_d = contractedFraction_d ?? 1`; `reducedLimitFactor_d = min(1, exceptionLimit_d / ordinaryLimit)` when both limits are defined and the ordinary limit is positive, otherwise `1`. The independent weighted equations are `weight_d = targetAvailability_d × FTE_d × reducedLimitFactor_d`, `share_d = weight_d / Σ(weight)`, `groupTotal = Σ(priorTotal_d + currentTotal_d)`, and `targetTotal_d = Math.round((share_d × groupTotal - priorTotal_d) × 10) / 10`. Counts and targets are checked finite; count fields are nonnegative, but legacy `targetTotal` may be negative.

The audit ran **28 scenarios** (84 Doctor rows): a 24-case product of January/October Training Year starts, January/October 2026 current months, carry-over on/off, and FTE absent/1/0.5; three Opening Balance comparisons; and one negative legacy target case. Historical Calls straddle the October 18, 2025 cutoff (including before, exactly at, and after it) and the October Training Year boundary. Opening Balance below/equal to seen history yields prior `(total, weekend, holiday) = (4, 3, 1)`; greater values yield `(7, 5, 3)`, demonstrating max-not-sum through the cutoff plus later history. January 2026 continues the October-start Training Year but resets the January-start year. A mid-month active Doctor has five January/October availability days in the 24-case grid. The reduced Call limit is 3 versus a Department usual limit of 6; its one-half factor composes with FTE 0.5, while prior counts remain unscaled. Absent FTE and explicit 1 produce equal checked rows.

An initial draft oracle applied Opening Balance when carry-over was off and when its cutoff preceded the Training Year. The expected-value code was corrected to honor those documented gates; subsequent runs matched all cases. No engine mismatch or production change resulted.

Focused checks:

```text
Fairness ledger audit: 28 scenarios checked, including 24 Training Year/carry-over/FTE combinations, three Opening Balance comparisons, and one negative legacy target case.
✓ test/logic-audit-fairness-ledger.test.ts > independent Opening Balance, history and FTE fairness audit > checks 24 Training Year/carry-over/FTE combinations and four ledger boundaries
Test Files  1 passed (1)
     Tests  1 passed (1)

npm run test -w @rota/engine -- --run test/fairness.test.ts
Test Files  1 passed (1)
     Tests  16 passed (16)

npm run typecheck -w @rota/engine
> @rota/engine@0.1.0 typecheck
> tsc --noEmit
Exit code 0
```

No production files, golden data, or environment configuration changed for this increment.

## Current weekend and Holiday fairness audit (priority c)

`packages/engine/test/logic-audit-support.ts` independently computes per-Doctor current Holiday Calls and weekend accounting using UTC dates, without production fairness/context/date helpers. Only counting Slots contribute to `total`, `weekend`, and `holiday`; `bySlot` continues to count every Call identity. Weekend episodes are distinct contiguous weekend runs; a current episode is suppressed only when the same Doctor has a counting Call in that episode within the same Training Year and current Grade. Weekend days use unique current weekend Call dates. Weekend hours sum the full shift duration with Holiday → weekend → weekday fallback, without home factor or handover.

The existing 100-case suite retains its scope and now checks those fields for every generated result. Its observed output was 100 successful Rotas, 5,299 generated Calls, 1,905 shortages, 1,365 counting weekend Calls, and 153 counting Holiday Calls. Added `packages/engine/test/logic-audit-current-fairness.test.ts` with exactly **24** focused scenarios: the product of August 2026 month-spanning Fri/Sat and January 2022 year rollover, January/October Training Year starts, carry-over on/off, and episodes/days/hours. The examples include same-Grade history on the prior Friday, prior-Grade weekend history, later distinct weekend episodes, Holidays overlapping Saturdays, Holiday/weekend/weekday hour fallback, explicit `countsAsCall: false`, Night Float default false, and explicit Night Float true. Two checker selftests independently corrupt a weekend field and a Holiday field and confirm rejection.

Priority-(c) checks used Node v22.23.5 at `/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin/node`:

```text
PATH=/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin:$PATH TZ=UTC npm run test -w @rota/engine -- --run test/logic-audit-current-fairness.test.ts test/logic-audit.test.ts --silent=false --reporter=verbose
Current weekend/Holiday audit: 24 boundary scenarios checked across episodes/days/hours, carry-over on/off, and January/October Training Years.
Audited 100 deterministic Department/seed cases: 100 successful, 5299 generated Calls, 1905 reported shortages, 1365 counting weekend Calls, 153 counting Holiday Calls.
Test Files  2 passed (2)
     Tests  5 passed (5)

PATH=/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin:$PATH npm run typecheck -w @rota/engine
> @rota/engine@0.1.0 typecheck
> tsc --noEmit
Exit code: 0
```

No weekend/Holiday mismatch was found. No production, policy, golden, or environment files were changed for this increment.

## Proposal-only cross-month Hard boundary protection

The minimized two-month reproduction on `devin/1794943011-cross-month-repro` (`bdda66262729fcca888cf12817bdeeed3502c856`) records an earlier-month edit that was accepted despite a following-month Call. An April 30 20:00–May 1 04:00 Call and a May 1 08:00 Call leave four hours of rest and also create a Post-call conflict. The May baseline had no Hard rest/Post-call breaks before the proposed edit. The prior-month-only `monthInput` path excludes the later Call when validating the April proposal; the May Rota then reports both Hard rules after the edit.

This fix is proposal-only and limited to edits against the immediately following calendar month. It uses `latestCalls` (published Revision when present, otherwise Draft) and a virtual DepartmentRecord that substitutes only the edited month’s proposed Calls; the raw `record.history` and every other month remain unchanged. Before/after `validateRota` results are compared only for newly introduced Hard `minRest`/`postCallOff` breaks, with full pair identity including Slot IDs and message. The guard does not change ordinary `monthInput`, engine validation, saved-state loading, view/export/accounting behavior, JSON, or Swift, and it does not retroactively reject an already-saved violation. Tests cover harmless edits beside a pre-existing future violation.

Regression coverage includes the exact four-hour boundary in core and rendered web editing, each Hard rule independently, Strict/off acceptance, no-next-Call skipping, published-next-Revision precedence over a different working Draft, Swap identity with same display names but distinct Slot IDs, raw history preservation, stale authoritative snapshots between preview and commit and during web validation, What-would-it-take and Swap flows, December-to-January rollover, and the intentionally unchanged publication token scope. The pre-fix red diagnostics were `previewAccepted:true` / `commitOk:true` and `applied:true`; the post-fix diagnostics are `previewAccepted:false` / `commitOk:false` and `applied:false`, with the future month still free of Hard breaks because refused state was not persisted.

Pre-fix focused reproduction command and result:

```text
PATH="/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin:$PATH" npm run test -w @rota/web -- --run src/features/rota/rota-core.test.ts src/features/rota/staffing.test.tsx -t 'refuses an earlier-month edit|rejects a candidate edit' --reporter=dot --silent=false
Backward cross-month edit diagnostic: {"baselineHardRules":[],"previewAccepted":true,"commitOk":true,"followingHardRules":["minRest","postCallOff"]}
Rendered web cross-month edit diagnostic: {"baselineHardRules":[],"applied":true,"followingHardRules":["minRest","postCallOff"]}
Test Files  2 failed (2)
     Tests  2 failed | 64 skipped (66)
```

Post-fix focused checks:

```text
PATH="/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin:$PATH" npm run test -w @rota/web -- --run src/features/rota/rota-core.test.ts src/features/rota/staffing.test.tsx src/features/rota/SlotPanel.test.tsx src/features/publish/SwapDialog.test.tsx --reporter=dot --silent=false
tokens:check: 33 generated files match design/tokens.json.
icons:check: 17 generated brand files match.
Backward cross-month edit diagnostic: {"baselineHardRules":[],"previewAccepted":false,"commitOk":false,"followingHardRules":[]}
Rendered web cross-month edit diagnostic: {"baselineHardRules":[],"applied":false,"followingHardRules":[]}
Test Files  4 passed (4)
     Tests  110 passed (110)
```

```text
PATH="/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin:$PATH" npm run typecheck -w @rota/web
> @rota/web@0.1.0 typecheck
> tsc --noEmit
Exit code: 0

PATH="/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin:$PATH" npm run lint:rtl -w @rota/web
RTL lint passed: no physical-direction classes or CSS properties found.
Exit code: 0
```

Generation and publication protection against following-month Calls are deliberately not included in this change and remain an explicit outstanding safety boundary. This proposal guard is not a full hidden-cost analysis for every saved Department configuration. No visual check or CI run was performed for this fix branch.

## Review follow-up: legacy optional Post-call setting

Review finding `BUG_pr-review-job-946ed06babc04d528aab071e1cf563ca_0001` identified a compatibility crash when a legacy Department omitted `postCallOff`. The validation-only migration preserves absent rule fields, and the exported engine `ruleSetting` helper resolves an absent setting from `DEFAULT_SETTINGS` without writing it back; the default Post-call strength is `off`. `nextMonthBoundarySnapshot` now uses that helper while continuing to require `minRest` as before. The boundary guard still applies only to Hard `minRest` and `postCallOff`.

The red regression used both Strict and off `minRest`, omitted `postCallOff`, and had no next-month Calls. Before the compatibility fix, both the core `rotaView` route and web boundary helper crashed while reading `.strength` from `undefined`. After the fix, the same four cases pass; the stored rules remain without `postCallOff`.

```text
PATH="/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin:$PATH" npm run test -w @rota/web -- --run src/features/rota/rota-core.test.ts src/features/rota/SlotPanel.test.tsx -t 'legacy.*postCallOff' --reporter=dot --silent=false
Before fix: Test Files  2 failed (2); Tests  4 failed | 91 skipped (95)
TypeError: Cannot read properties of undefined (reading 'strength')
After fix: Test Files  2 passed (2); Tests  4 passed | 91 skipped (95)
```

The requested full gates ran after the canonical fixture-name edits and before this compatibility fix. Root typecheck, schema check, RTL lint, web build, and `TZ=UTC npm test` all passed. The root test run reported 20 engine files / 365 tests and 139 web files / 1576 tests passed. After the compatibility fix, the focused regressions, root typecheck, and web build were rerun and passed. Schema and RTL lint were not rerun after the fix because it changed only boundary TypeScript logic and added tests; their inputs were unchanged.

```text
PATH="/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin:$PATH" npm run typecheck
> @rota/engine@0.1.0 typecheck
> tsc --noEmit
> @rota/web@0.1.0 typecheck
> tsc --noEmit
Exit code: 0

PATH="/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin:$PATH" npm run check:schema
check:schema passed at schema 11.

PATH="/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin:$PATH" npm run lint:rtl -w @rota/web
RTL lint passed: no physical-direction classes or CSS properties found.

PATH="/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin:$PATH" npm run web:build
Full gate before compatibility fix:
✓ 2146 modules transformed.
✓ built in 2.38s
Exit code: 0

Post-fix web build:
✓ 2146 modules transformed.
✓ built in 436ms
Exit code: 0

PATH="/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin:$PATH" TZ=UTC npm test
@rota/engine: Test Files  20 passed (20); Tests  365 passed (365)
@rota/web: Test Files  139 passed (139); Tests  1576 passed (1576)
Exit code: 0
```

The builds emitted two existing non-fatal `node:module` externalization notices and a >500 kB chunk advisory. Other cross-month Hard-rule edit guards are not covered; follow-up tests are required once the broader read-only validator exists. No Publish implementation was added.

## Degenerate input audit follow-up

The four minimized real-solver probes use the canonical invented Department `Example General Hospital: General Surgery (invented)`, April 2026, existing engine fixtures, and 15-second test timeouts. Configurable rule strengths are off; each uses a fixed seed and a 2-second stage limit. Each checks input immutability, no Hard breaks, and the independent `checkGeneratedRota` output checker.

| Scenario | Seed | Result |
|---|---:|---|
| One Doctor, zero Slots | 246401 | Optimal; 0 Calls, 0 empty cells; `checkDepartment` reports “The department has no Slots.” |
| Zero Doctors, one default-demand Slot | 246402 | Optimal; 0 Calls, 30 empty cells; first message: “Audit Junior Slot on Wed 1 Apr is empty: no doctor of an allowed Grade exists.” |
| One eligible Doctor, one Slot requiring two places daily | 246403 | Optimal; 30 Calls, 30 shortages; required 60, assigned 30, missing 30. Each shortage reports 1 of 2 doctors and one more required. |
| Two Doctors both on annual Leave all month, one Slot requiring two | 246404 | Optimal; 0 Calls, 30 shortages; required 60, assigned 0, missing 60. Each explanation names both Doctors and says each is on annual Leave. |

Focused engine invocation (Node v22.23.5):

```text
PATH=/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin:$PATH npm run test -w @rota/engine -- --run test/degenerate-configurations.audit.test.ts --reporter=verbose --silent=false
Test Files  1 passed (1)
     Tests  4 passed (4)
Duration  254ms
Exit code 0
```

On the phase-2-updated PR26 branch, the focused three-engine-suite command reported 3 files / 18 tests passed in 276 ms; the full setup ops test reported 1 file / 90 tests passed. Root typecheck, schema check, RTL lint, and web build also passed. These focused checks were run once; the full repository suite was not rerun.

```text
PATH=/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin:$PATH npm run test -w @rota/engine -- --run test/degenerate-configurations.audit.test.ts test/reversed-active-range.audit.test.ts test/staffing-count-validation.audit.test.ts --reporter=verbose --silent=false
Test Files  3 passed (3)
     Tests  18 passed (18)
Duration  276ms
Exit code 0

PATH=/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin:$PATH npm run test -w @rota/web -- --run src/features/setup/ops.test.ts --reporter=verbose --silent=false
tokens:check: 33 generated files match design/tokens.json.
icons:check: 17 generated brand files match.
Test Files  1 passed (1)
     Tests  90 passed (90)
Exit code 0

PATH=/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin:$PATH npm run typecheck
> @rota/engine@0.1.0 typecheck
> tsc --noEmit
> @rota/web@0.1.0 typecheck
> tsc --noEmit
Exit code 0

PATH=/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin:$PATH npm run check:schema
check:schema passed at schema 11.

PATH=/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin:$PATH npm run lint:rtl -w @rota/web
RTL lint passed: no physical-direction classes or CSS properties found.

PATH=/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin:$PATH npm run web:build
✓ 2146 modules transformed.
✓ built in 401ms
Exit code 0
```

The web build emitted two non-fatal `node:module` externalization notices and the existing chunk-size advisory.

### Malformed staffing-count evidence

`packages/engine/test/staffing-count-validation.audit.test.ts` checks these 12 malformed values: `null`; `{}` (weekday missing); `{ weekday: 0 }`; `{ weekday: -1 }`; `{ weekday: 1.5 }`; `{ weekday: NaN }`; `{ weekday: Infinity }`; `{ weekday: Number.MAX_SAFE_INTEGER + 1 }`; `{ weekday: '2' }`; `{ weekday: 2, weekend: 0 }`; `{ weekday: 2, weekend: 1.5 }`; and `{ weekday: 2, weekend: '2' }`. The test separately checks an absent `count` property, distinct from `count: {}`. As documented in `packages/engine/README.md:20`, omission means one required place everywhere; the test confirms there is no staffing-count warning and validation reports 30 empty cells when no Calls are supplied.

For all 12 malformed values, `validateRota` and `generate` throw the same clear, count-specific error rather than an incidental `TypeError`; `checkDepartment` emits the corresponding staffing-count warning, and the solver spy remains at zero calls. The message variants are:

- Null/non-object count: `Count Probe Slot: staffing count must be an object with a weekday count.`
- Missing or invalid weekday: `Count Probe Slot: weekday staffing count must be a positive safe integer (use weekdays to turn a Slot off).`
- Invalid weekend: `Count Probe Slot: weekend staffing count must be a positive safe integer (use weekdays to turn a Slot off).`

`staffingCountProblem` supplies the shared message (`packages/engine/src/staffing.ts:5–14`); `checkDepartment` builds its warning from that result (`packages/engine/src/check.ts:109–110`). The focused Node v22.23.5 command was:

```text
PATH=/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin:$PATH npm run test -w @rota/engine -- --run test/staffing-count-validation.audit.test.ts --reporter=verbose --silent=false
Staffing-count validator probe: 12 malformed values checked through validateRota, generate, and checkDepartment; omitted count checked separately.
Test Files  1 passed (1)
     Tests  13 passed (13)
Exit code 0
```

### Reversed active-date evidence

The minimized engine fixture is `packages/engine/test/reversed-active-range.audit.test.ts`, with seed `24603`; setup operation coverage is `apps/web/src/features/setup/ops.test.ts:401–412`. The focused engine command reported 1 file / 1 test passed, exit 0:

```text
PATH=/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin:$PATH npm run test -w @rota/engine -- --run test/reversed-active-range.audit.test.ts --reporter=verbose --silent=false
```

The focused setup command reported the token/icon checks passed and 1 test passed / 89 skipped (90 total), exit 0:

```text
PATH=/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin:$PATH npm run test -w @rota/web -- --run src/features/setup/ops.test.ts -t 'records current operation behavior for syntactically valid reversed active dates' --reporter=verbose --silent=false
```

`doctorFromForm` stores the two entered dates independently (`apps/web/src/features/setup/ops.ts:315–316`). `checkDepartment` checks each date's syntax but not their order (`packages/engine/src/check.ts:36–37`). The inclusive activity predicate (`packages/engine/src/context.ts:245–247`) makes the Doctor inactive on every date when the bounds are reversed; `hardReasons` reports `not in the department on that date` (`context.ts:277`). The operation accepts and preserves `2026-04-02` / `2026-04-01`; generation returns optimal with 0 Calls and 30 explained empty dates, validation gives the same inactivity reason, and validating a forced Call returns a Hard inactive break. Per the intern's decision, this is current behavior and a low-severity usability gap, not a scheduling defect. No production change or rejection-policy assertion is made.
