# Plan 221: Fairness measures beyond total/weekend/holiday — nights, late finishes, per-Slot burden, eligible exposure

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. **This draft is two sequential builder runs, 221a and 221b, not permission to execute both in one run.** The planner assigns exactly one. Branches: `plan/221a-fairness-measures-engine`, then `plan/221b-fairness-measures-app`, each from `phase-2` in a planner-created isolated worktree; 221b starts only after 221a is merged. Record `BASE=$(git rev-parse HEAD)` first. Commit after each numbered step. **Do not push, merge, open a PR, or modify the audited worktree.** Engine changes are expressly in scope for these plans, overriding P23's generic engine-change STOP for this feature only.
>
> **Where you run:** engine/web implementation and their complete tests in the cloud per DECISIONS §28; Apple builds and gates g–l on the owner's Mac, one simulator at a time, all shut down afterwards. Gate e and the full privacy dictionary/ref/history checks are planner-local. Never open `~/Downloads`, `*.names.local.ts`, or `rota-backup-*.json` in either builder run. The planner performs the separately authorised real-file checks and supplies counts only. This planning session read the repository only and writes this file outside git.
>
> **Scope:** exact files are listed below. 221a adds the engine semantics: the `night` and `lateFinish` measures, the `Slot.burdenClass` tag with per-class burden accounting, per-measure eligible exposure, per-measure carry-over and Opening Balance extension with tolerant reads, the 220 hook (tolerant when 220 is unmerged), and the weekend-unit choice — every new weight defaulting to 0 with the frozen byte gate. 221b adds the Rules-step weight inputs, the Slot-form burden-class control, the department late-finish control, the fairness-screen plain-text columns, the compare ranges, and the backup schema bump per ruling S. **With every new weight at 0, the DMC output and LP bytes stay identical (a hard gate, below).** No new dependencies, no solver change, no staffing counts (215), no duty rules (216), no shift codes (217), no FTE rework (218), no cycles (219), no call-type factors (220).
>
> **Depends on 218a and 219a (both merged before 221a starts).** All three touch the fairness arithmetic (`fairnessPlan` shares, `fairnessRows`, `expectedCalls`/`expectedWeekends`): 218a adds the FTE factor to share weights, 219a adds `fairnessUnit: 'blocks'` collapsing, 221a adds measures and per-measure exposure. Recommended: **216a (done) → 218a → 219a → 221a → {app/schema runs} with schema numbers allocated by ruling S in merge order.** 221a needs no 220a feature; it reads 220's fields tolerantly whether or not 220a has merged (Contract item 4). If 218a/219a change the cited anchors at merge, rebase and re-run every merged plan's frozen golden.

**Read first:** the entire outside-git `../_research/2026-10-12/ENGINE-AUDIT.md` (Gap 5, lines 129–136, defines this plan; its line numbers have drifted — use current source), `../_research/2026-10-12/REPORT.md` ("Leave, preferences, fairness and horizons", lines 146–154 including the 1.0/1.0/0.5 → 4/4/2 example; weekend episodes/days/hours and holiday history, lines 152–153; fatigue separate from pay, line 152; the cross-specialty "Fairness metric" column, line 133, especially the EM row "Nights, late finishes, weekends, holidays, requests per eligible FTE"; capability item 7, line 197), `../_research/2026-10-12/ROADMAP-every-specialty.md` (plan 221 row: "Fairness beyond total/weekend/holiday: nights, late finishes, per-Slot burden, counted against eligible exposure"), the sibling drafts `plans/218-duty-hours-fte.md`, `plans/219-cycles-and-blocks.md` and `plans/220-call-types.md` with their **Planner decisions and rulings (binding; especially ruling S in 217, G1–G5 in 218, ruling V in 220, and 219's per-block fairness on `total` only)**, `plans/reports/215a.md` and `plans/reports/216a.md` (the frozen-golden harness and its `--rules`/`--legacy` variants), P23, DECISIONS (particularly §22, §28, §44, §45, §48–58), `plans/README.md`, `CONTEXT.md`, `docs/spec.md`, `packages/engine/README.md`, `plans/019-design-system.md`.

## Drift check

Audited 2026-10-12: branch `phase-2`, HEAD `7ea1e6b` ("Add plan 219"); **215a, 206b and 216a merged; plans 215–220 and 230 written** (218a/219a/220a engine work not yet built — `Slot` has no `cycle`, `presence`, `contractedFraction` or `burdenClass` keys at this HEAD). References below are relative to `/Users/faisal/Rota app/.claude/worktrees/rota-phases-2-3-c8c533`; the builder re-runs these greps and uses current source at build time, not this snapshot.

Run these real greps, not a HEAD-only assertion, before 221a:

```sh
test "$(git branch --show-current)" = plan/221a-fairness-measures-engine
git status --short
rg -n -F "export const MEASURES" packages/engine/src/fairness.ts                 # 42
rg -n -F "export function measuresOf" packages/engine/src/fairness.ts           # 69
rg -n -F "export function fairnessPlan" packages/engine/src/fairness.ts        # 95
rg -n -F "export function fairnessRows" packages/engine/src/fairness.ts         # 222
rg -n -F "function limitFactor" packages/engine/src/fairness.ts                 # 261
rg -n -F "export interface FairnessRow" packages/engine/src/types.ts            # 391
rg -n -F "export interface Slot" packages/engine/src/types.ts                   # 96
rg -n -F "export interface OpeningTotals" packages/engine/src/types.ts          # 260
rg -n -F "export function addFairnessTerms" packages/engine/src/model.ts        # 441
rg -n -F "function expectedCalls" packages/engine/src/model.ts                  # 514
rg -n -F "function expectedWeekends" packages/engine/src/model.ts                # 547
rg -n -F "function addBalance" packages/engine/src/model.ts                     # 578
rg -n -F "isOvernight(slot: Slot, date: ISODate)" packages/engine/src/context.ts # 169
rg -n -F "availableDays(doctor: Doctor" packages/engine/src/context.ts          # 273
rg -n -F "export function weekendKey" packages/engine/src/fairness.ts           # 76
rg -n -F "case 'fairness':" apps/web/src/features/setup/RulesStep.tsx           # 371
rg -n -F "export const SCHEMA_VERSION" apps/web/src/state/types.ts              # ruling-S number at build time; 221b re-reads it
! rg -n "lateFinish|burdenClass|eligibleExposure|weekendUnit" packages/engine/src apps/web/src apple/core -g '*.{ts,tsx}'
```

For 221b, additionally require the 221a report, re-verify the 221a symbols (`night`, `lateFinish`, `burdenClass`, per-measure exposure) instead of the "absent" grep, assert 218a's `fteFactor`/`contractedFraction` and 219a's `fairnessUnit` exist (both merged), and read the **current** `SCHEMA_VERSION` on both platforms: per **ruling S** (217:213–214) the schema number is taken at build time — 221b takes the next free number on phase-2 when its builder starts and appends exactly one incremental `migrate()` step, never renumbering an earlier one. Record whether 220a/220b merged (presence of `slotPresence`/`Slot.presence`): Contract item 4 behaves identically either way, but the display scope differs. If any plan touching `fairness.ts`, `model.ts` fairness stage, `FairnessScreen.tsx`, `metrics.ts`, `RulesStep.tsx`, `SlotForm.tsx`, `slotFromForm` or the schema files merges first, STOP with the changed symbols and a proposed refreshed scope.

## Why

Three measures cannot see the burdens departments actually argue about (audit Gap 5, lines 129–136; REPORT line 133 table):

- **Nights are invisible.** `MEASURES` is exactly `['total','weekend','holiday']` (`packages/engine/src/fairness.ts:42`); `measuresOf` (`fairness.ts:69–73`) counts 1 per counting Call with no overnight distinction, even though the engine already knows which Calls are overnight (`isOvernight` via `shift(...).postCallDate`, `packages/engine/src/context.ts:169–170`). The cross-specialty table asks for nights separately in EM, IM ("admit/round/night burden"), ICU, anaesthesia, paediatrics and O&G rows (REPORT lines 135–141); Gap 5 names `night` keyed off `postCallDate` or a Slot tag as the first new measure.
- **Late finishes are invisible.** EM fairness is "Nights, late finishes, weekends, holidays, requests per eligible FTE" (REPORT line 135). A 12-hour day ending at midnight burdens differently from one ending at 17:00, and nothing records the difference: `CallHours` carries `start` + `hours` (`packages/engine/src/types.ts:76–80`), so end clock time is derivable, but no fairness input reads it.
- **Per-Slot burden has no target.** Radiology needs "NF/swing/IR burdens and weekends separately", surgery "Primary/backup call", ICU "hot blocks" (REPORT lines 137–138, 142). `bySlot` records per-Slot counts per doctor (`fairnessRows`, `fairness.ts:222–260`; `FairnessRow.bySlot`, `types.ts:407`) and balance groups even out a doctor across Slots softly (`addBalance`, `model.ts:578–611`) — but no Soft-stage target prices per-burden equity. That target is this plan's work; 220 deliberately built none (220 Contract 5).
- **The denominator is one-size-fits-all.** Shares are proportional to **available days** (`fairnessPlan`, `fairness.ts:160–184` via `availableDays` at `context.ts:273` plus `availableBefore` at `fairness.ts:279`), scaled only by `limitFactor` (`fairness.ts:261–267`) and (once 218a merges) the FTE factor. REPORT lines 146–154 require two visible denominators — contractual FTE and **eligible exposure** to the particular duty — with the binding 1.0/1.0/0.5 → 4/4/2 arithmetic, and warns that someone on approved leave must not accumulate punitive "night debt".
- **Weekend unit and holiday horizon are fixed.** Weekends count as episodes (one Weekend Block = one weekend, `weekendKey`, `fairness.ts:76–81`; module doc lines 10–15 pins the cross-month invariant). REPORT line 152 says to count episodes, days and hours separately and to preserve holiday history across years; `HolidayWorked` (doctor/year/holidayName, `types.ts:267–272`) exists but feeds no fairness input.

**Why two runs:** 221a changes the Soft-stage fairness objective (new measures, new share weights, new expected-total functions) and the carry-over/Opening Balance arithmetic — the most delicate counting in the engine — so it needs a bounded engine checkpoint with the byte-identity gate and Strict parity proof before any weight input, Slot-form control, screen column or backup work. Display, controls and the coordinated web+Apple schema bump are a second, configuration-and-compatibility surface. One run would hide a parity or compatibility break behind passing UI tests — the same argument as 215/216/218/219/220.

**Landing order.** 221a starts only after **218a and 219a are both merged**: all three edit `fairnessPlan` shares, `fairnessRows` counting and the `expectedCalls`/`expectedWeekends` demand functions, and 221a's FTE-times-exposure weights must compose with 218a's `fteFactor` (not re-derive it) and 219a's `fairnessUnit: 'blocks'` collapsing (which stays `total`-only per 219's Planner decision 4). Text-level conflicts with unmerged 220a are acceptable: 221a reads 220's fields tolerantly (Contract item 4). Every plan keeps the default path byte-identical, so any order works after a rebase that re-runs all merged plans' frozen goldens.

## Contract to implement

1. **Two new static measures, each with its own weight in `rules.fairness`, default 0.**
   - `Measure` gains `'night'` and `'lateFinish'`; `MEASURES` becomes `['total','weekend','holiday','night','lateFinish']` (`fairness.ts:41–42`). `rules.fairness` gains `night: number` and `lateFinish: number`, absence meaning 0 (today's behaviour — the Soft loop at `model.ts:449–451` already skips `weight <= 0`, so weight 0 adds no row, no cost, no byte).
   - `night`: a counting Call counts 1 iff it is overnight — `ctx.isOvernight(slot, date)` (`context.ts:169–170`, i.e. `shift(...).postCallDate !== undefined`). Pure derivation from existing shift end-time arithmetic; no new stored flag, no Slot tag needed (Gap 5's "or a Slot tag" alternative is rejected: the overnight classification already exists and is tested).
   - `lateFinish`: a counting Call counts 1 iff its shift end clock time is at or after a department-level threshold `Department.lateFinishAfter?: "HH:MM"` (24 h clock string). Absence means the measure counts 0 for every Call (inert even at weight > 0 — a weight with no threshold prices nothing, and `check.ts` surfaces it as a setup hint, not a break). End clock time derives from the existing `CallHours.start` + `hours` (`types.ts:76–80`) through the same day-number arithmetic `shift()` uses (`context.ts:151–167`); overnight Shifts ending next morning compare by clock time of the end instant. `check.ts` refuses malformed strings (not `HH:MM`, hour > 23, minute > 59) as setup problems, never clamps or guesses.
2. **Per-Slot burden via a Slot burden-class tag, with per-class weights.**
   - New optional `Slot.burdenClass?: string` (free tag, e.g. `"hot"`, `"take"`, `"IR"`; empty/whitespace means absent). No solver effect: cover, rest, hours and `countsAsCall` are untouched — the tag is accounting and display identity only (the same class of change as 220's tier).
   - New `FairnessRow.byBurden: Record<string, number>` alongside `bySlot` (`types.ts:407`): per-doctor month counts keyed by burden class, recorded for every counting Call in a tagged Slot regardless of weights (data first, exactly as `bySlot` is recorded today).
   - New optional `rules.fairness.burdenWeights?: Record<string, number>`: one Soft-stage band target per burden class with weight > 0, using the identical band machinery (`model.ts:493–507`: share × group total − prior, floor/ceil band, p/n deviation priced at the weight). Absent class key (or weight 0) means no target for that class — no row, no cost, no byte. Class names are matched exactly; an unknown key names no Slot and prices nothing (a `check.ts` setup hint names it, never a silent drop).
   - Rationale for per-class weights rather than one `burden` measure: the departments that need this (radiology NF/swing/IR, surgery primary/backup) need the burdens *separately*, and one pooled count would re-hide exactly what the table asks to separate (REPORT lines 137, 142).
3. **Eligible exposure as the denominator, keeping the `availableDays` machinery.**
   - New pure `eligibleDays(ctx, doctor, measure): number` beside `availableBefore` (`fairness.ts:279`): the count of dates where the doctor is available (the existing `availableDays` predicate — active, no leave/day-off, some fillable running Slot, `context.ts:273–278`) **and** could incur that measure — i.e. at least one counting Slot runs that date (`slotRuns`, `context.ts:139`) which the doctor can fill (`canFill`) and which qualifies for the measure (overnight for `night`; end-time at/after threshold for `lateFinish`; burden class set for each burden class; any counting Slot for `total`/`weekend`/`holiday`, preserving today's numbers exactly).
   - Share weights become `eligibleDays × limitFactor × fteFactor` (218a's factor, composed multiplicatively exactly where `limitFactor` applies today, `fairness.ts:163–169`; with 218a's factor absent/unset it normalises to 1 and the path is numerically identical). `availableDays` stays on `FairnessRow` (`types.ts:408`) and on the screen: REPORT's "two denominators visible" is met by showing both the FTE-adjusted share inputs and the per-measure eligible exposure (Contract item 7).
   - With every FTE absent and every Slot untagged, `eligibleDays(d, 'total')` equals today's `availableDays`-plus-`availableBefore` inputs exactly (proven by the frozen gate, not by assertion).
4. **220 hook: primary/backup and home burden, tolerant of 220 unmerged.**
   - At this HEAD 220 is **written, not built** (plan commit `b8b132d`, no `presence`/`tier` keys in `types.ts:96–126`), so 221a **must not import 220's helpers**. Instead 221a defines two further static measures, `'home'` and `'backup'`, counted through local tolerant accessors: a Call counts for `home` iff its Slot's `presence` is exactly the string `'home'`; for `backup` iff its Slot's `tier` is exactly `'backup'` or `'escalation'` — any other value (including absent) reads as in-house primary and counts 0. Unknown future values never crash the solver (the same tolerant-read shape as 220's own Contract 7).
   - Each has its own weight in `rules.fairness` (`home`, `backup`), default 0. Eligible exposure for `home`/`backup` restricts to home/tiered Slots the doctor can fill. If 220a merges first, 221a rebases onto its `slotPresence`/`slotTier` helpers and drops the local accessors (a named rebase step, not a redesign: the counting semantics are identical). If 220a is still unmerged, 221a ships with the local accessors and 221b shows the columns anyway (they render 0 until a department hand-writes the keys or 220b supplies the form).
5. **Weekend accounting: episodes stay the default; days and hours are a department choice.**
   - New optional `rules.fairness.weekendUnit?: 'episodes' | 'days' | 'hours'`, absence meaning `'episodes'`. Episodes are today's semantics (`weekendKey` runs, `fairness.ts:76–81`, cross-month invariant in the module doc lines 10–15): **default because changing it would reinterpret every existing department's weekend equity and break the frozen gate.** `days` counts weekend dates with at least one counting Call by that doctor; `hours` sums that doctor's `shift().hours` on those dates (the same hours value the validator already prices). The single existing `weekend` weight prices whichever unit is selected; eligible exposure for `weekend` counts weekend-date availability under the same unit (episodes: runs with any available date; days/hours: available weekend dates).
   - Justification, binding: episodes match the "full weekends lost" burden the table names for surgery (REPORT line 137) and keep the month-boundary "counted where first worked" invariant byte-identical; days/hours exist because REPORT line 152 explicitly says a Friday overnight, a Saturday short shift and a whole weekend home-call block are not equivalent. One unit at a time (not three simultaneous weights) so the Soft stage never prices the same weekend three times over.
   - Holiday history across years: `holidayHistory: HolidayWorked[]` (input, `types.ts:267–272`, recorded per `MonthInput.holidayHistory`) feeds the holiday prior: when carry-over is on, a doctor's `priorHoliday` gains credit for the same-named holiday worked in earlier years (exact credit arithmetic is Open question 3). Default (weight 0, or no `holidayHistory` entries) is byte-identical to today.
6. **Carry-over and Opening Balance extended per measure; old Opening Balance data keeps working.**
   - `Counts` (`fairness.ts:44–49`) and `FairnessPlan.prior` gain per-measure fields (`night`, `lateFinish`, `home`, `backup`, plus `byBurden: Record<string, number>`); `prior.weekend` keeps the `earlierWeekends`-set semantics (`fairness.ts:130`) under every unit (days/hours re-derive from history Calls; episodes keep the set).
   - `OpeningTotals` (`types.ts:260–265`) gains optional `night?`, `lateFinish?`, `home?`, `backup?`, `byBurden?` fields. **Tolerant reads: absent means 0** — an old Opening Balance (only `total`/`weekend`/`holiday`) parses, migrates and generates byte-identically (the ruling-H shape: absence of every new key is the unset default, read through tolerant accessors, never direct reads). The "larger of the two, never the sum" shape (`fairness.ts:132–144`) is unchanged per measure: each new field adds only `max(0, opening − seenThrough)`.
   - 219's known limitation (Opening-Balance totals stay per-Call while `fairnessUnit: 'blocks'` collapses the month) is respected, not re-litigated: block-collapsed months and new-measure priors compose additively through the same `prior(d)` lookup the Soft stage already uses (`model.ts:483`).
7. **Display: plain-text columns, no pills/chips/tiles.**
   - Web `FairnessScreen` (`apps/web/src/features/fairness/FairnessScreen.tsx:239–258` headers, `:260–344` rows): one plain-text numeric column per new static measure (`night`, `lateFinish`, `home`, `backup`) with count + band rendering reusing `CallsBar`/`band` (`:262–289`), plus one column per burden class present in the department (header is the class name as typed, cells are counts with the band only when a weight prices that class). `availableDays` column stays; per-measure eligible exposure appears as a second plain number beside it (the two denominators, REPORT lines 146–154). YTD sections gain the same columns when carry-over is on (`:251–257`, `:322–334`). No pills, chips, icon tiles or coloured dots (the tinted-chip and icon-tile tells; the same rule as 220 Contract 6): counts travel as numerals, status through the existing band colour scale only. New `en.ts` keys only (Arabic strings remain later work per DECISIONS §26; engine messages stay English).
   - Compare (`apps/web/src/features/compare/metrics.ts:80–87` ranges, filtered by `availableDays > 0` eligibility): gains `nightsRange`, `lateFinishRange`, `homeRange`, `backupRange` per Grade (same eligible-doctor filter, same dash-when-empty rendering) and per-class burden ranges; `balanceGap` computation unchanged. Nothing here recomputes engine values: ranges read the engine's `FairnessRow` list, exactly as today (`metrics.ts:1–10` contract).
   - Rules step (`RulesStep.tsx:371–381` fairness case): one `NumberInput` per new static weight (`night`, `lateFinish`, `home`, `backup`, min 0, absent/0 = off) beside the existing `total`/`weekend`/`holiday` inputs, through the existing generic `patch('fairness', …)`; burden-class weights edit as a small class→weight list (add/remove rows; refusals write nothing). The weekend-unit select lives in the same row group.
8. **Frozen-golden gate (hard).** With every new weight at 0/absent, no `burdenClass` anywhere, no `lateFinishAfter` set, `weekendUnit` absent and no 220 keys set: the complete DMC generation payloads, validation payloads and the exact `writeLP` bytes on all three solve calls stay **byte-identical** — proven by extending `packages/engine/test/make-staffing-default-golden.mts` with a `--fairness` variant in the exact shape of 216a's `--rules` variant (`plans/reports/216a.md`): same nine real-solver cases plus fairness cases, frozen-clock wrapper, LP byte fingerprints, never regenerated after capture; plus a `--legacy` replay that strips the new keys from every fixture department and reproduces the pre-221 bytes (the ruling-H tolerance proof shape).

## Exact source scope and evidence

Every listed existing source file is a permitted edit at the cited anchor. Files labelled **verify only** are intentionally not edits. New helpers/tests have no pre-existing lines. All test/fixture scope is enumerated in Tests.

### 221a source files

| File:line | Change |
|---|---|
| `packages/engine/src/types.ts:41–42,96–126,148+,213–220,260–265,391–409` | `Measure` + `MEASURES` (`:41–42`); `Slot.burdenClass?` (`:96–126`); `Department.lateFinishAfter?` (beside `weekendDays`, `:148–151`); `rules.fairness` weights (`night`, `lateFinish`, `home`, `backup`), `burdenWeights?`, `weekendUnit?` (`:213–220`); `OpeningTotals` optional new fields (`:260–265`); `FairnessRow` new count/target/`byBurden` fields (`:391–409`; optional, absent = legacy row). |
| `packages/engine/src/fairness.ts:42–49,69–93,95–184,187–202,222–267,269–285` | `measuresOf` night/lateFinish/home/backup + burden-class counting; `weekendsOf`/`weekendKey` unit variants; `eligibleDays` beside `availableBefore`; share weights × limitFactor × fteFactor; `countsOf` per measure; `fairnessRows` new columns; carry-over + Opening Balance per measure with tolerant reads. |
| **new** `packages/engine/src/exposure.ts` | Pure per-measure eligibility predicates (which Slots qualify for which measure on which date; clock-time end comparison for `lateFinish`), no solver imports. |
| `packages/engine/src/context.ts:139–170,273–278` | Reuse `slotRuns`/`shift`/`isOvernight`/`availableDays`; no signature changes. Verify only unless a tiny date-end helper is needed. |
| `packages/engine/src/model.ts:441–511,514–576` | `addFairnessTerms` generalises over the new measures (weight-0 skip holds); `expectedCalls` per-measure demand (first-choice-grade shape kept); `expectedWeekends` unit variants; per-class burden bands. No cover/pair/limit/block edits. |
| `packages/engine/src/validate.ts:206–210` | Fairness rows flow through; no new break kind. Verify-only otherwise. |
| `packages/engine/src/check.ts:40–90` | `lateFinishAfter` shape, `burdenWeights` shape/unknown-class hint, weight-without-threshold hint, weekend-unit sanity; nothing fires when the fields are absent. |
| `packages/engine/src/rules.ts:13–60,179–239` | Catalogue entries for the new weights/unit (defaults: weights 0/absent, unit absent); `ruleSetting` covers the new keys tolerantly. |
| `packages/engine/README.md`, `CONTEXT.md`, `docs/spec.md` | Glossary: night, late finish, burden class, eligible exposure; the two-denominator display; weekend-unit semantics; 4/4/2 worked example. |
| `plans/README.md` (phase table: add the 221 row), `plans/DECISIONS.md` (append after the actual next free entry) | Register both runs and the settled semantics. |
| **new** `plans/reports/221a.md` | P23 report and evidence. |

`generate.ts`, `lp.ts`, `solver.ts`, `presets.ts`, `staffing.ts`, `evaluate.ts`, `explain.ts`, `runs.ts` are **verify only** in 221a: generate must pick the new terms up with zero edits (a test proves it, as 216a's did); no preset value changes; no candidate-reason change beyond measure names already surfaced through band messages.

### 221b source files

| File:line | Change |
|---|---|
| `apps/web/src/features/setup/RulesStep.tsx:371–381` | New weight inputs + weekend-unit select + burden-weight list, through generic `patch`; new `en.ts` keys only. |
| `apps/web/src/features/setup/ops.ts` (`slotFromForm`) + SlotForm input type | Optional `burdenClass` draft (the 215/216/217 backward-compatible pattern: omitted = unchanged; empty enabled input refused; absent omitted from JSON). |
| `apps/web/src/features/setup/SlotForm.tsx` | One burden-class text field with the "accounting identity only" hint; department late-finish control beside it or in the department step (builder cites exact lines). |
| `apps/web/src/features/fairness/FairnessScreen.tsx:234–354` | Plain-text measure columns + per-class columns + exposure numbers + YTD; reuse `CallsBar`/`band`; no pill/chip/tile rendering anywhere. |
| `apps/web/src/features/fairness/bands.ts` | Band helpers generalise to the new targets if needed; verify-only otherwise. |
| `apps/web/src/features/compare/metrics.ts:80–105`, `CompareScreen.tsx` | New per-Grade ranges + per-class burden ranges; same eligibility filter and dash rendering. |
| `apps/web/src/state/types.ts:8`, `persistence.ts`, `backup.ts` | Ruling-S schema bump **iff** Contract item 9 concludes one is needed; validating pass-through migration; old/new/future-version tests. |
| `apple/Evenrota/Store/DocumentStore.swift:40`, `BackupFile.swift` | Same number, together; comments and guards; no Swift migration (§44). |
| `apple/core/setup.ts`, `apple/core/protocol.ts` (verify kinds, extend passthrough) | Burden-class/late-finish fields ride the existing kinds (§44; Swift collects input, never rebuilds fairness arithmetic). |
| `apple/Evenrota/Setup/*` views (builder cites exact files) | Burden-class + late-finish controls through the core; fairness-screen parity columns. No share/exposure arithmetic in Swift (§44). |
| `apple/scripts/make-backup-goldens.mts`, `make-setup-goldens.mts` | Regenerate schema-dependent goldens only (iff bumped); the engine references stay byte-identical. |
| **new** `plans/reports/221b.md` | P23 report and evidence. |

**Verified list-safe or unchanged:** `FairnessPage` existing count columns; `state/selectors.ts` department pass-through; `apple/core/entry.ts` JSON pass-through kinds; `presets.ts` (no preset value changes); `export/*` (no export change — hours/compare-export deferral from 218 stands).

## Steps: 221a — fairness-measures engine

### Step 1: freeze the default path before any edit

Re-run the merged golden harness on BASE (`make-staffing-default-golden.mts --check`, `--rules --check`, `--legacy --check`) and the full engine suite; record hashes. Add the `--fairness` variant (same nine cases unchanged, plus fairness cases: an overnight-heavy month, a late-finish department, a two-burden-class department, a home/backup-keyed department, a weekend-unit department, a carry-over month with extended Opening Balance) and capture it once before any production edit. The three Apple reference fixtures and `dmc-gs.ts` are read-only inputs, never regenerated.

### Step 2: types, catalogue, exposure predicates — all inert

`Measure`/`MEASURES`, `Slot.burdenClass?`, `Department.lateFinishAfter?`, `rules.fairness` weights + `burdenWeights?` + `weekendUnit?`, `OpeningTotals`/`FairnessRow` optional fields, `exposure.ts` predicates, `check.ts` shape sanity. Typecheck and full suites green with every weight 0/absent; the frozen variants all pass unchanged. Tolerant reads proven: strip every new key from a fixture department and replay bytes.

### Step 3: counting and shares

Failing tests first, then: `measuresOf` night/lateFinish/home/backup/burden-class units; `eligibleDays` per measure (leave-date exclusion per 218 G1: leave/day-off/Holiday dates accrue no exposure); FTE × limit composition (1.0/1.0/0.5 → 4/4/2 on nights, invented data); weekend-unit days/hours counting with the episodes default byte-identical. Implement the `fairnessPlan` weight change only; `expectedCalls`/`expectedWeekends` gain per-measure demand with today's totals as the weight-0 path.

### Step 4: Soft-stage bands and parity

Failing tests first: one band target per priced measure/class with floor/ceil bands; optimiser/validator Strict parity on every new configuration (`generate.ts`'s internal check must never fire; assert equality explicitly). Re-run the frozen variants. Bench (`npm run bench`): measures off within noise of BASE; a realistic priced department reported — beyond ~3× BASE is a STOP (solver risk), not something to tune away.

### Step 5: carry-over, Opening Balance tolerance, docs, report

Failing tests first: prior per measure + per class; "larger of the two, never the sum" per new field; old Opening Balance (three fields only) replays bytes; `holidayHistory` credit only when configured. Docs (README/CONTEXT/spec with the 4/4/2 example); `plans/README.md` 221 row; DECISIONS entry; `plans/reports/221a.md`. Stop. No UI, no schema.

## Steps: 221b — weights UI, columns, compare, schema, Apple

### Step 1: Rules-step weights + Slot burden-class + late-finish controls

`RulesStep` inputs + `slotFromForm` drafts + `SlotForm`/department controls per the source table; refusals consume no id and write nothing; keys omitted at defaults; characterisation snapshots stay green for untouched Slots.

### Step 2: fairness columns + compare ranges in plain text

`FairnessScreen` columns + YTD + exposure numbers reusing `CallsBar`/`band`; `metrics.ts`/`CompareScreen` ranges; new `en.ts` keys only (Arabic strings remain later work per DECISIONS §26; engine messages stay English). Mobile/personal views unchanged. Every new control clicked for real (light/dark/RTL); no pill/chip/icon-tile rendering anywhere (design-law gate).

### Step 3: schema per ruling S, iff Contract item 9 requires it

Read the current number, bump web and Apple together, append one validating pass-through `migrate()` step, new/old/future-version tests (the future-version fixture moves one above the new number), regenerate only schema-dependent goldens with the parsed-equality proof; engine references byte-identical. If Contract item 9 concludes no bump, prove it instead: an old reader opens a fully-configured new backup and either behaves identically or refuses — with evidence, not assertion.

### Step 4: Apple parity

Rebuild the core; burden-class/late-finish controls via the shared ops; the coverage/round-trip parity test; gates g–h on the owner's Mac; i–j re-verified for the changed screens; k–l per §42/§43.

### Step 5: full gates, self-review, report

Whole-diff review; assumption search (below); every gate with evidence; `plans/reports/221b.md`; stop for planner verification. No push, no merge.

## Tests and gates

### Exact test/fixture scope

**221a:** **new** `packages/engine/test/exposure.test.ts` (eligibility predicates, clock-time ends, tolerant reads), **new** `packages/engine/test/measures.test.ts` (night/lateFinish/home/backup/burden counting, shares, 4/4/2, weekend units, carry-over, Opening Balance tolerance); `generate.test.ts` (parity + optimiser behaviour); `fairness.test.ts` (extended, existing pins unedited); `regressions.test.ts` unchanged; the golden script/fixture `--fairness` and `--legacy` variants. `dmc-gs.ts` and the three Apple reference fixtures read-only.

**221b:** `RulesStep.test.tsx`, `SlotForm.test.tsx`, `ops.test.ts` (+ characterisation verify-only), `FairnessScreen`/`bands` tests, `compare/metrics.test.ts`, `state/{persistence,backup}.test.ts`, **new** `apps/web/e2e/fairness-measures.spec.ts` (configure burden + weights → generate → fairness/compare journey), `apple/EvenrotaTests/{BackupFileTests,DocumentStoreTests,RoundTripTests,SetupParityTests,ReferenceTests}.swift`, `apple/scripts/make-backup-goldens.mts` outputs.

### Required cases (invented data only)

- **Default byte gate:** with every new weight 0/absent, no burden classes, no threshold, weekendUnit absent and no 220 keys, DMC output and LP bytes stay byte-identical (complete-result `JSON.stringify`, all three solve-call LP byte hashes, validation whole, all three Apple references unchanged).
- **Night:** overnight Calls (postCallDate set) count; day Calls do not; a night-heavy doctor prices into the night band only when the weight is set.
- **Late finish:** Calls ending at/after the threshold count; threshold absent counts 0 even at weight > 0 (with the setup hint); malformed thresholds refused at setup.
- **Burden classes:** per-class counts land in `byBurden`; priced classes band independently; an unpriced class records but never constrains; unknown weight keys price nothing with a setup hint.
- **Eligible exposure:** leave/day-off/Holiday dates accrue no exposure (218 G1 carried over); 1.0/1.0/0.5 weights over ten comparable nights → 4/4/2 targets; `contractedFraction: 1` ≡ absent still holds; exposure composes multiplicatively with `limitFactor`.
- **220 hook:** absent/unmerged 220 keys read as in-house primary (home/backup count 0, bytes identical); hand-written `'home'`/`'backup'` keys count when priced; if 220a merged, the rebase uses its helpers with identical semantics.
- **Weekends:** episodes default byte-identical (cross-month "first worked it" invariant holds); days/hours units count as specified with parity; holiday history credit only when configured.
- **Carry-over/Opening Balance:** prior per measure and per class; "larger of the two" per new field; three-field legacy Opening Balance replays bytes; grade-change `timeInGradeStart` unaffected.
- **Display:** plain-text numeric columns with bands; exposure beside available days; YTD parity; compare ranges with the eligible-doctor filter and dash rendering; no pill/chip/tile anywhere.
- **Schema:** old backups round-trip; new backups with configured measures accepted; previous-version reader refuses the new version (frozen harness, iff bumped); future version refused both ways; malformed burden/threshold/weight shapes refuse restore with no write.
- **Parity:** for every scenario above solved through `generate`, validator `strictCost` equals the optimiser's stage-2 objective, and the "Internal check failed" warning never appears.

### Gates a–f, m–n and Apple g–l

| Gate | 221a | 221b |
|---|---|---|
| **a removal/zero** | Weights removed → 0; threshold/classes removed → inert; `weekendUnit` removed → episodes; empty department. | Clear weights/threshold/classes back to absent JSON; deleting a tagged Slot keeps history (§50(i)). |
| **b Arabic** | Arabic-named fixture with priced measures on; messages intact. | Arabic Slot/doctor/class names; both digit families for weights; `?dir=rtl` walk. |
| **c time zones** | Full engine suite under `TZ=America/New_York` and `TZ=Asia/Riyadh`; end-clock-time attribution unchanged. | Same for journeys and backup round-trips. |
| **d web build** | Baseline/after sizes; STOP per §48 budget (>5 kB gzip main, >50 kB new chunk). | Same. |
| **e real files** | Planner-local: frozen golden replay, counts only. | Planner-local: real April–June import unchanged (5 Slots, 43 Doctors, 455 Calls; no new fields written), old backup restores, counts only. |
| **f privacy** | Cloud `check:privacy` output; planner runs full dictionary/ref/history. | Same for `plan/221b-…`. |
| **m tokens** | `tokens:check` unchanged. | Same. |
| **n axe** | No new UI (baseline run since worker behaviour changed). | Measure/class/exposure/compare light/dark/RTL, 0 violations; no pill/chip/tile rendering. |
| **g–l Apple** | N/A in 221a (no Swift edit; core rebuild verified by references staying identical). | g: build both schema readers. h: storage/backup/reference/setup suites, iPhone+iPad. i–j: changed screens re-verified. k–l: per §42/§43 substitutes. |

Standard commands as in P23 (`npm run typecheck`, `npm test`, both TZ engine runs, `lint:rtl`, `build`, `tokens:check`, `e2e` both browsers, `check:privacy`; Apple scripts per 215's list).

**REAL-FILE STEPS FOR THE PLANNER:** import the real April–June files into a fresh department exactly as 215 specifies and assert nothing 221 changed with defaults (5 Slots, 43 Doctors, 455 Calls; no burden/threshold/weight fields written); generate the committed April and July inputs and compare the complete frozen-clock output against the local BASE proof; restore a real backup taken before 221 in the new build and re-export it, asserting the department JSON differs only by the schemaVersion (iff bumped). Counts only, nothing raw into tracked paths.

Repeat this assumption search at the end of each run and classify every remaining hit; exclude private files explicitly:

```sh
rg -n 'burdenClass|lateFinish|eligibleDays|weekendUnit|burdenWeights|byBurden' \
  packages/engine/src apps/web/src apple/core apple/Evenrota apple/scripts \
  -g '*.{ts,tsx,mts,swift}' -g '!*.names.local.ts' -g '!rota-backup-*.json'
rg -n 'night|home|backup' packages/engine/src/fairness.ts packages/engine/src/model.ts \
  apps/web/src/features/{setup,fairness,compare} \
  apps/web/src/state \
  -g '*.{ts,tsx}' -g '!*.names.local.ts' -g '!rota-backup-*.json'
```

A per-doctor night count for display remains a legitimate use. A second "full-time exposure" store beside the FTE factor does not.

## Done criteria

- **221a:** night/lateFinish/home/backup/burden measures live with per-measure eligible exposure, FTE composition, weekend-unit choice (episodes default) and per-measure carry-over/Opening Balance with tolerant reads; all defaults inert; default-path DMC output + LP bytes and all three Apple references byte-identical; docs and DECISIONS updated; no setup control or schema bump shipped.
- **221b:** weights/unit/burden/threshold editable with errors/default omission; fairness screen shows plain-text measure columns with exposure; compare shows the new ranges; schema position per ruling S proven (bumped with both-way rejection, or no-bump proven with old-reader evidence); Apple parity golden green.
- Gates report actual pass, planner-local/cloud, or reasoned N/A, never a blanket assertion; P23 report files, assumption search and anti-slop applicability audit complete.
- No dependency/solver/preset/font/token/mark changes; source scope exactly matched. Planner spots checks the weights-to-fairness browser journey and restore, independently verifies evidence, then merges.
- **Mutation checks, restore every mutation afterwards:**
  1. Drop one new measure from `measuresOf` but not the Soft stage (or vice versa): the counting test / parity test fails.
  2. Default an absent weight to 1 instead of 0: the frozen `--fairness` variant fails.
  3. Count leave-date availability in `eligibleDays`: the no-exposure-on-leave test fails.
  4. Scale prior/Opening Balance new fields by summation instead of larger-of-two: carry-over preservation test fails.
  5. Count an absent 220 key as home/backup (truthy fallback) instead of 0: the legacy missing-key replay fails.
  6. Price all three weekend units simultaneously: the single-unit test fails.
  7. Omit the schema bump on either platform with weights persisted (iff bumped): old-reader refusal test fails.
  8. Render a measure as a pill/chip/tile: the design review fails.

## STOP conditions

- Drift greps disagree, or 218a/219a/220 merged first changing a listed contract (especially `fairnessPlan`, `measuresOf`, `FairnessRow`, `addFairnessTerms`, `expectedCalls`/`expectedWeekends`, `RulesStep`, `FairnessScreen`, `metrics.ts`, the schema files).
- 218a or 219a not merged, or their share-weight/collapsing shapes differ from this plan's assumption (multiplicative `fteFactor`; `total`-only block collapsing) — route to the planner, do not re-derive.
- Any default-path byte proof fails (golden, LP bytes, DMC regressions, Apple references). An equally-good reshuffle is a failure, not a pass; a time-limited reference run is not byte evidence.
- Optimiser/validator Strict parity breaks on any new-measure configuration, or the "Internal check failed" warning appears.
- Any need to change `Call` identity, the three-stage order, HiGHS/wasm, `lp.ts` semantics, one-Call-per-day, staffing counts, existing rule defaults, or `countsAsCall`'s default; any pay/remuneration field inside the engine (item 23 separation); any fatigue-metric conflation (REPORT line 152: fatigue stays separate from the fairness counts).
- Schema collision with another plan unresolved (two plans owning the same bump), or a previous-version reader can silently open a new-version backup with weights set.
- A product choice this plan leaves open (Open questions) is needed mid-run to proceed — route it, do not guess.

## Contract item 9: is a schema bump needed?

Yes — in 221b, one bump per ruling S. The argument, stated so the builder never re-decides it: the new `rules.fairness` weights (`night`, `lateFinish`, `home`, `backup`, `burdenWeights`, `weekendUnit`) persist inside the department record, and `Slot.burdenClass`, `Department.lateFinishAfter` and the extended `OpeningTotals` persist beside them. An old reader opening a new backup with any weight set would silently drop the weight and compute different Soft-stage fairness (and different shares on screen) with no version signal — exactly the silent-divergence case that forced 218's and 220's bumps. Tolerant engine reads protect the solver from crashing on old data; they do not protect an old reader from silently ignoring new intent. The migration itself is validating pass-through only (refuses malformed shapes with no write, inserts nothing), web and Apple bump together, and `migrate()` remains the single migration path (§44).

## Open questions

1. **Holiday-history credit arithmetic.** Recommended: when carry-over is on, `priorHoliday` gains +1 per same-named holiday in `holidayHistory` from earlier years, capped at 1 per holiday name per year. Alternative: display-only (history shown, shares untouched). Which one?
2. **Late-finish threshold granularity.** Recommended: one department-level `lateFinishAfter` clock time (Contract item 1). Alternative: per-Slot thresholds for departments whose day and night Slots end on different clocks. Is department-level enough for the first merge?
3. **Burden-class weight editing shape.** Recommended: a small class→weight list in the Rules fairness group (Contract item 7). Alternative: weights on the Slot form beside the tag. Which screen owns the numbers?
4. **Weekend hours unit source.** Recommended: `shift().hours` of the weekend Calls (Contract item 5). Alternative: clock-time span including handover. Which hours count?
5. **220-merged display order.** Recommended: if 220b merges first, home/backup columns reuse 220's plain-text suffix words; if not, 221b uses the bare words "home" and "backup". Confirm the wording in either case.
6. **Per-measure exposure display density.** Recommended: exposure as a second plain number beside available days (Contract item 7). Alternative: a tooltip/detail row per doctor. Is the inline number enough?

## Planner decisions (2026-10-12, binding)

These override anything above that disagrees. The builder does not re-decide them.

- **F1. Today's three measures keep today's denominators exactly.** `eligibleDays` applies only to the new measures (`night`, `lateFinish`, `home`, `backup`, each burden class). `total`, `weekend` and `holiday` keep `ctx.availableDays` / `availableBefore` / `weekendsAvailable` as they are at `fairness.ts:163–169`, so a non-counting Slot a doctor can fill still counts towards their `total` exposure. Contract item 3's claim that `eligibleDays(d, 'total')` reproduces today's inputs is struck; do not route the old measures through it. 218a's FTE factor still multiplies all measures, as 218 rules.
- **F2. 221a waits for 220a too; no local `presence`/`tier` accessors.** Contract item 4's untyped local reads are struck. 221a is ordered after 218a, 219a **and 220a**, and counts `home` and `backup` through 220a's own helpers. If 220a has not merged when 218a and 219a have, the builder ships 221a without `home`/`backup` and leaves them to a short follow-up; it does not invent the keys.
- **Q1 (holiday history): display only.** The engine already rotates named Holidays year on year (`context.ts:349–360`, `workedHolidayLastYear`, fed by `holidayHistory`). 221 adds no new priced credit. The fairness screen shows, per doctor, the named Holidays worked last year as plain text. No new weight, no change to `priorHoliday`.
- **Q2: department-level `lateFinishAfter` is enough** for this merge. Per-Slot thresholds wait for a department that asks.
- **Q3: the class→weight list lives in the Rules fairness group**, as recommended. The Slot form carries only the tag.
- **Q4: weekend `hours` uses `shift().hours`**, the value the validator already prices. No handover time.
- **Q5: 220 merges first (F2), so the columns reuse 220's plain-text words** for home and backup.
- **Q6: inline second number** beside available days. No tooltip.
- **Schema (Contract item 9): accepted.** 221b takes the next free `SCHEMA_VERSION` / `DocumentStore.schemaVersion` at build time as one incremental `migrate()` step (ruling S).
- **Mechanical refreshes are pre-authorised.** Where adding default-absent fields changes snapshots or fixture JSON, the builder may regenerate them, provided a parsed comparison proves the only difference is the added fields and documents without them still load. The frozen `--fairness` golden is never regenerated after capture; a change to it is a STOP.

### Round 2 planner rulings (binding, 2026-10-12)

- **F3:** the proposal in DECISIONS §70 is accepted. `packages/engine/test/calltypes.test.ts` "220a backup Calls count once…" is allocated to 221a. Replace only its obsolete catalogue-size and complete-`measuresOf`-shape assertions with the seven-measure contract (derive the count from `MEASURES`; assert each new measure's value as Contract items 1 and 4 define it for this Call: it is an overnight home backup Call, so `night`, `home` and `backup` are 1 and the others 0. **Corrected in round 3:** the round-2 wording "0" was a planner error; the Contract governs). Keep every behavioural assertion: total counting once, bySlot separation, FTE-one equivalence.
- **F4 (standing for 221a):** any existing test that pins the *size or complete key set* of a catalogue that this plan's contract deliberately extends (`MEASURES`, `measuresOf` results, `FairnessRow` keys) may be migrated in the same way without a STOP. Each one must be logged under "Catalogue-pin migrations" with file:line, and its behavioural assertions must stay. Changing any other assertion is still a STOP.

### Round 4 planner ruling (binding, 2026-10-12)

- **F5 (row shape on the default path):** the proposal at the round-3 STOP is accepted. `measuresOf` and the internal counts may derive from 220's identities, but `fairnessRows` keeps today's exact row shape (no `night`, `lateFinish`, `home`, `backup`, `byBurden` or `eligibleExposure` keys) unless the department carries **221 configuration**. 221 configuration means the *presence* of any of these: a `rules.fairness` key `night`, `lateFinish`, `home`, `backup`, `burdenWeights` or `weekendUnit`; `department.lateFinishAfter`; any `Slot.burdenClass`; or the extended Opening Balance fields. Presence is judged, not positivity: a weight set back to 0 still counts as configured. 220's `presence`/`tier` alone is not 221 configuration. Write the synthetic legacy-row regression first (red), then the fix; every frozen variant must replay byte-identically. Mutation: make 220 identities activate the extended rows, and show that `--calls` and the new regression fail.
