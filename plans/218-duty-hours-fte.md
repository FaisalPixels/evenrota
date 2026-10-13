# Plan 218: Duty hours and pro-rata (FTE) fairness

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. **This draft is two sequential builder runs, 218a and 218b, not permission to execute both in one run.** The planner assigns exactly one. Branches: `plan/218a-duty-hours-engine`, then `plan/218b-duty-hours-app`, each from `phase-2` in a planner-created isolated worktree; 218b starts only after 218a is merged. Record `BASE=$(git rev-parse HEAD)` first. Commit after each numbered step. **Do not push, merge, open a PR, or modify the audited worktree.** Engine changes are expressly in scope for these plans, overriding P23's generic engine-change STOP for this feature only.
>
> **Where you run:** engine/web implementation and their complete tests in the cloud per DECISIONS §28; Apple builds and gates g–l on the owner's Mac, one simulator at a time, all shut down afterwards. Gate e and the full privacy dictionary/ref/history checks are planner-local. Never open `~/Downloads`, `*.names.local.ts`, or `rota-backup-*.json` in either builder run. The planner performs the separately authorised real-file checks and supplies counts only. This planning session read the repository only and writes this file outside git.
>
> **Scope:** exact files are listed below. 218a adds session-hour accounting, the FTE field, FTE-aware fair shares, hours in weeklyHours/validation, and regression evidence; no setup control enables the new behaviour yet. 218b exposes department session-hour defaults, the Doctor FTE control, the optional import FTE column, the hours-bearing fairness view, and bumps the backup schema in web and Apple together. No new dependencies, tokens, fonts, mark, shell redesign, shift codes, staffing counts (plan 215's), shift-duty rules (plan 216's), Grade quotas, person-major importer, night/day fairness measures, or change to one Call per person per date. Those belong to their own plans.
>
> **Depends on 215.** 218a starts only after 215a is merged (it reuses the 215a golden harness and the `staffingCount`/`countsAsCall` semantics); 218b starts only after 215b is merged (it extends the 215b list-aware editor and schema-3 migration). If 216 merges first, rebase and re-run both byte goldens. **Schema order is fixed: 215b owns 2→3, 216b owns 3→4, 218b owns 4→5.** If 216b is cancelled or deferred, 218b performs 4→5 from a schema-3 base and says so in its report; it never takes 3.

**Read first:** the entire outside-git `../_research/2026-10-12/ENGINE-AUDIT.md` (Gap 4 and §4 "218" define this plan; its line numbers have drifted — use current source), `../_research/2026-10-12/REPORT.md` ("LTFT and fairness", line 29; "Leave, preferences, fairness and horizons", lines 146–154 including the 1.0/1.0/0.5 → 4/4/2 example; capability items 7 and 23), the sibling drafts `../_drafts/215-slot-staffing-counts.md` and `../_drafts/216-shift-duty-rules.md` (format, golden approach, schema ordering), P23, DECISIONS (particularly §22, §28, §44, §45, §48–53), `plans/README.md`, `CONTEXT.md`, `docs/spec.md`, `packages/engine/README.md`, `plans/019-design-system.md`, ADR 0002 and plans 005, 006, 013, 205, 206 (Apple DoctorForm built), 206b, 209w and 202c. The latest owner-provided anti-slop law applies to new UI; this is a functional extension of the existing hospital rota, not a landing-page redesign.

## Drift check

Audited 2026-10-12: branch `phase-2`, HEAD `9ea8548fb57070d69c8d3964f8a0e15cc1963047`, clean working tree (local phase-2 worktree; citations below re-verified against this HEAD by reading the files, not the audit's old offsets). References below are relative to `/Users/faisal/Rota app/.claude/worktrees/rota-phases-2-3-c8c533`.

Run these real greps, not a HEAD-only assertion, before 218a:

```sh
test "$(git branch --show-current)" = plan/218a-duty-hours-engine
git status --short
rg -n -F "function addWeeklyHours" packages/engine/src/model.ts
rg -n -F "function weeklyHours" packages/engine/src/validate.ts
rg -n -F "export const MEASURES" packages/engine/src/fairness.ts
rg -n -F "function limitFactor" packages/engine/src/fairness.ts
rg -n -F "export function fairnessPlan" packages/engine/src/fairness.ts
rg -n -F "export function fairnessRows" packages/engine/src/fairness.ts
rg -n -F "export interface Doctor {" packages/engine/src/types.ts
rg -n -F "export interface SessionPattern" packages/engine/src/types.ts
rg -n -F "weeklyHours: RuleSetting" packages/engine/src/types.ts
rg -n -F "export interface FairnessRow" packages/engine/src/types.ts
rg -n -F "export function slotStaffingCount" packages/engine/src/staffing.ts
rg -n -F "export function doctorFromForm" apps/web/src/features/setup/ops.ts
rg -n -F "export function DoctorForm" apps/web/src/features/setup/DoctorForm.tsx
rg -n -F "export const SCHEMA_VERSION = 3" apps/web/src/state/types.ts
rg -n -F "static let schemaVersion = 3" apple/Evenrota/Store/DocumentStore.swift
rg -n -F "struct DoctorFormSheet" apple/Evenrota/Setup/DoctorFormSheet.swift
test -f apple/core/setup.ts && test -f apple/core/protocol.ts
test -f packages/engine/test/make-staffing-default-golden.mts
! rg -n "contractedFraction|contractedHours|sessionHours" packages/engine/src apps/web/src apple/core -g '*.{ts,tsx}'
```

For 218b, replace the engine-absence assertion with the merged 218a symbols (`sessionHours`, `contractedFraction`, `fteShare`, hours golden) and require the 218a report. The schema assertions must then read 4 (216b merged); if 216b was deferred, they read 3 and 218b performs 3→5 per the Scope note. On this audited base 207/209/210 are **written, not built** (`plans/README.md` phase-3 table); 206 (Apple DoctorForm) is **built**, so its Swift sheet and core kinds exist — do not pretend otherwise in either direction. If 215b/216b or any plan touching `DoctorForm.tsx`, `DepartmentStep.tsx`, `FairnessScreen.tsx`, `ImportDoctorsDialog`, `factory.ts` or the schema files merges first, STOP with the changed symbols and a proposed refreshed scope.

Repeat this assumption search at the end of each run and classify every remaining hit; exclude private files explicitly:

```sh
rg -n 'contractedFraction|sessionHours|fteShare|weeklyHours|availableDays|targetTotal' \
  packages/engine/src apps/web/src apple/core apple/Evenrota apple/scripts \
  -g '*.{ts,tsx,mts,swift}' -g '!*.names.local.ts' -g '!rota-backup-*.json'
rg -n 'doctorId|contracted|session|fte|hours' packages/engine/src/{model,validate,fairness,context,check}.ts \
  apps/web/src/features/{setup,fairness,import-doctors} \
  apps/web/src/state \
  -g '*.{ts,tsx}' -g '!*.names.local.ts' -g '!rota-backup-*.json'
```

A per-doctor hours lookup for weeklyHours/fairness display remains a legitimate use. A second "full-time hours" store beside the department session defaults does not.

## Why

Call hours alone cannot answer "is this rota compliant" or "is this fair to a part-timer":

- `addWeeklyHours` prices only Call hours (`packages/engine/src/model.ts:321–343`, `hours(x)` via `ctx.shift(...).hours`), and the validator twin sums only Call hours (`packages/engine/src/validate.ts:282–309`). OR Days, OPD sessions and the Academic Day are protected days, never hours: `SessionPattern` carries weekdays/dates/parts but no durations (`packages/engine/src/types.ts:26–36`), and Gap 4 states day-time work is "an input, never scheduled; its hours do not count toward weeklyHours" (ENGINE-AUDIT Gap 4, line 122). A resident with clinics plus wards has no computable 48 h week today (audit row i).
- There is no FTE or contracted-hours field on `Doctor` (`packages/engine/src/types.ts:48–66`). Fair shares are proportional to **available days** (`packages/engine/src/fairness.ts:152–175` via `availableDays`/`availableBefore`) scaled only by an Exceptions `maxCallsPerMonth` ratio (`limitFactor`, `fairness.ts:281–287`); audit row l states "a 0.5 FTE doctor is modelled by halving their limit or blocking weekdays. Hours-based pro-rata does not exist."
- REPORT lines 146–154 require two visible denominators — contractual FTE and eligible exposure — with carry-forward history, and give the binding arithmetic example: effective weights 1.0/1.0/0.5 over ten comparable nights → proportional targets 4/4/2. Capability item 7 demands "agreed pro-rata targets with carry-forward history"; item 23 demands workload (scheduled duration) kept separate from remuneration. Line 29 (LTFT) warns equal-call shares are not fairness.
- The fairness view shows counts, not hours: `FairnessScreen.tsx` renders total/weekends/holidays/target/available-days columns (`FairnessScreen.tsx:234–331`, `targetTotal` band at `:262–289`) with no hours column.

**Why two runs:** hours accounting changes Soft-stage weeklyHours costs and fairness shares change Soft fairness targets; both need an engine checkpoint with a byte-identity gate before any setup control writes the new fields. The app rollout crosses department setup, doctor forms, import, fairness display, backups and two backup readers. 218a is one bounded engine run; 218b is one coordinated app/backup run using that tested contract. Neither may be reported as the whole feature alone.

## Contract to implement

1. **Session hours, configurable per department.** New optional `Department.sessionHours?: { orDay?: number; opdAm?: number; opdPm?: number; academicDay?: number }` (hours, decimals allowed, e.g. 3.5). Absence (or an absent single key) means that session contributes 0 h — never a hidden default. All session keys are department-level: one department, one OR-day length, one OPD-morning length, and so on. Setup refuses negative, NaN/Infinity, non-numeric or unsafe (>24 per session) values as setup problems via `check.ts`; it never clamps silently.
2. **Per-doctor duty hours = Call hours + session hours on the same dates.** New pure helper `sessionHoursOf(ctx, doctorId, date): number` next to `shift()` in `context.ts`: sums the applicable department session lengths for that doctor on that date (own OR days + inherited attachment OR days via existing `orDayOwner`; own + inherited OPD am/pm parts; Academic Day release via existing `academicDay` membership). A doctor on leave (existing leave/DayOff membership) still accrues session hours only if the department configures sessions as leave-proof; default is sessions accrue regardless of leave (leave already removes Call availability through `availableDays`), stated in the UI hint. The weeklyHours model and validator sum Call + session hours per date; per-date cap uses one Call/day (existing invariant) so session hours never double-count two Calls on one date.
3. **`Doctor.contractedFraction?` (FTE), not contracted hours.** Optional number in (0, 1], e.g. 0.6; absence means 1.0 (full-time). Justification, binding: the single source of truth for "how many hours is full-time" already lives in department session defaults plus Slot hours; a second absolute-hours field per doctor would let two "full-time" numbers disagree (the same one-number reasoning as 216's Planner note 6). A fraction is stable across departments with different full-time hours, matches REPORT's 1.0/1.0/0.5 → 4/4/2 example directly, and keeps item 23's separation (workload stays in hours; pay stays out of the engine). Setup refuses 0, negatives, values >1, NaN/fractions-as-strings; the doctor import accepts the same range.
4. **FTE-aware fair shares for total/weekend/holiday, keeping carry-over and Opening Balance maths.** New pure `fteFactor(d): number` = `contractedFraction ?? 1`, multiplied with the existing `limitFactor` in `fairnessPlan`'s `avail.*` accumulation (`fairness.ts:152–175`); shares stay normalised within the Grade group. Prior/carry-over/Opening Balance arithmetic (`fairness.ts:105–148`, module doc lines 14–17: "the year so far is the larger of the two, never their sum") is unchanged in shape: prior counts and `earlierWeekends` are recorded unscaled, and the FTE factor applies only to the availability weights that produce `share`, exactly where `limitFactor` applies today. `fairnessRows` counting (one unit per Call, `fairness.ts:228–258`) and `expectedCalls`/`expectedWeekends` (`model.ts:433–495`) are untouched: demand is demand; FTE changes shares of it, never the group's total. With every FTE absent (all 1.0 or unset) shares are numerically identical to today.
5. **weeklyHours limit stays an average-hours rule; sessions flow through it.** `rule.maxAverage`/`windowDays` semantics unchanged (`types.ts:214`; `model.ts:326`, `validate.ts:285–286`: `limit = maxAverage × windowDays / 7`). Only the per-date hours input grows from `shift.hours` to `shift.hours + sessionHoursOf(...)`. Messages state the combined figure ("averages X h a week" over the window) and the validator keeps one break entry per doctor with the same shape/keys.
6. **Fairness view shows hours.** `FairnessRow` gains optional `hours: number` (this month's Call + session hours for counting Calls) and `targetHours: number` (share × group hours, one decimal like `targetTotal` at `types.ts:381–393`); absent fields mean a legacy row. The web `FairnessScreen` adds one hours column ("Hours" with `total (target)` band rendering reusing `CallsBar`/`band`) beside the existing total column; YTD sections show hours sums. No new measure, no `MEASURES` change (`fairness.ts:42` stays `['total','weekend','holiday']`).
7. **Doctor import optionally carries an FTE column.** The existing web `ImportDoctorsDialog` (used by `PeopleStep.tsx:11,101,162`) gains an optional `fte`/`contractedFraction` column: blank means absent (1.0); otherwise the same (0,1] validation as the form, with per-row refusal surfacing in review, never a silent clamp to 1.0. No other import format changes; plan 217's person-major work is untouched.
8. **Apple: collect and display only (§44).** `DoctorFormSheet.swift` (exists; `struct DoctorFormSheet`, fields at `:99–145`) gains one FTE field; department setup gains session-hour fields; both forward through the existing core kinds (`apple/core/setup.ts`, `protocol.ts`) into the shared `doctorFromForm`/`ops` validation. No rule, share, or hours arithmetic lives in Swift. Planner-owned contract notes for unbuilt 207/209 record that monthly inputs and import review read the same shared validation.
9. **Schema: one bump, in 218b, to 5.** `Department.sessionHours` and `Doctor.contractedFraction` are optional-additive, but an old reader opening a new backup with sessions configured or FTE < 1 would compute different weeklyHours breaks and different fair shares with no version signal — exactly what a bump prevents. 218b sets `SCHEMA_VERSION = 5` (`apps/web/src/state/types.ts:8`) and `DocumentStore.schemaVersion = 5` (`apple/Evenrota/Store/DocumentStore.swift:40`) together, with a pass-through `migrate()` 4→5 that validates (not repairs) the new optional fields and inserts nothing. New readers accept 1–5 and reject 6 (future fixture becomes v6). Web and Apple bump together; `migrate()` remains the single migration path (§44).

## Exact source scope and evidence

Every listed existing source file is a permitted edit at the cited anchor. Files labelled **verify only** are intentionally not edits. New helpers/tests have no pre-existing lines. All test/fixture scope is enumerated in Tests.

### 218a source files

| File:line | Change |
|---|---|
| `packages/engine/src/types.ts:26–36,48–66,214,361–393` | `SessionPattern` docs (hours live in department defaults); `Doctor.contractedFraction?`; `Department.sessionHours?`; `FairnessRow.hours?`/`targetHours?`. |
| `packages/engine/src/context.ts:119–143` | `sessionHoursOf(ctx, doctorId, date)` beside `shift()`/`countsAsCall()`; reuse `orDayOwner`/clinic/academic membership. |
| **new** `packages/engine/src/dutyHours.ts` | Pure session-hour + FTE-share helpers (validation predicates, `fteFactor`, per-date hours), no solver/DOM/i18n imports. |
| `packages/engine/src/index.ts:1–14` | Export the new pure helpers for web/core consumers. |
| `packages/engine/src/model.ts:133,321–343,369–476` | weeklyHours sums Call + session hours; fairness bands read FTE-aware plan (share source only). No cover/pair/limit/block edits. |
| `packages/engine/src/validate.ts:177,282–309` | weeklyHours validator twin sums Call + session hours; same entry shape. |
| `packages/engine/src/fairness.ts:42,105–175,228–287` | `fteFactor` multiplied with `limitFactor` in share weights; rows carry hours; carry-over/Opening Balance shape retained. |
| `packages/engine/src/check.ts:1–60` | Session-hour and FTE sanity as setup problems; nothing fires when sessions unconfigured and FTE absent. |
| `packages/engine/README.md`, `CONTEXT.md`, `docs/spec.md` | Session-hour accounting, FTE semantics, two-denominator display, LTFT example. |
| `plans/README.md`, `plans/DECISIONS.md` (append after the actual next free entry) | Register both runs and the contractedFraction choice; do not overwrite pending decisions. |
| **new** `plans/reports/218a.md` | P23 report and baseline/mutation evidence. |

`packages/engine/src/lp.ts`, `solver.ts`, `generate.ts`, `explain.ts`, `staffing.ts`, `presets.ts`, `rules.ts`, `evaluate.ts` are **verify only** in 218a. `MEASURES` stays three; no night measure, no balance change, no demand-proportional totals.

### 218b source files

| File:line | Change |
|---|---|
| `apps/web/src/features/setup/ops.ts` (`doctorFromForm`, slot area) | Optional FTE draft (`contractedFraction?: string`), same backward-compatible pattern as 215's count drafts: omitted = unchanged; empty enabled input = refusal; saving full-time removes the key. |
| `apps/web/src/features/setup/DoctorForm.tsx:125–263` | One FTE field (number input, e.g. placeholder "1.0", hint "Part-time fraction of full-time, e.g. 0.6"), error state, no icon tile or pill. |
| `apps/web/src/features/setup/DepartmentStep.tsx:30–90` | Session-hour defaults group (OR day, OPD morning/afternoon, Academic Day) with plain number inputs and the "leave still accrues sessions" hint. |
| `apps/web/src/features/setup/ops.ts` + department factory | Department session defaults create/validate/migrate; defaults omitted from JSON at all-zero/absent. |
| `apps/web/src/features/import-doctors/ImportDoctorsDialog.tsx` | Optional FTE column, per-row validation, review surfacing. |
| `apps/web/src/features/fairness/FairnessScreen.tsx:169–331` | Hours column + YTD hours; reuse `CallsBar`/`band`; new `en.ts` keys only. |
| `apps/web/src/features/fairness/bands.ts` | Hours band helper if needed; verify-only otherwise. |
| `apps/web/src/state/types.ts:8`, `persistence.ts`, `backup.ts` | `SCHEMA_VERSION = 5`; validating 4→5 migration; old/new/future-version tests (future fixture v6; valid `backup-v5-duty-hours.json`). |
| `apple/Evenrota/Store/DocumentStore.swift:39–40`, `BackupFile.swift` | `schemaVersion = 5`; comments/guards; no Swift migration (core `migrate` kind). |
| `apple/Evenrota/Setup/DoctorFormSheet.swift:99–145`, department setup views | FTE + session-hour fields through `slotFromForm`/shared ops; parity-golden step saving 0.6 FTE. |
| `apple/scripts/make-backup-goldens.mts`, `make-setup-goldens.mts`, `make-reference.mts` | Regenerate schema-dependent goldens only; engine references byte-identical. |
| `plans/207-apple-rota-import.md`, `209-apple-monthly-inputs.md` (planner-owned) | Contract notes for shared FTE/session validation; no phantom Swift. |
| **new** `plans/reports/218b.md` | P23 report, exact fixture changes and all gates. |

**Verified list-safe or unchanged:** `FairnessScreen` existing count columns; `metrics.ts` per-Call fairness metrics; `state/selectors.ts` department pass-through; `apple/core/entry.ts` JSON pass-through kinds; `presets.ts` (no preset value changes). Verify with tests, do not edit without a fresh cited reason and planner scope update.

## Steps: 218a — duty-hours engine

### Step 1: freeze the default path before any edit

Extend the 215a golden harness (`packages/engine/test/make-staffing-default-golden.mts`, fixture `staffing-default-golden.json`, BASE hash recorded in `plans/reports/215a.md`) with 218 cases rather than adding a second script: April DMC generation (no seed, seed 1), July references (none, 1, Arabic-none), published-May validation with April history, plus session/FTE-specific defaults (department without `sessionHours`, doctors without `contractedFraction`). Capture BASE-produced complete-result bytes (solver wrapper freezing `seconds: 0`, `JSON.stringify` of the entire result) and `writeLP` bytes for the cover/Strict/Soft solve calls. If 215a has not merged, STOP — 218a starts only after it merges. Record the golden hash before implementation. Do not edit `dmc-gs.ts` or Apple reference fixtures.

Keep these **exact existing** proofs unchanged: `regressions.test.ts` structure/April/published checks; `generate.test.ts` fill/pin/regeneration/seed proofs; `fairness.test.ts` block-crossing parity; `ReferenceTests.swift` byte-equality tests. The new BASE-produced complete-result + LP comparison closes the determinism gap the same way 215a's Step 1 does.

### Step 2: session hours + FTE field with no change to defaults

Add `Department.sessionHours?`, `Doctor.contractedFraction?`, `dutyHours.ts` predicates, and `sessionHoursOf` with absent-means-zero/absent-means-1.0 semantics. Invalid session values and out-of-range FTE get clear setup problems via `check.ts`; reject before solving, never clamp. Typecheck; run the full engine suite — nothing but new tests may change. Explicit `contractedFraction: 1` and omitted FTE must take the identical numerical path (normalise to factor 1 at the share computation, store the explicit value untouched).

### Step 3: weeklyHours sums sessions; validator mirrors

Failing tests first: OR-day/OPD/academic hours land in both optimiser rows and validator breaks; leave-date sessions accrue per the documented default; one-Call/day cap prevents double session counting. Implement in `model.ts:321–343` and `validate.ts:282–309`. Parity: stage-2 objective equals validator `strictCost` on every new configuration (the `generate.ts` internal check plus explicit assertions). Default-path golden and LP bytes stay identical (guards prove inertness).

### Step 4: FTE-aware shares, carry-over preserved

Failing tests first in `fairness.test.ts` style: 1.0/1.0/0.5 weights over ten nights → 4/4/2 targets (invented data); weekend/holiday shares scale the same way; `limitFactor × fteFactor` composes (halved limit + 0.5 FTE multiplies); carry-over prior + Opening Balance "larger of the two, never the sum" (`fairness.ts:132–148`) unchanged with FTE on; grade-change `timeInGradeStart` unaffected. Implement the `avail.*` weighting change only. `fairnessRows` gains hours/targetHours without altering count fields.

### Step 5: docs, mutation checks and report

Complete Tests below; document session/FTE semantics in glossary/spec/API; register both runs; append the next DECISIONS entry (contractedFraction choice + session-leave default). Write `plans/reports/218a.md` with default-byte proofs, LP comparison and Strict parity separately from timings. End at this checkpoint; expose nothing through setup UI and bump no schema yet.

## Steps: 218b — duty-hours app and backups

### Step 1: department session defaults + Doctor FTE form

`DepartmentStep` session-hour group and `DoctorForm` FTE field per the source table, using existing Field/NumberInput/Dialog foundations, normal sentence case, current palette/type. Refusals consume no id and write nothing. Saving full-time defaults omits the keys (characterisation snapshot stays byte-identical for untouched doctors). FTE edits never trim Calls/Pins/history/Revisions.

### Step 2: import FTE column + fairness hours view

Optional import column with per-row review; hours column + YTD hours in `FairnessScreen` reusing `CallsBar`/`band`; new `en.ts` keys only (Arabic strings remain later work per DECISIONS §26; engine messages stay English). Mobile/personal views unchanged.

### Step 3: schema 5 in web and Apple together

Contract item 9: bump both constants, validating pass-through migration, new/old/future-version tests (future fixture v6; valid `backup-v5-duty-hours.json` with sessions + 0.6 FTE; schema-4 reader rejection harness frozen at BASE), regenerate only schema-dependent goldens. The three engine references stay byte-identical. Swift calls the shared core migration, never rebuilds duty logic.

### Step 4: Apple parity + contract notes

Rebuild the core (engine change rides along); `DoctorFormSheet` FTE field + department session fields through shared ops; parity golden saving a 0.6-FTE doctor and session defaults; contract notes appended to unbuilt 207/209 plans (planner-owned text, no phantom Swift). Gates g–l per the standing substitutes.

### Step 5: full gates, self-review, report

Whole-diff review; assumption-search classification; every gate a–f (+m–n) with evidence; `plans/reports/218b.md`; stop for planner verification. No push, no merge.

## Tests and gates

### Exact test/fixture scope

**218a:** **new** `packages/engine/test/dutyHours.test.ts` (session/FTE units), extended `make-staffing-default-golden.mts` + fixture, `generate.test.ts` (parity + Soft-stage behaviour), `fairness.test.ts` (FTE shares, carry-over, Opening Balance), `validate`-adjacent weeklyHours cases, `regressions.test.ts` unchanged. `dmc-gs.ts` and `apple/EvenrotaTests/Fixtures/reference-{none,1,arabic-none}.json` are read-only.

**218b:** `DoctorForm.test.tsx`, `DepartmentStep.test.tsx`, `ops.test.ts` (+ characterisation snapshot verify-only), `ImportDoctorsDialog` tests, `FairnessScreen`/`bands` tests, `state/persistence.test.ts`, `backup.test.ts`, **new** `apps/web/e2e/duty-hours.spec.ts` (configure sessions + 0.6 FTE → generate → fairness hours journey), `apple/EvenrotaTests/{BackupFileTests,DocumentStoreTests,RoundTripTests,SetupParityTests,ReferenceTests}.swift`, **new** `apple/EvenrotaTests/DutyHoursTests.swift` + `fixture-duty-hours.json`.

### Required cases (invented data only)

- **Default byte gate:** with sessions unconfigured and every FTE absent, DMC output and LP bytes stay byte-identical (complete-result `JSON.stringify`, all three solve-call LP byte hashes, validation whole, all three Apple references unchanged).
- **Session hours:** OR day 8 h + OPD am 4 h on the same date accrue 12 h session time for that doctor; academic-day release accrues the configured academic length; unconfigured keys accrue 0; invalid session values refuse at setup.
- **weeklyHours:** a 48 h-average/28-day rule breaks on Call + session hours where Call-only passed; limit maths (`maxAverage × windowDays / 7`) unchanged; optimiser/validator Strict parity on every session configuration.
- **FTE shares:** 1.0/1.0/0.5 → 4/4/2 total targets; weekend/holiday shares scale identically; `contractedFraction: 1` ≡ absent (complete-result bytes equal); 0/negative/>1/NaN refused; FTE composes multiplicatively with `limitFactor`.
- **Carry-over preserved:** prior + Opening Balance "larger of the two" with FTE on; `earlierWeekends` unscaled; grade-change start unaffected; `expectedCalls`/`expectedWeekends` totals unchanged by FTE.
- **Fairness view:** hours and targetHours render with one-decimal parity to targetTotal; legacy rows (absent fields) render as today.
- **Import:** blank FTE = absent; 0.6 accepted; out-of-range refused per row in review; no other column behaviour changes.
- **Schema:** old (≤4) backups round-trip; new (5) with sessions/FTE accepted; schema-4 reader refuses schema-5 (frozen harness); future (6) refused both ways; malformed FTE/sessions refuse restore with no write.

### Gates a–f, m–n and Apple g–l

| Gate | 218a | 218b |
|---|---|---|
| **a removal and zero** | Sessions removed → 0 h; FTE removed → 1.0; `weeklyHours off` ⇒ inert; empty department. | Clear session defaults/FTE back to absent JSON; deleting a doctor keeps history (§50(i)). |
| **b Arabic** | Arabic-named fixture with sessions on; messages intact. | Both digit families for FTE/hours; Arabic names across forms/import/fairness; `?dir=rtl` walk. |
| **c time zones** | Full engine suite under `TZ=America/New_York` and `TZ=Asia/Riyadh`; session-date attribution unchanged. | Same for journeys and backup round-trips. |
| **d web build** | Baseline/after build; STOP per §48 budget (>5 kB gzip main, >50 kB new chunk). | Same. |
| **e real files** | Planner-local: DMC regressions + golden replay, counts only. | Planner-local: real April–June import unchanged (455 Calls, 5 Slots), old backup restores, counts only. |
| **f privacy** | Cloud tool output; full scan/ref/history planner-local. | Same for `plan/218b-duty-hours-app`. |
| **m tokens** | `tokens:check` unchanged. | Same. |
| **n axe** | No new UI (baseline run since worker behaviour changed). | Session/FTE/fairness-hours light/dark/RTL, 0 violations. |
| **g–l Apple** | N/A in 218a (no Swift edit; core rebuild verified by references staying identical). | g: build both schema readers, no new warnings. h: storage/backup/reference/setup + DutyHoursTests, iPhone+iPad. i–j: FTE/session fields verified; §52 exceptions narrowly documented. k–l: per §42/§43 substitutes. |

Standard commands as in P23 (`npm run typecheck`, `npm test`, both TZ engine runs, `lint:rtl`, `build`, `tokens:check`, `e2e` both browsers, `check:privacy`; Apple scripts per 215's list).

**REAL-FILE STEPS FOR THE PLANNER:** import the real April–June files into a fresh department exactly as 215 specifies and assert nothing 218 changed with defaults (5 Slots, 43 Doctors, 455 Calls; no session/FTE fields written); generate the committed April and July inputs and compare the complete frozen-clock output against the local BASE proof; restore a real backup taken before 218 in the new build and re-export it, asserting the department JSON differs only by the schemaVersion. Counts only, nothing raw into tracked paths.

## Done criteria

- **218a:** session hours flow into weeklyHours model + validator with parity; FTE-aware shares for all three measures with carry-over/Opening Balance maths intact; default-path DMC output + LP bytes and all three Apple references byte-identical; docs and DECISIONS updated; no setup control or schema bump shipped.
- **218b:** session defaults + FTE editable with errors/default omission; import FTE column optional; fairness view shows hours; schema-5 compatibility both ways proven; old readers refuse safely; Apple parity golden green; unbuilt Apple plans' contracts annotated.
- Gates report actual pass, planner-local/cloud, or reasoned N/A, never a blanket assertion; P23 report files, assumption search and anti-slop applicability audit complete.
- No dependency/solver/preset/font/token/mark changes; source scope exactly matched. Planner spots checks the session/FTE browser journey and restore, independently verifies evidence, then merges.
- **Mutation checks, restore every mutation afterwards:**
  1. Zero the session-hours term in the model but not the validator (or vice versa): weeklyHours session test / parity test fails.
  2. Drop `fteFactor` from one measure's weights: the 4/4/2 test fails on that measure.
  3. Scale prior/Opening Balance counts by FTE instead of shares: carry-over preservation test fails.
  4. Add a night measure or change `MEASURES`: existing fairness catalogue test fails.
  5. Replace `contractedFraction` with absolute contracted hours in one consumer: cross-department consistency test fails.
  6. Omit the schema bump on either platform, or clamp malformed FTE to 1.0: old-reader refusal / no-write tests fail.
  7. Add hours keys to legacy `FairnessRow`/validation output unconditionally: frozen full-output golden fails.

## STOP conditions

- Drift greps disagree, or 215/216/206b/207/209/210 merged first changing a listed contract (especially `addWeeklyHours`, `fairnessPlan`, `FairnessRow`, `DoctorForm`, `ImportDoctorsDialog`, the schema files).
- Any default-path byte proof fails (golden, LP bytes, DMC regressions, Apple references). An equally-good reshuffle is a failure, not a pass; a time-limited reference run is not byte evidence.
- Optimiser/validator Strict parity breaks on any session/FTE configuration, or the "Internal check failed" warning appears.
- Any need to change `Call`, `MEASURES`, the three-stage order, HiGHS/wasm, `lp.ts` semantics, one-Call-per-day, staffing counts, or existing rule defaults; any pay/remuneration field inside the engine (item 23 separation).
- Schema collision with 215/216 unresolved (two plans owning the same bump), or a schema-4 reader can silently open a schema-5 backup with sessions/FTE set.
- A product choice this plan defers (notes 1–6) is needed mid-run to proceed — route it, do not guess.

## Planner decisions (2026-10-12, binding on both runs)

These rulings settle the questions below; the builder implements them, never re-decides them.

1. **`contractedFraction`, not contracted hours.** One fractional field `Doctor.contractedFraction?` in (0,1], absent = 1.0. Rationale: full-time hours already live in department session defaults + Slot hours; absolute hours per doctor would create two disagreeing "full-time" numbers. Fractions match REPORT's 1.0/1.0/0.5 → 4/4/2 example and keep workload/pay separate (item 23).
2. **Session hours are department-level, not per-doctor.** One OR-day length, one OPD-am, one OPD-pm, one Academic-Day length per department. Per-doctor session *patterns* (who has which sessions on which dates) already exist via `SessionPattern`/attachments; only the *durations* are new and shared.
3. **Sessions accrue on leave by default.** Leave removes Call availability (existing `availableDays`); it does not remove session hours unless a later plan adds a leave-proof flag. The form hint states this.
4. **FTE scales shares, never demand.** `expectedCalls`/`expectedWeekends`/group totals are untouched; only the within-Grade `share` weights gain `fteFactor`. A 0.5-FTE doctor halves their fair share; it never halves the department's demand.
5. **No night measure in 218.** `MEASURES` stays `['total','weekend','holiday']`; nights/days fairness belongs to the later fairness-measures plan (audit Gap 5). Hours display is not a measure.
6. **Release order: 215a → 215b → 218a → 218b**, interleaved with 216 only via the fixed schema bumps (215b: 3, 216b: 4, 218b: 5). 218a reuses 215a's golden harness; 218b reuses 215b's editor/migration contracts.
7. **Byte comparisons: accepted** (per 215's Planner decision 8). Freeze or mask elapsed solver seconds; every other field must match byte for byte.


**Planner review (2026-10-12): the planner (Opus) checked this draft against phase-2 `9ea8548`. These rulings override the builder-drafted decisions above where they differ.**

- **G1: decision 3 is overruled.** Session hours **do not accrue** on a date when:
  - the doctor is on Leave or has an approved Day-off (`ctx.leaveOn`, `context.ts:199`; the Day-off check at `context.ts:244`); or
  - the date is a department Holiday (`ctx.holidayOn`, `context.ts:116`). OR and OPD don't run on a Holiday. `academicSession` already returns nothing on a Holiday (`context.ts:281`), but `hasOr` does not check Holidays, so `sessionHoursOf` must.

  Hours that weren't worked must never create a `weeklyHours` break. Tests:
  - a doctor with an OR day falling inside approved Leave accrues 0 h that day;
  - an OR weekday that is a Holiday accrues 0 h.
- **G2: citation fix.** `limitFactor` is at `fairness.ts:261`, not 281–287. The FTE factor multiplies where `factor` is applied inside `fairnessPlan` (`fairness.ts:163–168`).
- **G3: release order is 218a after 216a merges.** 216a adds a `rollingHours` clone of `addWeeklyHours` and touches the same `model.ts` and `validate.ts` regions. 218a's session hours must flow through **both** `weeklyHours` and 216a's `rollingHours`: one per-date duty-hours helper that both use. The schema order stays 215b → 3, 216b → 4, 218b → 5.
- **G5: the schema number is taken at build time.** This follows plan 217's ruling S, which overrides "schema 5" in Contract 9 and decision 6: after 216b (4), the next free number on phase-2 when the builder starts, as one incremental `migrate()` step.
- **G4: planner notes 1–6 are accepted as recommended.** Presets stay silent (0 h), with no low-FTE warning, no Academic-length derivation, no leave-proof flag, and no hours in compare or export.

## Planner notes and open questions

1. **Session lengths for the Saudi preset (non-blocking unless changed):** should `saudiScfhsPreset`/`genericPreset` ship session-hour defaults, or stay silent (0 h) until a department configures them? Recommended stay silent: presets must not invent working-time numbers; the byte gate then holds trivially for preset departments.
2. **FTE below ~0.2 (non-blocking):** shares approach zero and bands round to 0/1 — acceptable, or should setup warn below a threshold? Recommended no warning in 218; a later fairness plan can add guidance.
3. **Academic-Day length vs session start/end (non-blocking):** `AcademicDay` already has start/end strings; the session-hours default is a plain hours number. Should 218b derive the length from start/end when the number is absent? Recommended no derivation in 218 (explicit number only); derivation is a later convenience.
4. **Leave-proof sessions flag (deferred):** some departments may want leave to cancel session hours. That needs a per-department boolean plus validator/model branches — explicitly out of 218; record demand if the owner asks.
5. **Hours in compare/export (deferred):** `compare/metrics.ts` keeps per-Call fairness metrics; exports keep one column per Slot. Hours-aware compare/export is later work, not 218b.
6. **Rule packs (deferred):** EU/England/ACGME values stay data in 216's appendix; 218 adds the *accounting* those packs need, never a compliance claim.

**Design-law re-check for this draft:** the entire supplied law was reviewed again. The plan introduces purposeful session-hour controls, one FTE field, an optional import column and one hours column reusing existing accessible primitives, defines no landing-page skeleton, font/palette swap, invented logo/social proof, glow/gradient/glass, icon tile, pill metadata system, decorative rail, card/button lift or reveal-hidden content. It explicitly requires full visible names, growing rows, deliberate gutters/alignment/centering, contrast/RTL/zoom checks, shared-column comparison baselines, reduced-motion compatibility and actual clicks on every new action. Existing styling outside this feature is not a redesign target. Builder still performs and reports the full point-by-point rendered review; this planning session has not claimed browser/UI tests passed.

## Planner rulings, 218b round 1 (2026-10-13)

- **F1 (import-doctors scope).** `apps/web/src/features/import-doctors/model.ts`, `apply.ts` and their tests are in scope for 218b Step 2, alongside the listed `ImportDoctorsDialog.tsx`: the optional FTE column cannot be parsed, reviewed or written by Confirm without them. Limits: the change is the optional FTE column only (parse, per-row validation, review, write `contractedFraction`); a paste or file without that column imports exactly as today, byte-for-byte in every existing test and golden. The Apple doctor import goes through the core, so any import golden that changes needs a parsed proof that the only differences are the new optional field.
- **F2 (schema-version golden refresh, round 2).** F1's limit is about content. A golden whose only parsed difference is `schemaVersion` 4 → 5 is the expected consequence of 218b's own schema step and falls under the standing generated-file rule: refresh it with a parsed proof that, in every state, the only differences are `schemaVersion` and (for import goldens) the optional FTE field. Any other difference is still a STOP.
