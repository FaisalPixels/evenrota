# Plan 215: Slot staffing counts

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. **This draft is two sequential builder runs, 215a and 215b, not permission to execute both in one run.** The planner assigns exactly one. Branches: `plan/215a-slot-staffing-engine`, then `plan/215b-slot-staffing-app`, each from `phase-2` in a planner-created isolated worktree; 215b starts only after 215a is merged. Record `BASE=$(git rev-parse HEAD)` first. Commit after each numbered step. **Do not push, merge, open a PR, or modify the audited worktree.** Engine changes are expressly in scope for these plans, overriding P23's generic engine-change STOP for this feature only.
>
> **Where you run:** engine/web implementation and their complete tests in the cloud per DECISIONS §28; Apple builds and gates g–l on the owner's Mac, one simulator at a time, all shut down afterwards. Gate e and the full privacy dictionary/ref/history checks are planner-local. Never open `~/Downloads`, `*.names.local.ts`, or `rota-backup-*.json` in either builder run. The planner performs the separately authorised real-file checks and supplies counts only. This planning session read the repository only and writes this file outside git.
>
> **Scope:** exact files are listed below. 215a adds an engine capability and regression evidence; no setup control enables it yet. 215b makes every product consumer safe before exposing it and bumps the backup schema in web and Apple together. No new dependencies, tokens, fonts, mark, shell redesign, shift codes, staffing ranges, Grade quotas, person-major importer, or change to one Call per person per date. Those belong to later plans.

**Read first:** the entire outside-git `../_research/2026-10-12/ENGINE-AUDIT.md`, P23, DECISIONS (particularly §44, §45, §48–53), `plans/README.md`, `CONTEXT.md`, `docs/spec.md`, `packages/engine/README.md`, `plans/019-design-system.md`, ADR 0002 and plans 205, 206b, 209w and 202c. The latest owner-provided anti-slop law applies to new UI; this is a functional extension of the existing hospital rota, not a landing-page redesign.

## Drift check

Audited 2026-10-12: branch `phase-2`, HEAD `ac3d1f8d72e2e94dd9b572b5562a07efb9dcfd1b`, clean working tree. References below are relative to `/Users/faisal/Rota app/.claude/worktrees/rota-phases-2-3-c8c533`. **The audit's line numbers have drifted:** the current empty scan is `validate.ts:166–175`, expected totals are `model.ts:428–475`, and `slotFromForm` ends at `ops.ts:495`. Use current source, not the audit's old offsets.

Run these real greps, not a HEAD-only assertion, before 215a:

```sh
test "$(git branch --show-current)" = plan/215a-slot-staffing-engine
git status --short
rg -n -F "lm.addRow([...terms, { v: u, c: 1 }], '=', 1)" packages/engine/src/model.ts
rg -n -F "pinnedSlotDates.has" packages/engine/src/model.ts
rg -n -F 'group.length > 1' packages/engine/src/validate.ts
rg -n -F 'const holder = calls.find' packages/engine/src/explain.ts
rg -n -F 'export const SCHEMA_VERSION = 2' apps/web/src/state/types.ts
rg -n -F 'static let schemaVersion = 2' apple/Evenrota/Store/DocumentStore.swift
rg -n -F 'export function slotFromForm' apps/web/src/features/setup/ops.ts
rg -n -F 'export function dayOffUnfillable' apps/web/src/features/inputs/ops.ts
test -f apple/core/setup.ts
test -f apple/scripts/make-backup-goldens.mts
test -f apple/EvenrotaTests/Fixtures/reference-none.json
test -f apple/EvenrotaTests/Fixtures/reference-1.json
test -f apple/EvenrotaTests/Fixtures/reference-arabic-none.json
! rg -n 'staffingCount|count\?:' packages/engine/src/types.ts
! rg -n -F "'slotFromForm'" apple/core/setup.ts
```

For 215b, replace the first five engine assertions with the merged 215a symbols/tests (`Slot.count`, `slotStaffingCount`, `callsForSlotDate`, `staffing.test.ts`) and require the 215a report. The schema assertions must still be 2. On this audited base 206b/207/209 are **written, not built** (`plans/README.md:109–113`); do not pretend their Swift files or kinds exist. If they merge first, STOP with the changed symbols and a proposed refreshed scope, particularly `slotFromForm`, `setOpeningCell` and import kinds.

Repeat this assumption search at the end of each run and classify every remaining hit; exclude private files explicitly:

```sh
rg -n '\.find\([^\n]*(slotId|date)|new Map\([^\n]*calls|\.set\([^\n]*slotId|\.empty\.length|names\[|schemaVersion.*2' \
  packages/engine/src apps/web/src apple/core apple/Evenrota apple/scripts \
  -g '*.{ts,tsx,mts,swift}' -g '!*.names.local.ts' -g '!rota-backup-*.json'
rg -n 'doctorId|slotId|pinned|count' packages/engine/src/{model,generate,validate,explain,fairness}.ts \
  apps/web/src/features/{rota,publish,compare,export,setup,import-rota} \
  apps/web/src/import/rota apps/web/src/state \
  -g '*.{ts,tsx}' -g '!*.names.local.ts' -g '!rota-backup-*.json'
```

An id lookup for a Doctor or Slot, and a single record for a date's shortage, remain legitimate `.find()` calls. An assignee lookup by date/Slot alone does not.

## Why

The owner needs a Slot to request, for example, two doctors on weekdays and three on weekends or Holidays. Today's LP requires exactly one (`packages/engine/src/model.ts:96–111`), a Pin removes the entire cell from generation (`model.ts:79–96`), and two different doctors in a cell are a Hard break (`validate.ts:66–69`). The one-Call-per-person-per-day rule (`model.ts:115–118`, `validate.ts:71–79`) is a separate policy and stays.

Emergency departments can then define three 8 h Slots with count 2–3; medicine can define two 12 h Slots with several doctors each. This plan does not claim those departments are fully supported: Call Gap/limits need appropriate configuration, and run caps/shift identity remain plans 216/217. The ordered Grades remain alternatives for every place, not a guarantee of one senior plus two juniors.

**Why two runs:** cover, fixed Calls, shortages, fairness and byte preservation require an engine checkpoint first. The app rollout crosses setup/history, editor, publishing, comparison, import/export and two backup readers. Combining both into one builder run would hide loss of a second assignee behind passing engine tests. 215a is one bounded engine run; 215b is one coordinated app/backup run using that tested contract. Neither may be reported as the whole feature alone.

## Contract to implement

1. **`Slot.count?: { weekday: number; weekend?: number; holiday?: number }`.** Absence means 1 everywhere. Positive safe integers only; 0 is refused, not coerced to 1. Use `weekdays` to turn off a weekday. No arbitrary small UI maximum. Counts and Call Hours have independent overrides.
2. **Resolution matches the existing hours policy exactly:** Holiday uses `holiday ?? weekend ?? weekday`, even when the Holiday is on a weekday; a non-Holiday weekend uses `weekend ?? weekday`; other days use weekday. With no `count`, every branch yields 1. Non-running dates have no demand. This mirrors `context.ts:119–135`, including its perhaps-surprising Holiday fallback; say so in the form.
3. **A Call remains one doctor on one date in one Slot** (`types.ts:238–243`). `GenerateResult.calls`, `ValidateInput.calls`, Draft, Pins, history and Revision Calls remain flat `Call[]`. **Assignments for a Slot-date are a list**: shared `callsForSlotDate(calls, date, slotId): Call[]`, and consumers' `Map<cellKey, Call[]>`. Do not replace `Call.doctorId` with `doctorIds`: that would make monthly limits, hours and fairness count a team as one Call. No numbered, stored seats; identity is `(date, slotId, doctorId)`.
4. **Demand N produces N distinct Calls.** A partial cell remains a shortage. Keep the public `empty` array/key for compatibility, with one item per short Slot-date, not N duplicate items. For effective count >1 add `required`, `assigned`, `missing` to that item; absent fields mean the legacy one-place shortage (`missing ?? 1`). Do not add keys or change messages/order to existing count-1 validation outputs. Optional totals are unnecessary: sum `missing ?? 1` at consumers that count places.
5. **Preserve the count-1 LP path byte for byte.** Keep binary `u`, variable/row/objective ordering, skipped fully pinned cells, seeded RNG consumption, fixed-Call sorting, and existing diagnostics on that path. Multi-count cells use one integer uncovered variable bounded `0..remaining`, minimised per missing doctor. No seat duplication and no HiGHS/LP-adapter change (`lp.ts:8,31,124–135` already supports integers).
6. **Existing balance means equal Call counts across the group's Slots.** Every assignee contributes one. This plan does not silently change balance to demand-proportional shares; unequal staffing may create an unavoidable Soft balance cost. Per-doctor weekends still mean distinct weekends, not headcount multiplied onto one person's total. See the planner questions before changing this policy.

## Exact source scope and evidence

Every listed existing source file is a permitted edit at the cited anchor. Files labelled **verify only** are intentionally not edits. New helpers/tests have no pre-existing lines. All test/fixture scope is enumerated in Tests.

### 215a source files

| File:line | Change |
|---|---|
| `packages/engine/src/types.ts:96–120,335–361` | Count input and optional shortage detail; document list-of-Calls semantics. |
| `packages/engine/src/context.ts:119–135` | Delegate date-type count resolution to the shared helper. |
| **new** `packages/engine/src/staffing.ts` | Pure count validation/resolution, cell grouping and shortage-size helper, without DOM/i18n imports. |
| `packages/engine/src/index.ts:1–7` | Export the pure staffing helpers for web/core consumers. |
| `packages/engine/src/model.ts:27–39,79–118,196–227,229–275,428–509` | Residual coverage, fixed holders, expected totals/weekends; inspect existing per-Call limits, balance and block terms. |
| `packages/engine/src/generate.ts:38–66,74–124,137–156,177–205` | Invalid-count preflight, fixed identity/demand handling, shortage-aware what-would-it-take; preserve stage order. |
| `packages/engine/src/validate.ts:66–79,147–175,197–229` | Capacity and duplicate checking; partial-shortage output; multi-holder block explanations. |
| `packages/engine/src/check.ts:23–49` | Invalid count and count>1 staffing-capacity diagnostics; no additional count-1 warnings. |
| `packages/engine/src/explain.ts:16–40,96–111` | Exclude all current holders; describe number missing. |
| `packages/engine/src/fairness.ts:221–258` | Clarify one unit per Call and add multi-holder coverage tests; retain this arithmetic, not an extra multiplication. |
| `packages/engine/src/rules.ts:17–21,54–58` | Structural descriptions cover requested places and exceeding staffing capacity; keep rule IDs. |
| `packages/engine/README.md:16–44`, `CONTEXT.md:107–144,154–157`, `docs/spec.md:39–48,94–100` | State the count contract, team meaning, count-1 default and limitations. |
| `plans/README.md:86–113`, `plans/DECISIONS.md:535` (append after the actual next free entry) | Register both runs and the approved policies; do not overwrite §53 or pending 202c decisions. |
| **new** `plans/reports/215a.md` | P23 report and baseline/mutation evidence. |

`packages/engine/src/lp.ts:8–35,124–135`, `evaluate.ts:142–193` and `presets.ts:37–99` are **verify only**. Do not add another same-day shift rule or raise surgical limits. `model.ts:196–227,477–509` and `fairness.ts:225–253` already iterate individual Calls/variables; preserve coefficients and add proofs rather than unnecessary arithmetic changes.

### 215b source files

| File:line | Change |
|---|---|
| `apps/web/src/features/setup/ops.ts:408–495,628–644` | Optional backward-compatible count form fields/refusal and list-aware Opening Balance edits. |
| `apps/web/src/features/setup/SlotForm.tsx:89–117,139–175,257–305` | Staffing controls, edit/default/error state, independent override toggles. |
| `apps/web/src/features/setup/SlotsStep.tsx:44–54,62–112` | Compact Doctors required summary in the existing table. |
| `apps/web/src/features/setup/OpeningBalanceStep.tsx:76–82,123–169` | Multiple current/history holders and individual add/replace/remove controls. |
| **new** `apps/web/src/features/rota/ops.ts` | Pure identity-specific editor operations shared with future Apple editor. |
| `apps/web/src/features/rota/useRotaMonth.ts:43–47,271–333` | Per-Call assignment/pins/apply/swap and transition-specific pending kinds. |
| `apps/web/src/features/rota/RotaGrid.tsx:26–29,135–187` | All names and per-person Pins/breaks; partial-shortage label. |
| `apps/web/src/features/rota/SlotPanel.tsx:95–99,221–228,276–310,379–382` | Occupant selection, add versus replace, per-person clear/pin/cover/swap, shortage actions. |
| `apps/web/src/features/rota/RotaScreen.tsx:201`, `BreaksPanel.tsx:25–25,55–75` (same rota directory) | Report missing places and short cells distinctly. |
| `apps/web/src/components/OnCallToday.tsx:58–75` | Show every doctor and phones, plus staffing shortfall. |
| `apps/web/src/features/publish/revisions.ts:13–16,42–62,107–121` | List-aware diffs and identity-specific swaps; preserve scalar RevisionChange as one Call transition. |
| `apps/web/src/features/publish/SwapDialog.tsx:67–90,168–179` | First/second Call identities and unique keys for multiple options in one cell. |
| `apps/web/src/features/publish/PublishDialog.tsx:65` | Missing places in publish summary. |
| `apps/web/src/features/compare/CompareScreen.tsx:305–309,370,454–486` | Set/list cell comparison and list display. |
| `apps/web/src/features/compare/metrics.ts:12–13,134` | Missing-place total, retaining per-Call fairness metrics. |
| `apps/web/src/pages/DiagnosticsPage.tsx:94` | Missing-place total. |
| `apps/web/src/features/inputs/requests.ts:38–75` | Warn when remaining candidates cannot meet the requested count; preserve count-1 behaviour. |
| `apps/web/src/features/inputs/ops.ts` **verify only** | §51's injected `validateRota` path remains the one path; do not fork rules into Apple. |
| `apps/web/src/features/export/model.ts:40–41,179–188` | Document list transport and provide typed individual names for multi-holder rendering. Existing `names.join(' / ')` already includes every Call. |
| `apps/web/src/features/export/excel.ts:86–101` | Multiline/wrapped multi-holder cells with sufficient row height; default single-holder layout unchanged. |
| `apps/web/src/features/export/pdf.ts:23–28,181–222,398–413` | Render every holder separately and permit multi-page multi-holder tables, subject to planner resolution below. |
| `apps/web/src/features/export/html.ts:26–41,75,103–109` | Individual names without reconstructing them by splitting display text; wrapping, search and by-doctor view. |
| `apps/web/src/import/rota/pdfGrid.ts` and `pdfGrid.test.ts` (P1, round 2) | Derive first/last row reach from actual date-row spacing/table geometry; preserve wrapped count-one names and exclude off-table notes. Exact BASE and full-team PDF round-trip regressions. |
| **new** `apps/web/src/import/rota/cellNames.ts` | Pure reviewed-cell list codec for existing name-grid imports. |
| `apps/web/src/import/rota/parse.ts:593–606` | Apply marker checks per token of a recognised list; preserve legacy raw `rows.names` transport. |
| `apps/web/src/import/rota/identity.ts:134–143` | One person/appearance for each name in the cell list. |
| `apps/web/src/import/rota/apply.ts:21–32,76,157–178,250–263` | Reviewed staffing counts, list expansion and duplicate diagnostics, no silent dropping of a second doctor. |
| `apps/web/src/features/import-rota/ImportRotaWizard.tsx:32–36,280–305,352–379,469–594` | Review each count (default 1), list tokenisation and capacity warning before confirmation. |
| `apps/web/src/features/import-rota/prefill.ts:14–25` | Weekend heuristic compares sets of holders rather than joined strings. |
| `apps/web/src/state/types.ts:8,49–52,68–84,105–112` | Schema 3; explain multiple Calls per date/Slot and per-transition pending keys. |
| `apps/web/src/state/persistence.ts:76–94,153–172,181–190` | Shared count validation/migration and compatibility of legacy pending keys. |
| `apps/web/src/state/backup.ts:28,40–46` | Document schema-3 semantics; retain envelope identity and current future-version guards. |
| `apps/web/src/i18n/en.ts:71,224–233,438–446,721,778,785,908` | New staffing/error/shortage text via t(); leave existing count-1 labels available. |
| `apple/Evenrota/Store/DocumentStore.swift:39–40`, `DocumentSession.swift:134` (same Store directory) | Supported schema 3 and schema-3 empty document; migrate using the core. |
| `apple/Evenrota/Store/BackupFile.swift:4,44–45,82–86` | Schema comment, export/guard parity; no separate Swift migration. |
| `apple/core/canonical.ts:11–13` | Doctor-id tie-break for equal date/Slot, preserving count-1 bytes. |
| `apple/scripts/make-backup-goldens.mts:148–166,185–205,234` | Legacy sources kept, schema-3 expected exports and multi-holder fixture, future-schema test becomes 4. |
| `apple/scripts/make-reference.mts:52–79,83–85` | Add an invented staffing reference; only migrated-backup legacy golden changes version; existing engine reference outputs must remain identical. |
| `apple/scripts/make-setup-goldens.mts:21` | Regenerate expected state with current schema constant; existing setup edits do not change. |
| `plans/README.md:109–113`, `plans/DECISIONS.md:535` | Completion/policies and Apple plan ordering. |
| `plans/206b-apple-setup-2.md:35–93,95–115`, `207-apple-rota-import.md:1`, `209-apple-monthly-inputs.md:1` (same plans directory) | Planner-owned contract updates for unbuilt count/form/opening/import/approval consumers; no phantom Swift implementation. |
| **new** `plans/reports/215b.md` | P23 report, exact fixture changes and all gates. |

**Verified list-safe or unchanged:** `state/selectors.ts:54–69` passes Call arrays and drops only removed Slot ids; `setup/ops.ts:378–390` removes all matching Draft/Pins while preserving history/Revisions (§50(i)); `features/publish/ChangeLine.tsx:13–27` renders one scalar transition and can render several lines; `features/fairness/bands.ts:74` uses per-doctor `bySlot` counts; `import/rota/pdf.ts:94–108` carries raw cell strings; `apple/core/entry.ts:44–62` already passes generate/validate/candidates/import/migrate JSON through. Verify them with tests, do not edit without a fresh cited reason and planner scope update.

## Steps: 215a, Slot staffing engine

### Step 1: freeze the existing count-1 contract before changing code

Use only committed anonymised/invented fixtures. Capture a **BASE-produced** Node golden covering April DMC generation (no seed and seed 1), the July reference inputs (none, 1 and Arabic-none), DMC published-May validation with April history, and small count-1 cases with empty Slots, Pins, duplicate Pins, failed stages and partial regeneration. Add `packages/engine/test/make-staffing-default-golden.mts`, with a capture mode run before the fix and a `--check` mode afterwards, using only APIs present at BASE. Store new regression fixtures in `packages/engine/test/fixtures/staffing-default-golden.json` and a dedicated `staffing.test.ts`. Record the BASE-produced golden hash before implementation. Do not edit `dmc-gs.ts` or existing Apple generate references.

Generation's `stages[].seconds` is measured elapsed time, not deterministic output (`generate.ts:138,145,150,165`). For the **complete-result** byte test wrap the real solver, returning identical statuses/objectives/values but a fixed `seconds: 0`; capture BASE through the identical wrapper. Compare `JSON.stringify` of the entire result, including Calls order/key order, empty entries/messages/candidates, breaks, fairness, costs and warnings. Compare unwrapped generation separately using the existing canonical goldens. Do not claim real elapsed seconds can be byte-identical. Validation is wholly deterministic and compares complete JSON without normalisation. Capture LP bytes for the count-1 pre-soft and fairness-added models, including Pins and seed; compare after the change. Baseline must be optimal and replayable before making the code change; a time-limit result is a STOP, not a golden to approve.

Keep these **exact existing** proofs unchanged:

- `packages/engine/test/regressions.test.ts:69`: `keeps its structure under the identity substitution (plan 017 F2)` (43 Doctors, 20 Attachments, 5 Slots, 455 Calls: April 150 / May 155 / June 150).
- `regressions.test.ts:89`: `fills April 2026 with no OR-Day or clinic breaks, fairly, in seconds`.
- `regressions.test.ts:101`: `checks the real published rota with the same rules`.
- `packages/engine/test/generate.test.ts:47,171,183,296`: `fills every Slot with no Strict breaks, shares Calls fairly and keeps Weekend Blocks`; `keeps a Pinned Call even when it breaks a Strict rule, and builds around it`; `regenerates only from a date, keeping the Draft before it`; `replays the same Rota for the same seed`.
- `packages/engine/test/fairness.test.ts:105`: `the optimiser keeps the crossing Block with its holder and agrees with the validator`.
- `apple/EvenrotaTests/ReferenceTests.swift:10,14,19`: `testNoSeedIsByteEqualToTheNodeReference`, `testSeed1IsByteEqualToTheNodeReference`, `testArabicNamedFixtureIsByteEqualToTheNodeReference`, comparing `reference-none.json`, `reference-1.json`, `reference-arabic-none.json` in `apple/EvenrotaTests/Fixtures`.

The existing regression assertions prove behaviour, **not exact Calls bytes**. The existing Apple references prove canonical bytes but omit empty/break/fairness details (`apple/core/canonical.ts:10–21`). The new BASE-produced complete-result and validation golden closes that gap. Comparing the new implementation with itself, or regenerating expected Calls after the change, is not evidence.

### Step 2: add count and list helpers with no change to defaults

Add the count type, resolver and list/shortage helpers at the source anchors above. Explicit `{ weekday: 1 }` and omitted count must take the identical numerical path. Runtime invalid counts (null object, missing weekday in a present object, NaN/Infinity, fraction, negative, 0, unsafe integer, string) get a clear setup problem; reject before constructing an LP. No catch-and-default on invalid data. Defaults on valid legacy data are absence, not malformed values. A deliberately configured count greater than the distinct doctors in the allowed Grades gets a count-specific warning; do not introduce such warnings for the legacy effective-count-1 path. Setup checks are not an estimate of global staffing feasibility.

### Step 3: cover missing places, including partial Pins and history

Preserve legacy LP construction for effective count 1. For a multi-count cell in scope:

- retain distinct fixed Calls, price each exactly once, exclude their doctors from further same-day variables;
- `remaining = max(0, required - distinctFixedHolders)`, build free binary doctor variables and `u: integer[0,remaining]`, then `sum(free x) + u = remaining`; minimise `u` at cover stage and retain that objective lock for Strict/Soft;
- one Pin no longer disables all remaining places; a full pinned cell adds no free coverage variables;
- fixed holder count above capacity retains the supplied Calls, adds no free places, and is reported as a Hard violation by validation (consistent with the existing Pins policy); do not erase a Pin or create an impossible negative RHS;
- partial regeneration keeps every earlier Call; earlier empty capacity is not generated. History contains every team member for pair/rest/window rules;
- `fixedCalls` deduplicates by the full triple for multi-count cells. Retain legacy duplicate-cell warning/first-kept handling for count 1. Repeated identical multi-count Calls warn and count once; distinct doctors survive.

Keep `sum(x by doctor|date) <= 1`. Each monthly limit, weekly-hour sum, fallback-grade cost and balance term still sees one variable per doctor Call. Test a day/night/ER fixture with 3×8 h and count 2 using explicit test rules (`callGap=1`, suitably high limits), not changed presets.

### Step 4: shortages, candidates, fairness and what-would-it-take agree

Validation permits up to N distinct holders, reports an excess or duplicate Call as Hard, and detects partial cells. For N>1 count distinct **known** doctor identities occupying that Slot; an invalid Grade/Leave assignment still occupies a place and carries its existing Hard break, while an unknown Doctor cannot fake coverage. Preserve all existing count-1 output behaviour. Shortage text, for example: `Night on ... has 1 of 3 doctors; 2 more are required.` All current holders are excluded from replacement candidates. A candidates response is a set of individual candidates, not a promise that all can be selected together; the full validator guards actual edits.

For N>1 `expectedCalls` must use filled places (`required - solved u`, including fixed Calls) rather than `filled/empty` booleans. Preserve first-choice Grade attribution, countsAsCall, Holiday detection and the existing rounding/band coefficients. `fairnessRows` already counts every Call; do not multiply again. Multi-count `expectedWeekends`: ordinary Slots sum date demands; Weekend Blocks use the maximum demand within the running part of that weekend and subtract **distinct** continuing historical holders (floor at 0), rather than a boolean `continued`. This extends the existing estimate, not a new exact global weekend objective. Keep the old formula when all relevant demands are 1. Tests cover two continuing holders and partial history across a month boundary.

Weekend/Night Float block consistency remains equality of doctor membership on neighbouring dates, with one mismatch unit per doctor. Constant count N therefore keeps a team, rather than one holder. Different day-type counts can require Strict/Soft membership changes or shortages under Hard consistency. Explain partial holes as well as wholly empty dates for N>1; document this consequence, never silently exempt a new member from rest or block rules. Limit/balance tests confirm counts N yield N Calls and aggregate costs agree with validation. Equal-Call balance policy stays as above.

`whatWouldItTake` means **fully staff this Slot-date**: force `u=0`, including a partly pinned team, never just place the first doctor. Compare shortfalls by amount, so a cell going from missing 1 to missing 2 appears in `newlyEmpty` with its shortage increase; use optional `additionalMissing` for multi-count differences if needed and leave legacy item shape unchanged. Infeasible joint staffing gets a truthful whole-cell message even when candidates exist individually. Fully staffed multi-count targets return a truthful no-change result. Preserve the legacy count-1 pinned-target response exactly (`generate.test.ts:321` currently expects `possible:false`); this plan does not use the feature to fix old response wording. Exclude an empty candidate list from the false claim that no eligible Grade exists when all eligible doctors already occupy part of a multi-count team.

### Step 5: engine tests, documentation, mutation checks and report

Complete Tests below, describe count semantics in the glossary/spec/API at the listed lines, register both runs and append the next DECISIONS entry. Write `plans/reports/215a.md`. Report default-byte proofs, LP comparison and actual Strict parity separately from timings. End at this checkpoint; do not expose counts through the web or bump schema yet.

## Steps: 215b, Slot staffing app and backups

### Step 1: characterise list edits and define shared operations

Add pure `features/rota/ops.ts` following 206w/209w: injected deps only where needed, no store/React/clock/DOM, return new records/Calls without mutation. Add/replace/remove/toggle Pin use a full Call identity; a vacant place has no doctor identity. Keep count-1 public wrappers and ordering byte-compatible. An ambiguous multi-holder operation missing its source doctor must refuse; it must never choose `.find()`'s first result.

Removing or replacing one doctor preserves all other holders and their Pins. `applyCalls` intersects Pins against full triples, not merely surviving cells. Swap exchanges **exactly two Calls**, preserving teammates and one undo snapshot; same cell is a no-op. Per-Call keys/testids add doctorId only on multi-holder paths; existing count-1 testids remain valid. Store new multi-holder Swap/Cover pending kinds by transition identity `(date, slotId, from-or-empty, to-or-empty)` using an unambiguous encoded key. Preserve old cell-key entries for existing count-1/legacy records; diff lookup checks transition override then legacy cell override. A direct edit clears only its affected transition markers on multi-holder paths. Regeneration/whole-Draft replacement/publish/discard clears the affected markers as §50(iii) requires.

`diffCalls` groups lists per cell, removes unchanged identities, sorts removed/added ids deterministically and pairs them into scalar `RevisionChange` entries, with unmatched adds/removes. Several transitions in the same cell produce several entries; one replacement stays the exact existing `from/to/kind` shape. Record that pairing is deterministic attribution, not evidence of an unrecorded swap. Historical Revisions/change entries are never rewritten. `ChangeLine` and `affectedDoctors` already handle individual scalar entries; prove all entries render and all changed doctors are included.

### Step 2: schema 3 in web and Apple, before enabling counts

This is a **semantic breaking change for old readers**, despite retaining `Call[]`: a schema-2 editor would drop peers, misvalidate teams and cannot honour count. Bump web `SCHEMA_VERSION` and Apple `DocumentStore.schemaVersion` to **3 in the same plan**. Backup envelope and inner state both export 3; never-change identifiers remain `rota:state`, `app: 'rota'` and `rota-backup-*` (DECISIONS §22).

Migration v1/v2 → v3 runs the web `migrate()` used by both apps. Keep a missing `Slot.count` omitted, resolving to 1; do not insert `{ weekday: 1 }`. Keep all old Draft/Pins/history/Revision Call arrays, key order and historical scalar Revision changes intact. No singleton-to-array rewrite is needed: the stored arrays already hold Calls. Preserve legacy pending cell keys and let the new diff adapter read them, rather than reinterpret published history. Keep unknown department fields as plan 205 requires. Validate a present count object with the shared validator; a malformed count refuses restore/load with no write, never defaults a requested team down to 1. Preserve explicit weekend/holiday override 1 if the inherited count is different. Omit the whole count object only when all resolved configured variants are 1 and there is no meaningful override.

Schema-2 readers must reject new backups/documents through their already-existing outer/inner version guards. Add a test harness frozen to the BASE schema-2 reader to prove rejection/no overwrite. New readers accept 1/2/3 and reject 4, including mismatched outer/inner cases and invalid version values. Do not simply turn `backup-v3.json`'s rejection test into an acceptance test: replace the **future** fixture with `backup-v4.json` and add a separate valid `backup-v3-staffing.json`.

Regenerate only schema-dependent parsed/export/migrated/setup goldens; keep legacy source backups and the three engine reference outputs unchanged. The generator currently creates `backup-v2-sample.json` and `backup-unknown-fields.json` using the live `serialiseBackup` (`make-backup-goldens.mts:193–197`): freeze those source-envelope builders to the existing schema-2 bytes, otherwise running the generator would silently convert the legacy inputs to new-version backups. Expected migrated/exported outputs use the new live code. Apple's empty-state bytes and scripted setup expected state must agree on 3. `make-backup-goldens --verify` must expect the current constant, not literal 2. Swift calls the shared core migration, never rebuilds JSON or staffing rules. Atomic save, conflict handling and backup-on-publish stay intact.

### Step 3: setup counts and Opening Balance

Extend `SlotFormInput` with optional staffing drafts for backward-compatible old callers: `weekdayCount?: string`, `weekendCountDifferent?: boolean`, `weekendCount?: string`, `holidayCountDifferent?: boolean`, `holidayCount?: string`. An omitted input set means the current/default count, not deletion on an unrelated legacy edit; the web always sends the full set. Empty enabled input is a refusal, not omission; new form seeds weekday `1`, overrides off. Normalize both Arabic digit families through existing `asciiDigits`, accept only integer digit text, and return `{ error: 'counts', badCounts }` like `badTimes/badHours`. Refusals consume no id and write nothing. Saving all defaults produces the exact old Slot object/key order. Turning an override off removes that key; resetting every count to 1 removes `count`. Keep an explicit override 1 when needed to override inherited 2. Count toggles do not toggle Call Hours, countsAsCall, runs-on or Night Float.

Use the existing Field/Checkbox/Select/Dialog foundations, one labelled `Doctors required` group with weekday plus independent `Different staffing at weekends` and `Different staffing on Holidays` controls. Explain Holiday fallback in normal sentence case. Keep the current palette/type/nav/mark. No decorative pill around the count or new icon tiles. The Slot list reads, for example, `2; weekends 3; Holidays 2`, with ordinary text hierarchy. Count changes never trim existing Calls/Pins/history/Revisions; show excess assignments through live validation so the Scheduler can resolve them deliberately.

Opening Balance reads `Call[]` per date/Slot, shows every imported name and allows individual edits/add/remove in typed history, restricted to eligible Grades and capacity. Keep `setOpeningCell({ doctorId })` for an unambiguous legacy one-place cell; add optional `replaceDoctorId` for replacing/removing a specific existing holder and an explicit add mode for vacancy. Reject duplicate/over-capacity edits, preserve other cells/history dates, and keep skip/unskip behaviour. The shared op owns the rule; Swift must call it when 206b is built.

### Step 4: editor, grid, Home and shortages

Cell buttons show an ordered vertical list of names for a team and `1 of 3 doctors`/`2 places unfilled` when partial. Each name can wrap; no fixed row height, name truncation that hides a second assignee, or '+2' substitute for the actual team. Equal date/Slot cells share column axes; row height follows the largest cell. Per-person Pin and breaks stay next to that person, aggregate breaks attach to the cell. Accessible cell names include date, Slot, all doctors, shortage and Pin/break information.

The side panel has one row per assigned doctor with Pin, Remove, Replace, and (while editing a publication) Cover/Swap. Selecting a row sets the explicit source identity; Add doctor targets a vacant place. Filling one vacancy never clears another holder. At capacity, Add is unavailable with a clear reason; Replace remains available. Existing full-validator Hard safety, Strict trade explanations, retries, stale-result detection, generation lock and Undo stay. Guard a proposal against the current department/count **as well as** the current Calls so a delayed candidate result cannot fill a now-smaller team. What-would-it-take is available for a partial shortage and applies the whole returned Draft through the same guard.

Home's On call today shows all team members/phones and any shortage. Rota, Breaks, Publish, Compare and Diagnostics totals sum `missing ?? 1`; text distinguishes missing places from number of short Slot-dates. Keep the existing wording on legacy-only paths. Compare checks sorted holder sets, so reordering a team is equal and changing the second doctor is visible; lists on both sides share baselines and generous gutters.

Day-off approval compares each Slot's required count with remaining distinct non-Hard-blocked eligible candidates in the two `calls: []` validation inputs (retain the existing status policy for count 1). Warn when the lower bound of missing places increases, even if one candidate remains. This is a **Slot-local capacity warning**, not proof that all competing Slots can be covered simultaneously. Keep §51's injected validator, stale-request and final cap recheck. Never run an extra solve silently or clone this logic into Swift.

### Step 5: import/export lists without inventing a person-grid importer

Keep parsed `rows.names: (string|null)[]` raw for existing parser/PDF/Apple consumers. Introduce a single `cellNames()` helper consumed by collection, prefill, application and review. The proposed legacy name-grid contract recognises exact spaced ` / ` (already emitted by export `model.ts:188`) and line breaks as list separators; does not split comma, bare slash or arbitrary whitespace inside a name. Marker rules apply per token after list mode is chosen, suspect fragments stay visible for review, duplicate identities warn and never count as separate people. Preserve whole-cell marker handling before that choice. **Planner must resolve the ambiguous literal spaced slash case before this run**; the recommended UI offers a per-column list/single-name choice before Doctors review, with explicit choice required when a separator occurs. Legacy columns with no separator stay single-name; generated multi-holder export round trips explicitly choose list in review. Changing mode recomputes collected identities/appearances and invalidates affected unresolved review choices; it does not keep a composite Doctor from an earlier interpretation. No silent global heuristic may change the real surgical imports.

`collectPeople` counts each actual holder appearance; `applyRotaImport` resolves each list member using the existing Grade-hint identity and writes one Call per resolved person. Imported Slot staffing defaults to 1. Review exposes weekday/weekend/Holiday count fields using the same pure form validation, plus observed maximum occupancy as a suggestion, never an automatic demand setting: a historical shortage is not the staffing policy. Existing named Slots keep their configuration; conflicting imported counts require a deliberate reviewed change or warning, not overwrite. Do not infer Grade quotas. Confirm cannot silently apply a list exceeding reviewed demand, discard an extra name, or treat `Name A / Name B` as a single Doctor; it must surface the conflict for review. Leave plan 217's codes and person-major import out.

Exports keep one column per Slot. Keep legacy single-name `cells` strings/layout byte-compatible; add an optional structured `cellNames` list on multi-holder export rows rather than splitting names back out of presentation strings. Excel writes one name per line for multi-holder cells, wraps and grows rows. HTML uses structured names for search/highlighting/by-doctor and preserves phone opt-in. PDF uses individual full names; a joined team must never be shrunk/ellipsised into hiding doctors. Proposed multi-holder PDF is an A4 landscape table with repeated headers and normal pagination, with contacts/Units/signatures afterwards; retain the existing one-page single-holder branch. Keep a spaced slash separator between names in the PDF text stream even when names wrap onto separate lines: `import/rota/pdfGrid.ts:273–284` intentionally joins a wrapped cell with spaces, so visual newlines alone cannot encode distinct people. Give multi-holder PDF date rows a shared height sufficient for the tallest rendered team/name stack, and centre Date/Day text in each row. Uniform row centres prevent names in a tall row being attributed to its shorter neighbour by the nearest-date-row parser (`pdfGrid.ts:245–259`). Keep a row together across pagination; do not change legacy wrapped-name reconstruction. This requires the planner's explicit acceptance of the print-contract extension before implementation, because `pdf.ts:24–26,398–413` currently forces one page. Add an actual generated Excel→readTableFile→parse→review→apply list round trip, and PDF export→real pdf.js→parse/review→apply coverage, including wrapped names, 3 holders beside 1-holder dates and page continuation. Counts remain reviewed setup; these sheet imports are not backups.

### Step 6: Apple contract and compatibility proofs

Existing `generate`, `validateRota`, `slotCandidates`, `whatWouldItTake`, `migrate` and `parseRotaGrid` kinds already carry raw JSON (`apple/core/protocol.ts:15–25`, `entry.ts:44–62`). **No new engine kind and no `EngineMessages.swift` edit is needed on this base.** Canonical generation ordering adds doctorId only as a final tie-break. Add an invented multi-holder input/reference to the Apple fixture/test harness while keeping the existing DMC references frozen.

206b's future `slotFromForm` forwards the new fields/refusal, `openingBalanceView.cells` is a list of Calls and `setOpeningCell` passes identity/mode; Swift only collects input and displays results (§44). Update the unbuilt 206b plan's exact tables/screens/goldens contract. Likewise 207 collection/application calls the shared list codec and 209's approval calls §51's count-aware operation. Future 210/211/212/213 must consume Call lists and the new editor ops; record that dependency in the plan register rather than implementing their missing screens here. If any of these plans merge while building, stop for a refreshed contract, not a second Swift rule implementation.

### Step 7: all tests and gates, complete design audit, record and stop

Run the checks below; review the whole `$BASE...HEAD` diff and repeat the assumption greps. List every surviving `.find()`/cell map with its reason. Click every new control in the real browser journey, including Add/Replace/Remove/Pin/Swap, overrides, Cancel, and restore. Re-read the complete owner anti-slop law, point by point, and attach an applicability/result table in the report; fix every newly introduced issue. No new page artifact is being designed here: the clinical rota itself is the signature and interaction, and the owner's current mark/tokens are preserved.

Register completed scope and approved open policies in DECISIONS/README, update the unbuilt Apple plans and write `plans/reports/215b.md`. Report all changed files and exact regenerated fixtures. Stop for planner verification; no push or merge.

## Tests and gates

### Exact test/fixture scope

Existing test anchors identify suites extended, not permission to rewrite old passing assertions wholesale. **Only schema-version expectations and assertions explicitly obsolete for newly configured multi-holder cells may change.** Existing count-1 golden Calls/validation and ops characterisation snapshots stay frozen. Add cases to existing suites, and use focused new files for bulk new coverage.

**215a edits/additions:**

- **new** `packages/engine/test/staffing.test.ts`, `packages/engine/test/make-staffing-default-golden.mts`, `packages/engine/test/fixtures/staffing-default-golden.json`.
- `packages/engine/test/generate.test.ts:47`, `regressions.test.ts:68`, `fairness.test.ts:105`, `rules.test.ts:1` (all under `packages/engine/test`): add staffing, fixed/partial, rule-cost and preservation proofs.
- Existing `packages/engine/test/fixtures/dmc-gs.ts` and all three `apple/EvenrotaTests/Fixtures/reference-{none,1,arabic-none}.json` are **read-only regression inputs**, never updates.

**215b edits/additions:**

- **new** `apps/web/src/features/rota/ops.test.ts`, `apps/web/src/features/rota/staffing.test.tsx`, `apps/web/src/import/rota/cellNames.test.ts`, `apps/web/src/state/staffing-migration.test.ts`, `apps/web/e2e/slot-staffing.spec.ts`.
- `apps/web/src/features/setup/ops.test.ts:444,578`, `SlotForm.test.tsx:23`, `SlotsStep.test.tsx:1`, `OpeningBalanceStep.test.tsx:42` (same setup directory). Existing `ops.characterisation.test.tsx:327` and its snapshot remain verify-only: default edits must serialize identically.
- `apps/web/src/features/rota/RotaGrid.test.tsx:68`, `SlotPanel.test.tsx:42`, `useRotaMonth.test.tsx:111` (same rota directory).
- `apps/web/src/components/OnCallToday.test.tsx:1`.
- `apps/web/src/features/publish/revisions.test.ts:1`, `SwapDialog.test.tsx:46`, `PublishDialog.test.tsx:1` (same publish directory).
- `apps/web/src/features/compare/metrics.test.ts:1`, `ComparePage.test.tsx:1`; `apps/web/src/features/inputs/requests.test.ts:1`, `ops.test.ts:1` (same respective directories).
- `apps/web/src/features/export/model.test.ts:61`, `excel.test.ts:1`, `pdf.test.ts:1`, `pdf-layout.test.ts:44`, `html.test.ts:1` (same export directory).
- `apps/web/src/import/rota/parse.test.ts:1`, `identity.test.ts:60`, `apply.test.ts:1`, `pdf.test.ts:127` (same import/rota directory).
- `apps/web/src/features/import-rota/prefill.test.ts:1`, `ImportRotaWizard.test.tsx:1`, `ImportRotaWizard.pdf.test.tsx:1`.
- `apps/web/src/state/persistence.test.ts:58`, `backup.test.ts:73–123`; `apps/web/src/pages/DiagnosticsPage.test.tsx:1`.
- `apple/EvenrotaTests/ReferenceTests.swift:10`, `BackupFileTests.swift:11,81–88`, `RoundTripTests.swift:17,75`, `SetupParityTests.swift:14`, `DocumentStoreTests.swift:53,112–129` (same test directory, including its stored-future-version/no-overwrite proof); `apple/EvenrotaUITests/BackupUITests.swift:72`.
- **new** `apple/EvenrotaTests/StaffingTests.swift`, `apple/EvenrotaTests/Fixtures/fixture-staffing.json`, `reference-staffing.json`.
- Generated allowed files under `apple/EvenrotaTests/Fixtures/`: `golden-migrated.json`, `setup-script.json`, `setup-goldens.json`; `backup-parsed-{v1,v2-sample,unknown-fields,golden}.json`; `backup-export-{v1,v2-sample,unknown-fields,golden}.json`; **new** `backup-v3-staffing.json`, `backup-parsed-v3-staffing.json`, `backup-export-v3-staffing.json`, `backup-v4.json`; delete/replace the obsolete future-test `backup-v3.json` only. Keep legacy `backup-v1.json`, `backup-v2-sample.json`, `backup-unknown-fields.json`, `golden-backup.json` and engine reference fixtures unchanged. New binaries are not committed.

### Required cases

**Engine:** effective 1 omitted/explicit; precedence with a weekday Holiday, weekend Holiday, overridden count 1, non-running dates; invalid/zero counts; 3 places/0,1,2,3,4 assigned; duplicates, unknown doctor, disallowed Grade; insufficient pool; competing Slots and one Call/day; 1/3 Pins, 3/3 Pins, excess Pins retained/Hard-reported; partial regeneration and history; stage-1 objective equals missing-place total; Strict parity with rest/gap/monthly limits; team blocks, unequal counts, cross-month continued teams; total/Holiday/bySlot targets and weekend identity; equal-Call balance with unequal demands; all-current-holder exclusion; joint infeasibility despite individual candidates; what-would-it-take shifting an additional missing place to an already-partial cell; full targets.

**App:** count defaults absent from JSON; reset/override removal; all errors refused before id consumption; count decrease preserves all Calls/Pins/Revisions; list edits and swaps preserve peers; duplicate add/overcapacity rejected; stale target/count/Draft/generate result refused; undo/discard/reload maintain correct peers/Pins/pending kinds; revision diffs see second-holder changes; comparison order-independent; every Home/grid/opening name visible; capacity approval warning with one remaining candidate for count 2; all-holder Excel/PDF import round trips and exports; escaped HTML/mixed Arabic names; schema old/new/future/corrupt/no-write checks; web→Apple→web and Apple-created→web equality including unknown fields and every team Call.

### Gates a–f, m–n and Apple g–l

| Gate | 215a | 215b |
|---|---|---|
| **a removal and zero** | Count 0 rejected; empty pool; remove Pin; `countsAsCall:false`; no Slots. | Remove one/all holders, remove Slot, clear Pins/opening cells, disable overrides, count back to 1 absent from JSON, empty department; old Revisions/history preserved. |
| **b Arabic** | Arabic fixture validation/candidates; no names corrupted. | Both digit families for counts; Arabic/mixed names across setup, lists, swaps, history, exports/imports/backups; `?dir=rtl` browser walk. |
| **c time zones** | Same resolution, full validation bytes and Calls under `TZ=America/New_York` and `TZ=Asia/Riyadh`, including cross-month weekend/Holiday. | Same staffing dates, Opening Balance and import Calls under both TZs; local today and export publication day unchanged. |
| **d web build** | Baseline/after web build using updated engine; raw/gzip main and chunks. | Same; STOP at main growth >5 kB gzip or new chunk >50 kB gzip, no new warnings (§45/§48). No new lazy imports to evade the budget. |
| **e real files** | Planner-local committed fixture regression and local baseline proof, counts only. | Planner-local fresh actual wizard import, old files still 5 Slots, 43 Doctors, 455 Calls (150/155/150), no merged composite Doctor, same included Calls; export/reimport count-1 still identical. Missing prerequisites are planner/owner STOP. |
| **f privacy** | Cloud tool output; full scan/ref/history planner-local. | Same for `plan/215b-slot-staffing-app`; generated JSON only invented data, no new binaries. |
| **m tokens** | `tokens:check` unchanged. | `tokens:check` unchanged; no generated token edits. |
| **n axe** | Existing web axe baseline planner/cloud run since worker behaviour changed; no new UI. | Light/dark/RTL count form and multi-holder grid/panel, publish/import/Home, 0 violations. |
| **g Apple build** | Shared-core rebuild and old references planner-local; no Swift edit. | Build both schema readers/core with no new warnings; report before/after counts. |
| **h Apple tests** | Existing DMC ReferenceTests planner-local on iPhone/iPad; no new native screen. | All storage/backup/reference/setup parity plus new StaffingTests on iPhone/iPad, minimum iOS26 and iOS27 pairs per existing scripts. |
| **i layout** | No native screen changed, justified N/A; old engine-check screen verifies result. | Settings backup/version result on SE3/17 Pro Max/iPad portrait/landscape; staffing screens unbuilt and explicitly N/A, not claimed passed. |
| **j accessibility** | No new native controls, justified N/A. | Settings restore/error in dark/AX5 and audit; §52's narrowly documented simulator exceptions only, no broadened excuse. |
| **k offline** | Core reference solve with networking off. | Storage/restore plus staffing core tests offline; simulator substitute per §42. |
| **l no network** | Scheme-only resource log and 0 sockets on core test. | Same across restore/core staffing tests; no runtime service introduced. |

Standard commands (run in the assigned environment, not during this plan-only session):

```sh
npm run typecheck
npm test
TZ=America/New_York npm test -w @rota/engine
TZ=Asia/Riyadh npm test -w @rota/engine
npm run lint:rtl -w @rota/web
npm run build -w @rota/web
npm run tokens:check
npm run e2e -w @rota/web
npm run check:privacy
```

Both Chromium and WebKit must pass, not only a new staffing spec. Use `seedSample`/`waitForSaved`, port 4173 free, generated invented fixtures outside tracked paths. Add focused TZ tests in the new staffing files and run them under both environments; do not clone the whole existing TZ fixture tree. Apple: `npm run apple:core`, `npm run apple:build`, `npm run apple:test`, `npx tsx apple/scripts/make-reference.mts --check`, `npx tsx apple/scripts/make-backup-goldens.mts --check`, `npx tsx apple/scripts/make-setup-goldens.mts --check`; planner runs on the Mac, captures device/OS/counts and backup verification results. `make-reference --check` must keep the three generate references unchanged; only the migrated-backup expected version changes in 215b.

**REAL-FILE STEPS FOR THE PLANNER:** create a fresh department and import the same April–June 2026 Excel/text-PDF files through the actual wizard; preserve existing defaults/hours/Grade review, start April, confirm, wait for saved. Read counts from normal state selectors: five Slot definitions with count absent; 43 Doctors; latestCalls April/May/June = 150/155/150, total 455; no multi-name synthetic Doctor. Compare full included Call identities to a local BASE baseline and report only equality/counts. Generate the committed surgical April and July inputs (none/seed1), require every stage optimal and compare normalized-clock full output against the local BASE proof; check published May with April history. Re-export an old month to Excel and reimport into another fresh department, compare all included identities after review. No raw names, backups, screenshots or logs go into tracked files/cloud. The planner runs `check:privacy`, `check:privacy -- --ref <assigned-plan-branch>`, `check:privacy -- --history` locally and records 0-hit counts. Builder marks e/f planner-local until that evidence exists.

## Done criteria

- **215a:** positive day-type counts; exactly N distinct Calls where feasible; cover objective counts missing places; partial Pins fill the residual; validator/optimiser Strict costs match; legacy complete-output/validation/LP bytes and all three Apple reference outputs unchanged. No setup control or schema bump shipped yet.
- **215b:** every current product reader/edit/publish/compare/import/export preserves the full list; counts editable with errors/default omission; no second assignee lost by Pin/Clear/Swap/restore; schema-3 compatibility both ways proven; old readers refuse safely; no published historical content rewritten; future Apple consumers' contracts updated.
- Gates report actual pass, planner-local/cloud, or reasoned N/A, never a blanket assertion; P23 report files, assumption search and anti-slop applicability audit complete.
- No dependency/solver/preset/font/token/mark changes; source scope exactly matched. Planner spots checks the multi-holder browser journey and restore, independently verifies evidence, then merges.
- **Mutation checks, restore every mutation afterwards:**
  1. Change a multi-count coverage RHS back to 1 or make `u` binary: 3-place coverage/shortage test fails.
  2. Treat any Pin as a filled cell: the 1-of-3 pinned-fill test fails.
  3. Restore expectedCalls' boolean filled calculation: target/Soft-objective test fails.
  4. Exclude only `.find()`'s first holder: all-holder candidates test fails.
  5. Make remove/replace or swap match date/Slot alone: teammates/Pins test fails.
  6. Key published diffs/Compare by scalar cell: second-holder change test fails.
  7. Return single-name import identity or joined-team PDF nameCell: actual round-trip/all-name PDF test fails.
  8. Omit a backup schema bump on either platform, or replace malformed count with 1: old-reader refusal/round-trip/no-write tests fail.
  9. Add optional shortage keys to legacy results or change the count-1 LP variable kind: frozen full-output or LP golden fails.

## STOP conditions

- Drift checks disagree with current code or another Apple plan has merged changing a listed contract.
- A count-1 Calls/validation/LP golden differs; do not accept an equally optimal reshuffle or regenerate expected Calls. A skipped/time-limited reference is not a byte-proof pass.
- Staffing would require changing one Call per doctor per date, Grade-mix quotas, demand ranges, demand-proportional balance, solver flags/HiGHS binaries or presets.
- Any current reader/edit drops a team member, any revision/history must be rewritten, or a schema-2 reader can silently open a schema-3 team backup.
- Parser list ambiguity or multi-holder PDF pagination is unresolved when 215b is assigned. Route the specific product choice to the planner before implementation, not mid-run by a hidden guess.
- Required gates cannot run, new warnings/bundle budget exceeded, new dependency/licence required, or real-file counts/identity equality change.
- The complete list will not fit/read in a cell/export without clipping, full-name loss or unusably small type. Do not reduce the test or silently show just one person.

## Planner decisions (2026-10-12, binding on both runs)

I spot-checked this draft's citations against phase-2 `f5c29b3`, and they hold: `model.ts:96–111`, `model.ts:115–118`, `validate.ts:66–79` and `context.ts:119–135`. These rulings settle the questions below.

1. **Print: accepted.** A cell with several people may take more than one PDF page. A rota where every count is 1 keeps today's one-page output exactly.
2. **List separators: accepted.** Spaced ` / ` and a newline separate names, with an explicit choice between "single name" and "list" for ambiguous columns. Generated exports always round-trip as lists.
3. **Balance: keep "equal Calls per Slot".** Balancing in proportion to demand belongs to fairness plan 221.
4. **Zero: refuse 0.** Turn a Slot off with `weekdays`. Switching a Slot off on Holidays is out of scope.
5. **Holiday fallback: accepted.** It mirrors the hours rule. The Slot form says so.
6. **Blocks whose size varies:** document the present behaviour only. Plan 219 owns blocks.
7. **Release order: changed.** 206b was built and is being merged into phase-2 on 2026-10-12, so its Swift files and kinds (`SlotsStepView`, `SlotFormFields`, `saveSlot` → `slotFromForm`, `setOpeningCell`, `openingBalanceView`) **will exist**.
   - **215a is engine-only** and is unaffected.
   - **Before 215b is assigned, the planner refreshes its scope** against merged 206b. 215b must then:
     - (a) carry `count` through Apple's `SlotFormFields` and Slot form, and add a parity-golden step that saves a Slot with weekday 2 and weekend 3;
     - (b) make editing a Slot that has a count, and saving it, on Apple **preserve** the count. Add a test that fails if the count is dropped.
     - (c) show list cells on Apple's Opening Balance step through the shared operations, with no second Swift rule.
   - Plans 207, 209 and 210 stay unbuilt. Update their contracts as written here.
8. **Byte comparisons: accepted.** Freeze or mask the elapsed solver seconds; every other field must match byte for byte.

## Planner notes and open questions

1. **Print contract, blocking for 215b:** accept pagination for multi-holder PDFs while preserving the current one-page count-1 output? Recommended yes; forcing N complete names into the old one-line layout would omit staff or harm readability. A different owner preference needs a concrete page layout and tests, not smaller type by reflex.
2. **List delimiters, blocking for 215b:** accept spaced ` / ` and newline as reviewed list separators, with an explicit single-name/list choice to protect a literal slash in a person's name? Recommended yes: unchanged mode for old separator-free columns, explicit choice for ambiguous columns, and explicit list choice in generated-export round trips. Auto-recognition metadata can be a later convenience; it is not needed for this run. Keep count default 1 and let review set demand.
3. **Balance policy, non-blocking unless changed:** this draft retains equal Calls per Slot, as the spec says. Should a later plan balance in proportion to demand when one Slot needs twice as many people? That is a product/fairness change, not required to count every Call here.
4. **Zero staffing, non-blocking unless changed:** draft refuses 0 and uses existing weekday runs. Is a weekend/Holiday count 0 needed to switch a Slot off by day type? If yes, it changes running-date/block/UI semantics and requires a revised scope/test contract.
5. **Holiday fallback:** draft follows current `hours.holiday ?? hours.weekend ?? hours.weekday` even for a weekday Holiday. Confirm that familiar rule for counts; if Holiday should instead inherit the actual day's type, change the count contract explicitly and never change hours as an incidental fix.
6. **Blocks with variable counts:** draft keeps membership-equality costs/rest semantics, with max-demand Weekend Block target estimate and distinct continued holders. Is varying team size within a Weekend/Night Float Block a common requirement needing a different block rule? This plan documents present consequences; it does not invent a core-team/extra-staff model.
7. **Release order:** recommend 215a before unbuilt 206b and 215b before unbuilt 207/209/210, so those plans use lists from their first implementation. If they are already in progress, planner must update their contracts and rebase this scope. §53 and unmerged 202c govern branding; 215 makes no icon change.
8. **Literal byte requirement:** elapsed stage seconds vary by execution. This draft freezes only those measurements via a solver wrapper to compare the complete generate payload, and separately keeps existing canonical real-solver goldens. All deterministic fields and all validation bytes are exact. Confirm this interpretation; equality of real elapsed times is not a meaningful regression contract.

**Design-law re-check for this draft:** the entire supplied law was reviewed again. The plan introduces purposeful staffing controls and real populated rota lists, uses existing accessible primitives, defines no landing-page skeleton, font/palette swap, invented logo/social proof, glow/gradient/glass, icon tile, pill metadata system, decorative rail, card/button lift or reveal-hidden content. It explicitly requires full visible names, growing rows, deliberate gutters/alignment/centering, contrast/RTL/zoom checks, shared-column comparison baselines, reduced-motion compatibility and actual clicks on every new action. Existing styling outside this feature is not a redesign target. Builder still performs and reports the full point-by-point rendered review; this planning session has not claimed browser/UI tests passed.
