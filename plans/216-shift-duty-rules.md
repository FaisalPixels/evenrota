# Plan 216: Shift-duty rules — run caps, quick returns, post-call off, per-Slot Call Gap

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. **This draft is two sequential builder runs, 216a and 216b, not permission to execute both in one run.** The planner assigns exactly one. Branches: `plan/216a-shift-duty-rules-engine`, then `plan/216b-shift-duty-presets-schema`, each from `phase-2` in a planner-created isolated worktree; 216b starts only after 216a is merged. Record `BASE=$(git rev-parse HEAD)` first. Commit after each numbered step. **Do not push, merge, open a PR, or modify the audited worktree.** Engine changes are expressly in scope for these plans, overriding P23's generic engine-change STOP for this feature only.
>
> **Where you run:** engine/web implementation and their complete tests in the cloud per DECISIONS §28; Apple builds and gates g–l on the owner's Mac, one simulator at a time, all shut down afterwards. Gate e and the full privacy dictionary/ref/history checks are planner-local. Never open `~/Downloads`, `*.names.local.ts`, or `rota-backup-*.json` in either builder run. This planning session read the repository only and writes this file outside git.
>
> **Scope:** exact files are listed below. 216a adds the engine rules, their validation, parity proofs and the Rules-step rows that keep the maintenance test honest. 216b adds the per-Slot overrides, the two starting Presets, and bumps the backup schema in web and Apple together. **Every new rule ships default `off`; with default settings the DMC surgical output must stay byte-identical (a hard gate, below).** No new dependencies, no solver change, no shift codes, no staffing counts (plan 215), no person-grid importer (plan 217), no rule-pack machinery or compliance claims (a later plan). **216 does not depend on 215 and must be buildable in parallel with it**; the merge order and shared-file conflicts are handled explicitly below.

**Read first:** the entire outside-git `../_research/2026-10-12/ENGINE-AUDIT.md` (Gap 2 and §4 define this plan; its line numbers have drifted — use current source), `../_research/2026-10-12/REPORT.md` Part A (rule-pack table; the "Acceptance scenarios" paragraph), the sibling draft `../_drafts/215-slot-staffing-counts.md` (format and merge-order sibling), P23, DECISIONS (particularly §22, §28, §44, §45, §48–54), `plans/README.md`, `CONTEXT.md`, `docs/spec.md`, `packages/engine/README.md` ("To add a rule", "How it decides"), `plans/019-design-system.md`.

## Drift check

Audited 2026-10-12: branch `phase-2`, HEAD `f5c29b303b3817a7fb2e69d22db4f3ecbb5c4a9f`, clean working tree — **the audit's HEAD (`ac3d1f8d…`) has drifted; this plan's citations were re-verified against `f5c29b3` and the builder re-runs the greps below.** References are relative to `/Users/faisal/Rota app/.claude/worktrees/rota-phases-2-3-c8c533`.

Run these real greps, not a HEAD-only assertion, before 216a:

```sh
test "$(git branch --show-current)" = plan/216a-shift-duty-rules-engine
git status --short
rg -n -F "export function pairCosts" packages/engine/src/evaluate.ts          # 142
rg -n -F "export function pairWindowDays" packages/engine/src/evaluate.ts     # 195
rg -n -F "export function callCosts" packages/engine/src/evaluate.ts          # 19
rg -n -F "function addPairRules" packages/engine/src/model.ts                 # 146
rg -n -F "function addWeeklyHours" packages/engine/src/model.ts               # 315
rg -n -F "function addNightFloatRest" packages/engine/src/model.ts            # 277
rg -n -F "addPairRules(ctx, lm, doctorXs, penalise)" packages/engine/src/model.ts  # 124
rg -n -F "export function defaultRuleSettings" packages/engine/src/rules.ts   # 177
rg -n -F "export interface RuleSettings" packages/engine/src/types.ts         # 177
rg -n -F "export type RuleId" packages/engine/src/types.ts                    # 306
rg -n -F "// Pairs of Calls by the same doctor." packages/engine/src/validate.ts  # 101
rg -n -F "function weeklyHours" packages/engine/src/validate.ts               # 264
rg -n -F "shift(slot: Slot, date: ISODate)" packages/engine/src/context.ts    # 127
rg -n -F "fails when the engine gains" apps/web/src/features/setup/RulesStep.tsx # 26
rg -n -F "const configurable = Object.values(RULES)" apps/web/src/features/setup/RulesStep.test.tsx # 49
rg -n -F "export function patchRule" apps/web/src/features/setup/ops.ts       # 555
rg -n -F "export function slotFromForm" apps/web/src/features/setup/ops.ts    # 445
rg -n -F "export const SCHEMA_VERSION = 2" apps/web/src/state/types.ts        # 8 (or 3, if 215b merged first)
rg -n -F "static let schemaVersion = 2" apple/Evenrota/Store/DocumentStore.swift # 40 (ditto)
test -f apple/core/setup.ts && test -f apple/core/protocol.ts
! rg -n "maxConsecutive|noQuickReturn|postCallOff|rollingHours|dayOffPer7|maxShiftLength|callGapMinDays" \
  packages/engine/src apps/web/src apple/core -g '*.{ts,tsx}'
```

For 216b, re-run the schema assertions expecting **4** (see Contract item 9), require the 216a report, and additionally assert the sibling plan's state: if 215b has merged, `SCHEMA_VERSION` is 3 before 216b starts; if 215 was cancelled or deferred, 216b performs the 2→4 bump itself and says so in its report (Contract item 9 covers both). On this audited base 206b/207/209 are **written, not built** (`plans/README.md` phase-3 table); do not pretend their Swift screens exist. If any plan touching `RulesStep.tsx`, `SlotForm.tsx`, `ops.ts`, `factory.ts` or the schema files merges first, STOP with the changed symbols and a proposed refreshed scope.

## Why

The engine was built for 24 h surgical call: one Call a day, symmetric clock rest, and a calendar-day Call Gap of 3 that *incidentally* produces the post-call day off. A department running 8 h or 12 h shifts cannot express its actual safety rules:

- **No run caps.** Nothing outside Night Float limits consecutive nights, consecutive long shifts or consecutive working days (audit §2 row h). With `callGap.minDays = 1` (the only way to let shifts run daily), any run length is legal.
- **No directional quick-return rule.** `minRest` is symmetric on clock minutes for every pair (`evaluate.ts:163–170`): it cannot say "no day duty the morning after a night, but a night after a day is fine", and raising it to fix night→day forbids legitimate day→night patterns (audit §2 row f).
- **Post-call rest is emergent, not a rule.** The day off after an overnight Call exists only because `callGap.minDays = 3` happens to forbid the next two counting days (audit §1.2). Any department that relaxes the gap for its shift Slots silently loses recovery protection — and "protected recovery as a first-class state" is capability item 16 of the REPORT.
- **One Call Gap for everything.** `pairCosts` applies a single `rules.callGap.minDays` to every pair of counting Calls (`evaluate.ts:172–178`), so "24 h Q-call every third day, day shifts daily" is impossible without marking the shifts `countsAsCall: false`, which removes them from limits and fairness (audit §2 row o).
- **No rolling-hours ceiling or day-off guarantee.** `weeklyHours` averages over a window (`model.ts:315–353`, `validate.ts:264–296`); it cannot express "72 h in any rolling 168 h" or "one day free in each 7" (REPORT Part A: England TCS v14; ACGME general vs EM).

216 adds these as eight configurable rules **and a per-Slot Call-Gap override**, all default `off`, plus two clearly-labelled editable starting Presets that bundle Slots/hours with sensible non-compliance values. It does not claim any department is "supported" end-to-end: staffing counts are plan 215, shift identity/person-grid import are plan 217, and versioned rule *packs* with citations are a later plan (Planner note 7).

**Why two runs:** the rules are engine semantics with an optimiser/validator parity invariant and a byte-identity gate; that needs a bounded engine checkpoint (216a) whose only UI work is keeping `RulesStep` and its maintenance test honest. Per-Slot overrides, Presets and a coordinated web+Apple schema bump are a second, configuration-and-compatibility surface (216b). One run would hide a parity or compatibility break behind passing UI tests.

**Parallel to 215, and how they merge.** 216 never reads `Slot.count` and 215 never reads the new rule fields; both keep the default path byte-identical, so each plan's goldens stay valid when the other merges. Shared files: `packages/engine/src/{types,context,evaluate,model,validate,check}.ts`, `packages/engine/README.md`, `CONTEXT.md`, `docs/spec.md`, `plans/README.md`, `plans/DECISIONS.md` (216a); `apps/web/src/features/setup/{SlotForm,ops}.ts`, `apps/web/src/state/{types,persistence}.ts`, apple Store files and goldens (216b vs 215b). Text-level conflicts only: **recommended order 215a → 216a → 215b → 216b**; if 216 goes first, rebase 215 onto it (or vice versa) and re-run both plans' byte goldens — they must both still hold. The schema bump order is fixed in Contract item 9.

## Contract to implement

1. **Eight new rules, every one default `off`.** New `RuleId`s added to the union (`types.ts:306`) and to `RULES`/`defaultRuleSettings` (`rules.ts:16`, `rules.ts:177`) with `structural: false`:
   - `maxConsecutiveNights: RuleSetting & { max: number; restHoursAfter?: number }` — default `{ strength: 'off', weight: 300, max: 4, restHoursAfter: 46 }`. A **night** is a Call whose `ctx.shift(slot, date).postCallDate` is set (`context.ts:127–143`). A **run** is nights on consecutive dates, in any Slots. `max` caps run length; `restHoursAfter` (when present) requires that long a rest after every run, **including a run of one night**.
   - `maxConsecutiveLongShifts: RuleSetting & { max: number; longShiftHours: number }` — default `{ strength: 'off', weight: 300, max: 4, longShiftHours: 10 }`. A **long shift** is a Call with `shift.hours > longShiftHours` (strictly greater, per England's ">10 h"); a run is long shifts on consecutive dates, in any Slots. (Its rest parameter is deliberately deferred — Planner note 1.)
   - `maxConsecutiveDays: RuleSetting & { max: number }` — default `{ strength: 'off', weight: 300, max: 7 }`. A **working day** is any date with a Call, in any Slot, counting or not; a run is consecutive working dates.
   - `noQuickReturn: RuleSetting & { hours: number }` — default `{ strength: 'off', weight: 300, hours: 16 }`. Directional: for a pair `(a, b)` with `a` overnight and `b` **not** overnight, `b.start − a.end < hours·60` breaks the rule. `a` not overnight (day → anything, including night) never breaks it; night → next-date night is also exempt (that is `maxConsecutiveNights.restHoursAfter`'s case). This is the directional rule `minRest` cannot express: `minRest` prices *every* pair symmetrically on clock minutes (`evaluate.ts:163–170`); `noQuickReturn` prices only overnight → non-overnight; and the Call Gap is calendar *dates* between counting Calls regardless of clock times or direction (`evaluate.ts:172–178`).
   - `postCallOff: RuleSetting` — default `{ strength: 'off', weight: 300 }`. If `a` is overnight with `postCallDate` `p`, any other Call by the same doctor **on date `p`** breaks the rule (1 unit per pair). This is the explicit, configurable recovery day — today only the emergent effect of `callGap.minDays = 3`. It is *not* leave and *not* an empty day: the doctor is unavailable for Calls by rule, and the validator reports it as its own break with its own message. 216 makes the *rule* first-class; a stored, per-doctor protected-recovery day type on the calendar (capability item 16's full reading) is later work.
   - `rollingHours: RuleSetting & { max: number; windowHours: number }` — default `{ strength: 'off', weight: 300, max: 72, windowHours: 168 }`. Sum of Call hours in any rolling `windowHours` window ≤ `max` (absolute hours, not an average).
   - `dayOffPer7: RuleSetting & { mode: 'each-7' | 'average-28' }` — default `{ strength: 'off', weight: 300, mode: 'each-7' }`. `each-7`: every window of 7 consecutive dates contains at least one date with no Call (the ACGME-EM reading — no averaging). `average-28`: at least 4 Call-free dates in every 28 consecutive dates (the ACGME-general reading). Both variants ship; the mode is one select.
   - `maxShiftLength: RuleSetting` — default `{ strength: 'off', weight: 300 }`. One Call's `shift.hours` above `rules.maxContinuousHours.hours` (`types.ts:194`, the existing setup warning's number in `check.ts:22,36–38`) is one unit of breakage, priced on the single Call via `callCosts` (`evaluate.ts:19`) — so at Hard strength the Call is simply impossible, at Strict it is priced, exactly like `orDay` etc. `maxContinuousHours` keeps its setup-warning role unchanged; the two share the one number so a department cannot configure two different "longest shift" values. (One number, two behaviours — Planner note 8.)
2. **Duty classes are derived, never stored.** Overnight = `shift.postCallDate` set; long = `shift.hours > longShiftHours`; a worked date = any Call. Runs span all Slots. **Per-Slot override, nights only:** `Slot.maxConsecutiveNights?: number` narrows the cap for runs *confined to that Slot* (a run inside the Slot obeys `min(global, override)`); cross-Slot runs obey the global cap. No per-Slot overrides for long shifts or working days — those runs are cross-Slot by nature and a per-Slot number would mislead (stated in the form's hint).
3. **Per-Slot Call-Gap override:** `Slot.callGapMinDays?: number`. The pair requirement becomes `min(effGap(a), effGap(b))` where `effGap(slot) = slot.callGapMinDays ?? rules.callGap.minDays`, applied only when both Slots count (`countsAsCall`) and the rule is not off — i.e. **an override loosens pairs involving that Slot below the global; it cannot tighten them**. With no overrides anywhere, `min` always yields the global and the existing behaviour is unchanged. Semantics, stated in the UI: "the looser of the two Slots' gaps governs a pair" — a 24 h Q-call Slot at 3 with the global at 1 gets Q-calls ≥3 days apart while day shifts run daily; a pair of two Q-calls still uses 3. A department wanting one Slot *tighter* than the global sets the global tighter and loosens the others.
4. **LP formulation — which existing pattern each rule reuses** (`model.ts`):
   - **Pair rules** (`postCallOff`, `noQuickReturn`, `maxConsecutiveNights.restHoursAfter`, the per-Slot `callGap`): define the break in `pairCosts` (`evaluate.ts:142–193`); `addPairRules` (`model.ts:146–193`) already builds one slack row set per `ruleId` from the pair predicate and prices it, and the validator's pair loop (`validate.ts:101–116`) already prices the same predicate — **no new model code beyond the predicate**. Each entry is guarded by its rule's `strength !== 'off'` exactly as `minRest` is (`evaluate.ts:165`). Exemption predicate for the night-rest case: `b` is overnight **and** `b.date === a.date + 1` (the run continues; `a` was not the run's end).
   - **Run caps and day-off windows** (`maxConsecutiveNights.max`, `maxConsecutiveLongShifts`, `maxConsecutiveDays`, `dayOffPer7` both modes): one new `addRunRules(ctx, lm, doctorXs, penalise)` mirroring `addWeeklyHours` (`model.ts:315–353`): for each doctor, for each sliding window of `cap+1` consecutive dates (7 or 28 for `dayOffPer7`) that overlaps the month or its history reach, `Σ x_class ≤ cap + slack` — the *window* pattern, not the weekend-indicator pattern (audit Gap 2 suggested indicators; see "corrections" in the report message). Class membership (`isOvernight`, `isLong`, any) is a pure function of `(slot, date)`; the per-Slot night override adds the same windows restricted to one Slot's variables with the Slot's cap. Units of breakage = window overflow, summed — mirrored by a direct date-scan in the validator (below), the way `weeklyHours` already pairs `model.ts:315–353` with `validate.ts:264–296`.
   - **`rollingHours`**: a clone of `addWeeklyHours` with an absolute limit and a `windowHours` window (the existing code divides `maxAverage × windowDays / 7`; the new rule uses `max` directly), plus the matching validator clone of `validate.ts:264–296`.
   - **`maxShiftLength`**: a `callCosts` entry only — the free-variable filter (`model.ts:93–110`, Hard costs drop the variable at `:107`), fixed-Call pricing (`model.ts:84–90`), validator single-Call loop (`validate.ts:84–89`) and candidate reasons (`explain.ts:43–58`) all pick it up with no further edits.
   - **`pairWindowDays` extension** (`evaluate.ts:195–201`): `restReach` must also consider `max(restHoursAfter, noQuickReturn.hours)` when those rules are on, and `gapReach` the maximum effective gap (`max(global, …Slot.callGapMinDays)`), each guarded so that with every new rule off and no overrides the function returns exactly today's value.
5. **Validator mirrors, once per rule.** Pair predicates are shared through `pairCosts` (the validator already calls it, `validate.ts:109–115`); run/window rules get a new `runsAndWindows(ctx, all, add)` section next to `weeklyHours` (`validate.ts:264`) scanning each doctor's Calls by date and reporting per-window overflow; `rollingHours` mirrors its model twin. Strict/Soft semantics are the standard tiers: Strict rules are broken only when a Slot would otherwise be empty (cover dominates), their weight is the give-way priority, and the validator's `strictCost` must equal the optimiser's stage-2 objective (`generate.ts:58–61` parity check; README "How it decides").
6. **Explanations.** Each rule gets a `RULES` title + one-line description (help text) and validator/pair messages in the engine's plain-English style, e.g. “Naji is on call as Day on 12 Mar, the Post-call Day after their Night Call on 11 Mar (Post-call off)”, “Naji has 5 nights in a row on Night (maximum 4)”, “Naji has 22 h rest between Night on 11 Mar and Day on 12 Mar (minimum 16 h after an overnight Call)”, “Naji has 78 h of Call in the 7 days to 18 Mar (maximum 72 h)”, “Naji works every day from 9 to 15 Mar (minimum 1 day off in each 7)”. Candidate notes gain the same reasons automatically through `pairCosts`/`callCosts` (`explain.ts:44–58`) — no `explain.ts` edit is expected; verify by test.
7. **Presets — editable starting points, never compliance.** Two new engine Presets (`packages/engine/src/presets.ts`, after `genericPreset`):
   - `emergencyThreeByEightPreset()`, id `emergency-3x8h`: three Slots (Morning `07:00+8`, Evening `15:00+8`, Night `23:00+8`; Night is overnight → Post-call Day next morning), grades = the generic three, `callGap.minDays 1`, `minRest.hours 10`, `maxCallsPerMonth.default 20`, `maxWeekendsPerMonth.default 8`, new rules **off**, weekend Sat+Sun.
   - `medicineTwelveHourPreset()`, id `medicine-2x12h`: two Slots (Day `08:00+12`, Night `20:00+12`), same rules posture (callGap 1, minRest 10, limits 16/8), new rules off.
   - The `Preset` interface gains `slots?: Slot[]` (preset-fixed ids like `er-morning`); `notes` on both must say, in the app's own words: **an editable starting point, not a compliance standard or certification; every rule value is the department's to set.** No England/ACGME/EU number is presented as a default requirement anywhere in the product UI (values inside `defaultRuleSettings` are inert because the rules are off, and the Rules rows show “Off” until the department turns them on).
   - Future rule packs (EU WTD, England TCS v14, ACGME general, ACGME EM) are **listed as data with citations in this plan only** (appendix A) and recommended for a later plan — Planner note 7.
8. **Rules-step surface (216a).** Eight new rows in `RulesStep.tsx`: `noQuickReturn` and `postCallOff` join the `rest` group; one new group `setup.rules.group.runs` ("Shift runs and hours") holds the three run caps, `rollingHours`, `dayOffPer7` and `maxShiftLength`. Parameter inputs reuse `NumberInput`; `dayOffPer7` gets a two-option select (`each-7` / `average-28`) with the difference stated in its hint. The maintenance test (`RulesStep.test.tsx:41–50`) then passes unchanged in intent — it iterates `RULES` — and gains interaction cases. Every label through `t()`; new `en.ts` keys only (Arabic strings remain later work per DECISIONS §26; engine messages stay English as today).
9. **Schema: one bump, in 216b, after 215.** All 216 fields are optional-additive (`rules.*` sub-objects and two optional `Slot` fields), so no data transformation is needed — but an old reader that opens a new backup with the new rules **on** would meet `RuleBreak.ruleId`s absent from its `RULES` record (`rules.ts:16` lookups), which is exactly what a version bump exists to prevent. Therefore 216b bumps `SCHEMA_VERSION` (`apps/web/src/state/types.ts:8`) and `DocumentStore.schemaVersion` (`apple/Evenrota/Store/DocumentStore.swift:40`) to **4 in the same plan**, with a pass-through `migrate()` step 3→4 that only *validates* the new optional fields' shapes (refusing malformed values with no write, exactly as 215 treats malformed counts) and inserts nothing. **Order against 215:** 215b owns 2→3; 216b owns 3→4 and starts only after 215b merges. If 215 is cancelled or deferred, 216b performs 2→4 itself and its report says so. Schema-3 readers must reject schema-4 backups through their existing newer-version guards (same proof shape as 215's; the future-version test fixture becomes v5). Web and Apple bump together; `migrate()` remains the single migration path (§44; Swift never rebuilds rules).

## Exact source scope and evidence

Every listed existing source file is a permitted edit at the cited anchor. Files labelled **verify only** are intentionally not edits.

### 216a source files

| File:line | Change |
|---|---|
| `packages/engine/src/types.ts:96–120,177–215,306–334` | `Slot.callGapMinDays?`, `Slot.maxConsecutiveNights?`; eight `RuleSettings` entries; eight `RuleId`s. |
| `packages/engine/src/rules.ts:16–175,177–199` | Eight `RULES` catalogue entries; eight `defaultRuleSettings` entries, all `strength: 'off'`. |
| `packages/engine/src/evaluate.ts:19–130,142–193,195–201` | `callCosts` entry for `maxShiftLength`; `pairCosts` entries for `postCallOff`, `noQuickReturn`, `restHoursAfter`, per-Slot `callGap`; `pairWindowDays` guarded extension. |
| `packages/engine/src/context.ts:119–143` | Helpers `isOvernight(slot, date)`, `isLongShift(slot, date, threshold)`, `effectiveGapDays(slotA, slotB)` next to `shift()`/`countsAsCall()`. |
| **new** `packages/engine/src/runs.ts` | Pure run/window computation shared by model and validator: dates-of-run classification, window enumeration, per-window overflow — no solver imports. |
| `packages/engine/src/model.ts:124–127,146–193,315–353` | Call `addRunRules`; new `addRunRules` + `addRollingHours` (weeklyHours pattern); no change inside `addPairRules` itself. |
| `packages/engine/src/validate.ts:101–116,264–296` | Pair mirror comes free via `pairCosts`; new `runsAndWindows` + `rollingHours` validator twins. |
| `packages/engine/src/check.ts:22–51` | Parameter sanity for the new rules (max ≥ 1, hours > 0, windowHours ≥ 24 and a whole number of days, override ≥ 1, `callGapMinDays` ≥ 1) as setup problems; nothing new fires when the rules are off. |
| `packages/engine/README.md` ("To add a rule", "How it decides") , `CONTEXT.md` (glossary: Run, Long Shift, Quick Return, Post-call off), `docs/spec.md` §3–4 | Document the eight rules, the per-Slot gap override's min-semantics, and the presets' "starting point" wording. |
| `apps/web/src/features/setup/RulesStep.tsx:11–34,156+` | Eight rows, one new group, parameter inputs, `dayOffPer7` mode select; the "17 configurable rules" comment at `:11` becomes 25. |
| `apps/web/src/i18n/en.ts` (near the existing `setup.rules.*` block ~537) | New label keys and the group label; no changes to existing strings. |
| `plans/README.md` (phase table), `plans/DECISIONS.md` (append after the actual next free entry) | Register both runs and the settled semantics (items 3, 7, 9). |
| **new** `plans/reports/216a.md` | P23 report and evidence. |

`packages/engine/src/generate.ts`, `explain.ts`, `fairness.ts`, `presets.ts`, `lp.ts`, `solver.ts` are **verify only** in 216a (generate and explain must pick the new rules up with zero edits — a test proves it; presets move in 216b). `apps/web/src/features/setup/ops.ts` needs **no edit**: `patchRule` (`ops.ts:555–562`) is generic over `RuleSettings`.

### 216b source files

| File:line | Change |
|---|---|
| `packages/engine/src/presets.ts:100+`, `packages/engine/src/index.ts:5` | Two new Preset functions with `slots`, exported; `Preset.slots?: Slot[]` type. |
| `apps/web/src/features/setup/ops.ts:445–495` (`slotFromForm`) + SlotForm input type | Optional `callGapMinDays` / `maxConsecutiveNights` drafts (same backward-compatible pattern 215 uses for counts): omitted set = unchanged; empty enabled input = refusal `{ error: 'rules-override', … }`; saving defaults omits the keys. |
| `apps/web/src/features/setup/SlotForm.tsx` (rest group) | A "Call Gap for this Slot" number input (placeholder = the global) and "Maximum consecutive nights in this Slot" (placeholder = the global cap), with the min-semantics hint from Contract item 3. |
| `apps/web/src/features/setup/SlotsStep.tsx:44–112` | Summary text for overrides, e.g. “Night · gap 3 · ≤ 4 nights”. |
| `apps/web/src/features/setup/DepartmentStep.tsx:30–90`, `apps/web/src/state/factory.ts:13–70` | Preset picker lists the two new Presets (with the starting-point label); `newDepartmentRecord` widens its `presetId` union and seeds `department.slots` from `Preset.slots` when present; `presetLeaveEntitlements`/`presetName` extended. |
| `apps/web/src/state/types.ts:8`, `persistence.ts:181–209` | `SCHEMA_VERSION = 4`; `migrate()` validates the new optional fields (rules sub-objects and Slot overrides) and refuses malformed values with no write. |
| `apps/web/src/state/backup.ts`, `backup.test.ts`, `persistence.test.ts` | Schema-4 semantics documented; new/old/future-version tests per Contract item 9 (future fixture v5; new valid fixture `backup-v4-rules.json`). |
| `apple/Evenrota/Store/DocumentStore.swift:39–40`, `BackupFile.swift:4,44–45,82–86` | `schemaVersion = 4`; comments and guards (no Swift migration — the core's `migrate` kind does it, `apple/core/entry.ts:55–57`). |
| `apple/scripts/make-backup-goldens.mts` (future fixture), `make-setup-goldens.mts` | Regenerate schema-dependent goldens only; the three engine reference fixtures stay byte-identical. |
| `apple/core/setup.ts` (verify only), `apple/core/protocol.ts` (verify only) | No new kinds: rules ride inside department JSON through the existing kinds (`protocol.ts:15–25`); confirm `reapplyPreset`/`presetFor` pick up the new Presets through the shared `ops.ts`. |
| `plans/206b-apple-setup-2.md`, `plans/207-apple-rota-import.md` (planner-owned) | Contract notes for the unbuilt Apple Rules/Slots screens: the eight rows, the per-Slot overrides and the two Presets must appear there through the core. |
| **new** `plans/reports/216b.md` | P23 report and evidence. |

## Steps: 216a — engine rules and Rules rows

### Step 1: freeze the default path before any edit

Capture a BASE-produced golden of the complete DMC behaviour with **default settings**, exactly the way 215a's Step 1 does (a `make-*-default-golden.mts` capture run before the change, `--check` after; elapsed `seconds` frozen through a solver wrapper; validation compared whole). If 215a has merged, **extend its golden harness** (`make-staffing-default-golden.mts`) with the 216 cases instead of adding a second script; if it has not, add `packages/engine/test/make-rules-default-golden.mts` + `fixtures/rules-default-golden.json` and let the planner merge the harnesses at rebase. The golden covers April DMC generation (no seed, seed 1), the July reference inputs, published-May validation with April history, and small cases with pins. The three Apple reference fixtures and `dmc-gs.ts` are read-only inputs, never regenerated.

Keep these existing proofs unchanged: `regressions.test.ts:69,89,101` (structure substitution; April fill; real published rota), `generate.test.ts:47,72,110,119,143,171,183,200` (fair fill, seeds, weekend limit, priorities, strict-only-as-needed, pins, regeneration, blocks), `fairness.test.ts` block-crossing parity, `apple/EvenrotaTests/ReferenceTests.swift:10,14,19`.

### Step 2: types, catalogue, defaults — all off

Add the eight `RuleId`s, `RULES` entries and `defaultRuleSettings` entries (Contract 1), the two optional `Slot` fields, and the `context.ts` helpers. Typecheck; run the full engine suite and the web suite — the only expected failure is `RulesStep.test.tsx`'s maintenance test ("a row for every non-structural rule"), which Step 6 turns green. Nothing else may change.

### Step 3: pair rules in evaluate.ts (predicate first, tests first)

Write failing tests in `packages/engine/test/rules.test.ts` (per README "To add a rule") for each pair predicate: `postCallOff`, `noQuickReturn` (both directions), `restHoursAfter` (single night; after a 4-night run; next-night exemption), per-Slot `callGap` (min semantics; global unchanged when no overrides). Then implement in `pairCosts` with `strength !== 'off'` guards, and extend `pairWindowDays` (guarded). Re-run: default-path golden must be byte-identical (the guards prove inertness).

### Step 4: run caps, day-off windows, rolling hours

Failing tests first (`rules.test.ts` + a new `packages/engine/test/runs.test.ts` for window enumeration edge cases: month boundaries, history-fed runs, `weekdays`-gapped Slots — a run needs *consecutive worked dates*, so a Slot that does not run on Sundays breaks runs naturally). Implement `runs.ts`, `addRunRules` + `addRollingHours` in `model.ts`, and the validator twins in `validate.ts`. Parity: for every new rule configuration in the tests, `generate`'s stage-2 objective must equal the validator's `strictCost` (the `generate.ts:58–61` internal check plus explicit assertions). Bench (`npm run bench`): with every new rule off, timings within noise of BASE; with a realistic shift department (8 doctors × 3 Slots, caps on), report the solve times — a blow-up beyond ~3× BASE is a STOP (solver risk), not something to tune away silently.

### Step 5: `maxShiftLength` via callCosts; setup checks

Failing test, then the `callCosts` entry (Contract 1) and the `check.ts` parameter sanity (Contract, check.ts row). Verify a Hard-strength `maxShiftLength` empties only the offending Slot-dates with the existing "cannot fill" candidate machinery (no new code).

### Step 6: Rules rows, strings, maintenance test green

Add the eight rows, the `runs` group and the `en.ts` keys (Contract 8). The maintenance test passes again; add interaction cases (strength change persists; cap input writes `max`; `dayOffPer7` mode select; every row shows Off by default). Gate n (axe) on the Rules screen light+dark; gate m (`tokens:check`) untouched.

### Step 7: acceptance scenarios as engine tests (invented data only)

New `packages/engine/test/shiftrules.test.ts` with the six scenarios from the brief (see Tests). Then docs (README/CONTEXT/spec), register the runs, write `plans/reports/216a.md`, and stop. No Slot-form controls, no presets, no schema change yet.

## Steps: 216b — Slot overrides, Presets, schema 4, Apple

### Step 1: per-Slot overrides in the Slot form

`slotFromForm` + `SlotForm` + `SlotsStep` per the source table: placeholders show the inherited global; the min-semantics hint from Contract 3; refusals consume no id and write nothing; keys omitted at defaults. Existing Slot JSON serialises byte-identically when the overrides are untouched (`ops.characterisation.test.tsx` stays green).

### Step 2: the two Presets

Engine preset functions + `Preset.slots` + index exports; web picker, factory seeding, `presetName`/`presetLeaveEntitlements`. UI labelling gate: the picker shows both as "editable starting point — not a compliance standard"; the preset notes render in DepartmentStep's existing notes list (`DepartmentStep.tsx:82–90`). A fresh `emergency-3x8h` department generates a month with zero Strict breaks using only preset values (callGap 1 etc.) — an e2e journey proves the Slots arrived and generate.

### Step 3: schema 4 in web and Apple together

Contract item 9: bump both constants, add the validating pass-through migration, new/old/future-version tests (future fixture v5; valid `backup-v4-rules.json` with rules on and a Slot override; schema-3 reader rejection harness frozen at BASE), regenerate only schema-dependent goldens. The three engine references stay byte-identical.

### Step 4: Apple gates and contract notes

Rebuild the core (the engine change rides along); run gates g–h (no new Swift screens; storage/backup/reference/setup-parity suites); i–j justified N/A for screens with the existing settings/backup screens re-verified; k–l per the standing simulator substitutes (§42/§43). Append the contract notes to the unbuilt 206b/207 plans (planner-owned text, no phantom Swift).

### Step 5: full gates, self-review, report

Whole-diff review; the assumption search (below); every gate a–f (+m–n) with evidence; `plans/reports/216b.md`; stop for planner verification. No push, no merge.

## Tests and gates

### Exact test/fixture scope

**216a:** `packages/engine/test/rules.test.ts` (predicate units), **new** `runs.test.ts`, **new** `shiftrules.test.ts` (scenarios), `generate.test.ts` (parity + optimiser behaviour for caps: the 5th-night case must *empty the Slot or move the night*, never buy a soft preference), `regressions.test.ts` (unchanged pins), the golden script/fixture per Step 1, `apps/web/src/features/setup/RulesStep.test.tsx` (maintenance + interactions). `dmc-gs.ts` and `apple/EvenrotaTests/Fixtures/reference-{none,1,arabic-none}.json` are read-only.

**216b:** `apps/web/src/features/setup/SlotForm.test.tsx`, `SlotsStep.test.tsx`, `ops.test.ts` (+ characterisation snapshot verify-only), `DepartmentStep.test.tsx`, `state/factory.test.ts`, `state/persistence.test.ts`, `state/backup.test.ts`, **new** `apps/web/e2e/shift-presets.spec.ts` (create → generate → publish journey for both presets), `apple/EvenrotaTests/{BackupFileTests,DocumentStoreTests,RoundTripTests,SetupParityTests,ReferenceTests}.swift` (schema constants and references), `apple/scripts/make-backup-goldens.mts` outputs.

### Required cases (invented data only)

- **Default-off byte gate:** default-path golden byte-identical (generation with frozen-clock wrapper, validation whole, LP bytes for count-1… the DMC model); all three Apple references unchanged; `pairWindowDays` returns today's value with the new rules off.
- **Run caps:** 5th consecutive night with cap 4 and one eligible doctor → 4 nights + 1 empty Slot whose message/candidates name `maxConsecutiveNights`; with two doctors the 5th night goes to the second doctor; **no Soft rule repairs it** (fairness/weekend-block weights cannot buy a 5th night). Long-shift runs with an 11 h and a 10 h Slot (only >10 counts). Working-day runs across two Slots and across a `weekdays` gap; run crossing the month start on supplied history.
- **Rest after a single night:** night ends 08:00; duty starting 22 h later breaks a 46 h `restHoursAfter`; 47 h passes; a night on the next date is exempt from the 46 h rule (and obeys `minRest`).
- **Directional quick return:** `noQuickReturn.hours = 30`, `minRest = 8`: night→day with 28 h rest breaks; day→night with 28 h rest does not (and no other break fires); night→next-night is not `noQuickReturn`'s case.
- **`postCallOff`:** a Call on the Post-call Day breaks; the same pair is *not* reported as a separate `minRest` break when rest ≥ minRest (rules are independent; both can fire on one pair when both are broken — assert the exact units).
- **Per-Slot gap:** Q-call Slot (`callGapMinDays 3`, 24 h) + Day Slot (8 h, global gap 1): Q on d and d+3 allowed, Q on d and d+2 breaks (message names the Q Slot); Day daily for the same doctor allowed; surgical default (global 3, no overrides) unchanged.
- **`dayOffPer7` variants:** a rota with 7 consecutive worked days inside 24 worked-in-28 breaks `each-7` but not `average-28`; prove that `each-7` implies `average-28` by summing four disjoint 7-date occupied-union windows inside any 28 dates (user-approved implication proof, 2026-10-13). ~~a rota with no 7-day run but 25 worked days in 28 breaks `average-28` but not `each-7`~~ (struck by the planner, 2026-10-12: impossible, because `each-7` implies `average-28`; DECISIONS §58).
- **`rollingHours`:** 72/168 with 12 h shifts: six shifts in the window pass, seven break (84 h); window slides (the same Calls pass when the window ends two days earlier).
- **`maxShiftLength`:** a 26 h Slot with the limit at 24: Strict prices one unit per Call; Hard makes the Slot unfillable with candidates naming the rule; setup warning from `check.ts` still fires.
- **Parity:** for every scenario above solved through `generate`, validator `strictCost` equals the optimiser's stage-2 objective, and the "Internal check failed" warning never appears.
- **Infeasibility explanation:** a tight department (strict caps + leave) where a Slot-date cannot be filled: the empty-Slot message names the rule via candidates, and `whatWouldItTake` returns `addedBreaks` naming the conflicting rule plus `newlyEmpty` naming the Slot-dates (assert on message content).
- **Presets (216b):** both presets create the documented Slots/hours/rules; notes render with the starting-point wording; a month generates with zero Strict breaks; editing a preset value persists; an old backup round-trips; schema old/new/future/corrupt cases per Contract 9.

### Gates

| Gate | 216a | 216b |
|---|---|---|
| **a removal/zero** | Rule off ⇒ field inert; cap inputs refuse ≤ 0 (check.ts); removing an override restores inheritance. | Preset department with no doctors; overrides cleared to absent; deleting a preset Slot keeps history (§50(i)). |
| **b Arabic** | Arabic-named fixture month with caps on; messages intact. | Arabic Slot names with overrides; `?dir=rtl` walk of Rules/Slots/Department picker. |
| **c time zones** | Full engine suite under `TZ=America/New_York` and `TZ=Asia/Riyadh`; overnight classification and windows unchanged. | Same for preset journeys and backup round-trips. |
| **d web build** | Before/after sizes; STOP per §48 budget (>5 kB gzip main, >50 kB new chunk). | Same. |
| **e real files** | Planner-local: DMC regressions + golden replay, counts only. | Planner-local: real April–June import unchanged (455 Calls, 5 Slots), old backup restores, counts only. |
| **f privacy** | Cloud `check:privacy` output; planner runs full dictionary/ref/history. | Same for `plan/216b-…`. |
| **m tokens** | `tokens:check` unchanged. | Same. |
| **n axe** | Rules screen light/dark with the eight new rows, 0 violations. | SlotForm/Department picker/SlotsStep light/dark/RTL, 0 violations. |
| **g–l Apple** | N/A in 216a (no Swift edit; core rebuild verified by references staying identical). | g: build both schema readers, no new warnings. h: storage/backup/reference/setup suites, iPhone+iPad. i–j: no new screens; existing settings/backup screens re-verified. k–l: per §42/§43 simulator substitutes. |

Standard commands as in P23 (`npm run typecheck`, `npm test`, both TZ engine runs, `lint:rtl`, `build`, `tokens:check`, `e2e` both browsers, `check:privacy`; Apple scripts per 215's list).

**REAL-FILE STEPS FOR THE PLANNER (216b):** import the real April–June files into a fresh department exactly as 215 specifies and assert nothing 216 changed (5 Slots, 43 Doctors, 455 Calls; no new rule fields written); generate the committed April and July inputs and compare the complete frozen-clock output against the local BASE proof; restore a real backup taken before 216 in the new build and re-export it, asserting the department JSON differs only by the schemaVersion. Counts only, nothing raw into tracked paths.

## Done criteria

- **216a:** eight rules live in engine + validator with parity proven; all default `off`; default-path golden, DMC regressions and the three Apple references byte-identical; Rules rows and strings shipped; maintenance test green; scenario suite green; docs and DECISIONS updated; no preset, Slot-override or schema change shipped.
- **216b:** per-Slot overrides and both Presets shipped with the starting-point labelling; schema 4 bumped in web and Apple together with pass-through validation, old-reader rejection proven both ways, references byte-identical; Apple gates g–h run, i–l justified; unbuilt Apple plans' contracts annotated.
- Gates reported with actual evidence or reasoned N/A; mutation checks below restored afterwards.
- **Mutation checks (restore every one):** (1) drop the `strength !== 'off'` guard on one pair predicate → default golden fails; (2) make `pairWindowDays` ignore `restHoursAfter` → 46 h-after-run test fails on a far pair; (3) count `each-7` on aligned calendar weeks instead of sliding windows → the EM-variant distinguishing test fails; (4) use `max` instead of `min` for the per-Slot gap → the Q-call/daily-shifts scenario fails; (5) let the Soft stage buy a 5th night (weight the cap at soft with weekend-block dominance) → the no-repair scenario fails; (6) skip `runsAndWindows` in the validator → parity test fails; (7) revert the schema bump in either platform → the old-reader/round-trip tests fail; (8) label a preset "compliant" → the wording gate (plan review) fails.

## STOP conditions

- Drift greps disagree, or 215/206b/207/209/210 merged first changing a listed contract (especially `RulesStep.tsx`, `slotFromForm`, `patchRule`, the schema files or `presetFor`).
- Any default-path byte proof fails (golden, LP bytes, DMC regressions, Apple references). An equally-good reshuffle is a failure, not a pass; a time-limited reference run is not byte evidence.
- Optimiser/validator Strict parity breaks on any new-rule configuration, or the "Internal check failed" warning appears.
- Solver risk: with the new rules on, a realistic shift department exceeds ~3× BASE solve time or any stage stops being optimal on the DMC-sized bench — route to the planner with measurements (relates to DECISIONS §47).
- Any need to change `Call`, fairness measures, the three-stage order, HiGHS/wasm, `lp.ts` semantics, one-Call-per-day, or existing rule defaults; any preset value presented as a compliance standard.
- Schema collision with 215 unresolved (both trying to own the same bump), or a schema-3 reader can silently open a schema-4 backup with new rules on.
- A product choice this plan defers (Planner notes 1–8) is needed mid-run to proceed — route it, do not guess.

## Planner decisions (2026-10-12, binding on both runs)

### Round 2: T1, L and A1 (binding, 2026-10-12)

- **T1:** the new 216b Preset generation proofs call the real solver and therefore use the repository's existing real-solver timeout constant `T` (60,000 ms), shared with the generate tests. This corrects new tests that silently inherited Vitest's 5 s default; it does not loosen an existing test. Planner evidence: at 09:06, load 114, `TZ=Asia/Riyadh npx vitest run packages/engine/test/presets.test.ts` passed both tests on the commit `82186a3`.
- **L:** read `uptime` before every frozen replay. If 1-minute load exceeds 20, poll every 60 s for at most 20 min until it is at most 20. Record the load beside every result. At load at most 20, a non-optimal/time-limit failure may be rerun once; a second such failure is STOP. Never regenerate frozen artifacts.
- **A1:** only targeted Apple classes touched by 216b (Rules rows and B coverage, Slots/form, schema-4 backup/migration/DocumentStore, and other changed behavior) on `iPhone SE (3rd generation)@26.0` and `iPhone 17 Pro Max@27.0`, using `lockf -k "/Users/faisal/Rota app/.claude/worktrees/.simulator.lock" ./apple/scripts/test.sh --device "<Name@OS>" --only <Target/Class>` with repeated `--only`. The planner runs the full four-device matrix on phase-2 after merging. Do not cancel a queued run. Finish the report while waiting and poll until completion. If nearing the budget, leave it queued under `nohup` with a done-marker, commit WIP with exact log/marker paths and remaining commands, then end. No unrecorded run may remain in flight.

I spot-checked this draft against phase-2 `6e469df`, and its citations hold:
- `addWeeklyHours` (`model.ts:315`) and `addPairRules` (`model.ts:146`);
- `pairCosts` (`evaluate.ts:142`) and `pairWindowDays` (`evaluate.ts:195`);
- the validator's pair loop (`validate.ts:113`);
- overnight = `postCallDate`, set when a shift ends after midnight (`context.ts:140`);
- schema 2 in both the web and Apple.

**Answers to the notes below:**
- **Notes 1, 2, 5, 6 and 8: accepted as written.**
- **Note 3:** the min (loosen-only) semantics are confirmed.
- **Note 4:** the order 215a → 216a → 215b → 216b is confirmed. 215 owns the schema bump 2→3 and 216 owns 3→4.
- **Note 7: rule packs become plan 222, not 220.** 220 is already taken by call types (in-house vs home, primary vs backup), and 221 by fairness measures, in the every-specialty roadmap.

**New rulings:**

**A. A day off means a free day, not just a date with no Call (`dayOffPer7`).**
- A date counts as off only if it has no Call **and** it is not the `postCallDate` of an overnight Call on the previous date.
- The morning after a night shift isn't a free day under any of the cited frameworks.
- Add a test: Night shifts on 1, 3 and 5 Mar each create a Post-call date of 2, 4 and 6 Mar. In `each-7` mode the run 1–7 Mar needs a free date beyond those.
- `maxConsecutiveDays` keeps counting a duty on its start date.

**B. Apple's Rules step is built (plan 206b, merged 2026-10-12).** `apple/Evenrota/Setup/RulesStepView.swift` hard-codes its groups and each rule's parameter controls. So:
- **216a** must keep the Apple build and its tests green.
  - If a setup golden or an Apple test pins the rules catalogue, regenerate it or update it in 216a, and record the bytes.
  - On Apple the new rules may simply not appear until 216b. They must not crash the app or the parity test.
- **216b** adds:
  - the eight Apple Rules rows, in the same groups and with the same parameter controls as the web (`dayOffPer7`'s mode is a picker);
  - the two Slot-form overrides on Apple's Slot form, through `slotFromForm`;
  - a coverage test that fails when a `RULES` id has no Apple row.

  No rule logic lives in Swift (§44).

**C. Presets' weekend.** Both new Presets copy `genericPreset`'s `weekendDays`, not a hard-coded Saturday and Sunday. The department changes it in step 1, as today.

**D. Merging with 215.** 215a is being built now, on `plan/215a-slot-staffing-engine`. 216a starts from phase-2 only after 215a is merged, so the two engine runs never conflict.

**Schema (planner, 2026-10-12):** plan 217's ruling S supersedes the fixed "4" in Contract 9. 216b takes the next free number on phase-2 when its builder starts.

### Round 3: A2, B1 and P1 (binding, 2026-10-12)

- **A2:** `make-reference.mts --check` failed only because four generated *inputs* embed the department and schema number. The planner regenerated them (commit after `4c933ac`): `fixture-july`, `fixture-july-arabic` and `fixture-staffing` gain only the eight off-default rule objects, and `golden-migrated` changes only `schemaVersion` 3 → 4, proved by parsed equality. The five solver `reference-*.json` files are byte-unchanged; `--check` now reports all nine current. Rule for any further run: these four inputs may be regenerated under the same parsed proof; a change to any `reference-*.json` is still a STOP.
- **B1:** authorised as proposed. The `department.rules` container check is new in 216b (phase-2 has none). Permit an absent container; when present it must be a record and every present key is validated as now; malformed present containers and malformed keys are still refused; never insert defaults on load. The committed red test must turn green, and add one test that an absent container round-trips without gaining keys. Mutation: restore the required-container check and show the new test fails.
- **P1:** the privacy gate for this plan is `npm run check:privacy -- --ref plan/216b-shift-duty-app` (0 hits). Hits elsewhere in global history belong to other unmerged branches (the import goldens are plan 207's, fixed before 207 merges) and are not 216b's to fix.
- **M1:** first merge local `phase-2` (`150ebd0`: 217a, 218a, 222a) into this branch with `--no-ff`, keeping both sides of every conflict. Take the next free DECISIONS section after phase-2's §66 and renumber your own sections to follow it; reference the new numbers from your report. If a conflict is not a both-sides union, STOP and describe it.

### Round 4: C1 and C2 (binding, 2026-10-12)

- **C1:** the planner applied the proposed fix (`52266d5`): `SetupNumber` is now `nonisolated enum`, because its two functions are pure and `SlotFormFields` was already nonisolated. Its formatting behaviour is unchanged.
- **C2 (standing authority for the rest of 216b):** a compile error, warning or type error in code this plan added may be fixed directly, without a STOP, when the fix does not change runtime behaviour, any byte output or a test's assertion. Examples: an isolation annotation, a missing import, a type annotation. Record each one in the report under "Mechanical fixes". STOP only for a behaviour or contract contradiction, or a frozen-output change.

### Round 5: S1 (binding, 2026-10-12)

- **S1:** the counterexample at `33b5b74` is a validator bug, not a contract question. `String(r.strength)` let `["off"]` pass as `"off"`. The planner made the check `typeof r.strength === 'string'` before the membership test. This refuses only malformed data that was never valid, and every well-formed document behaves as before. Sol's 16 committed regression cases fail without the fix and pass with it (23/23 in `shift-migration.test.ts`).

### E. Night-run recovery (binding planner ruling, 2026-10-12)

Replaces Contract 4's pure pair predicate for recovery only. A night a on d starts recovery only when the same doctor has no overnight Call on d+1. For each later conflicting candidate b (except a next-date overnight Call), emit `x_a + x_b - N_{d+1} <= 1 + s`, with one priced unit per pair. N is the sum of next-date overnight candidates, fixed/history Calls included as constants; no indicator variables. Validator checks run ends and names the last night. Rule-off emits no rows. Test nights 1-4 March, [1,3], and a continuation in history across the month boundary. Description says "after the last night of a run".

### F. Occupied dates (binding planner ruling, 2026-10-12)

Replaces Contract 4's additive day-off formulation, preserving ruling A. Only when dayOffPer7 is on, create continuous o_d in [0,1] separately constrained by `o_d >= S_d` and `o_d >= N_{d-1}`, including fixed/history constants. Window sums are <=6+s over 7 dates or <=24+s over 28 dates. With binary one-Call-per-date sums, the minimum feasible value is the occupied-date union; priced overflow has the same optimum as validation (o may remain above its lower bound in a zero-cost window without changing that optimum). Validator uses Call-on-d OR overnight-Call-on-d-1. Test nights 1-4 (occupied 1-5, two free dates) and nights 1,3,5, plus explicit continuous-variable optimum parity. Other run caps count Calls additively.

### H. Mechanical refresh and old-document tolerance (binding planner ruling, 2026-10-12)

Exactly the two web characterisation snapshot files, the stale setup golden (`npx tsx apple/scripts/make-setup-goldens.mts`) and ten stale backup goldens (normal `npx tsx apple/scripts/make-backup-goldens.mts` regeneration) may change only by adding the eight off-default rule objects. Prove parsed equality against previous content after removing those eight keys, record it in the report, and commit regeneration separately. Replay frozen staffing/rules engine goldens and three Apple references with `--check`; never regenerate them.

Old v1/v2 backups and stored departments have no eight-rule entries. Without a schema bump, every engine read (model/evaluate/validate/explain/check/pairWindowDays) and RulesStep read uses a tolerant accessor: absence is the off default. Optional Slot overrides also tolerate absence. Test missing-key complete frozen generation/validation equality, v1/v2 web parse/migrate generation, eight Off rows, and enabling one rule writing only its key through shared `patchRule`. Mutate to a direct non-tolerant read and prove the missing-key byte test fails.

### I. Day-off implication proof (user confirmation, 2026-10-13)

The user selected “Use implication proof”. Replace only the impossible reverse acceptance case with the proof that four disjoint each-7 windows permit at most `4 × 6 = 24` occupied dates in any 28-date window. Occupancy remains the Call-or-recovery union from A/F. Retain the valid distinguishing case that passes average-28 but fails each-7. This confirms the planner's existing §58 resolution; no rule, golden or schema semantics change.

## Planner notes and open questions

1. **Rest after long-shift/day runs (48 h after 4 long shifts / 7 days) is deferred.** It needs run-end indicator variables in the model (`r_d ≥ Σ_{window} x − (cap−1)`, `r_d ≤ x_d`, then pair rows `r_d + x + x′ ≤ 2 + slack`) against a direct validator scan — buildable, but the highest-risk LP piece in the family and only the England pack needs it. Recommend implementing it with the England pack plan (note 7), reusing `runs.ts`. Say so if you want it in 216c instead.
2. **`noQuickReturn` covers exactly one direction: overnight → non-overnight.** A "late start → morning" quick-return ban (e.g. after any duty starting ≥ 15:00) would need a start-time class; with no shift codes (plan 217) the class would be a configured clock threshold. Recommend leaving to 217 unless a department asks; the hook is one more pair predicate.
3. **Per-Slot Call Gap uses min (loosen-only) semantics** — the pair is governed by the looser Slot. This matches the stated use case (gap the 24 h Q-call; run daily shifts) and keeps "tighten one Slot" expressible as global-tighten + loosen-others, but it is a semantics choice: confirm, or switch to "the later Call's Slot governs" (breaks the day→Q case) / "max" (breaks the headline scenario).
4. **Schema order with 215:** default 215a → 216a → 215b → 216b (215 owns 2→3, 216 owns 3→4). If the planner flips 216b first, 216b takes 3 and rewrites 215b's bump — decide before assigning, not mid-run.
5. **`dayOffPer7` windows are sliding (any 7 consecutive dates).** ACGME-EM's "each seven-day period" is read as every such window; an alternative reading anchors to roster weeks. The sliding reading is the strict one and matches "independently of a 4-week average"; confirm.
6. **`maxShiftLength` shares `maxContinuousHours.hours`.** One number drives both the setup warning and the rule. Alternative: its own `hours` field — rejected to avoid two "longest shift" numbers; confirm.
7. **Rule packs (EU WTD, England TCS v14, ACGME general, ACGME EM) belong in a later plan**, recommended number 220+. They need scoped/versioned pack selection with citations (REPORT capability item 3), England provisions 216 does not model (non-resident call, disrupted-rest responses, breaks, 8-week notice), and note 1's indicator work. 216 ships the *rules*; the pack plan ships curated *values* with citations. Appendix A holds the data so the plan exists on paper now.
8. **Protected recovery beyond the rule** — a stored, visible per-doctor recovery state (capability item 16: "changes propagate into adjacent assignments") is not in 216; `postCallOff` is the enforcement, and the rota UI already shows Post-call derivation. If the owner wants a first-class calendar state, that is a small follow-up on the validator output, not new engine semantics.
9. **Web `presetId` widening** touches the persisted union type only at the TS level (stored values are strings); confirm no consumer switches exhaustively on it (verify in 216b Step 2; `DepartmentStep.tsx:30–31` is the only display switch found).

**Appendix A — future rule packs as data (NOT implemented in 216; citations from REPORT Part A):**

| Pack | Key provisions (as data) | Source |
|---|---|---|
| EU WTD | 48 h/week average incl. overtime; 11 h continuous daily rest; 24 h weekly (+daily); break >6 h; 4 weeks paid leave; night-work limits | European Commission, Working Time Directive page [R01] |
| England TCS 2016 v14 (June 2026) | 48 h avg; 72 h in any rolling 168 h; 13 h max shift; 11 h rest; max 4 consecutive nights + 46 h rest (even after a single night); 4 long shifts (>10 h) + 48 h; 7 consecutive days + 48 h; locally agreed exceptions (5 long / 8 days); 1:3 weekends aim, 1:2 exception ceiling; separate non-resident call provisions | NHS Employers TCS Schedule 3, v14 [R02] |
| ACGME general (July 2026) | 80 h/week averaged over 4 weeks incl. moonlighting; ≤24 h continuous + ≤4 h transition; 14 h off after 24 h in-house; 1 day free in 7 averaged over 4 weeks; in-house call ≤ every third night averaged over 4 weeks; 8 h between periods as "should" | ACGME CPR residency 2026 [R07] |
| ACGME EM overlay (July 2026) | ≤12 h continuous scheduled clinical hours; equivalent scheduled time off; ≤60 h scheduled patient-care / ≤72 h total per week; one continuous 24 h free in **each** 7-day period (no averaging) | ACGME EM 2026, §6.17 + FAQs [R08] |

None of these numbers may appear in the product UI as defaults or compliance claims before that later plan.

**Design-law re-check for this draft:** the plan adds functional rule controls and preset entries using the existing accessible primitives (Field, NumberInput, select, Table rows); no landing-page work, no palette/type/mark change, no icon tiles, pills, glow or decorative elements; existing wording style and normal sentence case; all new strings through `t()`; RTL safety inherited from logical CSS and the `?dir=rtl` walks; full point-by-point rendered review remains the builder's Step-7/Step-5 duty.
