# Report 243 — Logic audit

## Status

Branch `audit/engine-logic`, based on `d9b9fd2f0e6c3e89f414c5a364635190aab7314e`; checks used isolated Node v22.23.5 at `/Users/devin/evenrota-audit-node22/node-v22.23.5-darwin-arm64/bin/node`.

The all-seven weekend crash is fixed. The independent 100-case audit is committed. The broader fairness/determinism/degenerate audit remains unfinished; see Remaining audit. No Swift files or golden data were changed, and no native/Xcode checks were run.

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

`packages/engine/test/logic-audit-support.ts` implements direct UTC accounting without importing engine validation, context, date, or fairness helpers. `logic-audit.test.ts` checks 100 deterministic invented Department/seed cases with a 0.2-second stage budget, including demand and shortage reconciliation, Call eligibility, intervals, explicit Hard rest/Post-call behavior, and shortage reason text. The generated names use `Example General Hospital: General Surgery (invented)`. The suite asserts nonzero successful Rotas, generated Calls, and shortages.

Final focused output:

```text
Audited 100 deterministic Department/seed cases: 100 successful, 5299 generated Calls, 1905 reported shortages.
Test Files  1 passed (1)
     Tests  3 passed (3)
```

The initial focused run exposed a missing reason on the synthetic Strict/Hard fixture shortages; the test fixture now supplies neutral reason text. No production change was needed for that test-only issue.

### Remaining audit

The generated cases vary 2 Grades, 1–3 Slots, 0–10 Doctors, 1–3 demand, all 28/29/30/31-day month lengths, active dates, Leave, pending/approved day-off requests, exclusions, blocked weekdays, Holidays, and a previous-month history Call on the final day of December. The following targeted expectations are **not yet audited**: independent weekend episode/day/hour and Holiday fairness accounting; finite/nonnegative fairness fields; repeat-input/seed determinism and symmetric ties; larger-of-two Opening Balance, prior history/YTD, and mid-month active Doctor/FTE; and degenerate zero-Slot/zero-Doctor, over-demand, contradictory-date, all-Leave, invalid-count, and other malformed setup refusals. The all-seven setup refusal is covered separately. No result is claimed for the remaining areas.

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
