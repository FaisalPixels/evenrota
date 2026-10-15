# Plan 217: Shift codes and the person × date grid

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. **This draft is two sequential builder runs, 217a and 217b, not permission to execute both in one run.** The planner assigns exactly one. Branches: `plan/217a-shift-codes-engine-codecs`, then `plan/217b-shift-codes-app-schema`, each from `phase-2` in a planner-created isolated worktree; 217b starts only after 217a is merged. Record `BASE=$(git rev-parse HEAD)` first. Commit after each numbered step. **Do not push, merge, open a PR, or modify the audited worktree.** Engine changes are expressly in scope for these plans, overriding P23's generic engine-change STOP for this feature only.
>
> **Where you run:** engine/web implementation and their complete tests in the cloud per DECISIONS §28; Apple builds and gates g–l on the owner's Mac, one simulator at a time, all shut down afterwards (expected N/A: no Swift edit). Gate e and the full privacy dictionary/ref/history checks are planner-local. Never open `~/Downloads`, `*.names.local.ts`, or `rota-backup-*.json` in either builder run. This planning session read the repository only and writes this file outside git.
>
> **Scope:** exact files are listed below. 217a adds `Slot.code`, per-Slot preferences, the pure person-grid codec and the codes export model builders with their tests; no setup control or import screen exposes them yet. 217b adds the second import mode with its mapping review and re-import diff, the codes layout in all three exports with a legend, the preferences rows, and bumps the backup schema in web and Apple together. **No new dependencies, no OCR/photo work (plan 208's, Apple-only), no change to the existing name-grid import or export, and the DMC date-major files must keep parsing byte-identically (a hard gate, below).** No solver change, no staffing-count change (215 owns it), no new duty rules (216 owns them), no fairness measures (Gap 5, later).

**Read first:** the outside-git `../_research/2026-10-12/ENGINE-AUDIT.md` (§2 rows q–s and Gap 3 define this plan; line numbers there have drifted — use current source), `../_research/2026-10-12/REPORT.md` ("Export, sharing and what the importer must recognise": the layout-family table and the twelve import acceptance requirements; capability item 10), `../_research/2026-10-12/ROADMAP-every-specialty.md` (plan 217 row and the gates list), `plans/215-slot-staffing-counts.md` and `plans/216-shift-duty-rules.md` with their **Planner decisions** (binding), `plans/reports/215a.md`, P23, DECISIONS (particularly §22, §28, §44, §45, §48–55), `plans/README.md`, `CONTEXT.md`, `docs/spec.md`, `packages/engine/README.md`, `plans/207-apple-rota-import.md` and `plans/208-apple-photo-scan-import.md` (unbuilt; 217 must leave them a core seam per §44), `plans/019-design-system.md`.

## Drift check

Audited 2026-10-12: branch `phase-2`, HEAD `9ea8548` ("Merge plan 206b…"), with **215a merged** (engine staffing only) and **215b, 216a in flight elsewhere** per the planner. Clean working tree. References are relative to `/Users/faisal/Rota app/.claude/worktrees/rota-phases-2-3-c8c533`; both schema constants are still **2** at this HEAD (`apps/web/src/state/types.ts:8`, `apple/Evenrota/Store/DocumentStore.swift:40`) because 215b (schema 3) has not landed. Use current source at build time, not this snapshot.

Run these real greps, not a HEAD-only assertion, before 217a:

```sh
test "$(git branch --show-current)" = plan/217a-shift-codes-engine-codecs
git status --short
rg -n -F "count?: { weekday: number; weekend?: number; holiday?: number }" packages/engine/src/types.ts   # 8 (215a merged)
rg -n -F "export const SCHEMA_VERSION" apps/web/src/state/types.ts       # =2 here; 3 after 215b, 4 after 216b — 217a tolerates all three and changes none; 217b requires 4
rg -n -F "export function isMarkerCell" apps/web/src/import/names.ts      # 59
rg -n -F "const MARKER_WORDS" apps/web/src/import/names.ts                # 50
rg -n -F "function findHeader" apps/web/src/import/rota/parse.ts          # 197
rg -n -F "export function parseRotaGrid" apps/web/src/import/rota/parse.ts # 540
rg -n -F "if (isMarkerCell(value))" apps/web/src/import/rota/parse.ts     # 598
rg -n -F "export function collectPeople" apps/web/src/import/rota/identity.ts # 117
rg -n -F "export function slotNameKey" apps/web/src/import/rota/apply.ts  # 95
rg -n -F "export function applyRotaImport" apps/web/src/import/rota/apply.ts  # 103
rg -n -F "export function buildExportModel" apps/web/src/features/export/model.ts # 169
rg -n -F "names.join(' / ')" apps/web/src/features/export/model.ts        # 188
rg -n -F "const headerCells: string[] = ['Date', 'Day', ...model.slotNames]" apps/web/src/features/export/excel.ts # 78
rg -n -F "export function wantedDates" packages/engine/src/evaluate.ts    # 133
rg -n -F "kind: 'want-date'" packages/engine/src/types.ts                 # 236
! rg -n "want-slot|avoid-slot" packages/engine/src apps/web/src apple/core
! rg -n -F "code?:" packages/engine/src/types.ts
```

For 217b, additionally require the 217a report, expect `SCHEMA_VERSION = 4` on both platforms (215b's 3 then 216b's 4 must both have merged — a STOP if not), assert `test -f apps/web/src/import/rota/cellNames.ts` (215b's merged list codec) and `test -f apps/web/src/features/rota/ops.ts` (215b's editor ops), and re-verify the 217a symbols (`parsePersonGrid`, `CodeMeaning`, `buildCodesExportModel`) instead of the "absent" greps. If 207 or 208 has merged meanwhile, STOP with the changed symbols (`apple/core/import.ts`, `RotaImportReview`) and a proposed refreshed scope — especially the review-screen input shape.

## Why

The engine schedules by Slot, but hospitals *write* rotas by person: a person × date grid whose cells are codes — D, E, N, LD, NF, HC, PC, OFF, AL, SL — with a legend, or none at all (research REPORT, layout family 1; ENGINE-AUDIT §2 rows r and s). Today that rota is unrepresentable end to end:

- **No code on a Slot** (`packages/engine/src/types.ts:96–122` has none — verified: no `code?:` match). Exports render one name column per Slot (`export/model.ts:26–40`, header `['Date','Day',…slotNames]` at `excel.ts:78`); there is no person × date view and nothing a code grid could be exported into.
- **Preferences are date-shaped only** (`types.ts:236–238`: `want-date`, `avoid-date`, `avoid-weekday`; a want-date is satisfied by a Call in *any* Slot, `evaluate.ts:133–139`). "Prefers nights, avoids evenings" — the basic ER self-rostering request — cannot be said (audit §2 row q).
- **The importer is date-major and names-only.** It requires a `Date` header with `Day` to its right (`parse.ts:197–204`), reads one name column per Slot (`parse.ts:593–607`), and treats every cell with fewer than two letters as a marker read as empty (`names.ts:59–66`, applied at `parse.ts:598`): a D/E/N grid is not misread — every code cell is *destroyed with a warning* (audit §2 row s). A person-major grid has no `Date` column and parses to nothing.

217 makes the code a first-class, per-department fact and builds the second import mode around it, with the mapping **reviewed by the Scheduler, never guessed** ("SL" can mean study or sick leave; "NWD" normal working day or non-working day — REPORT import requirement 4). It also adds the codes export layout (person × date with a legend) beside the existing name grid, and round-trips between them (requirement 10: staged draft with a reviewable diff on re-import; requirement 11: person and service views).

This plan does **not** claim the whole REPORT import surface: photo/OCR is 208's (Apple-only, excluded here), transposed/rotated date × person grids and week-number rolling templates (layout families 2 and 4) are explicitly out of scope (Planner note 6), and rule packs remain a later plan. One layout family — person × date, one code (or a few) per cell — is built completely and honestly.

**Why two runs:** 217a is engine semantics (per-Slot preferences must keep optimiser/validator parity and the default path byte-identical) plus pure codecs and export builders, all testable headless before any UI exists. 217b is a coordinated app surface — a second wizard mode with an ambiguity-resolving review, a re-import diff, three export renderers, the inputs rows — plus a schema bump shared with Apple. One run would hide a parity break or a schema mistake behind passing UI tests, exactly as 215 and 216 argued.

**Landing order and schema.** 217 depends on 215a (merged): a code maps to a Slot whose `count` may exceed 1 (`types.ts:98`), so a code cell may mean several doctors. 217a itself changes no schema and conflicts with 216a only in `types.ts`/`evaluate.ts` text — recommended order **215a → 216a → 215b → 216b → 217a → 217b**, with 217a rebased if 216a is still in flight (both keep the default path byte-identical, so both plans' goldens must still hold after the rebase). 217b needs persisted fields (`Slot.code`, the new `Preference` kinds, remembered code conventions on the record), so it takes the **next schema number, 5** (web `SCHEMA_VERSION` and Apple `DocumentStore.schemaVersion` together), after 215b's 3 and 216b's 4. If either has not merged, 217b STOPs rather than renumbering.

## Contract to implement

1. **`Slot.code?: string` — per-department mapping, never built-in truth.** One optional short code on each Slot (`packages/engine/src/types.ts:96–122` gains `code?` beside `name`), trimmed, 1–4 characters, letters of either alphabet plus digits (D, E, N, N1, و). The engine ships **no default code set and no interpretation**: a code never affects cover, limits, rest or fairness — it is identity for import, export and display. Setup validation (`check.ts`) refuses an empty-string code, a code over 4 characters, and a duplicate code within the department (case-folded, digits normalised through `asciiDigits`); explanation strings may show the code beside the Slot name when present. Saving a Slot with no code serialises exactly as today (215's default-omission rule).
2. **Per-Slot preferences: `want-slot` / `avoid-slot`.** The `Preference` union (`types.ts:235–238`) gains `{ doctorId; kind: 'want-slot' | 'avoid-slot'; slotId: Id; weight? }`, month-wide per Slot in the shape of `avoid-weekday`: `avoid-slot` prices each Call in that Slot (a `callCosts`-family entry, `evaluate.ts:19`); `want-slot` adds one soft shortage unit when the doctor has no Call in that Slot all month (an indicator variable beside the existing preferences rows). Both live under the existing `preferences` rule (`rules.ts:133`), default strength unchanged, and are inert when absent — with no such preference anywhere the LP must be byte-identical (gate). Dated per-Slot requests ("the night of the 12th specifically") are deliberately not in 217 (Planner note 3).
3. **Second import mode: person × date grids.** A new pure parser `parsePersonGrid(grid, …)` in `apps/web/src/import/rota/personGrid.ts`, separate from `parseRotaGrid` — the existing parser is **not edited**. It finds: a person column (`Name`/`Doctor`/`اسم`-family headers, proposed then confirmed in review), date columns from date-shaped header cells (`parseDateCell` reused on header text), a two-level header (a grade band row above the names → `GradeHint` through the existing `gradeHintOf`, `parse.ts:67–73`), merged person cells (a blank person cell continues the person above — the same continuation rule the Units reader already applies, `parse.ts:426`), totals rows (a `Total`/`مجموع` label or a numeric-only row under the grid: skipped, counted, warned — never read as a person), and multi-token cells (split on `/`, `+`, `,` and line breaks; each token mapped separately). Every distinct cell token is collected with its count and source coordinates for review.
4. **The mapping is reviewed, ambiguous codes are asked about, never guessed.** Each distinct token is shown with its count and a per-cell preview; the Scheduler maps it to exactly one meaning: a Slot (existing, by `slotNameKey`, `apply.ts:95`, or a new one to create, carrying `Slot.code`), a leave (`{ kind: 'leave'; type: string }` — `Leave.type` is free text, `types.ts:221–225`; an ambiguous token such as "SL" **must** be resolved to a type by the user, offered as a question with the department's existing leave vocabulary, never defaulted), `{ kind: 'off' }` (a day with no Call), or `{ kind: 'unknown' }`. Import cannot be confirmed while any *present-in-file* token is unknown. **Blank cells mean unknown until the convention is set:** the review asks once per file what blank means (unknown / off / a specific leave), default unknown; blank never silently becomes OFF. Codes with different meanings in different columns are per-file tokens, scoped to the file being reviewed, exactly as grade hints are today.
5. **Slots and history from the import are a staged draft with a reviewable diff.** Confirm builds new Slots (code, name, hours from the reviewed defaults — the wizard's existing `DEFAULT_HOURS` shape, `ImportRotaWizard.tsx:64–68`, offered per Slot and editable; staffing count defaults to 1 and is a reviewed field, never inferred from the file, exactly as 215b ruled for the name grid), Doctors (the same `collectPeople`-style identity with grade hints), and one `MonthRecord` per month: `draft` = the mapped Calls, `revisions: [{ importedFrom, calls, changes: [] }]` mirroring `applyRotaImport` (`apply.ts:103`, months loop). Nothing is written before Confirm (the 207 rule, already the web wizard's). Re-importing the same month shows a **diff before apply**: proposed Calls versus the existing month's latest Calls, per cell added/removed/kept, with counts; replacing an existing month needs the explicit `replaceExisting` authorisation (`apply.ts` `ImportMonthChoice`), and published Revisions are never rewritten (§50(i)). Two tokens mapping to two different Slots on one person-date surface the one-Call-per-person-per-date conflict for review — never auto-resolved. With 215's `Slot.count` in the department, a code maps to one Call in that Slot; extra doctors in a cell (a second name beside the code) go through 215b's list codec and `callsForSlotDate` (`packages/engine/src/staffing.ts:29`) rather than being silently dropped.
6. **Codes export layout in Excel/PDF/HTML, beside the name grid.** A new pure `buildCodesExportModel` (person rows × date columns, one code per occupied Slot, legend of code → Slot name + times + weekly pattern, month title and generated-at per REPORT requirement 11) feeds three new renderers: an Excel codes sheet that is person-major (`Person` first column, then one column per date — it is the round-trip target), a landscape PDF table with repeated headers, and an HTML page with the same legend and search. The legend renders unmapped codes as themselves. **The existing name-grid export is byte-identical**: `buildExportModel` (`model.ts:169`), the Excel name sheet (`excel.ts:78+`), the PDF and HTML pages are not edited except where a file gains a *sibling* codes artifact behind an explicit layout choice. Round trip: a codes export re-imported through the person-grid mode with the legend's conventions prefilled must reproduce the same Calls (test-proven, invented data only).
7. **Schema 5, in 217b, after 215b (3) and 216b (4).** All 217 fields are optional-additive (`Slot.code`, two `Preference` kinds, remembered code conventions — Planner decision 1), but an old reader opening a new backup would drop codes and per-Slot preferences silently and misread the codes conventions; 217b therefore bumps both schema constants to **5** in one plan with a pass-through `migrate()` step 4→5 that validates the new optional shapes (refusing malformed values with no write, exactly as 215 treats malformed counts), a new valid fixture `backup-v5-codes.json`, the future fixture becoming v6, and old-reader rejection proofs both ways. Web and Apple bump together; Swift never rebuilds the codecs (§44).
8. **Apple and the unbuilt 207/208.** All 217 codec work is pure TypeScript in `import/rota/` and `features/export/`, importable by the core without adaptation (no DOM, no store, no clock — ids/clock injected as `applyRotaImport`'s `deps` already are in 207's step 2.3). 217b appends planner-owned contract notes to plans 207 and 208: the Files stage gains the per-file mode choice; `rotaFilesInit`/`reviewInit`/`buildPlan`/`applyRotaImport` kinds grow the person-grid payloads; 208's photo path feeds the *same* review. No Swift edit, no phantom Swift claimed.

## Exact source scope and evidence

Every listed existing source file is a permitted edit at the cited anchor. Files labelled **verify only** are intentionally not edits.

### 217a source files

| File:line | Change |
|---|---|
| `packages/engine/src/types.ts:96–122,235–238` | `Slot.code?`; the two `Preference` kinds with `slotId`; document month-wide semantics. |
| `packages/engine/src/evaluate.ts:19–130,133–139` | `avoid-slot` per-Call entry; `want-slot` month indicator beside `wantedDates`; guard everything on kind so absent kinds change nothing. |
| `packages/engine/src/model.ts:345–348` (the preferences soft stage) | `want-slot` indicator variable and cost row beside `wantedDates`; no change to any existing term. |
| `packages/engine/src/validate.ts:106–108` (the preferences loop) | Mirror both kinds once; Strict parity proof in tests. |
| `packages/engine/src/check.ts:22–51` | Duplicate/over-long/empty code setup problems; nothing new fires when no code is set. |
| `packages/engine/src/rules.ts:133` (preferences entry, wording only), `explain.ts` (candidate reasons gain the two kinds via existing plumbing) | Verify-and-extend: messages name the Slot and may show the code; no new rule ids. |
| `packages/engine/src/staffing.ts:29` (`callsForSlotDate`, verify only) | The codes import's multi-doctor cells read the list through this merged 215a helper; no edit. |
| **new** `apps/web/src/import/rota/personGrid.ts` | Pure person × date parser + token collection (Contract 3): header/level detection, merges, totals, multi-token cells, source coordinates. |
| **new** `apps/web/src/import/rota/codes.ts` | Pure token → meaning mapping types (`CodeMeaning`), convention prefill/dedupe, and the codes diff (`diffCodesImport`). |
| **new** `apps/web/src/features/export/codesModel.ts` | Pure `buildCodesExportModel` + legend data; reuses `model.ts` date/day labels. |
| `packages/engine/README.md`, `CONTEXT.md`, `docs/spec.md` | Code contract (per-department, never truth), preference semantics, importer mode 2, codes layout. |
| `plans/README.md` (phase table), `plans/DECISIONS.md` (append after the actual next free entry) | Register both runs and the settled semantics. |
| **new** `plans/reports/217a.md` | P23 report and evidence. |

`packages/engine/src/{lp,solver,generate,fairness}.ts` and `presets.ts` (216b's presets gain no codes here) are **verify only** in 217a; so are `apps/web/src/import/rota/{parse,identity,apply,pdf,pdfGrid}.ts`, `apps/web/src/import/names.ts`, the whole of `features/import-rota` and `features/export`, and all Apple sources.

### 217b source files

| File:line | Change |
|---|---|
| **new** `apps/web/src/import/rota/personGrid.test.ts`, `codes.test.ts` (moved/kept from 217a if the planner prefers suites with the run that ships them) | — |
| **new** `apps/web/src/import/rota/codesApply.ts` | `applyCodesImport(record, plan, warnings, deps?)`: Slots, Doctors, months, `replaceExisting`, diff application; the staged-draft writer (Contract 5). |
| `apps/web/src/import/rota/apply.ts:103` (verify only; new sibling module instead) | `applyRotaImport` itself is not edited. |
| `apps/web/src/features/import-rota/ImportRotaWizard.tsx:32–36,64–68,280–305,469–594` | Per-file mode choice (name grid / codes grid); the mapping review stage (token table, ambiguity questions, blank convention); diff stage on re-import; Confirm gate. |
| **new** `apps/web/src/features/import-rota/codesReview.ts` | Pure review state and derivations for the codes mode (207's `review.ts` pattern), shared with the future core kinds. |
| `apps/web/src/features/import-rota/prefill.ts` (verify only) | Weekend prefill stays name-grid; the codes mode has its own convention prefill in `codes.ts`. |
| `apps/web/src/features/inputs/PreferencesTab.tsx:19–27,80+`, `ops.ts:348,391–398` | `want-slot`/`avoid-slot` rows: kind select gains two options, a Slot select replaces the date/weekday field, same save/remove paths. |
| `apps/web/src/features/setup/SlotForm.tsx:89–117,257–305`, `ops.ts` (`slotFromForm`) | Optional `code` field: same backward-compatible draft pattern as counts (omitted = unchanged; empty enabled input refused; default omitted from JSON). |
| `apps/web/src/features/export/model.ts:169` (verify only), `excel.ts:78` (verify only), `pdf.ts:24–26,398–413`, `html.ts:45` | Codes renderers are new sibling functions/files; the name-grid paths stay byte-identical (PDF/HTML gain an explicit layout choice at the entry point only). |
| `apps/web/src/i18n/en.ts` (new keys near the import/inputs/export blocks) | All new copy through `t()`. |
| `apps/web/src/state/types.ts:8`, `persistence.ts` (migrate), `backup.ts:28` | Schema 5; validating pass-through migration 4→5; conventions field documented. |
| `apple/Evenrota/Store/DocumentStore.swift:40`, `BackupFile.swift:4,44–45,82–86` | `schemaVersion = 5`; comments and guards; no Swift migration (core `migrate` kind). |
| `apple/scripts/make-backup-goldens.mts` (future fixture v6, new `backup-v5-codes.json`), `make-setup-goldens.mts` | Regenerate schema-dependent goldens only; engine references byte-identical. |
| `plans/207-apple-rota-import.md`, `plans/208-apple-photo-scan-import.md` (planner-owned contract notes) | The mode choice, the codes kinds, the review payload (Contract 8). |
| `plans/README.md`, `plans/DECISIONS.md`, **new** `plans/reports/217b.md` | Register, record, report. |

**Verified unchanged-safe:** `state/selectors.ts` passes Calls through untouched by code; `export/model.ts:188` (`names.join(' / ')`) is 215b's list transport, not 217's; `import/rota/pdfGrid.ts:53,115,174` already normalises merged PDF artefacts for the *date-major* gridifier and is reused read-only by the person-grid header detection where shapes coincide.

## Steps: 217a — engine kinds and pure codecs

### Step 1: freeze the default path
Re-run the merged 215a golden harness (`packages/engine/test/make-staffing-default-golden.mts --check`) and the full engine suite on BASE; record the hash. Add one focused default-byte case for 217: a department identical to the golden's but with one Slot given a `code` and one doctor given `avoid-slot` — expected to differ from BASE **only** through the priced preference, and with the preference removed, byte-identical to BASE (proof that `code` alone is inert).

### Step 2: `Slot.code`
Types + `check.ts` validation + explanation display (Contract 1). Typecheck and full suites green with no code anywhere; the three Apple references and the DMC regressions unchanged.

### Step 3: per-Slot preferences
Failing tests first (`packages/engine/test/preferences.test.ts`, new): avoid-slot prices each Call in the Slot; want-slot adds exactly one unit when the month has none; both off ⇒ default-path bytes unchanged; parity between optimiser stage objectives and validator costs for every configuration (the 216 parity invariant). Implement `evaluate.ts` entries + `model.ts` indicator + `validate.ts` mirror (Contract 2). Re-run the Step 1 golden.

### Step 4: the person-grid codec
`personGrid.ts` + `codes.ts` with direct unit tests over invented grids: one-month grid, two-level header with a grade band, merged person cells, a totals row, multi-token cells (`D/E`, `D + N`), Arabic tokens and both digit families, blank-vs-OFF distinction, a two-month sheet, a spill row. Every requirement in Contract 3–4 gets a test; ambiguity is asserted (an unmapped token yields `unknown`, never a guess).

### Step 5: the codes export model
`codesModel.ts` + tests: model shape (persons × dates, legend, title/generated-at), code rendering, empty-cell behaviour, and a pure model → person-grid-parse round trip (feed the model's grid text through `parsePersonGrid` and assert the tokens and coordinates match).

### Step 6: docs, registration, report
README/CONTEXT/spec (Contract 1–6 wording), plan register, DECISIONS entry, `plans/reports/217a.md`. Stop. No UI, no schema.

## Steps: 217b — the app surface and schema 5

### Step 1: the wizard's second mode
Per-file mode choice before parsing (never inferred silently; a file with no `Date`/`Day` header but a person column and date headers is *offered* the codes mode); the mapping review stage (token table with counts and preview, Slot picker including "create Slot with this code", leave-type question for ambiguous tokens, blank-convention question); Confirm disabled while a present token is unknown; Cancel leaves the document byte-identical (test).

### Step 2: staged apply and re-import diff
`codesApply.ts` (Contract 5) with injectable ids/clock; months written only on Confirm; re-import of an existing month shows the diff and requires `replaceExisting`; published Revisions untouched; conflicts (two Slots one person-date; a name beside a code) surfaced, never auto-resolved. Wizard tests for every path, invented fixtures.

### Step 3: preferences and Slot-form code field
`PreferencesTab`/`ops.ts` rows and the `SlotForm` code input per Contract 2 and the source table (215's backward-compatible draft pattern); characterisation snapshots stay green (an unchanged Slot serialises identically).

### Step 4: the codes layout in the three exports
Excel codes sheet, PDF codes table (landscape, repeated headers, legend; the one-page name-grid branch untouched), HTML codes page with legend and search; an explicit layout choice at the export entry; `exportFileName` gains the layout suffix. **Round-trip tests (hard gate):** codes export → `readTableFile`/pdf.js parse → person-grid mode with legend prefill → review → apply ⇒ identical Calls to the exported month, for Excel and PDF, including a wrapped multi-code cell and an Arabic code.

### Step 5: schema 5 together
Both constants to 5, pass-through validating migration, `backup-v5-codes.json` + future v6, old-reader rejection harness frozen at BASE schema 4, regenerate only schema-dependent goldens; engine references byte-identical.

### Step 6: Apple contract notes and gates
Append the 207/208 contract notes (Contract 8); no Swift. Run gates; whole-diff review; the assumption search below; `plans/reports/217b.md`; stop for planner verification.

## Tests and gates

### Exact test/fixture scope

**217a:** **new** `packages/engine/test/preferences.test.ts`; `packages/engine/test/{generate,regressions,rules}.test.ts` extended (default-byte + parity cases); **new** `apps/web/src/import/rota/personGrid.test.ts`, `codes.test.ts`; **new** `apps/web/src/features/export/codesModel.test.ts`. `dmc-gs.ts` and the three Apple reference fixtures read-only.

**217b:** **new** `apps/web/src/import/rota/codesApply.test.ts`, `apps/web/src/features/import-rota/codesReview.test.ts`, `apps/web/e2e/codes-import.spec.ts`; extended `ImportRotaWizard.test.tsx` (+ its pdf twin), `PreferencesTab`/`inputs ops` tests, `SlotForm`/`setup ops` tests, `export/{excel,pdf,html}.test.ts`, `state/{persistence,backup}.test.ts`, `apple/EvenrotaTests/{BackupFileTests,DocumentStoreTests,RoundTripTests}.swift` (schema constants), `apple/scripts/make-backup-goldens.mts` outputs.

### Required cases (invented data only)

- **Default byte gate:** no code, no per-Slot preference ⇒ complete generate/validation bytes and LP bytes unchanged (the 215a golden harness, extended per Step 1); all three Apple references unchanged; DMC regressions unchanged.
- **`Slot.code`:** set/display/serialise; duplicate (case-folded) refused; over-4-char refused; Arabic code round-trips a backup; code alone changes no solve output (Step 1's proof).
- **Preferences:** avoid-slot prices each Call; want-slot one unit when absent, zero when present once; interaction with `preferences` strength off; Strict parity on every configuration; candidate reasons name the Slot; web rows save/remove/serialise; a schema-4 reader rejects the schema-5 backup.
- **Person-grid parse:** the layout matrix of Contract 3 (two-level header, merged person cell, totals row, multi-token cell, Arabic tokens/digits, blank vs OFF, two-month sheet, spill); source coordinates preserved for review; a date-major sheet *offered* the codes mode still imports identically through the name-grid mode when chosen (the DMC byte gate).
- **Mapping review:** unknown token blocks Confirm; "SL" asked with leave vocabulary, never defaulted; blank convention asked once, default unknown; convention prefill from a previous import of the same department; per-file scoping.
- **Apply/diff:** new Slots carry code + reviewed hours (+ count 1 unless reviewed); months created with `importedFrom` revisions; re-import diff correct (added/removed/kept, counts); `replaceExisting` required and published history intact; conflict surfaced (two tokens, one person-date); Cancel byte-identical.
- **Exports:** codes sheet/PDF/HTML shape and legend; name-grid outputs byte-identical before/after (snapshot comparison of an exported month on BASE vs HEAD); Excel and PDF codes round trips (Step 4); Arabic code and RTL (`?dir=rtl`) walk; `TZ` pair for date columns.
- **Schema:** v1–v5 restore, v6 refused, mismatched outer/inner refused, malformed code/preference refused with no write, legacy goldens regenerated only.

### Gates a–f, m–n and Apple g–l

| Gate | 217a | 217b |
|---|---|---|
| **a removal/zero** | Code removed ⇒ key absent; preference removed ⇒ row gone; both inert. | Delete a code/mapping; unknown-token import with everything excluded creates nothing; remove conventions; old Revisions preserved. |
| **b Arabic** | Arabic tokens/digits in codec tests; Arabic code in engine display. | Arabic person grid end-to-end; `?dir=rtl` wizard/export walk; Arabic legend; backup round trip. |
| **c time zones** | Codec header dates under both TZs. | Full codes import + export date columns under `TZ=America/New_York` and `TZ=Asia/Riyadh`. |
| **d web build** | Before/after sizes; STOP per §48 budget. | Same; the codes renderers stay out of the name-grid path (no new lazy import to evade the budget). |
| **e real files** | Planner-local: golden replay, counts only. | Planner-local: the real April–June date-major files still parse byte-identically (counts 5 Slots / 43 Doctors / 455 Calls = 150/155/150); a real codes grid is owner-supplied later — none exists in the committed set, so this sub-item is N/A until the owner provides one (recorded, not skipped silently). |
| **f privacy** | Cloud `check:privacy`; planner full dictionary/ref/history. | Same for `plan/217b-…`. |
| **m tokens** | `tokens:check` unchanged. | Same. |
| **n axe** | No new UI; justified N/A. | Mapping review, diff, preferences rows, codes export pages — light/dark/RTL, 0 violations. |
| **g–l Apple** | N/A (no Swift; core rebuild verified by references staying identical). | N/A unless 207 has merged (then the contract-note kinds are real: build/test only, no new screens; i–j justified). |

Standard commands as in P23 (`npm run typecheck`, `npm test`, both TZ engine runs, `lint:rtl`, `build`, `tokens:check`, `e2e` both browsers, `check:privacy`; Apple scripts per 215's list where applicable).

## Done criteria

- **217a:** `Slot.code` validated and inert; both preference kinds priced with parity proven; default-path bytes, DMC regressions and Apple references unchanged; person-grid codec and codes export model tested pure; docs and registrations done; no UI, no schema.
- **217b:** the second import mode complete with reviewed mapping, ambiguity questions and blank convention; staged apply with a re-import diff; codes layout in Excel/PDF/HTML with legend; name-grid import and export byte-identical (proven, not asserted); round trips green; preferences and Slot-form rows shipped; schema 5 bumped in web and Apple together with both-way rejection proofs; 207/208 contracts annotated; all gates evidenced or reasoned N/A.
- **Mutation checks (restore every one):** (1) delete the unknown-token Confirm gate ⇒ a mapping test fails; (2) default "SL" to any leave type ⇒ the ambiguity test fails; (3) treat blank as OFF by default ⇒ the blank-convention test fails; (4) let `Slot.code` alter any LP coefficient ⇒ the default-byte golden fails; (5) drop the want-slot indicator row ⇒ the parity/preferences test fails; (6) reuse `parseRotaGrid` for person grids (edit instead of sibling) ⇒ the DMC byte gate or the codec suite fails; (7) write months before Confirm ⇒ the Cancel byte-identical test fails; (8) skip the schema bump on either platform ⇒ the old-reader/round-trip tests fail; (9) emit the codes layout into the name-grid files ⇒ the export snapshot comparison fails.

## STOP conditions

- Drift greps disagree; or 215b/216b have not both merged (schemas 3 and 4 current) when 217b is assigned; or 207/208 merged changing the review/kind contract.
- Any default-path byte proof fails, or the real April–June files stop parsing byte-identically through the name-grid mode.
- Optimiser/validator parity breaks on a per-Slot-preference configuration, or a solver/LP-adapter change seems required.
- A product choice this plan defers (Planner notes 1–8) is needed mid-run — route it, do not guess; especially anything that would make the importer *infer* a mapping.
- A person-grid file shape outside the one layout family this plan builds (rotated date × person grids, week-number templates, AM/PM subrows) is required to import: that is a later plan, not a mid-run heuristic.
- Any new dependency, OCR path, photo pipeline, or non-free building block appears necessary.

## Planner decisions (2026-10-12, binding on both runs; settled by the planner)

The planner (Opus) reviewed this draft against phase-2 `9ea8548`.

- **1. Accepted.** The remembered code conventions live on the app-level `DepartmentRecord`, next to `exportLayout`. The engine never reads them.
- **2. Accepted.** `want-slot`/`avoid-slot` are month-wide per Slot. Dated per-Slot requests are deferred.
- **3. Accepted.** The Excel codes sheet is person-major, one column per date. It is the round-trip target.
- **4. Accepted.** The blank-cell convention is set per file.
- **5. Accepted.** 217b adds D/E/N codes to the "Emergency 3 × 8 h" and "Medicine 2 × 12 h" Presets, with the starting-point wording kept.
- **S. The schema number is taken at build time (this replaces Contract 7's fixed "5"; it applies to 217b, 218b and 230).**
  - After 216b (4), each later plan takes the next free number on phase-2 when its builder starts. Read the current `SCHEMA_VERSION` in the drift check.
  - Append one incremental `migrate()` step. Never renumber an earlier step.
  - Whichever of 217b, 218b and 230 merges first gets 5, the next 6, and so on.
  - The builder re-checks the number before the final commit. If phase-2 moved on, rebase and take the next number.
- **T. Token splitting reuses 215b's list codec** (spaced ` / ` and a newline). `+` and `,` split only after the user confirms it in the review. An unspaced `/` (for example `D/N`) stays one token for the user to map.
- **U. Release order.** 217a starts after 216a merges, because both edit `evaluate.ts` and `model.ts`. 217a may run in parallel with 218a. 217b needs 215b and 216b.


1. **Where the remembered code conventions live** (binding on 217b once settled). Recommended: an app-level field on `DepartmentRecord` (beside `exportLayout`), not on engine `Department` — the engine never reads conventions; the core still serialises the whole record. Alternative: engine `Department.codeTokens`.
2. **`want-slot`/`avoid-slot` are month-wide per Slot** (the `avoid-weekday` shape). Confirm, or require dated per-Slot requests too (a second, date-scoped pair of kinds — more UI, more LP rows).
3. **Codes sheet shape** for Excel: person-major with one column per date (recommended — it is the round-trip target) versus a second date-major sheet carrying codes instead of names (rejected: two round-trip targets, no new information).
4. **Blank-cell convention scope**: per file (recommended) versus per department (a remembered default that could silently change meaning on a differently-built file).
5. **Whether 216b's ER/IM presets gain codes (D/E/N) when 217b lands** — recommended yes as a one-line preset edit in 217b so new ER departments start with a legend, flagged in the preset's starting-point wording; or leave presets untouched.

## Planner notes and open questions

1. **The one-layout-family honesty line.** REPORT families 2 (date × person rotated) and 4 (week-number templates) are named out of scope; a real hospital file of those shapes will still fail to import. The plan says so in the wizard's own words rather than half-parsing.
2. **Leave vocabulary.** `Leave.type` is free text (`types.ts:221–225`); the mapping question offers previously-used types plus free text. If the owner wants a managed leave-type list, that is a small separate setup change (plan 205-adjacent), noted here, not smuggled into 217.
3. **Dated per-Slot requests** ("want the night of the 12th") are deferred — see Planner decision 2; the LP shape is known (a slot-filtered `wantedDates`) if wanted later.
4. **Multi-doctor code cells.** With 215's counts, a cell says which *Slot*, not how many doctors; a grid cell with a code plus two names goes through 215b's list codec. A grid that encodes headcount in the cell ("D×2") is not invented here — ask the planner if a real file needs it.
5. **Convention privacy.** Conventions map tokens to Slots/leaves of this department only; they contain no personal data, but they ride the backup and so enter the schema-5 validation.
6. **Codes PDF pagination** is the 215 print contract applied to a denser grid (one code per cell fits one line); if a 31-column landscape table still overflows on A4 at the app's type size, the 215 pagination ruling applies — do not shrink type by reflex.
7. **Bundle size.** The codecs are small; the three codes renderers reuse existing libraries (ExcelJS, pdfmake). No new chunk expected; gate d guards it.
8. **If 216b slips**, 217b can still run only if the planner explicitly renumbers the bump (4→5 becomes 3→5 with both migrations in one plan) — recorded as a decision, never done silently.

**Design-law re-check for this draft:** the plan adds functional import/export/preferences controls using the existing accessible primitives (tables, selects, Field rows); no landing-page work, palette/type/mark change, icon tiles, pills, glow or decorative elements; all new strings through `t()`; RTL safety inherited from logical CSS and walked in gates; the legend is data, not a designed artifact; the builder performs the point-by-point rendered review in 217b.

## Planner rulings, 217b round 4 (2026-10-13)

- **B1 (gate d, bundle budget).** Round 4 measured the main chunk at 450.45 kB raw / 125.37 kB gzip against base `1b3e619` 418.25 / 117.28: **+8.09 kB gzip**, over §48's +5 kB STOP line. **Accepted** on the §45 precedent: the growth is the structural cost of four planned features that the main path needs (codes mode in the import wizard, staged apply with re-import diff, Slot-form code and month-wide preferences, and the codes layout in the three exports), and this plan forbids a new lazy import to evade the budget. No new chunk was added. The accepted figure becomes the baseline for the next plan's gate d; Step 5 (schema) must not add more than +1 kB gzip on top of it without a new STOP. Record this in your DECISIONS entry (§83).
