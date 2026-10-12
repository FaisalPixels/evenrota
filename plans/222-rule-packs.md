# Plan 222: Rule packs — scoped, versioned rule-setting data (EU WTD, England TCS v14, ACGME general + EM)

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. **This draft is two sequential builder runs, 222a and 222b, not permission to execute both in one run.** The planner assigns exactly one. Branches: `plan/222a-rule-packs-engine`, then `plan/222b-rule-packs-app`, each from `phase-2` in a planner-created isolated worktree; 222b starts only after 222a is merged. Record `BASE=$(git rev-parse HEAD)` first. Commit after each numbered step. **Do not push, merge, open a PR, or modify the audited worktree.** The one engine addition in 222a (run-end recovery for long-shift and working-day runs, Contract item 6) is expressly in scope, overriding P23's generic engine-change STOP for this feature only.
>
> **Where you run:** engine/web implementation and their complete tests in the cloud per DECISIONS §28; Apple builds and gates g–l on the owner's Mac, one simulator at a time, all shut down afterwards. Gate e and the full privacy dictionary/ref/history checks are planner-local. Never open `~/Downloads`, `*.names.local.ts`, or `rota-backup-*.json` in either builder run. This planning session read the repository (read-only) and writes this file outside git.
>
> **Scope:** exact files are listed below. 222a ships the pack data module (four packs as frozen, cited data), the pure diff/apply functions, the deferred 48 h run-end recovery for long-shift and working-day runs, and tests including the frozen-golden proofs. 222b ships the Rule-packs UI on web and Apple through the shared core (§44), provenance persistence, and the schema bump per ruling S. **No pack ever applies itself; a department with no pack applied stays byte-identical (a hard gate, below); no UI string claims compliance, certification or legality.** No new dependencies, no solver change beyond Contract item 6's guarded rows, no staffing counts (215), no shift codes (217), no duty-hours fields (218), no cycles (219), no presence/home-call fields (220 — 222 deliberately uses none of them), no fairness measures (221), no directory work (230).
>
> **Saudi Arabia gets no pack in 222** — see Appendix B. Nothing in this plan may be read as authorising a Saudi pack later without new authoritative research.

**Read first:** `plans/216-shift-duty-rules.md` (Appendix A — the pack tables this plan turns into data; Planner note 1 — the deferred 48 h run-end recovery; Planner note 7 — "rule packs become plan 222"; rulings A–H, especially E and F and H's tolerance shape; the planner schema note at line 282), `plans/217-shift-codes-grid-import.md` Planner decisions **ruling S** (line 213: the schema number is taken at build time), `plans/218-duty-hours-fte.md` (weeklyHours gains session hours; 222 sets only existing parameters and must not depend on 218a), `plans/219-cycles-and-blocks.md` (its rulings treat the 216a rules as ordinary Calls inside cycles — packs ride on top unchanged), `plans/220-call-types.md` (homeFactor/presence exist for *departments to choose*; its line 53 explicitly assigns England's non-resident provisions to 222 — this plan lists them as **not modelled**, it does not implement them), `plans/reports/216a.md` (the merged eight rules, their exact ids/parameter shapes, the tolerant `ruleSetting` accessor, the frozen-golden harness and its `--rules`/`--legacy` variants, the ruling-H parsed-equality proof), the outside-git `../_research/2026-10-12/REPORT.md` Part A "Rule packs must be scoped and versioned" (user-cited lines 15–31: the EU/England/ACGME tables and the Saudi caveat) and capability items 3, 4 and 12, `../_research/2026-10-12/SOURCES.md` (R01, R02, R07, R08 — all rated **A**, lines 9–16), P23, DECISIONS (particularly §22, §26, §28, §44, §45, §48–58), `plans/README.md`, `CONTEXT.md`, `docs/spec.md`, `packages/engine/README.md` ("To add a rule", "How it decides"), `plans/019-design-system.md`.

## Drift check

Audited 2026-10-12: branch `phase-2`, HEAD `7ea1e6b2e1a5f81a8049517d47c497809c4e2761` (215a, 206b and 216a merged; 215b, 216b, 217–220 and 230 written, not built). References are relative to `/Users/faisal/Rota app/.claude/worktrees/rota-phases-2-3-c8c533`. **The builder re-runs these greps before starting; if any disagrees, STOP with the changed symbols.**

```sh
test "$(git branch --show-current)" = plan/222a-rule-packs-engine   # (222b: its own branch)
git status --short
rg -n -F "export const RULES" packages/engine/src/rules.ts                     # 16
rg -n -F "export function defaultRuleSettings" packages/engine/src/rules.ts    # 186
rg -n -F "export function ruleSetting" packages/engine/src/rules.ts            # 237
rg -n -F "maxConsecutiveNights: {" packages/engine/src/rules.ts | head -2      # 17 (catalogue), 188 (default off)
rg -n -F "export function pairCosts" packages/engine/src/evaluate.ts           # 146
rg -n -F "nightRecoveryConflict" packages/engine/src/evaluate.ts | head -1     # 208
rg -n -F "function addRunRules" packages/engine/src/model.ts                   # 381
test -f packages/engine/src/runs.ts
rg -n -F "maxConsecutiveNights: RuleSetting" packages/engine/src/types.ts      # 184
rg -n -F "maxConsecutiveLongShifts: RuleSetting" packages/engine/src/types.ts  # 185 (no restHoursAfter yet — 222a adds it)
rg -n -F "maxConsecutiveDays: RuleSetting" packages/engine/src/types.ts        # 186  (ditto)
rg -n -F "minRest: RuleSetting" packages/engine/src/types.ts                   # 206
rg -n -F "maxContinuousHours" packages/engine/src/types.ts | head -1           # 208
rg -n -F "weeklyHours: RuleSetting" packages/engine/src/types.ts               # 226
rg -n -F "export type RuleId" packages/engine/src/types.ts                     # 320
rg -n -F "const limit = dept.rules.maxContinuousHours.hours" packages/engine/src/check.ts  # 24
rg -n -F "export function patchRule" apps/web/src/features/setup/ops.ts        # 555
rg -n -F "setup.rules.heading" apps/web/src/i18n/en.ts | head -1               # 514
rg -n -F "export function newDepartmentRecord" apps/web/src/state/factory.ts   # 49
rg -n -F "export const SCHEMA_VERSION" apps/web/src/state/types.ts             # 8 (currently 2: 215b/216b unbuilt)
rg -n -F "static let schemaVersion" apple/Evenrota/Store/DocumentStore.swift   # 40 (currently 2)
test -f apple/core/setup.ts && test -f apple/core/protocol.ts
! rg -n "rulePack|applyRulePack|packDiff|RulePack|rule-packs" \
  packages/engine/src apps/web/src/features/setup apps/web/src/state apple/core -g '*.{ts,tsx}'
```

For **222b**, additionally: require the 222a report; assert the merged 222a symbols (`PACKS`, `rulePackDiff`, `applyRulePackSettings` exported from `packages/engine/src/index.ts`); **read the live `SCHEMA_VERSION` and take the next free number per ruling S** (on this base 215b owns 2→3 and 216b 3→4; 217b/218b/230 each take the next free number — 222b's number is whatever is free when its builder starts, never a number written in this plan); and **222b starts only after 216b has merged** (the Apple Rules rows and the two Presets it builds must exist — assert `SCHEMA_VERSION ≥ 4` and that `RulesStepView.swift` renders the eight 216 rules; if 216b is cancelled or still unbuilt, STOP for a planner ruling rather than shipping pack UI over a rules surface that cannot show what a pack changes). If any plan touching `RulesStep.tsx`, `ops.ts`, the schema files, `apple/core/*` or `evaluate.ts`'s recovery code merges first, STOP with the changed symbols and a proposed refreshed scope.

## Why

216a shipped eight shift-duty rules, all default off, with tolerant reads (`ruleSetting`, `rules.ts:237`). 218/219/220 will feed more values into them (session hours into weeklyHours, cycles around them, home-call factors inside them). What no plan ships is the thing a department actually holds in its hand: **a named, dated, cited set of values** — "England TCS v14 says 72 h in any 168 h, 13 h max shift, 11 h rest…". Today every number is the department's to type from memory, with no citation and no record of where settings came from.

The research is explicit that this must be scoped and versioned data, not a compliance claim (REPORT Part A, "Rule packs must be scoped and versioned", lines 15–31; capability item 3: "Select country, contract, specialty, grade and effective dates; distinguish law, mandatory contract rules, recommendations and local preferences, with citations and approved exceptions"). It is equally explicit about the failure mode: "Implement the complete applicable provisions rather than using a single 'maximum shift' setting" (REPORT, the England paragraph at line 25) — so anything a pack needs that no rule expresses must be **listed as not modelled, never silently approximated**. And the engine itself never certifies anything: strict strength is a solver preference under cover dominance (README "How it decides"), capability item 12 requires never relaxing a hard safety rule to obtain a schedule. Therefore the product wording is fixed by this plan: settings **based on** a pack; **never** "compliant with" anything.

Two things make 222a more than a data file:

1. **England's 48 h after 4 long shifts / 7 consecutive days** was deferred by 216 Planner note 1 ("only the England pack needs it… recommend implementing it with the England pack plan, reusing `runs.ts`"). Without it, the England pack could set `max` but not the recovery that follows the run — a silent approximation of exactly the kind this plan forbids. 222a implements it by generalising ruling E's run-end recovery to the two remaining run classes.
2. **Versioning and inertness are gates, not aspirations.** A new pack version is a new data entry; a past entry is never mutated; a department with no pack applied is byte-identical. Both need engine-resident data plus tests that pin released pack content.

**Why two runs:** 222a is engine data + one bounded engine semantics change with parity and frozen-golden proofs (the 216a shape). 222b is a coordinated UI/persistence surface across web and Apple (preview, confirm, provenance, disclaimer, schema bump) — the 216b shape. Mixing them would hide a compatibility break behind passing data tests.

**Merge order and siblings.** 222a needs only 216a (merged). It does **not** need 218a (packs set existing parameters only), 219 or 220. It shares `evaluate.ts`/`model.ts`/`runs.ts` with 219a and 220a at text level, and 220a's home-factor work touches the same `nightRecoveryConflict` (`evaluate.ts:208`): **whichever of 220a/222a merges second rebases onto the other**, extends the generalised run-end predicate so either-side home scaling covers the new run classes, and re-runs both plans' recovery tests — both frozen goldens must still hold (the 215/216 parallel-merge clause, verbatim in spirit). 222b needs 222a and 216b (above).

## Contract to implement

1. **A rule pack is versioned data in the engine** — **new** `packages/engine/src/packs.ts`, exported through `packages/engine/src/index.ts` (`index.ts:3–5` shows the export pattern). No DOM, no i18n, no solver imports; the engine already separates data from solving (`rules.ts:16`).

   ```ts
   export interface RulePackProvision {
     id: string;                       // stable slug, e.g. 'eng-rolling-72'
     text: string;                     // the provision as the source states it, in the source's own terms
     kind: 'law' | 'contract' | 'recommendation';
     citation: { ref: 'R01' | 'R02' | 'R07' | 'R08'; title: string; url: string; locator?: string };
     setting?: { rule: keyof RuleSettings; params: object };  // concrete parameters, weight NEVER set
     notModelled?: string;             // why no rule can express it (mutually exclusive with setting)
     note?: string;                    // how the engine expresses a mapped provision and where that differs
     unconfirmed?: { param: string; reason: string };  // a number the research does not publish
     conditional?: boolean;            // documented exception/variant — never applied by applyRulePackSettings
   }
   export interface RulePack {
     id: 'eu-wtd' | 'eng-tcs' | 'acgme-general' | 'acgme-em';
     version: number;                  // pack-data version; a new version is a NEW entry, never a mutation
     published: string;                // the source's own version label, e.g. 'v14, June 2026'
     jurisdiction: string; scope: string; effective: { from: string; to?: string };
     base?: 'acgme-general';           // acgme-em is an overlay that layers on the general pack
     source: { ref: 'R01' | 'R02' | 'R07' | 'R08'; title: string; url: string; accessed: '2026-10-12' };
     provisions: RulePackProvision[];
   }
   export const PACKS: RulePack[];     // every released (id, version); old entries stay forever
   export function rulePack(id: RulePack['id'], version?: number): RulePack;  // latest when omitted
   ```

   The complete provision tables for all four packs are **Appendix A** of this plan; the builder transcribes them verbatim (they carry the REPORT/SOURCES citations; a provision with no published number says so — never invent one). Packs set **rule parameters only**: the `RuleSettings` keys (`types.ts:183–231` — `callGap`, `maxCallsPerMonth`, `maxWeekendsPerMonth`, `minRest`, `maxContinuousHours`, `nightFloatBlock`, `nightFloatRest`, `weekendBlock`, `weeklyHours`, the eight 216a rules at `:184–191`, and the remaining day-work settings in that block; enumerate at build time). Packs **never** set weights, Slot fields, doctor fields, session hours (218), cycles (219), presence/homeFactor/call-back (220), leave entitlements or weekend days. `maxContinuousHours` is settable as `setting.rule` (it is a `RuleSettings` member at `types.ts:208`, not a `RuleId` — its `source?: string` field is where the pack records its citation).

2. **Strengths are part of the data and are honest.** A `law` or `contract` provision sets `strength: 'strict'`; a `recommendation` sets `strength: 'soft'`. The preview states, in the app's own words, that strict is the engine's *preference under cover dominance*, not enforcement: a break the solver cannot avoid is reported, never certified away. (Kind labels in UI: law = "legislation", contract = "mandatory contract/accreditation rule", recommendation = "recommendation or aim".)

3. **Applying a pack is preview → explicit confirm → pure write → provenance.**
   - `rulePackDiff(current: RuleSettings, pack: RulePack): PackDiffRow[]` — pure. One row per provision that would change a value (`rule`, label, current value, pack value, kind, citation, note), plus the not-modelled, unconfirmed and conditional provisions as their own row kinds so the preview can show what the pack *does not* do. Rows for settings already equal to the pack value are marked "already set" (still shown — provenance matters even when values coincide).
   - `applyRulePackSettings(current: RuleSettings, pack: RulePack): RuleSettings` — pure, idempotent. Merges only the confirmed, non-conditional provisions' named parameters into a copy (`{ ...current[id], ...params }`); never touches weights, never deletes keys, never touches rules a provision does not name. `unconfirmed` and `conditional` provisions are **excluded** from the write.
   - The app op (222b, shared `ops.ts`) wraps these: it renders the diff, requires an explicit **Apply** confirmation, writes through the existing record path, and records provenance.
   - The EM overlay layers on general: applying `acgme-em` requires `acgme-general` applied first (or applies both in sequence in one preview), because its provisions assume the general limits underneath; the diff shows the combined effect and provenance records the overlay.

4. **Provenance.** New optional field on the web app record beside `presetId` (`apps/web/src/state/types.ts`, the `DepartmentRecord` shape used by `factory.ts:49` and `persistence.ts`):

   ```ts
   rulePack?: { id: RulePack['id']; version: number; appliedAt: ISODate; modifiedAt?: ISODate; pending: string[] };
   ```

   `pending` lists the provision ids left unapplied (unconfirmed/conditional). Any later rules write on a pack-bearing department — every path funnels through `patchRule` (`ops.ts:555`) or `resetRulesToPreset` — sets `modifiedAt`; `resetRulesToPreset` also clears `rulePack` (the department's values are no longer the pack's). Re-applying a pack (same or new version) replaces `rulePack` wholesale. UI: "Settings based on England TCS v14 (June 2026). Modified after the pack was applied." when `modifiedAt` is set; the pending list renders as "Not applied — confirm with your contract" entries.

5. **Never claiming compliance (a wording gate, not a preference).** All pack UI strings live under `setup.rules.pack.*` in `en.ts` (near the existing `setup.rules.*` block at `:514+`). The disclaimer is exact and mandatory wherever a pack is applied, previewed or named as the source of settings:

   > "Settings based on {pack} {version} ({published}). Not legal advice or certification — check your contract."

   No string in the pack surface may contain "compliant", "compliance", "certified" or an equivalent claim in the affirmative (a test greps the pack keys; see Tests). No pack auto-applies: `newDepartmentRecord` (`factory.ts:49`) never sets `rulePack`, preset selection never triggers a pack, and a fresh department's Rules step shows the packs panel collapsed/optional. Packs are never called presets and presets never cite packs (216b's two Presets keep their own "editable starting point" wording).

6. **The one engine addition: 48 h run-end recovery for long-shift and working-day runs (216 Planner note 1, executed here).** `maxConsecutiveLongShifts` and `maxConsecutiveDays` gain optional `restHoursAfter?: number` (`types.ts:185–186`), default **absent** in `defaultRuleSettings` (`rules.ts:186+` — the two entries gain no key, so old sparse documents stay byte-identical under ruling H's tolerant reads; absence = no recovery requirement). Implementation generalises ruling E: a run of the class (long shifts = `shift.hours > longShiftHours`, per `rules.ts` and 216 Contract 1; working days = any Call) *ends* on date d when the doctor has no class-member Call on d+1; for each later conflicting Call b (except the next-date class continuation), only after reaching the configured max, price one unit per pair with R4’s `x_a + x_b + Σ C_(d−k) − N_(d+1) ≤ max + s` shape (k=1…max−1); nights retain ruling E’s `x_a + x_b − N_(d+1) ≤ 1 + s` (`evaluate.ts:208` `nightRecoveryConflict`, `model.ts:381` `addRunRules`, `runs.ts` for the run classification; fixed/history Calls enter as constants, no indicator variables). `pairWindowDays`'s reach extension follows the existing guarded pattern so that with both parameters absent the function returns exactly today's value. The night case (`maxConsecutiveNights.restHoursAfter`, default 46, `rules.ts:188`) is untouched. If 220a has merged first, the either-side home scaling covers the new classes in the same predicate (see merge order in Why).

7. **Where packs live and how they update.** `packages/engine/src/packs.ts` is the single home (engine, not app: web and Apple both consume the engine through the shared core per §44, the data must be testable without a DOM, and it sits beside `rules.ts`/`presets.ts` which are the established data modules). **A new version is a new entry in `PACKS` with `version + 1` and its own `effective` dates; a released entry is never edited (released means merged into phase-2 and shipped to users, per R5).** This is enforced three ways: a snapshot test pins every released `(id, version)`'s complete data; a review gate greps the diff for edits inside existing entries (the 216b report's parsed-equality discipline); and `rulePack(id)` without a version returns the latest entry, so old documents' provenance still resolves to the exact entry they applied. Pack versions are data versions (the pack's own restatement of a source), distinct from the source's `published` label (e.g. TCS "v14, June 2026" is `published`; the pack entry is `version: 1`).

8. **The hard constraint — no pack, no bytes.** With no pack applied: the complete DMC generation payloads, validation payloads and LP bytes stay byte-identical (the 216a frozen-golden replays, `--check`/`--rules --check`/`--legacy --check`, all green with **zero** fixture edits); the only engine diff that can affect output is Contract item 6, whose parameters are absent by default and read tolerantly (a mutation test flips a read to non-tolerant and proves the sparse-document replay fails, the ruling-H shape). Pack application changes **only** rule settings (proven by a test that applies each pack to a default department and diffs the serialised record: exactly the pack's rule keys change, nothing else — no Slot, doctor, session or preset field).

9. **Schema (222b, per ruling S — binding).** `rulePack` on the record is optional-additive, but an old reader opening a new backup could not render provenance or the modified marker with no version signal — exactly what a bump prevents (the 216 Contract 9 / 218 Contract 9 argument). 222b takes the **next free number on phase-2 when its builder starts** (ruling S, `217-shift-codes-grid-import.md:213–214`), bumps `SCHEMA_VERSION` (`apps/web/src/state/types.ts:8`) and `DocumentStore.schemaVersion` (`apple/Evenrota/Store/DocumentStore.swift:40`) together, and appends exactly one validating pass-through `migrate()` step (refuses malformed `rulePack` shapes with no write; inserts nothing). Old-reader rejection both ways; future fixture becomes v(n+1); schema-dependent goldens regenerate per the ruling-H parsed-equality proof (only the new key added). Web and Apple bump together; `migrate()` remains the single migration path (§44).

10. **Apple through the core (§44).** No pack logic in Swift. The pack list, diff rows, disclaimer text and provenance travel as kind payloads through `apple/core/protocol.ts`/`setup.ts`; `RulesStepView.swift` gains the Rule-packs section (list → preview → confirm → applied/modified line) with a coverage test that fails when a pack sets a rule with no Apple row (mirrors 216 ruling B's coverage test). All rendering strings come through the shared i18n path the Apple screens already use; Arabic translations remain later work per DECISIONS §26.

## Exact source scope and evidence

Every listed existing source file is a permitted edit at the cited anchor. Files labelled **verify only** are intentionally not edits.

### 222a source files

| File:line | Change |
|---|---|
| **new** `packages/engine/src/packs.ts` | The four packs as data (Appendix A), `PACKS`, `rulePack`, `rulePackDiff`, `applyRulePackSettings`, `PackDiffRow` types. Pure. |
| `packages/engine/src/index.ts:3–5` | Export the pack module (the `rules`/`presets` export pattern). |
| `packages/engine/src/types.ts:185–186` | `restHoursAfter?: number` on `maxConsecutiveLongShifts` and `maxConsecutiveDays`. |
| `packages/engine/src/rules.ts:186–199` | No default change (absent key); catalogue descriptions gain the run-end-recovery sentence for the two rules (the `rules.ts:17` pattern). |
| `packages/engine/src/evaluate.ts:146–228` | Generalise `nightRecoveryConflict` to run classes; guarded `pairWindowDays` reach for the two new parameters. |
| `packages/engine/src/runs.ts` | Run-class end detection shared by model and validator (long shifts, working days — nights already exist). |
| `packages/engine/src/model.ts:381+` | `addRunRules` emits ruling-E-shaped recovery rows for the two classes when the parameter is present. |
| `packages/engine/src/validate.ts` (runs/windows section, the `runsAndWindows` twin) | Validator mirror: name the last shift/day of the run, one break per pair, parity with the model rows. |
| `packages/engine/src/check.ts:22–51` | Parameter sanity when present: `restHoursAfter ≥ 1` and a whole number of hours for the two rules (the existing enabled-rule sanity pattern); nothing new fires when absent. |
| `packages/engine/README.md` ("To add a rule", "How it decides"), `CONTEXT.md` (glossary: Rule pack, Provision, Provenance), `docs/spec.md` §3–4 | Document packs-as-data, the preview/confirm/provenance flow, the not-modelled discipline and the run-end recovery. |
| `plans/README.md` (phase table), `plans/DECISIONS.md` (append after the actual next free entry) | Register both runs; record the Appendix A numbers as the cited pack data. |
| **new** `plans/reports/222a.md` | P23 report and evidence. |

`generate.ts`, `explain.ts`, `fairness.ts`, `presets.ts`, `lp.ts`, `solver.ts` are **verify only** (candidate reasons and explanations must pick the new recovery up with zero edits — a test proves it, the 216a Step 4 precedent). `apps/web` needs **no edit** in 222a except `RulesStep.tsx`'s comment headcount if it pins one (verify; the maintenance test iterates `RULES`).

### 222b source files

| File:line | Change |
|---|---|
| `apps/web/src/features/setup/ops.ts:555+` | `applyRulePack(record, packId, deps)` op: diff (engine), write via `applyRulePackSettings`, set provenance; `patchRule`/`resetRulesToPreset` mark `modifiedAt`/clear `rulePack`; refusals consume no id and write nothing (the 216b override pattern). |
| `apps/web/src/features/setup/RulesStep.tsx` (after the groups) | "Rule packs" panel: pack cards (jurisdiction, scope, effective, version, source link), preview dialog (diff rows grouped by rule with kind badge and citation; not-modelled/unconfirmed/conditional section), Apply button, provenance + disclaimer line. |
| `apps/web/src/state/types.ts:8`, `persistence.ts` | `rulePack` on the record; schema bump + validating pass-through migration per ruling S. |
| `apps/web/src/state/factory.ts:49–70` | No functional change; a no-pack-on-create test pins it (verify-only edit only if types demand it). |
| `apps/web/src/i18n/en.ts` (`setup.rules.pack.*`, near `:514+`) | New keys only: card labels, kind labels, preview rows, disclaimer (Contract item 5's exact sentence), modified line, pending list. |
| `apps/web/src/state/backup.ts`, `backup.test.ts`, `persistence.test.ts` | Schema-n semantics; old/new/future/corrupt tests; a pack-bearing backup round-trips with provenance intact. |
| `apple/core/protocol.ts:15–25`, `apple/core/setup.ts` | Pack kinds/payloads through the core; no logic in Swift (§44). |
| `apple/Evenrota/Setup/RulesStepView.swift` (+ its tests) | Rule-packs section rendering the core payloads; coverage test per Contract item 10. |
| `apple/Evenrota/Store/DocumentStore.swift:39–40`, `BackupFile.swift` | `schemaVersion = n` together with web; guards/comments only (migration stays in the core's `migrate`, `apple/core/entry.ts:55–57`). |
| `apple/scripts/make-backup-goldens.mts`, `make-setup-goldens.mts` | Regenerate schema-dependent goldens only, with the ruling-H parsed-equality proof (only the `rulePack`/schema keys added); the three engine references stay byte-identical. |
| **new** `plans/reports/222b.md` | P23 report and evidence. |

## Steps: 222a — pack data, pure functions, run-end recovery

### Step 1: freeze the default path before any edit

Re-run the 216a frozen harness on BASE and record it green: `npx tsx packages/engine/test/make-staffing-default-golden.mts --check`, `--rules --check`, `--legacy --check` (never capture). Extend the harness with a `--packs` variant **case set only** (one invented department with the England pack applied via `applyRulePackSettings`, generation + validation + LP fingerprints, frozen-clock wrapper) — captured once in this step, never regenerated; the existing fixtures and cases are not edited. The three Apple references and `dmc-gs.ts` remain read-only inputs.

### Step 2: types and defaults for run-end recovery (absent = inert)

`restHoursAfter?` on the two rule settings; no default key; tolerant reads through `ruleSetting` wherever the recovery is consumed (the ruling-H discipline). Typecheck; full engine + web suites green except any intentional red tests from Step 4 written early.

### Step 3: packs.ts — the four packs as data (Appendix A verbatim)

Transcribe Appendix A with every citation; a provision's `text` quotes the source's provision, its numbers come only from REPORT/SOURCES (R01/R02/R07/R08). Add `rulePack`, `rulePackDiff`, `applyRulePackSettings`. Write `packages/engine/test/packs.test.ts` (below) before wiring anything to UI-facing code. Verify no pack sets a weight, a Slot/doctor field or a 218/219/220 field (assert in test).

### Step 4: run-end recovery — tests first, then predicate, then model/validator

Failing tests first (`rules.test.ts`/`runs.test.ts` style, invented data only): 48 h after a 4-long-shift run (11 h and 10 h Slots — only >10 h counts, per `longShiftHours`); duty 47 h after the run's last long shift breaks, 49 h passes; a next-date long shift continues the run (no recovery owed mid-run, the ruling-E exemption); the same shape for 7 working days + 48 h across two Slots and across a `weekdays` gap; a run crossing the month start on supplied history; Off/absent parameter emits no rows and does not widen `pairWindowDays` reach. Implement in `evaluate.ts`/`runs.ts`/`model.ts`/`validate.ts` (Contract item 6). Parity: stage-2 objective equals validator `strictCost` on every configuration; the "Internal check failed" warning never appears. Re-run Step 1's replays: default path byte-identical.

### Step 5: data-integrity tests and check sanity

`packs.test.ts` full battery (Tests, below) including the snapshot pin of every released pack version, the applied-record diff proof (Contract item 8) and `check.ts` sanity of each pack applied to defaults. Mutation checks (restore all): drop the absent-parameter guard → sparse-document golden fails; non-tolerant read → `--legacy --check` fails; edit a released pack entry → snapshot fails; let `applyRulePackSettings` write a weight or delete a key → diff proof fails.

### Step 6: docs, registration, report

README/CONTEXT/spec (Contract item 6's wording discipline: "settings based on", never "compliant"); `plans/README.md` phase table; `plans/DECISIONS.md` next free entry; `plans/reports/222a.md`; stop. **No UI, no provenance field, no schema change in 222a.**

## Steps: 222b — UI on web and Apple, provenance, schema

### Step 1: the shared ops and record

`applyRulePack` op + `modifiedAt` marking in `patchRule` + `rulePack` cleared by `resetRulesToPreset`; `rulePack` type on the record; no-pack-on-create pinned by test; characterisation snapshots unchanged when no pack is applied (the `ops.characterisation.test.tsx` files stay green).

### Step 2: the web panel

Rules-step panel, preview dialog, apply, provenance + disclaimer (Contract items 3–5). Word-gate test in place (below). E2E: a journey creates a department (no pack), previews England (diff shown, nothing written on cancel), applies it (settings + provenance persisted, disclaimer rendered), edits one rule (modified line appears), round-trips a backup.

### Step 3: schema n in web and Apple together

Contract item 9: read the live number, bump both constants, one validating pass-through migration, old/new/future/corrupt tests (future fixture v(n+1); valid pack-bearing fixture), regenerate only schema-dependent goldens with the parsed-equality proof; the three engine references stay byte-identical; old-reader rejection proven both ways.

### Step 4: Apple through the core

Rebuild the core (packs ride along); pack kinds/payloads; `RulesStepView.swift` section; coverage test (a pack provision's rule must have an Apple row — requires 216b's rows, per the drift check). Gates g–h; i–j on the pack screens; k–l per the standing simulator substitutes (§42/§43).

### Step 5: full gates, self-review, report

Whole-diff review; assumption search; every gate with evidence; `plans/reports/222b.md`; stop for planner verification. No push, no merge.

## Tests and gates

### Exact test/fixture scope

**222a:** **new** `packages/engine/test/packs.test.ts`; `rules.test.ts` + `runs.test.ts` (run-end recovery units); `generate.test.ts` (parity + a 5th-long-shift recovery case that empties/moves rather than buying a soft repair); `regressions.test.ts` unchanged pins; the extended golden harness + captured `--packs` fixture. `dmc-gs.ts` and `apple/EvenrotaTests/Fixtures/reference-{none,1,arabic-none}.json` read-only.

**222b:** `apps/web/src/features/setup/RulesStep.test.tsx` (panel render, preview contents, apply/cancel, provenance, modified, word gate), `ops.test.ts` (+ characterisation verify-only), `state/persistence.test.ts`, `state/backup.test.ts`, **new** `apps/web/e2e/rule-packs.spec.ts`; `apple/EvenrotaTests/{BackupFileTests,DocumentStoreTests,RoundTripTests,SetupParityTests,ReferenceTests}.swift`; golden script outputs.

### Required cases (invented data only)

- **No-pack byte gate:** all three frozen replays green with zero fixture edits; sparse (pre-216) documents replay byte-identically; mutation to a non-tolerant recovery read fails the legacy replay.
- **Pack data integrity:** every provision has exactly one of `setting`/`notModelled`; every `setting.rule` is a `RuleSettings` key; every provision carries a citation from {R01, R02, R07, R08} with `accessed: '2026-10-12'`; every numeric parameter traces to Appendix A (snapshot pins it); no weight/Slot/doctor/218/219/220 field appears in any `params`; `unconfirmed` provisions have empty `params` in `applyRulePackSettings` output; `conditional` provisions are excluded from apply.
- **Diff/apply purity:** `applyRulePackSettings` on defaults changes exactly the confirmed provisions' keys (serialised-record diff); idempotent (apply twice = apply once); already-equal rows marked; a department with custom values sees them overwritten only in the pack's named parameters, weight preserved.
- **Overlay:** applying `acgme-em` without `acgme-general` is refused with an explanatory message (or applies both, per Planner decision 3); the combined diff shows both; provenance records the overlay id.
- **Run-end recovery (Contract 6):** the Step 4 case list, plus Off/absent inertness and the `pairWindowDays` reach proof; parity on every configuration.
- **Provenance lifecycle:** apply → provenance set (id, version, appliedAt, pending); `patchRule` → `modifiedAt`; `resetRulesToPreset` → `rulePack` cleared; re-apply new version → replaced; backup round-trip preserves it; a v(n−1) reader rejects the pack-bearing backup.
- **Wording gate:** disclaimer string rendered wherever provenance or a preview exists; a test greps `setup.rules.pack.*` values in `en.ts` and fails on `complian|certif` (affirmative use — the disclaimer's own "certification" negation is allow-listed); no auto-apply (fresh department and preset creation leave `rulePack` absent — asserted).
- **Apple:** pack section renders through the core; coverage test fails when a pack rule lacks an Apple row; provenance and disclaimer visible on a restored pack-bearing backup.

### Gates

| Gate | 222a | 222b |
|---|---|---|
| **a removal/zero** | Recovery parameter removed → inert; `rulePack` absent → panel silent. | Pack link cleared; pending list empty; deleting provenance leaves settings. |
| **b Arabic** | Arabic-named fixture month with a pack applied and recovery on; messages intact (English engine messages as today). | `?dir=rtl` walk of the pack panel/preview; Arabic strings later per §26. |
| **c time zones** | Both TZ full engine runs. | Same for pack journeys and round-trips. |
| **d web build** | Before/after sizes; §48 budget. | Same (packs.ts is engine code — watch the worker chunk). |
| **e real files** | Planner-local: frozen replays, counts only. | Planner-local: real import unchanged (5 Slots, 43 Doctors, 455 Calls; no `rulePack` key written); old backup restores differing only by schemaVersion. |
| **f privacy** | Cloud `check:privacy`; planner runs the full dictionary/ref/history. | Same for `plan/222b-…`. |
| **m tokens** | `tokens:check` unchanged. | Same. |
| **n axe** | N/A (no UI). | Pack panel/preview light/dark/RTL, 0 violations. |
| **g–l Apple** | N/A (no Swift edit; core rebuild verified by references staying identical). | g: build; h: suites incl. pack coverage; i–j on the pack screens; k–l per §42/§43. |

**REAL-FILE STEPS FOR THE PLANNER (222b):** import the real April–June files into a fresh department and assert nothing 222 changed (no `rulePack` key, counts as in 216b's clause); restore a real pre-222 backup in the new build and re-export, asserting the record differs only by schemaVersion; confirm by eye that no pack is listed as applying to any existing department. Counts only, nothing raw into tracked paths.

## Done criteria

- **222a:** four packs live as cited, snapshot-pinned data with pure diff/apply; run-end recovery implemented with parity and the frozen gates green (default path byte-identical, sparse documents byte-identical); docs/DECISIONS/report updated; no UI, provenance or schema change shipped.
- **222b:** pack panel with preview/confirm on web and Apple through the core; provenance + modified marker + disclaimer persisted; schema bumped in both platforms together per ruling S with old-reader rejection proven; wording gate green; Apple gates g–h run, i–l justified.
- Gates reported with actual evidence or reasoned N/A; all mutation checks restored afterwards.

## STOP conditions

- Drift greps disagree; or 215b/216b/217b/218b/219/220b merges change a listed contract (especially `patchRule`, `RulesStep.tsx`, `evaluate.ts` recovery, the schema files, `apple/core`).
- 222b cannot start because 216b has not merged (Apple Rules rows absent) — route to the planner, do not build pack UI over a surface that cannot display the pack's rules.
- Any default-path byte proof fails; run-end recovery breaks optimiser/validator parity or shows the "Internal check failed" warning; solver time exceeds ~3× BASE with a pack applied (the §47 route).
- A pack provision needs a number the research does not publish — record it as `unconfirmed` per Appendix A; **never** insert a plausible legal number. If the whole pack would be mostly unconfirmed, STOP for a planner ruling on deferring that pack.
- Any need to set a weight, a Slot/doctor field, a 218/219/220 field, or to claim compliance anywhere in UI copy.
- A product choice this plan defers (Planner notes 1–6) is needed mid-run — route it, do not guess.

## Planner decisions (2026-10-12, binding)

These override anything in this plan that disagrees, including Appendix A. The builder does not re-decide them.

- **N1 (strength): accepted.** Law and contract provisions set `strict`; recommendations set `soft`. The preview keeps Contract item 2's wording that strict is a preference under cover, never enforcement.
- **N2 (approximations): accepted with notes, with one correction to ACGME.** `dayOffPer7` (EU, ACGME general, ACGME EM) and `callGap.minDays 3` (ACGME every third night) stay as noted approximations. **ACGME "14 h off after 24 h in-house" maps to `noQuickReturn` `{ strength: 'strict', hours: 14 }`, not `minRest`.** `noQuickReturn` already applies only after an overnight Call (`evaluate.ts:175–177`, `rules.ts:20`), which is far closer to the provision. A 14 h `minRest` across every pair of shifts would refuse ordinary 12 h day rotas. The note says the rule fires after any overnight Call, not only a 24 h one. **ACGME's 8 h between scheduled periods** (a "should") then maps to `minRest` `{ strength: 'soft', hours: 8 }` as a recommendation, instead of being not-modelled.
- **N3 (overlay): one preview.** Choosing `acgme-em` previews and applies `acgme-general` then the overlay in one confirmation. The diff shows the combined effect. Provenance records the overlay id and its base.
- **N4 (unconfirmed numbers): exclude and list.** Unconfirmed provisions are never written. They show as "Not applied — confirm with your contract" and sit in `pending`. No in-dialog number entry in this plan.
- **N5 (220a interplay): no hard order.** 222a may start as soon as it is assigned (216a is merged). Whichever of 220a and 222a merges second extends its own work so the other's rows are covered: home factors over the new run-end recovery rows, with one test each way. The second builder's drift check asserts the first one's symbols.
- **N6 (weekend frequency): not modelled, as drafted.** It points at 219 and 221.
- **N7 (effective dates): display plus the caution line**, as drafted.
- **Unconfirmed averaging windows stay unconfirmed.** EU and England `weeklyHours.windowDays` stay `unconfirmed` even where a number is widely known, because the research files do not publish it. A later pack version can add it with a citation.
- **R1 (222a STOP 1, R03): R03 is allowed as a provision citation.** Widen the provision citation union and the integrity allow-list to `R01 | R02 | R03 | R07 | R08`. Use R03's genuine BMA title and URL from `SOURCES.md`. The pack's own `source` stays R02. Nothing else about that provision changes: it stays not modelled.
- **R2 (222a STOP 2, non-optimal baseline): contention, not drift.** The planner re-ran `--rules --check` on BASE `748a905` alone at 07:23 and it passed (complete results, validation and every LP SHA-256 agreed). Several builders share this machine. Run the three frozen variants one at a time, with no build or broad test running alongside. A "non-optimal baseline" or time-limit failure may be re-run **once**, alone. If it fails again, it is a STOP. Never raise a time limit or regenerate a fixture to pass.
- **R3 (222a STOP 2 explanation scope, binding, 2026-10-12):** `explain.ts` moves from verify-only to a narrow edit scope for its candidate-pair loop and necessary imports. Enumerate shared `RECOVERY_RULES` and call `runRecoveryCost(ctx, a, b, [...own, candidate], id)` for each class alongside existing `pairCosts`. Preserve strength filtering and night ordering; night output must remain byte-identical. Add a mixed-strength overlap test proving a Hard recovery class cannot be hidden behind Soft/Strict recovery. Nothing else in `explain.ts` or the other verify-only files changes. Finish the original named recovery-explanation test unchanged in meaning, all integrity/mutation checks and final gates.
- **R4 (binding planner correction, 2026-10-12):** Long-shift and working-day recovery applies only after a run reaching the configured `max`, including supplied history. For a run ending on d, require class-member Calls on all dates d−max+1 through d. Extend ruling E to `x_a + x_b + Σ C_(d−k) − N_(d+1) ≤ max + s` for k=1…max−1, using the same per-date class sums as the consecutive-cap rows and their hard one-Call-per-doctor-per-date constraint. Fixed/history Calls fold into constants. Share the reached-max predicate across evaluation, validation and R3 explanations. Nights retain recovery after any run, byte-identically. The research's “even after a single night” exception is nights-only (`../_research/2026-10-12/REPORT.md:20`). Locally agreed 5-long/8-day exceptions follow the edited max.
- **R5 (binding planner ruling, 2026-10-12):** Contract 7's release lock means released to users: merged into phase-2 and shipped. The v1 entries on this unmerged branch are not released. Correct only the England `eng-long-4` and `eng-days-7` notes and their snapshot strings to say recovery follows a run that reached the configured maximum. Prove a parsed snapshot diff contains exactly those two note strings; keep `version: 1` and every other value unchanged. This closes DECISIONS §62.
- **R5b (same authority, 2026-10-12):** If R4 changes the one branch-local pack-applied case in `packs-default-golden.json`, it may be re-captured once because the pre-R4 capture was never merged. Before capture prove no-pack entries byte-identical; give a parsed diff containing only R4-affected entries. The older staffing-default, rules-default and Apple frozen references are never regenerated. If the packs case still agrees, do not re-capture it.
- **Mechanical refreshes are pre-authorised.** Where default-absent fields change snapshots or fixture JSON, the builder may regenerate them, provided a parsed comparison proves the only difference is the added fields and documents without them still load. The frozen goldens are never regenerated; a change to one is a STOP.

## Planner notes and open questions

1. **Strength mapping (Contract 2).** law/contract → `strict`, recommendation → `soft` is this draft's choice. Alternative: provisions propose parameters only and never strength, leaving every strength to the department. That makes a pack nearly inert and honest but useless as a starting point. Confirm.
2. **Approximation notes vs not-modelled (Appendix A).** Four mappings are *documented approximations*, not exact expressions: EU/ACGME day-off provisions onto `dayOffPer7` (date-based, ruling-A occupancy, vs "24 h uninterrupted"/"1 day free averaged"); ACGME every-third-night onto `callGap.minDays 3` (per-pair spacing, no 4-week averaging — the strict form); ACGME 14 h off onto `minRest` (symmetric all-pairs, not only post-24 h). Each carries a `note` shown in the preview. Alternative: demote any of them to not-modelled. Confirm each or accept as noted.
3. **Overlay mechanics.** Refuse `acgme-em` until general is applied, or apply both in one preview? This draft allows both (Planner decision pending); refusal is simpler, one-shot is friendlier.
4. **Unconfirmed parameters (Planner note in Contract 3).** This draft excludes unconfirmed provisions from apply and lists them as pending. Alternative: a confirm-in-dialog input that writes the owner's number into the settings and records it in provenance. More useful, more schema/UI surface. Confirm.
5. **220a interplay.** If 220a merges first, its home factors must cover the new run classes' recovery (Why section). The plans' drift checks should say so explicitly; the planner may prefer to hard-order 222a before 220a.
6. **Weekend frequency.** England's 1:3 aim / 1:2 ceiling is a period ratio, not a monthly cap — not modelled here, pointed at 219 (cycle rhythm) and 221 (fairness measures). If the owner wants it sooner, it is a new rule, not a pack setting.
7. **Effective dates.** Packs carry `effective.from` for display only; the engine has no date-scoped rule activation. Rendering a pack whose `effective` window does not cover the viewed month shows a caution line (222b) — confirm this is wanted, or display-only is enough.

## Appendix A — the four packs as data (authoritative for the builder)

Numbers below come only from REPORT Part A "Rule packs must be scoped and versioned" (lines 15–31) and its England paragraph (line 25), backed by SOURCES.md R01/R02/R07/R08 (all rated A, `SOURCES.md:9–16`, accessed 2026-10-12). Where REPORT states no number, the table says so and the provision is `unconfirmed` or `notModelled` — **never** a number from memory. Kind: law / contract / recommendation (Contract item 2).

### 1. `eu-wtd` v1 — EU Working Time Directive

Jurisdiction: EU member states (national implementation varies). Scope: employed doctors; **not** automatically any NHS or Saudi contract. Source: European Commission WTD page [R01].

| Provision | Kind | Mapping | Citation |
|---|---|---|---|
| Average 48 h/week including overtime | law | `weeklyHours` `{ maxAverage: 48, windowDays: UNCONFIRMED }` — the reference period is set nationally and is **not published in the research; owner/contract to confirm** → `unconfirmed: { param: 'windowDays', … }` | [R01] |
| Normally 11 continuous hours daily rest | law | `minRest` `{ hours: 11 }` (symmetric all-pairs clock rest — note states this) | [R01] |
| Weekly 24 h rest in addition to daily rest | law | `dayOffPer7` `{ mode: 'each-7' }` with note: date-based approximation (one Call-free date per 7, ruling-A occupancy); the uninterrupted-24 h-plus-daily formulation is not modelled | [R01] |
| Break when working more than 6 h | law | **not modelled** — intra-shift breaks have no rule | [R01] |
| At least 4 weeks paid annual leave | law | **not modelled** — leave entitlements are department data (`presetLeaveEntitlements`, `factory.ts:13`), not a rule; packs set rules only | [R01] |
| Night-work limits | law | **not modelled** — the research publishes no general number ("night-work limits" unspecified); owner/contract to confirm | [R01] |

### 2. `eng-tcs` v1 — England TCS 2016, version 14 (June 2026)

Jurisdiction: England. Scope: doctors and dentists in training on the 2016 TCS. Source: NHS Employers TCS Schedule 3, v14 June 2026 [R02].

| Provision | Kind | Mapping | Citation |
|---|---|---|---|
| Normally 48 h average | contract | `weeklyHours` `{ maxAverage: 48, windowDays: UNCONFIRMED }` — the TCS averaging window is **not published in the research; owner/contract to confirm** → `unconfirmed` | [R02] |
| 72 h in any rolling 168 h | contract | `rollingHours` `{ max: 72, windowHours: 168 }` (counts rostered Call hours; session hours per 218 if merged) | [R02] |
| 13 h maximum shift | contract | `maxContinuousHours` `{ hours: 13, source: 'England TCS v14 [R02]' }` + `maxShiftLength` `{ strength: 'strict' }` (the shared number, 216 Contract 1/note 6) | [R02] |
| 11 h rest | contract | `minRest` `{ hours: 11 }` | [R02] |
| Maximum 4 consecutive nights, then 46 h rest — even after a single night | contract | `maxConsecutiveNights` `{ strength: 'strict', max: 4, restHoursAfter: 46 }` (216a's `restHoursAfter`, default 46 off, `rules.ts:188`) | [R02] |
| 4 long shifts (>10 h) then 48 h | contract | `maxConsecutiveLongShifts` `{ strength: 'strict', max: 4, longShiftHours: 10, restHoursAfter: 48 }` — **requires 222a's run-end recovery (Contract 6)**; without it this provision would be not-modelled | [R02] |
| 7 consecutive working days then 48 h | contract | `maxConsecutiveDays` `{ strength: 'strict', max: 7, restHoursAfter: 48 }` — same engine dependency | [R02] |
| Locally agreed exceptions: 5 long shifts or 8 days, with conditions | contract (conditional) | **`conditional: true`, never applied** — documented alternative values shown in the preview; using one is the department's local agreement and a manual edit (marks `modifiedAt`) | [R02] |
| Aim ≤ 1:3 weekends; approved exceptions ≤ 1:2 | recommendation | **not modelled** — a period frequency, not a monthly cap; see Planner note 6 (219/221) | [R02] |
| Non-resident call: may span 24 h; expected rest 8 h total incl. 5 continuous overnight hours; distinct next-working-day and disrupted-rest responses | contract | **not modelled** — no rule expresses intra-availability rest expectations or disrupted-rest responses. 220's `presence`/`homeFactor` are the department's own levers and packs never set them (220's line 53 assigns these provisions here; this plan records them honestly rather than approximating) | [R02] (REPORT line 25) |
| 8-week work-schedule / 6-week duty-roster notice (BMA) | recommendation | **not modelled** — publication workflow, not a rule | [R03 via REPORT Part A] |

### 3. `acgme-general` v1 — ACGME Common Program Requirements, residency, July 2026

Jurisdiction: US accredited programs. Scope: residents (not attending employment rules). Source: ACGME CPR residency 2026 + FAQs [R07].

| Provision | Kind | Mapping | Citation |
|---|---|---|---|
| 80 h/week averaged over 4 weeks, incl. moonlighting and clinical work at home | contract | `weeklyHours` `{ maxAverage: 80, windowDays: 28 }` with note: the engine counts rostered Calls (+ sessions per 218 if merged); external/moonlighting hours are not modelled | [R07] |
| Scheduled continuous clinical assignments ≤ 24 h (+ ≤ 4 h transition/education without new patient care) | contract | `maxContinuousHours` `{ hours: 24, source: 'ACGME CPR 2026 [R07]' }` + `maxShiftLength` `{ strength: 'strict' }`; note: the +4 h education/transition extension is not modelled | [R07] |
| 14 h off after 24 h in-house | contract | `noQuickReturn` `{ strength: 'strict', hours: 14 }` with note: applies after any overnight Call, not only a 24 h one (Planner decision N2) | [R07] |
| 1 day free in 7, averaged over 4 weeks | contract | `dayOffPer7` `{ strength: 'strict', mode: 'average-28' }` (216a's ACGME-general reading, ruling A/F occupancy) | [R07] |
| In-house call no more frequently than every third night, averaged over 4 weeks | contract | `callGap` `{ strength: 'strict', minDays: 3 }` with note: per-pair calendar spacing — the strict, non-averaged form; the 4-week averaging is not modelled | [R07] |
| 8 h between scheduled periods (a "should") | recommendation | `minRest` would conflict with the 14 h entry above; **not modelled as a separate provision** — recorded as `notModelled` with text noting the 8 h "should" is subsumed by the stricter 14 h mapping and is not separately configurable | [R07] |

### 4. `acgme-em` v1 — ACGME Emergency Medicine overlay, July 2026 (`base: 'acgme-general'`)

Jurisdiction/scope: US EM residents **while in the ED**; layers on `acgme-general` (its provisions continue to apply where not overridden). Source: ACGME EM 2026 §6.17 + FAQs [R08].

| Provision | Kind | Mapping | Citation |
|---|---|---|---|
| ≤ 12 h continuous scheduled clinical hours | contract | `maxContinuousHours` `{ hours: 12, source: 'ACGME EM 2026 §6.17 [R08]' }` (overrides the general pack's 24) + `maxShiftLength` stays strict | [R08] |
| Equivalent scheduled time off between work periods | contract | `minRest` `{ hours: UNCONFIRMED }` — "equivalent" publishes no number in the research; owner/program to confirm → `unconfirmed` | [R08] |
| ≤ 60 h scheduled patient-care / ≤ 72 h total per week | contract | `rollingHours` `{ strength: 'strict', max: 72, windowHours: 168 }` for the total; note: counts rostered Call hours only; the ≤ 60 h patient-care-only distinction is **not modelled** | [R08] |
| One continuous 24 h free in **each** 7-day period, no averaging | contract | `dayOffPer7` `{ strength: 'strict', mode: 'each-7' }` (216a's EM reading) with note: date-based approximation of a continuous 24 h window, ruling-A occupancy | [R08] |

## Appendix B — Saudi Arabia: no pack

REPORT Part A is explicit: the SCFHS evidence found is specialty-curriculum-specific (an 80 h provision appears in the Sleep Medicine curriculum; critical care, neonatal and radiology curricula each state different call/leave/recovery arrangements), and "**no authoritative universal SCFHS duty-hour pack was established by this research**" [R12 via REPORT]. Building an "SCFHS pack" would mean inventing an all-specialty rule the sources do not state. Therefore: **no Saudi pack exists in 222**, none may be added by a builder, and the pack list UI must not imply one is coming. The existing `saudiScfhsPreset` (`presets.ts:29`) remains what it is — an editable starting preset, never a rule source. A Saudi pack requires new, specialty-scoped research and its own plan; per-specialty curricula could later become *scoped* packs (curriculum ≠ jurisdiction-wide law), each with its own citations.

**Design-law re-check for this draft:** the pack panel and preview reuse the existing accessible primitives (Card, Table rows, Field, Button, Dialog, native links); no landing-page work, no palette/type/mark change, no icon tiles, pills, glow or decorative elements; citations render as plain source titles with links; all new strings through `t()`; RTL safety inherited from logical CSS and the `?dir=rtl` walks; the full point-by-point rendered review remains the builder's Step-6/Step-5 duty.
