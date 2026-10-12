# Plan 220: Call types — presence (in-house vs home) and call tier (primary/backup/escalation)

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. **This draft is two sequential builder runs, 220a and 220b, not permission to execute both in one run.** The planner assigns exactly one. Branches: `plan/220a-call-types-engine`, then `plan/220b-call-types-app`, each from `phase-2` in a planner-created isolated worktree; 220b starts only after 220a is merged. Record `BASE=$(git rev-parse HEAD)` first. Commit after each numbered step. **Do not push, merge, open a PR, or modify the audited worktree.** Engine changes are expressly in scope for these plans, overriding P23's generic engine-change STOP for this feature only.
>
> **Where you run:** engine/web implementation and their complete tests in the cloud per DECISIONS §28; Apple builds and gates g–l on the owner's Mac, one simulator at a time, all shut down afterwards. Gate e and the full privacy dictionary/ref/history checks are planner-local. Never open `~/Downloads`, `*.names.local.ts`, or `rota-backup-*.json` in either builder run. This planning session read the repository only and writes this file outside git.
>
> **Scope:** exact files are listed below. 220a adds the Slot presence/tier fields, the per-rule home-call contribution factors, their engine accounting and validator parity, the Rules-step factor inputs, and tolerant reads. 220b adds the Slot-form controls on web and Apple via the shared core (§44), the backup-primary link control, call-back recording with panel display, rota-grid and export display in plain text, and the schema bump per ruling S. **With every Slot defaulting to in-house primary and every factor absent, the DMC output and LP bytes stay identical (a hard gate, below).** No new dependencies, no solver change, no shift codes (plan 217), no staffing-count change (plan 215), no new fairness measures (plan 221), no rule-pack machinery or compliance claims (plan 222). **220a starts only after 216a and 218a are both merged** (it touches 216a's pair/recovery/rolling code and 218a's duty-hours helper; 216a is merged, 218a is not yet at this HEAD).

**Read first:** the entire `plans/216-shift-duty-rules.md` and `plans/218-duty-hours-fte.md` (format, golden approach, schema ordering; their Planner decisions and rulings are binding context, especially ruling S: the schema number is taken at build time); `plans/reports/215a.md` and `plans/reports/216a.md`; outside-git `../_research/2026-10-12/REPORT.md` (surgery section lines 51–60 on primary/backup and home call; radiology, psychiatry and O&G home-call rows in the cross-specialty table around line 133; the England non-resident call note at line 25; capability items 5 and 16) and `ROADMAP-every-specialty.md` (plan 220 row); `../_research/2026-10-12/ENGINE-AUDIT.md` Gap 7 ("home-call flag"); P23, DECISIONS (particularly §22, §28, §44, §45, §48–54), `plans/README.md`, `CONTEXT.md`, `docs/spec.md`, `packages/engine/README.md` ("To add a rule", "How it decides"), `plans/019-design-system.md`.

## Drift check

Audited 2026-10-12: branch `phase-2`, HEAD `3fec6f0`, clean working tree — **the cited line numbers were re-verified against `3fec6f0` by reading the files this session, and the builder re-runs the greps below.** References are relative to `/Users/faisal/Rota app/.claude/worktrees/rota-phases-2-3-c8c533`.

Run these real greps, not a HEAD-only assertion, before 220a:

```sh
test "$(git branch --show-current)" = plan/220a-call-types-engine
git status --short
rg -n -F "export interface Slot" packages/engine/src/types.ts                       # 96
rg -n -F "export function pairCosts" packages/engine/src/evaluate.ts                # 146
rg -n -F "export function pairWindowDays" packages/engine/src/evaluate.ts
rg -n -F "export function callCosts" packages/engine/src/evaluate.ts                # 19
rg -n -F "export function nightRecoveryConflict" packages/engine/src/evaluate.ts
rg -n -F "function addWeeklyHours" packages/engine/src/model.ts                     # 350
rg -n -F "function weeklyHours" packages/engine/src/validate.ts                     # 286
rg -n -F "export function dutyWindows" packages/engine/src/runs.ts                   # 18
rg -n -F "export const MEASURES" packages/engine/src/fairness.ts                     # 42
rg -n -F "export function measuresOf" packages/engine/src/fairness.ts               # 69
rg -n -F "export interface FairnessRow" packages/engine/src/types.ts                 # 391
rg -n -F "export function ruleSetting" packages/engine/src/rules.ts                  # 237
rg -n -F "export function slotFromForm" apps/web/src/features/setup/ops.ts          # 445
rg -n -F "export function patchRule" apps/web/src/features/setup/ops.ts              # 555
rg -n -F "export function RotaGrid" apps/web/src/features/rota/RotaGrid.tsx          # 56
rg -n -F "export function buildExportModel" apps/web/src/features/export/model.ts    # 169
rg -n -F "export function SlotPanel" apps/web/src/features/rota/SlotPanel.tsx        # 92
rg -n -F "export const SCHEMA_VERSION" apps/web/src/state/types.ts                   # 8
rg -n -F "static let schemaVersion" apple/Evenrota/Store/DocumentStore.swift         # 40
test -f apple/core/setup.ts && test -f apple/core/protocol.ts
! rg -n "presence|callTier|primarySlotId|callBackHours|homeFactor" \
  packages/engine/src apps/web/src apple/core -g '*.{ts,tsx}'
```

For 220b, replace the engine-absence assertion with the merged 220a symbols (`slotPresence`, `homeFactor`, `callBackHours`) and require the 220a report. 218a must be merged before 220a starts: assert `sessionHoursOf`/`contractedFraction` exist (218's Contract items 1–3); if 218a is deferred, STOP rather than building 220's weeklyHours factor on the Call-only helper. If any plan touching `SlotForm.tsx`, `slotFromForm`, `RotaGrid.tsx`, `SlotPanel.tsx`, `export/model.ts`, `fairness.ts`, `runs.ts` or the schema files merges first, STOP with the changed symbols and a proposed refreshed scope.

## Why

A surgical department runs tiered, mixed-presence cover, and today the model cannot say so:

- **No presence flag.** Home call vs in-house call is representable only as different Slots with different hours; there is no difference in rest handling, hours caps, or fairness (audit §2 row e). Gap 7 names the "home-call flag for rest/hours differentiation" as the remaining small item once Slots have tags.
- **No tier.** General surgery, urology and other subspecialties need "configurable resident primary call, senior backup and consultant availability, with site-specific attendance requirements" (REPORT lines 53–55); OHSU ENT has PGY4–5 week-long home backup, Wisconsin neurosurgery senior home backup, Jefferson orthopaedics PGY5 backup. A backup Slot today is just another Slot: nothing links it to its primary, and nothing distinguishes its burden.
- **Call-backs are invisible.** "Home-call availability must record call-back work separately" (REPORT line 63); capability item 5 demands presence requirement, availability interval, expected/actual work, backup tier and recovery trigger stored separately (REPORT line 195).
- **Recovery is not interchangeable with leave.** Capability item 16 makes protected recovery a first-class state (REPORT line 206); England's non-resident call has separate provisions — 24 h spans, 8 h total / 5 continuous overnight rest expectations, distinct next-day and disrupted-rest responses (REPORT line 25) — which belong to the rule-pack plan (222), not here.
- **Fairness cannot see burden type.** Measures are exactly `total`, `weekend`, `holiday` (`fairness.ts:42`); per-Slot burden is recorded (`bySlot`, `fairness.ts:222–260`, `types.ts:391+`) but primary vs backup equity has no target. That target belongs to plan 221; 220 must not invent a measure.

220 adds presence + tier as Slot identity, per-rule home-call contribution factors defaulting to today's behaviour, call-back recording as data (the hook the later planned-vs-actual plan builds on), and plain-text display — with the solver semantics otherwise unchanged.

**Why two runs:** the contribution factors change optimiser costs and validator breaks, so they need a bounded engine checkpoint with the byte-identity gate and Strict parity proof (220a) before any form, grid, export or backup work. Display, call-back recording, the backup link control and the coordinated web+Apple schema bump are a second, configuration-and-compatibility surface (220b). One run would hide a parity break behind passing UI tests.

## Contract to implement

1. **Presence type.** New optional `Slot.presence?: 'inHouse' | 'home'` (`types.ts:96–126`, beside `countsAsCall` at `:125`). Absence means in-house. Tolerant engine read through a new `slotPresence(slot)` helper beside `countsAsCall()` (`context.ts:143–151`): anything other than the exact string `'home'` reads as in-house, so old documents and unknown future values never crash the solver. `check.ts` refuses any other string as a setup problem (same pattern as the Call-Gap/night-override sanity at `check.ts:50–51`).
2. **Call tier and the backup–primary relation.** New optional `Slot.tier?: 'primary' | 'backup' | 'escalation'` (absence = primary) and `Slot.primarySlotId?: Id`. The relation is explicit, per date, and grade-separated: a backup (or escalation) Slot names its primary Slot; the two Slots run on the same date and carry **different Grade chains** (e.g. junior primary, senior backup, consultant escalation — the REPORT surgery/OHSU/Wisconsin shape). The engine needs **no new covering constraint**: primary and backup Slots are independently filled Slots (cover rows, `model.ts:100–120`), and the per-doctor-per-date `<= 1` row (`model.ts:121–125`) already guarantees the backup holder differs from the primary holder on the same date. `check.ts` refuses a dangling `primarySlotId` (unknown id), a self-link, and a link on a primary-tier Slot; it does **not** judge seniority (Grade carries only `isResident`, `types.ts:12–16`, so "senior" is the department's Grade-chain choice, stated in the form hint). Tier has no solver effect beyond the home-factor accounting below: an escalation Slot is an ordinary Slot for cover, rest and hours — its tier is accounting and display identity. Candidate/reason strings name the tier (e.g. "backup for Night").
3. **Home-call contribution to rest and hours — per-rule factors, defaulting to today's behaviour.** Five rules gain an optional `homeFactor?: number` in `[0, 1]`, absence meaning 1 (full contribution, exactly today's behaviour):
   - `minRest`, `noQuickReturn` (`evaluate.ts:146–200`): when **either** Call in the pair is home (`slotPresence`), the priced units for that pair are multiplied by the rule's factor; factor 0 means a home-involving pair never breaks that rule.
   - Recovery, `maxConsecutiveNights.restHoursAfter` (`nightRecoveryConflict`, `evaluate.ts:203–228`): same either-side scaling; 0 means home nights need no post-run recovery through this rule.
   - `rollingHours` (216a, `runs.ts:18–90` hours windows + `validate.ts` window twin): home Slot hours count at factor × hours.
   - `weeklyHours` (`model.ts:350–372`, `validate.ts:286–309`, flowing through 218a's per-date duty-hours helper): the factor scales the Call-hours part only; day-work session hours (218a) are unaffected — sessions are worked where they are worked.
   
   Explicitly **unchanged**: `postCallOff` (an overnight home call still ends after midnight — `context.ts:151–167` — so its Post-call Day is still protected), `callGap` (`countsAsCall`, `context.ts:143–151`, still governs; a home Q-call still gaps), `maxConsecutiveNights.max` / `maxConsecutiveLongShifts` / `maxConsecutiveDays` run caps (a home night is still a night on the run), `dayOffPer7` occupancy (a home Call still occupies its date), `maxShiftLength`, and all day-work rules. England's separate non-resident provisions (REPORT line 25) belong to plan 222, never to these factors. `pairWindowDays` (`evaluate.ts:229+`) needs **no change**: factors only shrink priced units, never widen the interaction reach — prove it by test (a far pair with factor 0 stays silent AND a far pair with factor 1 behaves as today).
4. **Call-backs: in scope as data and display, out of scope for rest accounting.** New optional `Call.callBackHours?: number`: hours of actual work during a home call (REPORT line 63; capability item 5). In 220 it is **stored, validated for shape, displayed and persisted — and nothing else**: no solver, validator-rest or hours rule reads it. Recomputing rest from actual work belongs to the planned-vs-actual plan (roadmap "Later: planned vs actual duty"). Shape validity: finite number ≥ 0; the SlotPanel/call-back editor and any import path refuse negative, NaN/Infinity and non-numeric values with no write; values above the Slot's shift hours on that date are refused (actual work cannot exceed the availability interval). The engine ignores the field entirely (a dedicated no-effect test pins this).
5. **Fairness: count as today; separate primary/backup targets deferred to 221.** `MEASURES` stays `['total','weekend','holiday']` (`fairness.ts:42`); `measuresOf` (`fairness.ts:69–73`) is untouched — a backup Call in a counting Slot counts exactly one, as today. Per-Slot burden is already recorded per doctor (`bySlot`, `fairnessRows`, `fairness.ts:222–260`; `FairnessRow.bySlot`, `types.ts:391+`), so a department can already see who carries backup. A department that does not want backup duty in fair shares unticks `countsAsCall` on the backup Slot (the existing Night-Float pattern, `SlotForm.tsx:372`, `context.ts:143–151`). Dedicated primary/backup/homeness fairness measures are plan 221's work (roadmap row 221; audit row m).
6. **Display: tier and presence in the rota grid and the exports, in plain text.** No pills, chips, icon tiles or coloured dots (the tinted-chip and icon-tile tells): the Slot's full words travel with its name. `RotaGrid.tsx:73–78` headers render `{s.name}` today; 220b appends a plain-text suffix naming only non-default parts (in-house primary shows the bare name; others show e.g. "Night — home, backup for Day"). Cell aria labels (`rota.cell.aria.held/empty`, `RotaGrid.tsx:133–145`) carry the same words, and a plain-text legend line under the grid states the abbreviations used (HC/home-call, PC/post-call, NF/night-float per REPORT line 65). Exports: `slotNames` (`export/model.ts:179`, consumed by the Excel header at `excel.ts:78` and the PDF/HTML renderers through the one export model, `export/model.ts:26–40`) carry the identical suffix; `ExportModel` gains an optional `slotLegend?: string[]` rendered by the Excel/PDF/HTML header blocks (builder cites each renderer's exact lines). `SlotsStep.tsx:44–112` summaries show presence/tier beside hours/grades. All new strings through `t()`; `en.ts` keys only (Arabic strings remain later work per DECISIONS §26; engine messages stay English).
7. **Defaults and tolerant reads (the frozen golden).** Every new Slot key is omitted from JSON at its default (`slotFromForm`, `ops.ts:445–497`, following the `countsAsCall` omit-at-default at `:497`); every `homeFactor` is omitted at absent/1; `callBackHours` is absent unless recorded. Absent always means today's behaviour (in-house, primary, factor 1, no call-back). Reads never patch stored settings (`ruleSetting`, `rules.ts:237–239`, covers the new factor keys the same way it covers the eight 216a rules). With defaults, the complete DMC result bytes and all three solve-call LP bytes are identical (hard gate, Tests).
8. **Schema: one bump, in 220b, number taken at build time per ruling S.** The fields are optional-additive, but an old reader opening a new backup with home Slots or factors < 1 would compute different rest/hours breaks with no version signal — exactly what a bump prevents (same argument as 216 Contract 9, 218 Contract 9). 220b takes the **next free number on phase-2 when its builder starts** (ruling S: 216's "fixed 4" superseded, `216-shift-duty-rules.md:282`; 218 G5, `218-duty-hours-fte.md:255`), bumps `SCHEMA_VERSION` (`apps/web/src/state/types.ts:8`) and `DocumentStore.schemaVersion` (`apple/Evenrota/Store/DocumentStore.swift:40`) together, with a pass-through `migrate()` step that only *validates* the new optional fields' shapes (refusing malformed values with no write) and inserts nothing. Web and Apple bump together; `migrate()` remains the single migration path (§44; Swift never rebuilds call-type logic).

## Exact source scope and evidence

Every listed existing source file is a permitted edit at the cited anchor. Files labelled **verify only** are intentionally not edits.

### 220a source files

| File:line | Change |
|---|---|
| `packages/engine/src/types.ts:96–126,183–222,320–355` | `Slot.presence?`, `Slot.tier?`, `Slot.primarySlotId?`; `Call.callBackHours?`; `homeFactor?` on the five rule settings (minRest, noQuickReturn, maxConsecutiveNights, rollingHours, weeklyHours). |
| `packages/engine/src/context.ts:143–180` | `slotPresence()`, `slotTier()`, `isHome(slot)` helpers beside `countsAsCall()`/`shift()`/`isOvernight()`. |
| `packages/engine/src/evaluate.ts:19–60,142–240` | `callCosts` verify (no change); `pairCosts` either-side home scaling for minRest/noQuickReturn; `nightRecoveryConflict` scaling; `pairWindowDays` verify-only (reach proof by test). |
| `packages/engine/src/runs.ts:18–90` | Home-scaled hours inside hours-window enumeration; run/occupied windows untouched. |
| `packages/engine/src/model.ts:121–125,350–372` | One-per-day row verify-only (the backup-holder guarantee); weeklyHours home-scaled Call hours via the 218a helper. |
| `packages/engine/src/validate.ts:73–90,286–330` | doubleBooked/multi-doctor check verify-only; weeklyHours + window twins mirror the scaled hours. |
| `packages/engine/src/check.ts:40–60` | Presence/tier/link/factor/call-back shape sanity as setup problems; nothing fires when the fields are absent. |
| `packages/engine/src/fairness.ts`, `generate.ts`, `explain.ts`, `staffing.ts`, `presets.ts`, `lp.ts`, `solver.ts` | **verify only** (no measure, stage, or preset change; explanations pick up tier/presence words through pair/validator messages — a test proves it). |
| `packages/engine/README.md`, `CONTEXT.md` (glossary: Presence, Tier, Call-back), `docs/spec.md` §3–4 | Document presence/tier, either-side factor semantics, the unchanged rules, and the call-back data-only status. |
| `apps/web/src/features/setup/RulesStep.tsx:11–34,156+` | One factor input per each of the five rules (number 0–1, placeholder 1), with the either-side hint from Contract 3. |
| `apps/web/src/i18n/en.ts` (near `setup.rules.*`) | New label/hint keys only; no changes to existing strings. |
| `plans/README.md` (phase table), `plans/DECISIONS.md` (append after the actual next free entry) | Register both runs and the settled semantics. |
| **new** `plans/reports/220a.md` | P23 report and evidence. |

`apps/web/src/features/setup/ops.ts` needs **no edit in 220a**: `patchRule` (`ops.ts:555+`) is generic over `RuleSettings`, exactly as 216a found.

### 220b source files

| File:line | Change |
|---|---|
| `apps/web/src/features/setup/ops.ts:406–497` (`SlotFormInput`, `slotFromForm`) | Optional `presence` / `tier` / `primarySlotId` drafts (the 215/216b backward-compatible pattern: omitted = unchanged; invalid = refusal consuming no id and writing nothing; defaults omit the keys). New pure `setCallBackHours` op for per-Call recording with the Contract-4 refusals. |
| `apps/web/src/features/setup/SlotForm.tsx:78–160,372–373` | Presence select (In-house / Home), tier select (Primary / Backup / Escalation), primary-link picker (shown only for backup/escalation; options are the department's primary Slots), with the different-Grade-chain hint from Contract 2. |
| `apps/web/src/features/setup/SlotsStep.tsx:44–112` | Summary text gains presence/tier, e.g. "Night · home · backup for Day". |
| `apps/web/src/features/rota/RotaGrid.tsx:56–180` | Header suffixes, extended aria labels, plain-text legend line (Contract 6). |
| `apps/web/src/features/rota/SlotPanel.tsx:92+` | Presence/tier line for the selected cell; call-back hours field for home-call holders (through the new op; refusals write nothing). |
| `apps/web/src/features/export/model.ts:26–40,169–215` | Suffixed `slotNames`; optional `slotLegend`. |
| `apps/web/src/features/export/excel.ts:78+`, PDF + HTML renderers (builder cites exact lines) | Render the suffixed names and the legend; no other layout change. |
| `apps/web/src/state/types.ts:8`, `persistence.ts`, `backup.ts` | Next-free `SCHEMA_VERSION`; validating pass-through migration; old/new/future-version tests (future fixture = taken + 1; valid new-version fixture with a home backup Slot, a factor < 1 and a call-back). |
| `apple/Evenrota/Store/DocumentStore.swift:39–40,83`, `BackupFile.swift:4,44–45,82–86` | Same version; comments and guards (no Swift migration — the core's `migrate` kind does it). |
| `apple/core/setup.ts:32,186,309–320`, `apple/core/protocol.ts:10–25` (verify kinds, extend `slotFromForm` passthrough) | Presence/tier/link fields ride the existing `slotFromForm` kind (§44; Swift collects input, never rebuilds department JSON). |
| `apple/Evenrota/Setup/*Slot*` + Doctor/rota views (builder cites exact files) | Presence/tier/link controls through the core; grid/panel display parity. No rule, share, or hours arithmetic in Swift (§44). |
| `apple/scripts/make-backup-goldens.mts`, `make-setup-goldens.mts` | Regenerate schema-dependent goldens only; the engine reference fixtures stay byte-identical. |
| `plans/207-apple-rota-import.md`, `209-apple-monthly-inputs.md` (planner-owned) | Contract notes for the unbuilt Apple Slot/call-back screens if still unbuilt. |
| **new** `plans/reports/220b.md` | P23 report and evidence. |

## Steps: 220a — engine call types and factor inputs

### Step 1: freeze the default path before any edit

Capture a BASE-produced golden of the complete DMC behaviour with **default settings**, extending the 215a/216a golden harness (`make-staffing-default-golden.mts`, fixtures `staffing-default-golden.json` SHA-256 `f97157c54464b032d0fb0a6d700ef1ed24ae18b2ad43ef70b122e7241348d654` and `rules-default-golden.json`) with 220 cases — a home backup Slot department and a factor-<1 department — rather than adding a third script; if the planner has merged the harnesses, extend the merged one. Capture April DMC generation (no seed, seed 1), July references, published-May validation with April history, plus `writeLP` bytes for all three solve calls (solver wrapper freezing `seconds`, whole-result `JSON.stringify`, exactly as 215a Step 1). The three Apple reference fixtures and `dmc-gs.ts` are read-only inputs, never regenerated. Keep the existing proofs unchanged (`regressions.test.ts`, `generate.test.ts` parity/pins, `fairness.test.ts` block-crossing parity, `ReferenceTests.swift`).

### Step 2: types, helpers, setup sanity — all default-inert

Add `Slot.presence?`/`tier?`/`primarySlotId?`, `Call.callBackHours?`, and the five `homeFactor?` keys; `context.ts` helpers (`slotPresence`, `slotTier`, `isHome`); `check.ts` shape sanity (presence/tier strings, dangling/self/misplaced link, factor in [0,1] finite, call-back finite ≥ 0 — as setup/validation problems, never silent clamps). Typecheck; run the full engine suite and the web suite — the only expected failure is the RulesStep maintenance test if it pins the rule-settings shape, which Step 5 turns green. Nothing else may change; the Step-1 golden replays `--check` green.

### Step 3: pair rules scale home-involving pairs (predicate first, tests first)

Failing tests in `rules.test.ts` style first: minRest home pair at factor 0 silent vs in-house pair breaks; factor 0.5 prices fractional units; noQuickReturn direction × home combinations; recovery after a home night at 0 vs 1; far-pair reach identical with factor 0 and 1 (`pairWindowDays` proof). Implement the either-side scaling in `pairCosts` and `nightRecoveryConflict`, each guarded so absent/1 factors take the identical numerical path (normalise to 1 at the read; store the absent key untouched). Validator mirrors come free through the shared predicates (`validate.ts` pair loop); prove parity through `generate` stage-2 objective equality.

### Step 4: hours rules scale home hours; validator twins

Failing tests first: rollingHours with seven 12 h home shifts at factor 0 passes where in-house breaks (`runs.test.ts` window style); weeklyHours home Call hours at 0 vs combined Call+session accounting (218a helper) unchanged for sessions; `windowCosts` validator twin agrees. Implement in `runs.ts` hours enumeration and the weeklyHours model/validator call-sites. Bench (`npm run bench`): with all fields absent, timings within noise of BASE; with a home-call department (factors < 1), report solve times — a blow-up beyond ~3× BASE is a STOP (solver risk), not something to tune away silently. If 218a's helper shape changed at merge, STOP and route to the planner rather than re-deriving duty hours.

### Step 5: factor inputs, call-back no-effect proof, docs, report

Failing test first: `callBackHours` on any Call changes no cost, no break, no LP byte. Add the five Rules-step factor inputs with the either-side hint (Contract 3) and `en.ts` keys; maintenance test green plus interaction cases (factor persists; invalid >1/negative refused and restores on blur; absent stays absent in JSON). Acceptance scenarios as engine tests (Tests). Docs (README/CONTEXT/spec), run registration, DECISIONS entry, `plans/reports/220a.md`; stop. No Slot-form controls, no grid/export change, no schema change yet.

## Steps: 220b — Slot forms, display, call-backs, schema, Apple

### Step 1: per-Slot presence/tier/link in the Slot form

`SlotFormInput` + `slotFromForm` + `SlotForm` + `SlotsStep` per the source table: selects with in-house/primary preselected; primary-link picker listing primary Slots; the different-Grade-chain hint; refusals consume no id and write nothing; keys omitted at defaults (`ops.characterisation` snapshots stay green). Apple controls ride the extended `slotFromForm` core kind (`apple/core/setup.ts:309–320`).

### Step 2: grid, panel, export display + call-back recording

RotaGrid headers/aria/legend; SlotPanel presence/tier line and the call-back hours field (new op; invalid input refused with the stored value restored); export `slotNames` + legend in Excel/PDF/HTML. New `en.ts` keys only. Every new control clicked for real (light/dark/RTL); no pill/chip/icon-tile rendering anywhere (design-law gate).

### Step 3: schema bump in web and Apple together

Ruling S: take the next free number on phase-2 at builder start; bump both constants; validating pass-through migration; new/old/future-version tests (future fixture = taken + 1; schema-(taken−1) reader rejection harness frozen at BASE); regenerate only schema-dependent goldens. The three engine references stay byte-identical.

### Step 4: Apple parity + contract notes

Rebuild the core (the engine change rides along); run gates g–h (storage/backup/reference/setup-parity suites); i–j justified for the new Slot controls with the existing setup/backup screens re-verified; k–l per the standing simulator substitutes (§42/§43). Append contract notes to unbuilt Apple plans if still unbuilt (planner-owned text, no phantom Swift).

### Step 5: full gates, self-review, report

Whole-diff review; the assumption search (216/218 shape, excluding private globs); every gate a–f (+m–n) with evidence; `plans/reports/220b.md`; stop for planner verification. No push, no merge.

## Tests and gates

### Exact test/fixture scope

**220a:** `packages/engine/test/rules.test.ts` (home-factor predicate units), `runs.test.ts` (scaled-hours windows), **new** `packages/engine/test/calltypes.test.ts` (presence/tier/link/call-back units + acceptance scenarios), `generate.test.ts` (parity + optimiser behaviour: a home pair at factor 0 must *not* empty/move a Slot), `regressions.test.ts` (unchanged pins), the extended golden script/fixtures, `apps/web/src/features/setup/RulesStep.test.tsx` (maintenance + factor interactions). `dmc-gs.ts` and `apple/EvenrotaTests/Fixtures/reference-{none,1,arabic-none}.json` are read-only.

**220b:** `apps/web/src/features/setup/SlotForm.test.tsx`, `SlotsStep.test.tsx`, `ops.test.ts` (+ characterisation snapshots verify-only), `features/rota/RotaGrid.test.tsx`, `SlotPanel.test.tsx`, `features/export/*` tests, `state/persistence.test.ts`, `backup.test.ts`, **new** `apps/web/e2e/call-types.spec.ts` (home backup department → generate → grid legend → export journey), `apple/EvenrotaTests/{BackupFileTests,DocumentStoreTests,RoundTripTests,SetupParityTests,ReferenceTests}.swift`, `apple/scripts/make-backup-goldens.mts` outputs.

### Required cases (invented data only)

- **Default byte gate:** with every Slot in-house primary, all factors absent and no call-backs, DMC output and LP bytes stay byte-identical (complete-result `JSON.stringify`, all three solve-call LP byte hashes, validation whole, all three Apple references unchanged); `pairWindowDays` returns today's value with and without home Slots at default factors.
- **Presence/tier identity:** absent reads as in-house primary everywhere (engine, RulesStep, forms); unknown presence string reads as in-house in the engine and is refused at setup; a backup Slot and its primary on the same date always have different holders (one-per-day rule; assert with two eligible doctors); an empty primary with a filled backup is legal and explained as naming the tier.
- **Link sanity:** dangling `primarySlotId`, self-link, and link-on-primary are refused at setup with no write; identical Grade chains are allowed (no seniority model exists) with the hint shown.
- **Home factors:** minRest night→day home pair at 0 silent while the identical in-house pair breaks; 0.5 prices half units; noQuickReturn home combinations follow the same either-side rule in the overnight→non-overnight direction only; recovery after a home-night run at 0 silent, at 1 breaks; rollingHours seven home 12 h shifts at 0 pass, in-house break; weeklyHours home Call hours scale while session hours do not; fractional factors keep optimiser/validator Strict parity on every configuration.
- **Unchanged rules:** postCallOff fires after a home night; callGap fires between home Calls; run caps count home nights; dayOffPer7 occupancy counts home Calls; maxShiftLength prices a long home Call — one case each.
- **Call-backs:** recorded hours persist, render in the panel and survive round-trip; generation, validation, LP bytes and fairness are identical with and without them; negative/NaN/over-shift values refused with no write.
- **Fairness untouched:** backup Calls in counting Slots count one in totals; `bySlot` separates primary/backup per doctor; `contractedFraction: 1` ≡ absent still holds; no fourth measure exists.
- **Display:** headers show bare names for in-house primary and full-word suffixes otherwise; aria labels match; legend lists every non-default Slot once; Excel/PDF/HTML carry the same names + legend; SlotForm refusals write nothing; `?dir=rtl` walk clean.
- **Schema:** old backups round-trip; new-version backups with home Slots/factors/call-backs accepted; previous-version reader refuses the new version (frozen harness); future version refused both ways; malformed presence/tier/factor/call-back refuse restore with no write.
- **Parity:** for every scenario above solved through `generate`, validator `strictCost` equals the optimiser's stage-2 objective, and the "Internal check failed" warning never appears.

### Gates

| Gate | 220a | 220b |
|---|---|---|
| **a removal/zero** | Factors removed → 1; presence/tier/link removed → defaults; `homeFactor 0` on every rule; empty department. | Clear presence/tier/link/call-back back to absent JSON; deleting a backup Slot keeps history (§50(i)). |
| **b Arabic** | Arabic-named fixture with home factors on; messages intact. | Arabic Slot names with suffixes/legend; both digit families for factors/call-backs; `?dir=rtl` walk of SlotForm/grid/panel/exports. |
| **c time zones** | Full engine suite under `TZ=America/New_York` and `TZ=Asia/Riyadh`; overnight/home classification unchanged. | Same for journeys and backup round-trips. |
| **d web build** | Baseline/after sizes; STOP per §48 budget (>5 kB gzip main, >50 kB new chunk). | Same. |
| **e real files** | Planner-local: DMC regressions + golden replay, counts only. | Planner-local: real April–June import unchanged (455 Calls, 5 Slots), old backup restores, counts only. |
| **f privacy** | Cloud `check:privacy` output; planner runs full dictionary/ref/history. | Same for `plan/220b-…`. |
| **m tokens** | `tokens:check` unchanged. | Same. |
| **n axe** | Rules-factor inputs light/dark, 0 violations. | SlotForm/grid/panel/export-legend light/dark/RTL, 0 violations; no pill/chip/tile rendering. |
| **g–l Apple** | N/A in 220a (no Swift edit; core rebuild verified by references staying identical). | g: build both schema readers, no new warnings. h: storage/backup/reference/setup suites, iPhone+iPad. i–j: Slot controls verified; §52 exceptions narrowly documented. k–l: per §42/§43 substitutes. |

Standard commands as in P23 (`npm run typecheck`, `npm test`, both TZ engine runs, `lint:rtl`, `build`, `tokens:check`, `e2e` both browsers, `check:privacy`; Apple scripts per 215's list).

**REAL-FILE STEPS FOR THE PLANNER:** import the real April–June files into a fresh department exactly as 215 specifies and assert nothing 220 changed with defaults (5 Slots, 43 Doctors, 455 Calls; no presence/tier/factor/call-back fields written); generate the committed April and July inputs and compare the complete frozen-clock output against the local BASE proof; restore a real backup taken before 220 in the new build and re-export it, asserting the department JSON differs only by the schemaVersion. Counts only, nothing raw into tracked paths.

## Done criteria

- **220a:** presence/tier/call-back types live with tolerant reads; five home factors scale pair units and home hours with parity proven; all defaults inert; default-path golden, DMC regressions and the three Apple references byte-identical; factor rows shipped; scenario suite green; docs and DECISIONS updated; no Slot-form, display or schema change shipped.
- **220b:** presence/tier/link editable through the core on web and Apple with omit-at-default; grid/export plain-text display with legend; call-back recording with panel display and no engine effect; schema bumped in web and Apple together per ruling S with old-reader rejection proven both ways and references byte-identical; Apple gates g–h run, i–l justified; unbuilt Apple plans' contracts annotated if still unbuilt.
- Gates reported with actual evidence or reasoned N/A; mutation checks below restored afterwards.
- **Mutation checks (restore every one):** (1) apply the factor only when the *later* Call is home → the either-side home test fails; (2) default an absent factor to 0 → the default golden fails; (3) exclude backup Slots from `measuresOf` → the fairness-untouched test fails; (4) add a covering constraint linking backup to primary holders → the empty-primary test fails; (5) feed `callBackHours` into rest/hours → the no-effect test fails; (6) skip the link validation → the dangling-link test fails; (7) revert the schema bump on either platform → the old-reader/round-trip tests fail; (8) render tier as a pill/chip/tile → the design review fails.

## STOP conditions

- Drift greps disagree, or 215/216b/217/218 merged first changing a listed contract (especially `slotFromForm`, `patchRule`, `pairCosts`, `runs.ts` windows, the 218a duty-hours helper, `RotaGrid.tsx`, `export/model.ts`, the schema files).
- 218a not merged, or its duty-hours helper shape differs from this plan's assumption (one per-date helper used by both weeklyHours and rollingHours per 218 G3) — route to the planner, do not re-derive.
- Any default-path byte proof fails (golden, LP bytes, DMC regressions, Apple references). An equally-good reshuffle is a failure, not a pass; a time-limited reference run is not byte evidence.
- Optimiser/validator Strict parity breaks on any home-factor configuration, or the "Internal check failed" warning appears.
- Solver risk: with factors < 1, a realistic home-call department exceeds ~3× BASE solve time — route to the planner with measurements (relates to DECISIONS §47).
- Any need to change `Call` identity, `MEASURES`, the three-stage order, HiGHS/wasm, `lp.ts` semantics, one-Call-per-day, staffing counts, or existing rule defaults; any England non-resident provision smuggled into the factors (belongs to 222); any preset value presented as a compliance standard.
- Schema number collision unresolved (two plans owning the same bump), or a previous-version reader can silently open a new-version backup with home Slots or factors set.
- A product choice this plan leaves open (Open questions) is needed mid-run to proceed — route it, do not guess.

## Planner decisions (2026-10-12, binding on both runs)

The planner (Opus) reviewed this draft against phase-2 `3fec6f0`.

- **V: `homeFactor` scales the threshold or the hours, never the priced units.** This replaces Contract 3's "units multiplied by the factor".
  - For the rest rules, the required rest for a home-involving pair becomes `hours × homeFactor`. That covers `minRest.hours`, `noQuickReturn.hours` and `maxConsecutiveNights.restHoursAfter`. A break still prices 1 integer unit, so Hard, Strict and Soft keep their meaning: a Hard rule stays a prohibition at the reduced threshold. Factor 0 means the threshold is 0, so the pair never breaks.
  - For the hours rules (`rollingHours`, and `weeklyHours` through 218a's helper), a home Call contributes `hours × homeFactor`. That part is as drafted.
  - Add a test at Hard strength with factor 0.5: a home pair with rest of 0.6 × minRest is allowed; with 0.4 × minRest it is forbidden.
- **Question 1: accepted.** An explicit `Slot.primarySlotId`; several backups per primary allowed.
- **Question 2: accepted.** Either side. The department sets the factor; the form hint says "a pair involving home call needs this fraction of the rest".
- **Questions 3, 4, 5 and 6: accepted as recommended.** Post-call protection stays full. Call-backs are data and display only, kept out of the 220 exports. Fairness is deferred to 221. Escalation is an ordinary Slot.
- **Question 7: accepted.** 220a starts after 218a merges.
- **Question 8: accepted.** Ruling S applies.

## Open questions

1. **Backup–primary link shape.** Recommended: the explicit `Slot.primarySlotId` in Contract 2 (same date, different Grade chains; engine needs no new constraint). Alternative: a naming convention or an implicit same-date pairing with no stored link — rejected in this draft because links must survive renames and support several backups per primary. Confirm or choose the alternative.
2. **Either-side vs earlier-side factor scope.** Recommended: a home Call on *either* side of a rest pair scales the pair (Contract 3) — simple, explainable ("a pair involving home call counts at the configured fraction"). Alternative: scale only when the *earlier* Call is home. Confirm.
3. **Post-call protection after home nights stays full.** Recommended: yes (Contract 3) — an overnight home call still ends after midnight, and England's distinct non-resident rest table belongs to plan 222. Confirm, or scope a home-specific post-call variant now.
4. **Call-backs data-only in 220.** Recommended: stored, displayed (SlotPanel) and persisted, with rest/hours recomputation deferred to the planned-vs-actual plan (Contract 4). Confirm; also confirm call-backs stay out of the 220 exports (available to the later plan through the `Call` field).
5. **Fairness separation deferred to 221.** Recommended: 220 changes no measure and no counting; primary/backup equity targets are 221's work (Contract 5). Confirm.
6. **Escalation tier semantics.** Recommended: consultant escalation is an ordinary Slot for the solver — tier is accounting/display identity only, with cover filled and `countsAsCall` governing (Contract 2). Confirm, or state what escalation must additionally enforce.
7. **Release order.** Recommended: 220a starts after **both** 216a and 218a merge (Scope), since the weeklyHours factor rides 218a's helper. Confirm, or allow 220a on Call-hours only with 218a integration as 220c.
8. **Schema number at build time.** Recommended: ruling S applies — 220b takes the next free number when its builder starts, as one incremental `migrate()` step (Contract 8). Confirm the queue position against 216b/218b at assignment.
