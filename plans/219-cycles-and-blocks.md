# Plan 219: Repeating cycles and blocks beyond Night Float — 7-on/7-off, on/off weeks, Q-call rhythms, phase offsets

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. **This draft is two sequential builder runs, 219a and 219b, not permission to execute both in one run.** The planner assigns exactly one. Branches: `plan/219a-cycles-engine`, then `plan/219b-cycles-app-schema`, each from `phase-2` in a planner-created isolated worktree; 219b starts only after 219a is merged. Record `BASE=$(git rev-parse HEAD)` first. Commit after each numbered step. **Do not push, merge, open a PR, or modify the audited worktree.** Engine changes are expressly in scope for these plans, overriding P23's generic engine-change STOP for this feature only.
>
> **Where you run:** engine/web implementation and their complete tests in the cloud per DECISIONS §28; Apple builds and gates g–l on the owner's Mac, one simulator at a time, all shut down afterwards. Gate e and the full privacy dictionary/ref/history checks are planner-local. Never open `~/Downloads`, `*.names.local.ts`, or `rota-backup-*.json` in either builder run. This planning session read the repository only and writes this file outside git.
>
> **Scope:** exact files are listed below. 219a adds the engine semantics: `Slot.cycle` (an anchored repeating cycle on any Slot), the three rules that police it (`cycleBlock`, `cycleRest`, `cycleRhythm`), per-person phase offsets, cross-month continuity through history, and per-block fairness counting. 219b adds the Slot-form UI, the Apple Slots screen through the core, and the backup schema bump per ruling S. **Every new behaviour is inert unless a Slot has a cycle configured; with no cycles configured the DMC surgical output, the complete validation payload and the LP bytes stay byte-identical (a hard gate, below).** The existing Night Float fields (`types.ts:82–93`, `:119`) are **not moved, renamed or re-typed** — cycles sit alongside them (audit Gap 6: "do not move the existing fields, add alongside"). No new dependencies, no solver change, no staffing counts (215), no new duty rules (216), no shift codes or person-grid import (217), no FTE/day-work hours (218), no fairness measures beyond `total` (221).

**Read first:** the outside-git `../_research/2026-10-12/ENGINE-AUDIT.md` (§1.4 history; §2 row c — 7-on/7-off today is "Partly" and only via Night Float distortion; §3 **Gap 6** — first-class block schedules; §4 the "219" entry and its 216 dependency), `../_research/2026-10-12/REPORT.md` (§"Internal medicine and hospitalists", lines 41–49: Duke staffing, the 7-on/7-off evidence and the continuity requirement; line 29 — LTFT doctors at 60/60/80 % sharing two slots "with different start lines in a rolling template"; line 65 — "a Q6 cycle must not restart on the first of every month"; line 136 — the IM row's 14-day seven-on/off cycle; line 165 — the NHS week-number rolling-template layout family: "Week 1 is a cycle index, not January week 1; staff can enter the same template at different lines"; line 196 — capability item 6 "Independent recurring cycles and training blocks … with per-person phase offsets"; line 217 — the Q6-across-a-month-boundary acceptance scenario), `../_research/2026-10-12/ROADMAP-every-specialty.md` (plan-219 row and the four standing gates), `plans/216-shift-duty-rules.md` and `plans/217-shift-codes-grid-import.md` with their **Planner decisions (binding; especially rulings A–H, S, T, U)**, `plans/reports/215a.md` and `plans/reports/216a.md` (the frozen-golden harness, its `--rules`/`--legacy` variants, and the ruling-H regeneration proof), `plans/218-duty-hours-fte.md` and `plans/220-call-types.md` (merge-order siblings), P23, DECISIONS (particularly §22, §28, §44, §45, §48–58), `plans/README.md`, `CONTEXT.md`, `docs/spec.md`, `packages/engine/README.md` ("To add a rule", "How it decides"), `plans/019-design-system.md`.

## Drift check

Audited 2026-10-12: branch `phase-2`, HEAD `3fec6f0` ("Merge plan 216a…"), clean working tree; **215a, 206b and 216a merged; 215b, 216b, 217 and 218 are written, not built** — both schema constants are still **2** (`apps/web/src/state/types.ts:8`, `apple/Evenrota/Store/DocumentStore.swift:40`) and `plans/README.md` registers 218 as TODO at `:122` with **no 219 row yet**. References are relative to `/Users/faisal/Rota app/.claude/worktrees/rota-phases-2-3-c8c533`; use current source at build time, not this snapshot.

Run these real greps, not a HEAD-only assertion, before 219a:

```sh
test "$(git branch --show-current)" = plan/219a-cycles-engine
git status --short
rg -n -F "export interface NightFloatSettings" packages/engine/src/types.ts   # 82
rg -n -F "nightFloat?: NightFloatSettings" packages/engine/src/types.ts       # 119
rg -n -F "export interface RuleSettings" packages/engine/src/types.ts         # 183
rg -n -F "export type RuleId" packages/engine/src/types.ts                    # 320
rg -n -F "HISTORY_LOOKBACK_DAYS = 42" packages/engine/src/context.ts          # 53
rg -n -F "countsAsCall(slot: Slot): boolean" packages/engine/src/context.ts   # 148
rg -n -F "nightFloatBlocks(slot: Slot): ISODate[][]" packages/engine/src/context.ts  # 200
rg -n -F "isOvernight(slot: Slot, date: ISODate): boolean" packages/engine/src/context.ts  # 169
rg -n -F "effectiveGapDays(a: Slot, b: Slot): number" packages/engine/src/context.ts      # 177
rg -n -F "const consistency = (slot: Slot" packages/engine/src/model.ts       # 267
rg -n -F "function addNightFloatRest" packages/engine/src/model.ts            # 312
rg -n -F "function addWeeklyHours" packages/engine/src/model.ts               # 350
rg -n -F "function expectedCalls" packages/engine/src/model.ts                # 514
rg -n -F "function expectedWeekends" packages/engine/src/model.ts             # 547
rg -n -F "function blockConsistency" packages/engine/src/validate.ts          # 218
rg -n -F "function nightFloatRest" packages/engine/src/validate.ts            # 254
rg -n -F "function runsAndWindows" packages/engine/src/validate.ts            # 315
rg -n -F "nightFloatBlock: {" packages/engine/src/rules.ts                    # 123
rg -n -F "nightFloatBlock: { strength: 'strict', weight: 300 }" packages/engine/src/rules.ts  # 200
rg -n "s.callGapMinDays !== undefined" packages/engine/src/check.ts           # 50
rg -n "s.maxConsecutiveNights !== undefined" packages/engine/src/check.ts     # 51
rg -n -F "maxConsecutiveDays" packages/engine/src/rules.ts | head -2          # 19 (catalogue), 190 (default off, max 7)
rg -n -F "maxConsecutiveNights" packages/engine/src/rules.ts | head -2        # 17 (catalogue), 188 (default off, max 4)
rg -n -F "export const MEASURES" packages/engine/src/fairness.ts              # 42
rg -n -F "export function fairnessRows" packages/engine/src/fairness.ts       # 222
rg -n -F "export function dutyWindows" packages/engine/src/runs.ts            # 18
rg -n -F "export function candidatesFor" packages/engine/src/explain.ts       # 18
rg -n -F "Internal check failed" packages/engine/src/generate.ts              # 65
rg -n -F "describe('Night Float'" packages/engine/test/generate.test.ts       # 199
rg -n -F "nightFloat: { restDaysAfter: 2 }" packages/engine/test/generate.test.ts  # 207
rg -n "nightFloat: \{\}" packages/engine/test/regressions.test.ts             # 60
test -f packages/engine/test/make-staffing-default-golden.mts
test -f packages/engine/test/fixtures/rules-default-golden.json
test -f apple/scripts/make-reference.mts && test -f apple/scripts/make-setup-goldens.mts && test -f apple/scripts/make-backup-goldens.mts
test -f apple/Evenrota/Setup/SlotsStepView.swift && test -f apple/Evenrota/Setup/RulesStepView.swift
test -f apple/core/setup.ts && test -f apple/core/entry.ts && test -f apple/core/protocol.ts
! rg -n "CycleSettings|Slot\.cycle|cycleBlock|cycleRest|cycleRhythm" packages/engine/src apps/web/src apple/core
rg -n -F "export function slotFromForm" apps/web/src/features/setup/ops.ts    # 445
rg -n "const \[nightFloat, setNightFloat\]" apps/web/src/features/setup/SlotForm.tsx  # 101
rg -n -F "setup.slot.nightFloat" apps/web/src/i18n/en.ts                      # 472
rg -n -F "export function SlotsStep" apps/web/src/features/setup/SlotsStep.tsx # 14
rg -n -F "export const SCHEMA_VERSION" apps/web/src/state/types.ts            # 2 (expect the ruling-S number at build time; 219b re-reads it)
```

For 219b, additionally require the 219a report, re-verify the 219a symbols (`cycleSegments`, `CycleSettings`, `cycleBlock`/`cycleRest`/`cycleRhythm`) instead of the "absent" grep, and read the **current** `SCHEMA_VERSION` on both platforms: per **ruling S** the schema number is taken at build time — 219b takes the next free number on phase-2 when its builder starts and appends exactly one incremental `migrate()` step, never renumbering an earlier one. If 215b/216b/217b/218b/230 merged meanwhile and touched `SlotForm.tsx`, `SlotsStep.tsx`, `ops.ts` (`slotFromForm`), the schema files or `SlotsStepView.swift`, STOP with the changed symbols and a proposed refreshed scope.

## Why

The engine has exactly one block concept: Night Float. `Slot.nightFloat` (`types.ts:82–93`, `:119`) splits a Slot's running days into `blockLength` pieces with one holder each (the strict `nightFloatBlock` rule, `rules.ts:123`, default strict at `:200`) and rest days around each block (`nightFloatRest`, `rules.ts:129`, default strict at `:201`; model `model.ts:298–345`, validator `validate.ts:167–175`, `:218–252`, `:254–288`). Everything else in the department schedules day by day. Three real families cannot be said (audit §2 row c; REPORT capability item 6):

- **7-on/7-off and on/off weeks on a *day* Slot.** Duke's hospitalists round 07:00–17:00 with swing and night overlays (REPORT:43–45); Hopkins and The Hospitalist publish seven-on/seven-off twelve-hour weeks (REPORT:45–46). Today the only way to hold one person for a week is `nightFloat` — which is semantically wrong: it force-defaults `countsAsCall` off (`context.ts:148`), exempts OR/clinic rules via `releasedFromDayWork` (`evaluate.ts:25`), names its rules "Night Float", and re-splits runs rather than keeping a calendar-stable cycle (audit §2 row c lists exactly these breaks).
- **Q-call rhythms (Q3/Q4/Q6) as a per-doctor cycle.** LifeBridge publishes Q6 24 h call (REPORT:57); ACGME averages call to every-third-night; the REPORT's acceptance scenarios require "a Q6 cycle continuous through a month boundary" (REPORT:217) and warn that "a Q6 cycle must not restart on the first of every month" (REPORT:65). 216a's per-Slot `callGapMinDays` expresses a *minimum spacing* — not a repeating rhythm, and not per-person.
- **Per-person phase offsets — the "start line" of a rolling template.** The NHS week-number template family is "a cycle index, not January week 1; staff can enter the same template at different lines" (REPORT:165); the LTFT guide shows three part-time doctors sharing two slots "with different start lines in a rolling template" (REPORT:29). Nothing in the model pins a doctor to a line.

Continuity is the fourth gap: Night Float blocks line up across months only through the ±35-day run trace (`context.ts:200–216`), and fairness counts every day of a block as a separate Call (`fairness.ts:42` — measures are exactly `total`, `weekend`, `holiday`), so a 7-day block is seven "calls" of burden and no block-level equity exists.

219 adds one repeating-cycle concept to the engine that covers all four: an **anchored** on/off cycle on any Slot, policed by three new rules, with per-doctor start lines, cross-month continuity through history and per-block fairness counting. It keeps the Night Float fields, rules and tests untouched (audit Gap 6's explicit instruction), and it is inert unless configured.

**Why a Slot property, not a doctor assignment or a "Pattern" entity (Contract item 1 settles this).** The cycle's *constraints* are all Slot-shaped: cover rows, block consistency, rest edges and fairness expectations are per-Slot-per-date machinery the engine already has (`consistency` at `model.ts:267` is called per Slot per block; `nightFloatRest`'s edge helper reaches "all other Calls" through `ctx.slots` at `model.ts:317–318`). A doctor-level cycle would have to name a Slot anyway to know *which* duties rotate, and a department-level Pattern entity would add ids, its own schema surface and join tables for the one thing departments actually configure per Slot. The per-person part — the start line — is meaningless without the Slot's cycle, so it lives *inside* the Slot's cycle as a list of `{doctorId, line}` references (exactly how `gradeIds` already reference people-side entities from the Slot). A multi-Slot department-wide rolling *template* (one line governing all of a person's duties) is deliberately **not** built here — that is the NHS template family's full reading (REPORT:165) and is deferred (Planner note 6).

**Why two runs:** 219a is engine semantics with an optimiser/validator parity invariant, a byte-identity gate and the most delicate history change since 215 (the 42-day lookback is frozen at `context.ts:53` and `:102` — "Off (including absent legacy entries) preserves the frozen 42-day path"). The Slot-form UI, Apple Slots screen and a coordinated web+Apple schema bump are a second, configuration-and-compatibility surface. One run would hide a parity or compatibility break behind passing UI tests — the same argument as 215/216/217.

**Landing order.** 219a depends on 216a (merged): the cycle-vs-run-cap interaction (Contract item 7) is only expressible because 216a's run caps and recovery exist. It conflicts at text level with 217a (`types.ts`, `evaluate.ts`, `model.ts`) and 218a (`types.ts`, `fairness.ts`, `model.ts`), which are written, not built; every one of 215/216/217/219 keeps the default path byte-identical, so any order works after a rebase that re-runs all merged plans' frozen goldens. Recommended: **216a (done) → {217a, 218a, 219a in any order, planner-assigned} → {215b, 216b, 217b, 218b, 219b} with schemas allocated by ruling S in merge order.** 219b needs no 216b/217b feature; it needs only a free schema number and a rebase if `SlotForm.tsx` moved.

## Contract to implement

1. **`Slot.cycle?: CycleSettings` — the cycle is a Slot property; the start line is a per-doctor reference inside it.**
   ```ts
   export interface CycleSettings {
     /** The date line 0 of the template starts on. Absolute and stable across months. */
     anchorDate: ISODate;
     /** Consecutive on-days per line. 7 for 7-on/7-off; 1 for Q-call cycles. ≥ 1. */
     onDays: number;
     /** Off days after each on-segment before the template repeats. 7 for 7-on/7-off; 3 for Q4. ≥ 1. */
     offDays: number;
     /** Optional per-doctor start lines ("enter the template at line L"). */
     phases?: CyclePhase[];
     /** Whether fairness counts each held on-segment as one unit (default 'calls'). */
     fairnessUnit?: 'calls' | 'blocks';
   }
   export interface CyclePhase { doctorId: Id; line: number; }
   ```
   on `Slot` (`packages/engine/src/types.ts:96–127`) beside `nightFloat?: NightFloatSettings` (`types.ts:119`), never replacing it. Validity (`check.ts`): `onDays ≥ 1`, `offDays ≥ 1`, `anchorDate` an ISO date, `lengthDays = onDays + offDays` divisible by `onDays` (so the template tiles into whole lines: `lines = lengthDays / onDays` — 7-on/7-off is 2 lines, a Q4 cycle is 4), every `line` a whole number in `0 … lines − 1`, every `phases[].doctorId` known, no duplicate doctor in `phases`, and **at most one of `nightFloat` and `cycle` on a Slot** (a setup problem names the conflict; Night Float keeps its own semantics and fields untouched).
2. **Anchored segments — calendar truth, not month-relative.** `ctx.cycleSegments(slot): CycleSegment[]` beside `nightFloatBlocks` (`context.ts:200`): on-segment `j` of template repetition `t` covers the `onDays` running dates starting `anchorDate + t·lengthDays + j·onDays`, for every `j ∈ 0…lines−1` whose dates overlap the month's reach (Contract item 6). Segment identity is **pure date arithmetic on the anchor**, so it cannot restart on the first of a month (REPORT:65) and needs no run-tracing; only the rest/rhythm/fairness constraints read history. Dates the Slot does not run on (`weekdays`, the `slotRuns` return at `context.ts:140`) simply contribute no Call variables — the segment covers its running dates, exactly as Night Float's spans are filtered on `slotRuns` (`context.ts:202–204`). Stated in docs: the grid is anchored to calendar days, never to the month.
3. **Three new rules, all inert without a configured cycle** (new `RuleId`s in the union at `types.ts:320`, catalogue entries in `rules.ts` beside `nightFloatBlock` at `:123`, defaults beside `:200–201`):
   - `cycleBlock` — **one holder per on-segment** (with 215a counts: the same `staffingCount` doctors for all its dates). The exact `consistency` shape the model already has (`model.ts:267–296` for `nightFloatBlock`; validator `blockConsistency` at `validate.ts:218–252`, whose message already says "is split"). Default `{ strength: 'strict', weight: 300 }`, mirroring `nightFloatBlock` (`rules.ts:200`).
   - `cycleRest` — **a segment holder has no other Call during their off days.** For each on-segment, for each holder, for each of the `offDays` dates after it: `x_holder + Σ(any other Call by that doctor that date) ≤ 1 + slack` — a direct clone of `addNightFloatRest`'s edge helper (`model.ts:312–345`, whose `allOn` already spans every Slot at `:317–318`) with `restDaysAfter` replaced by `offDays`, plus the mirror of `nightFloatRest` in the validator (`validate.ts:254–288`). Default `{ strength: 'strict', weight: 300 }`, mirroring `nightFloatRest` (`rules.ts:201`).
   - `cycleRhythm` — **a doctor who held a segment returns for the same line's next occurrence**: for consecutive repetitions `t, t+1`, per doctor `d` and line `j`: `|x_{d,j,t} − x_{d,j,t+1}|` priced softly (the `consistency` difference shape, `model.ts:267–296`, but priced rather than row-forced, exactly as the non-Hard branch there already does). Strengths: `off`/`soft`/`strict`/`hard`; **default `soft`** with weight 60, mirroring `weekendBlock`'s soft-precedent — this is the REPORT's "soft or hard rhythm per doctor": Soft prefers the rhythm, Strict prices it only when cover demands, Hard forces it (and can leave Slots empty). Soft is the default because a leave week must be able to break a personal rhythm without a Strict break.
   - **Defaults ruling flag:** the roadmap's standing gate says "new rules default to off", but `nightFloatBlock`/`nightFloatRest` default strict (`rules.ts:200–201`) and are equally inert until a Slot opts in. These three follow the Night Float precedent because no existing department can acquire a cycle by accident; the planner confirms (Planner decision 1). Either answer keeps the frozen gate: with no `Slot.cycle` anywhere, none of the three emits a row, a cost or a byte.
4. **Phase offsets are eligibility pins, in the Night Float spirit of "one holder", not new solver machinery.** A doctor with `line: L` may hold only segments `j ≡ L (mod lines)` of that Slot: at **hard** effect their variables for other segments are dropped before solve (the free-variable filter — "Free variables: every Call that no Hard rule forbids", `model.ts:94` — already drops Hard-forbidden Calls); at **strict** they are priced; the default when `phases` are set is **hard**. Doctors *without* a phase are eligible on every segment (the solver covers leave gaps). The UI states it in the app's own words: "a start line fixes which weeks of the template this doctor works; unlined doctors fill anywhere". This is the "start line in a rolling template" (REPORT:29, :165) and it is what makes an NHS-style week-number template reproducible: set `anchorDate` to the template's Week-1 Monday and give each person their line.
5. **Q-call cycles are `onDays: 1`.** A Q4 night cycle is `{ anchorDate, onDays: 1, offDays: 3 }` on the 24 h Slot (4 lines); Q3/Q6 the same with 2/5 off days. With no phases set, `cycleBlock` degenerates to consistency on 1-date segments (a no-op beside one-Call-per-Slot-date cover) and the rhythm does the work — the department gets "each doctor's calls land every 4th day" as a soft-or-hard preference. This coexists with 216a's per-Slot `callGapMinDays` (`types.ts:96–97`): the gap is a floor, the rhythm is the repeating grid; both may be configured, and `cycleRest` subsumes the gap inside the cycle.
6. **Cross-month continuity through history.** The 42-day lookback (`context.ts:53`; the frozen-path comment at `:102`; the history filter at `:121–122`) already carries Call Gap, rest, Night-Float rest and weekly hours across boundaries. 219a extends it **only when some Slot has a cycle**: the department's lookback becomes `max(42, max configured lengthDays)` so that a segment that started last month still rest-rhythms and fair-counts into this one (a 14-day cycle fits inside 42; an 8-week Lister-style cycle (REPORT:69) does not). The extension is guarded on `dept.slots.some(s => s.cycle)`; with none configured the frozen 42-day path and its bytes are untouched. `history` Calls inside a previous segment are read as constants in `cycleRest`/`cycleRhythm` rows exactly as fixed Calls are (`model.ts:78` — "History and fixed Calls first, so free variables can be priced against them").
7. **Interaction with 216a's run caps and recovery — cycles never bypass them; conflicts are surfaced at setup, and the explicit choice is an explicit setting.**
   - The 216a rules apply inside and around cycle segments unchanged: a 7-night cycle with `maxConsecutiveNights` on must obey `max` (`rules.ts:17`, default off/max 4 at `:188`); `restHoursAfter` (ruling E's run-end recovery), `postCallOff`, `noQuickReturn`, `maxConsecutiveLongShifts`, `maxConsecutiveDays` (`rules.ts:19`, default off/max 7 at `:190`), `rollingHours` and `dayOffPer7` (rulings A/F) all see cycle Calls as ordinary Calls. **There is no exemption flag and no bypass parameter** — an "override recovery for blocks" switch would be a compliance lie; the honest mechanism is the existing strength setting.
   - `check.ts` gains setup problems that name the conflict **when both sides are on**: `onDays > maxConsecutiveDays.max`; an overnight cycle Slot (`ctx.isOvernight`, `context.ts:169`) with `onDays > maxConsecutiveNights.max`; `onDays` long shifts beyond `maxConsecutiveLongShifts.max`; on-week Call hours beyond `rollingHours.max` over `windowHours` (7 × 12 h = 84 h against 72/168 is a real England-scale conflict — surfaced as a problem, decided by the department, never silently). Each message says what to change (shorten `onDays`, raise or switch off the cap, or accept Strict breaks). Choosing `strength: 'off'`/`'soft'` on the cap, or shortening `onDays`, **is** the planner explicitly choosing otherwise.
   - `cycleRest` and `nightFloatRest` never co-fire on one Slot (mutual exclusion, Contract item 1); `cycleRest`'s off days typically satisfy `dayOffPer7`'s occupied-date union (ruling F) rather than fight it.
8. **Per-block fairness counting.** `CycleSettings.fairnessUnit: 'blocks' | 'calls'` (default `'calls'`): with `'blocks'`, a doctor's Calls in that Slot contribute **one unit per held on-segment** to the `total` measure only — weekend and holiday stay per-Call, and no new measure is added (that is plan 221's "fairness beyond total/weekend/holiday", which the roadmap already reserves). Implementation: a pure per-Slot collapsing of Call dates to segment units before the band arithmetic in the fairness stage (`model.ts` expectedCalls at `:514` scales expected totals by segments-per-month; `fairness.ts:42` `MEASURES` and `fairnessRows` at `:222` render the collapsed counts), with optimiser/validator parity on the collapsed objective. Default `'calls'` keeps today's arithmetic byte-identical.
9. **Frozen-golden gate (hard).** With no `Slot.cycle` anywhere and the three rules at their defaults: the complete DMC generation payloads, validation payloads and the exact `writeLP` bytes on all three solve calls stay **byte-identical** — proven by extending `packages/engine/test/make-staffing-default-golden.mts` with a `--cycles` variant in the exact shape of 216a's `--rules` variant (`plans/reports/216a.md`): same nine real-solver cases plus cycle cases, frozen-clock wrapper, LP byte fingerprints, never regenerated after capture; plus a `--legacy` replay that strips the cycle keys from every fixture department and reproduces the pre-219 bytes (the ruling-H tolerance proof shape: absence of every new key is the unset default, read through tolerant accessors, never `slot.cycle.x` direct reads).
10. **Apple and the schema (219b).** No cycle logic in Swift (§44): the shared `slotFromForm` and the engine ride through `apple/core`; `SlotsStepView.swift` (the Apple setup screens are built; verified present) gains the cycle section through the core's kind payloads, mirroring ruling B's Rules-row contract for the Slots screen, including a coverage test that fails when a `CycleSettings`-bearing department cannot be edited round-trip on Apple. The backup schema bump follows **ruling S** verbatim: take the next free number on phase-2 at build time, append exactly one validating pass-through `migrate()` step (refuses malformed `cycle`/`phases` shapes with no write, exactly as 216's contract item 9 treats malformed rules), regenerate only schema-dependent goldens with the ruling-H parsed-equality proof (only the new keys added), and old-reader rejection both ways. Web and Apple bump together.

## Exact source scope and evidence

Every listed existing source file is a permitted edit at the cited anchor. Files labelled **verify only** are intentionally not edits.

### 219a source files

| File:line | Change |
|---|---|
| `packages/engine/src/types.ts:96–127,183–218,320+` | `CycleSettings`, `CyclePhase`, `Slot.cycle?`; three `RuleSettings` entries; three `RuleId`s in the union (`types.ts:320`). |
| `packages/engine/src/rules.ts:123–135,200–201+` | Three catalogue entries and three defaults (Contract 3; Planner decision 1). |
| **new** `packages/engine/src/cycles.ts` | Pure segment grid: anchor arithmetic, segment enumeration over a date span, line lookup, per-doctor eligibility from `phases`, segment-units collapsing for fairness — no solver imports (the `runs.ts` pattern 216a set). |
| `packages/engine/src/context.ts:53,96–122,200–216` | Guarded lookback extension (Contract 6); `cycleSegments(slot)` beside `nightFloatBlocks`; history constants available to it. |
| `packages/engine/src/model.ts:78,267–302,312–345,514–576` | `cycleBlock` via the existing `consistency`; `cycleRest` cloning `addNightFloatRest`'s edge helper; `cycleRhythm` difference rows; expected-total scaling for `fairnessUnit: 'blocks'`. |
| `packages/engine/src/validate.ts:167–181,218–288` | Mirror blocks: `cycleBlock` via `blockConsistency` (`:218`), `cycleRest` via the `nightFloatRest` twin (`:254`), `cycleRhythm` scan; fairness rows read collapsed units. |
| `packages/engine/src/check.ts:50–58` | Cycle validity problems beside the existing per-Slot override checks (`:50–51`) and Night Float warnings (`:53–58`); the Contract-7 conflict problems; nothing new fires when no cycle is configured. |
| `packages/engine/src/fairness.ts:42,222+` | Segment-unit input for `total` when `fairnessUnit: 'blocks'`; `MEASURES` unchanged. |
| `packages/engine/src/evaluate.ts` (verify only; expected no edit) | Cycle Calls are ordinary Calls; `pairWindowDays` needs no change because `cycleRest` is a date-edge rule, not a pair predicate — prove by test. |
| `packages/engine/src/explain.ts:18+` | Candidate reasons name cycle lines/segments for empty Slots and rhythm breaks (216a found explain edits necessary despite "verify only"; budget for the same here). |
| `packages/engine/README.md`, `CONTEXT.md`, `docs/spec.md` | Glossary: Cycle, On-segment, Line, Start line; the anchored-grid rule ("a cycle does not restart on the first of a month"); fairness unit semantics. |
| `plans/README.md` (phase table: add the 219 row), `plans/DECISIONS.md` (append after §58, the actual next free entry) | Register both runs and the settled semantics. |
| **new** `plans/reports/219a.md` | P23 report and evidence. |

`generate.ts`, `lp.ts`, `solver.ts`, `presets.ts`, `staffing.ts` are **verify only**: generate must pick the new rules up with zero edits (a test proves it, as 216a's did).

### 219b source files

| File:line | Change |
|---|---|
| `apps/web/src/features/setup/SlotForm.tsx:331–360` (Night Float section; beside it) | "Repeating cycle" section: anchor date, on days, off days, phases list (doctor picker + line), fairness unit, mutual-exclusion refusal with Night Float; hints in the app's own words. |
| `apps/web/src/features/setup/ops.ts:445+` (`slotFromForm`) + SlotForm input type | Backward-compatible drafts (the 215/216/217 pattern): omitted set = unchanged; empty enabled input refused; defaults omitted from JSON. |
| `apps/web/src/features/setup/SlotsStep.tsx:14+` (the per-Slot summary cards) | Summary, e.g. “Day Hospitalist · 7 on / 7 off from 12 Jan · lines: Doctor A 1, Doctor B 2”. |
| `apps/web/src/i18n/en.ts` (near `setup.slot.nightFloat` at `:472`) | New keys only; Arabic strings remain later work per DECISIONS §26. |
| `apps/web/src/state/types.ts:8`, `persistence.ts` (migrate), `backup.ts` | Ruling-S schema bump; validating pass-through migration for `cycle`/`phases`. |
| `apple/Evenrota/Store/DocumentStore.swift:40`, `BackupFile.swift` | Same number; comments and guards; no Swift migration (§44). |
| `apple/Evenrota/Setup/SlotsStepView.swift` (through the core) | The cycle section mirrors web via shared ops; a coverage/parity test (ruling-B shape) fails if Apple cannot round-trip a cycled department. |
| `apple/scripts/make-backup-goldens.mts`, `make-setup-goldens.mts` | Regenerate schema-dependent goldens only, with the ruling-H parsed-equality proof; the three engine references stay byte-identical. |
| `plans/206b-apple-setup-2.md` (or its successor owner of the Slots screen; planner-owned note) | Contract note for the Apple Slots screen's cycle section. |
| **new** `plans/reports/219b.md` | P23 report and evidence. |

## Steps: 219a — engine semantics

### Step 1: freeze the default path
Re-run the merged golden harness on BASE (`make-staffing-default-golden.mts --check`, `--rules --check`, `--legacy --check`) and the full engine suite; record hashes. Add the `--cycles` variant (same nine cases unchanged, plus cycle cases: a 7/7 two-doctor month, a Q4 night month, a month-crossing anchor, a phased doctor, an 8-week cycle against the extended lookback) and capture it once before any production edit.

### Step 2: types, catalogue, pure grid — all inert
`CycleSettings`/`CyclePhase`/`Slot.cycle`, three RuleIds/catalogue/defaults, `cycles.ts`, `check.ts` validity. Typecheck and full suites green with no cycle anywhere; the frozen variants all pass unchanged.

### Step 3: segments and continuity
`context.ts` `cycleSegments` + the guarded lookback extension. Failing tests first (`packages/engine/test/cycles.test.ts`, new): anchor arithmetic; segments across month boundaries and history; `weekdays`-gapped Slots; the extended reach only when a cycle exists (assert the frozen 42-day path byte-identical when none does).

### Step 4: the three rules
Failing tests first, then: `cycleBlock` through `consistency`; `cycleRest` through the `addNightFloatRest` clone with history constants; `cycleRhythm` difference rows with all four strengths; phases as hard eligibility pins (variable drop) with an unphased doctor covering anywhere. Parity: for every configuration, the validator's `strictCost` equals the optimiser's stage-2 objective (`generate.ts:65`'s check must never fire; assert equality explicitly). Re-run the frozen variants.

### Step 5: fairness unit and setup conflicts
`fairnessUnit: 'blocks'` collapsing with expected-total scaling and parity; the Contract-7 `check.ts` conflict problems (each with a test that it fires only when both sides are on). Bench (`npm run bench`): cycles off within noise of BASE; a realistic 219 case (10 hospitalists, 7/7, April) reported — beyond ~3× BASE is a STOP (solver risk), not something to tune away.

### Step 6: explanations, docs, registration, report
`explain.ts` candidate reasons; README/CONTEXT/spec; `plans/README.md` 219 row; DECISIONS entry; `plans/reports/219a.md`. Stop. No UI, no schema.

## Steps: 219b — Slot form, Apple, schema

### Step 1: the Slot-form section and drafts
`SlotForm.tsx` + `slotFromForm` + `SlotsStep` per the source table; Night Float mutual exclusion; refusals consume no id and write nothing; keys omitted at defaults; characterisation snapshots stay green for untouched Slots.

### Step 2: schema per ruling S
Read the current number, bump web and Apple together, append one validating pass-through `migrate()` step, new/old/future-version tests (the future-version fixture moves one above the new number), regenerate only schema-dependent goldens with the parsed-equality proof; engine references byte-identical.

### Step 3: Apple Slots screen through the core
Rebuild the core; `SlotsStepView.swift` cycle section via the shared ops; the coverage/round-trip parity test; gates g–h on the owner's Mac; i–j re-verified for the changed screen; k–l per §42/§43.

### Step 4: full gates, self-review, report
Whole-diff review; assumption search (below); every gate with evidence; `plans/reports/219b.md`; stop for planner verification. No push, no merge.

## Tests and gates

### Exact test/fixture scope

**219a:** **new** `packages/engine/test/cycles.test.ts` (grid, continuity, phases); `rules.test.ts`/`runs.test.ts` extended only where the new rules interact; **new** `packages/engine/test/cyclerules.test.ts` (acceptance scenarios); `generate.test.ts` (parity, empty-Slot behaviour, priority: cover over rhythm over fairness); `regressions.test.ts` unchanged (the Night Float pins at `:60` and `generate.test.ts:199–214` must stay green unedited); the golden script/fixture `--cycles` and `--legacy` variants. `dmc-gs.ts` and the three Apple reference fixtures read-only.

**219b:** `SlotForm.test.tsx`, `SlotsStep.test.tsx`, `ops.test.ts` (+ characterisation verify-only), `state/{persistence,backup}.test.ts`, **new** `apps/web/e2e/cycles.spec.ts` (create a 7/7 department → generate → publish journey), `apple/EvenrotaTests/{BackupFileTests,DocumentStoreTests,RoundTripTests,SetupParityTests}.swift`, `apple/scripts/make-backup-goldens.mts` outputs.

### Required cases (invented data only)

- **Default byte gate:** no `Slot.cycle` anywhere ⇒ complete generate/validation bytes and LP fingerprints unchanged across all frozen variants; all three Apple references unchanged; Night Float tests (`generate.test.ts:199–214`, `regressions.test.ts:60`) pass unedited.
- **7-on/7-off:** two doctors, Day Slot `08:00+12`, `{anchorDate: month − 3 days, onDays: 7, offDays: 7}`: each on-segment has exactly one holder all 7 days (`cycleBlock`); the holder has no other Call in the department for the following 7 days (`cycleRest`); the same holder returns next cycle under Soft rhythm; with one doctor on leave, the other takes the segment with one Soft rhythm unit and no Strict break; a single leave day inside a held segment keeps the holder for the remaining days and surfaces the covering doctor as a `cycleBlock` break naming both (`blockConsistency`'s pair scan, `validate.ts:218–252`); continuity across consecutive days is never traded for isolated-shift fairness (REPORT:47).
- **Q-call:** Q4 24 h Slot, four doctors, no phases: each doctor's calls land every 4th day under Hard rhythm; with phases `{A:0,B:1,C:2,D:3}` the month matches the template exactly; `cycleRest` and the per-Slot Call Gap coexist (gap 1, offDays 3).
- **Phase offsets:** a phased doctor is ineligible for other lines under the default hard effect (their variable never appears); under strict effect a wrong-line assignment is priced; an unphased doctor fills any line; duplicate/unknown/out-of-range line refused at setup.
- **Cross-month continuity:** a segment starting 27 April holding doctor A, generated month May: A's off days and next-cycle segment are enforced on 1–10 May through history; a Q6 rhythm crossing two month boundaries never restarts on the 1st (REPORT:65, :217); an 8-week cycle (56 days) proves the guarded lookback extension (and only when configured).
- **Run-cap interaction:** 7-night cycle with `maxConsecutiveNights` on and `max 4`: setup problem names both; with the cap off (the explicit choice) the 7-night block stands and `restHoursAfter` still fires after the run's last night (ruling E); 7-on day cycle with `maxConsecutiveDays max 7` passes at exactly 7; `max 6` conflicts at setup; 7 × 12 h week against `rollingHours 72/168` conflicts at setup.
- **Fairness:** `fairnessUnit: 'blocks'` — two doctors, one with two held segments (14 days) and one with two segments plus isolated Calls elsewhere: `total` counts segments for the cycle Slot and Calls for the others; expected totals scale; optimiser fairness objective equals the validator's rows; default `'calls'` is byte-identical to BASE on the same department.
- **Parity:** for every configuration above, `strictCost` equals the stage-2 objective and `generate.ts:65`'s warning never appears.
- **Explanations:** an empty segment-date's candidates name the cycle line and the conflicting rule; a broken rhythm names both segments' dates.
- **Legacy tolerance:** every fixture department with all cycle keys stripped reproduces pre-219 bytes; a v-schema-old backup with no cycle keys parses, migrates and generates identically (ruling-H shape).

### Gates a–f, m–n and Apple g–l

| Gate | 219a | 219b |
|---|---|---|
| **a removal/zero** | Cycle removed ⇒ key absent and behaviour identical; on/off days ≤ 0 refused at setup; phases cleared ⇒ eligibility restored. | Delete a cycle from a saved department; old Revisions preserved (§50(i)); refusal consumes no id. |
| **b Arabic** | Arabic-named fixture month with a 7/7 cycle; messages intact. | Arabic Slot/doctor names with phases; `?dir=rtl` walk of the Slot form. |
| **c time zones** | Full engine suite under `TZ=America/New_York` and `TZ=Asia/Riyadh`; anchor arithmetic and overnight classification unchanged. | Same for the e2e journey and backup round-trips. |
| **d web build** | Before/after sizes; STOP per §48 budget. | Same. |
| **e real files** | Planner-local: frozen golden replay, counts only. | Planner-local: real April–June import unchanged (5 Slots, 43 Doctors, 455 Calls; no cycle fields written); old backup restores; counts only. |
| **f privacy** | Cloud `check:privacy`; planner runs the full dictionary/ref/history. | Same for `plan/219b-…`. |
| **m tokens** | `tokens:check` unchanged. | Same. |
| **n axe** | No new UI; justified N/A. | Slot form with the cycle section light/dark/RTL, 0 violations. |
| **g–l Apple** | N/A in 219a (no Swift edit; core rebuild verified by references staying identical). | g: build both schema readers. h: storage/backup/reference/setup-parity suites, iPhone+iPad. i–j: the changed Slots screen re-verified. k–l: per §42/§43 substitutes. |

Standard commands as in P23 (`npm run typecheck`, `npm test`, both TZ engine runs, `lint:rtl`, `build`, `tokens:check`, `e2e` both browsers, `check:privacy`; Apple scripts per 215's list).

**REAL-FILE STEPS FOR THE PLANNER (219b):** import the real April–June files into a fresh department and assert nothing changed (counts above; no new cycle fields); replay every frozen golden variant with `--check`; restore a real pre-219 backup in the new build and re-export it, asserting the department JSON differs only by the schemaVersion; run the full privacy dictionary/ref/history scan. Counts only, nothing raw into tracked paths.

## Done criteria

- **219a:** `Slot.cycle` with anchored segments, the three rules, phases, guarded continuity and `fairnessUnit` live with parity proven; every behaviour inert unless configured; all frozen variants (including `--cycles` and `--legacy`) byte-identical; Night Float tests unedited and green; scenario suite green; docs, README row and DECISIONS done; no UI, no schema.
- **219b:** Slot-form section and Apple Slots screen shipped through the core with the coverage test; schema bumped per ruling S with pass-through validation, both-way rejection proofs and the parsed-equality golden proof; references byte-identical; gates g–h run, i–l justified or run.
- **Mutation checks (restore every one):** (1) emit one `cycleRest` row with no cycle configured ⇒ the frozen `--cycles` variant fails; (2) anchor segments to the month start instead of `anchorDate` ⇒ the cross-month Q6 test fails; (3) drop the guarded lookback extension ⇒ the 8-week continuity test fails; (4) skip the fairness collapse in either the optimiser or the validator ⇒ the parity test fails; (5) let phases exclude variables for doctors *without* phases ⇒ the unphased-cover test fails; (6) bypass `maxConsecutiveNights` inside a cycle ⇒ the 7-night cap test fails; (7) direct non-tolerant `slot.cycle` reads ⇒ the legacy missing-key replay fails; (8) revert the schema bump on either platform ⇒ the old-reader/round-trip tests fail.

## STOP conditions

- Drift greps disagree, or 215b/216b/217b/218b/230 merged first changing a listed contract (especially `SlotForm.tsx`, `slotFromForm`, `SlotsStepView.swift`, the schema files, `types.ts` Slot/RuleSettings, `fairness.ts` measures, or the lookback at `context.ts:53`).
- Any default-path byte proof fails (any golden variant, LP fingerprints, DMC regressions, Apple references). An equally-good reshuffle is a failure, not a pass.
- Optimiser/validator parity breaks on any cycle configuration, or `generate.ts:65`'s "Internal check failed" appears.
- Solver risk: with a realistic cycled department, > ~3× BASE solve time or any non-optimal stage on the DMC-sized bench — route to the planner with measurements (DECISIONS §47).
- Any need to move, retype or overload the Night Float fields, `countsAsCall`'s default (`context.ts:148`), the one-Call-per-day rule, the three-stage order, HiGHS/wasm, `lp.ts`, or existing rule defaults; any exemption flag that lets a cycle bypass an enabled 216a rule.
- A cycle shape outside this plan's one-Slot anchored template is required mid-run (multi-Slot rolling templates, alternating sessions, annual rotation grids — REPORT capability 6's wider family): that is a later plan, not a mid-run heuristic; route it.
- A product choice this plan defers (Planner decisions/notes) is needed to proceed — route it, do not guess.

## Planner decisions (2026-10-12, binding on both runs; settled by the planner)

- **Rules-row deferral (user ruling, 2026-10-13; supersedes Z1 below).** Defer exactly `cycleBlock`, `cycleRest` and `cycleRhythm` web Rules rows to 219b. Allow a temporary exception for only these three ids in `RulesStep.test.tsx`: retain their non-structural catalogue classification, assert that their rows are absent, and continue requiring every other non-structural rule. 219b adds the rows and removes this exception to restore complete coverage. Remove the three rows previously added by Z1; retain all other Rules controls. Engine defaults, saved metadata, Z2/Z3 proofs, frozen fixtures and ruling L are unchanged.

- **L. Load-aware frozen replay (Round 2, binding; replaces R2’s re-run-once rule).** Read `uptime` before every frozen replay. If the 1-minute load is above 20, poll every 60 seconds for up to 20 minutes until it is at most 20, then run. A non-optimal/time-limit failure at load at most 20 may be retried once after the same wait. A second failure at load at most 20 is a real STOP: commit, report and end. Record the load next to every replay result. Never raise a time limit or regenerate a fixture. The planner independently replayed legacy on d903259 at load 14: passed in 17 seconds with complete results, validation and every LP SHA-256 matching. The earlier STOP is resolved as machine load, not code.

The planner (Opus) reviewed this draft against phase-2 `b8b132d`. The questions are answered below, in the draft's numbering:

- **1. Accepted: the Night Float precedent.** `cycleBlock` and `cycleRest` default to Strict, `cycleRhythm` to Soft. They are inert unless a Slot has a `cycle`. The frozen gate proves the bytes.
- **2. Accepted.** A phase, when set, is a hard pin.
- **3. Accepted, conditionally.** A "Hospitalist 7-on/7-off" starting Preset ships in 219b if 216b's Preset machinery has merged by then; otherwise it is a one-line follow-up. It carries the "editable starting point, not compliance" wording.
- **4. Accepted.** `fairnessUnit: 'blocks'` affects `total` only.
- **5. Accepted.** `cycleRest` forbids any other Call anywhere.
- **6. Accepted.** One Slot per cycle; multi-Slot templates are deferred.
- **7. Accepted.** Ruling S applies.
- **8. Changed.** 219a starts **after 218a merges**: both edit `expectedCalls` and the fairness arithmetic. Text-level conflicts with 217a are acceptable, with the golden re-runs after a rebase.
- **W. Patterns that don't tile are out of scope, and the UI says so.** Contract 1's rule that `lengthDays` must divide by `onDays` stays, so a single Slot rotates as whole lines. A per-person pattern such as 4-on/3-off cannot tile one Slot, so the form refuses it in plain words. It is not half-supported. The roadmap notes per-person patterns as later work.


- Spot-check this draft against phase-2 at the assigned HEAD; the citations above were verified at `3fec6f0` on 2026-10-12.
- **1. Rule defaults:** `cycleBlock`/`cycleRest` strict and `cycleRhythm` soft (the Night Float precedent, `rules.ts:200–201`; inert without a configured cycle) — confirm, or hold the roadmap's blanket "default off" and take strict-in-effect-when-configured via the cycle's own presence (recommended: the Night Float precedent, so a configured cycle is not silently unenforced).
- **2. Phases default effect:** hard pin when set (recommended — a start line is a statement of fact in a rolling template), or strict-priced.
- **3. A hospitalist 7/7 starting Preset** (the roadmap's "who it unblocks"): recommended yes, but only once 216b's preset machinery has merged — otherwise defer to a one-line 219b follow-up; it must carry the standing "editable starting point, not compliance" wording.
- **4. `fairnessUnit` scope:** `total` only (recommended; measures are 221's), or a dedicated `blocks` measure now.
- **5. `cycleRest` scope:** no other Call *anywhere* (recommended — the `nightFloatRest` precedent at `model.ts:317–318`) vs only in the cycle's Slot.
- **6. Multi-Slot rolling templates:** confirm deferral (one Slot per cycle in 219).
- **7. Schema number:** confirm ruling S applies verbatim (next free number at 219b's build time).
- **8. Release order vs 217a/218a:** confirm text-level conflicts are acceptable in any order with post-rebase golden re-runs.

## Planner notes and open questions

1. **The one-template honesty line.** 219 builds one shape completely: a single-Slot, anchored on/off template with lines. The REPORT's rolling-template family (week-number × weekday grids, REPORT:165) and Lister's 8-week cycle (REPORT:69) fit it; a *department-wide* template where one line governs a person's duties across several Slots does not — the plan says so in the UI's own words rather than half-supporting it.
2. **Anchor observability.** The anchor is the template's Week-1 date; the UI should show a one-month preview of the grid ("line 1: 12–18 Jan, 26 Jan–1 Feb…") so "start line" is visible, not abstract. Pure derivation; no new stored state.
3. **Why anchored beats run-splitting here.** `nightFloatBlocks` splits runs of running days (`context.ts:200–216`) — stable across months only through the ±35 trace, and meaningless for per-person lines. Anchored arithmetic gives every department the same segment numbering forever, which is what "staff can enter the same template at different lines" requires (REPORT:165) and what keeps a Q6 from restarting on the 1st (REPORT:65). Night Float stays as it is; a department wanting NF's behaviour with an anchor can configure a cycle instead (both remain expressible).
4. **`countsAsCall` and day work.** A cycle on a day Slot inherits `countsAsCall: true` (the existing default expression at `context.ts:148` is untouched); unlike Night Float there is no `releasedFromDayWork` — day-block holders still meet OR/clinic rules. If an owner wants NF-style release on a day cycle, that is a new explicit field, deliberately not smuggled in here.
5. **215a counts interplay.** A cycle Slot with `count: 2` holds `staffingCount` doctors per segment date; `cycleBlock` consistency applies to each held place (the blockConsistency `partial` handling at `validate.ts:246–252` already understands places); lines do not encode headcount — two lines of two doctors each is phases plus count 2.
6. **Fairness carry-over.** `fairnessUnit: 'blocks'` must collapse history Calls into segments too, or a doctor who held last month's segment loses credit; the guarded lookback extension (Contract 6) supplies the reach. Opening-Balance totals (per-Call) are **not** reinterpreted in 219 — noted as a known limitation for 221.
7. **Weekend definition.** `cycleRest` counts "no other Call", not "free day" — ruling A's occupied-date nuance is `dayOffPer7`'s, not the cycle's; a cycle's off days satisfy both in practice. Documented, not re-litigated.
8. **If 216b has not merged before 219b**, nothing in 219b depends on presets or per-Slot gap overrides except the mutual-exclusion wording; verify `SlotForm.tsx`'s Night Float section anchor (`:331–360`) after any rebase.

**Design-law re-check for this draft:** the plan adds functional setup controls and summary rows using the existing accessible primitives (Field, NumberInput, date input, select, list rows); no landing-page work, palette/type/mark change, icon tiles, pills, glow or decorative elements; all new strings through `t()`; RTL safety inherited from logical CSS and the `?dir=rtl` walks; the anchor preview is data in a table, not a designed artifact; the builder performs the point-by-point rendered review in 219b.

### Round 3 planner rulings (binding, 2026-10-12)

- **Z1:** the Rules-row STOP is resolved by adding the minimal web rows in 219a (`cycleBlock`, `cycleRest` and `cycleRhythm` in the Blocks group), as 216a and 220a did, so the every-rule maintenance check never goes red on phase-2. Apple rows and the cycle Slot form remain 219b's.
- **Z2:** the cycle rules' preset defaults change saved-state snapshots and Apple goldens. The planner regenerated them; a parsed proof shows the only difference is the three cycle rule objects. Further regeneration under the same proof is allowed; a frozen engine golden or `reference-*.json` change is still a STOP.
