# Plan 207: Apple rota import (Excel and text PDFs)

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. The branch is `plan/207-apple-rota-import`, from `phase-2` after **206, 206b and 206i** have merged (read the `plan-206` worktree for the Swift patterns; the merged 206 is the base for `SetupCore`, `ImportDoctorsSheet` and the goldens machinery). **It runs on the owner's Mac** (§28). One simulator at a time, all shut down at the end.
>
> **Drift check:**
> ```
> grep -q "export function isMarkerCell" apps/web/src/import/names.ts && \
> grep -q "extraMonth?: {" apps/web/src/import/rota/parse.ts && \
> grep -q "rotas = await readRotaPdf(file, undefined, dept!.grades)" apps/web/src/features/import-rota/ImportRotaWizard.tsx && \
> grep -q "unitIds.has(unit.name.toLowerCase())" apps/web/src/import/rota/apply.ts && \
> grep -q "export function unitNameKey" apps/web/src/features/import-doctors/apply.ts && \
> grep -q "case 'readTableFile'" apple/core/setup.ts && \
> grep -q 'static let files: Set<String> = \["host.html", "core.js", "highs.wasm"\]' apple/Evenrota/Engine/CoreSchemeHandler.swift && \
> test -f apple/scripts/make-setup-goldens.mts && \
> test -f apple/Evenrota/Setup/ImportDoctorsSheet.swift && echo OK
> ```
> Assertions 1–3 are 206i's merged shape (§49); 4 is the state this plan *changes* (step 2); 5–9 are 206's. If a check fails only because a merged plan spelled a line differently, confirm the *behaviour* (`isMarkerCell` on `names.ts`; `ParsedRota.extraMonth`; the wizard passing `dept.grades` into `readRotaPdf`; rota-import Unit matching still on bare `toLowerCase()`), then STOP to the planner with the actual text.

## Why

Brief §3.4 item 5 and ADR 0002's 207 row: the Apple app imports existing rotas from Excel and **text** PDFs, with "file reading" native and the web's parsing rules reused unchanged through the core — `parseRotaGrid` already runs there (it has since the spike). Spec §2: every import ends on a **review screen**, and **nothing is saved until the Scheduler confirms**. Photos and scans are plan 208's, not this one's; a text-PDF reader that finds no text refuses exactly as the web does (`ScannedPdfError`).

DECISIONS §49 fixes the reading rules this plan inherits through the core (marker cells, the "Units distribution" header mapped by Grade names, unreadable date cells, two-month sheets). §46 item 3 leaves this plan one rule to settle: rota-import **Unit matching** (step 2, recommendation R2 below).

## Recommendations this plan makes (approved by the planner, 2026-10-11)

Both were approved by the planner on 2026-10-11 after review of this draft (drafted by GLM-5.3 after a failed Step 5 attempt).

- **R1 — PDF text comes from pdf.js inside the core, not PDFKit.** `pdf.ts` was built with the seam for this: `readRotaPdf(file, pdfjs?, grades?)` takes an injected `PdfjsModule` (Node tests inject the legacy build), and everything from `itemsToGrid` down is pure TypeScript already proven in the core. The core therefore configures its own pdfjs (worker script and fonts served by `CoreSchemeHandler`, the only custom scheme, no network) and the same library version reads the file as the web does, so parsed results are identical *by construction* — the ADR 0002 argument. The worker CSP already allows exactly what pdf.js needs (`script-src evenrota-core:` for its nested worker, `connect-src evenrota-core:` for the fonts; `CoreSchemeHandler.swift:11`), WebKit has supported nested dedicated workers since Safari 15.4 (the target is iOS 26, §24), and 206 proved the heavier ExcelJS (~1 MB) loads in the core with this same smoke-test-first pattern. **PDFKit is the recorded fallback**, not the choice: it extracts text by a second implementation (`PDFPage` characters/selections with bounds) whose run-splitting and spacing can differ from pdf.js on real files, which is precisely the divergence class ADR 0002 exists to eliminate; it also cannot run inside the core worker, so reading rules would live in two languages. Step 1 is the smoke test, with a STOP that hands the fallback decision to the planner.
- **R2 — rota-import Unit matching adopts `unitNameKey`** (§46 item 3, decided here as it requires). Evidence: §46 validated `unitNameKey(name) = asciiDigits(name).trim().replace(/\s+/g, ' ').toLowerCase()` for the doctor import and widened it on purpose so grouping and existing-Unit matching "both agree"; the same §46 rejected the letters-only `nameKey` because "Unit 1"/"Unit 2" must stay two Units. Rota import today (`apply.ts:182–189`) matches existing Units and dedupes new ones by bare `unit.name.toLowerCase()` — it loses to a double space ("Unit  Old"), and to the Arabic digit families ("وحدة ١" vs "وحدة ۱"). Because the normal flow imports months one file at a time, a later month whose spelling differs only that way silently creates a duplicate Unit — the same silent-loss class §46 fixed. Slot names already keep digits and spacing (`slotNameKey`, `apply.ts:95`). The real files gate the change (§46.3): the 206i expected counts (Slots 5; Calls 455 = 150/155/150; Units per month 5/6/6; Attachments 7 at 017w) must come out **unchanged** — the real months' Unit spellings match exactly today, so nothing should move; if a count moves, the delta is itself the evidence and goes to the planner.

## Steps

### Step 1: smoke test — pdf.js reads one invented text-PDF in the core (R1)

Nothing else in the plan starts before this passes.

1. **Core bundle:** `pdfjs-dist` enters the core through a new `apple/core/pdfjsCore.ts` (about 40 lines, mirroring `apps/web/src/import/rota/pdfjsBrowser.ts`): set `GlobalWorkerOptions.workerSrc` to `evenrota-core://core/pdf.worker.min.mjs`, and provide a `BinaryDataFactory` that serves the four FoxitSans faces (BSD, checksummed, as the web's `public/pdf-fonts/`) from `evenrota-core://core/pdf-fonts/…`, with `useWorkerFetch: false` and `useSystemFonts: false` exactly as `browserDocumentOptions()` does. No `?url`, no `import.meta.env` (those are Vite's; the core is esbuild).
2. **Build and scheme:** `apple/scripts/build-core.sh` copies `pdf.worker.min.mjs` and the four `.pfb` faces from the web's public folder into the build output, checking them against the recorded checksums as it checks `highs.wasm`. `CoreSchemeHandler.files` grows from three names to eight (and learns the `pfb` MIME, or serves it as `application/octet-stream`). The CSP string does not change; the smoke test proves it.
3. **The kind:** `readRotaPdf` in the new `apple/core/import.ts` (created in this step; step 3 fills the file out): `{ name, bytes (base64), grades }` → `PdfRota[]`, building the `File` as the `readTableFile` wrapper does and calling the web's `readRotaPdf(file, corePdfjs(), grades)`. A scanned PDF replies with the `ScannedPdfError` message, not a throw past the protocol.
4. **The golden:** a Node script (the seed of `make-import-goldens.mts`, step 5) generates the invented PDF with the web's own `apps/web/e2e/fixtures/make-rota-pdf` (pdf-lib, the `pdf.test.ts` fixture), parses it with `readRotaPdf(file, legacy)` exactly as `pdf.test.ts` does, and writes into `apple/EvenrotaTests/Fixtures/` a **text** fixture: the PDF bytes base64 plus the golden parsed JSON string.
5. **The test:** one XCTest runs those bytes through the core's `readRotaPdf` on a simulator and asserts the reply's JSON is **byte-identical** to the golden string. Record the sizes before and after, both of them: `core.js` grows by roughly the web's `pdfjsBrowser` chunk (~432 kB raw, report 008), and the **worker asset** (`pdf.worker.min.mjs`, 1,265 kB on the web) plus the four ~10.6 kB font faces sit beside `highs.wasm` in the bundle — about 1.7 MB of app in total, all local, loaded only when a PDF is read.
6. **STOP** if pdf.js cannot load its worker or fonts in the core, or parity fails. Do not switch to PDFKit yourself; report, and the planner decides (see Planner notes 2).

### Step 2: web prep — Unit matching (R2) and the review derivations

Two small, test-first web changes; behaviour is unchanged except R2. Both are in this plan because the Apple side calls the result through the core, and no separate web plan sits between 206i and 207.

1. **R2, `unitNameKey` for rota import.** Move `unitNameKey` from `features/import-doctors/apply.ts` to `import/names.ts` (the shared name module both imports already use), re-exporting it from `import-doctors/apply.ts` so its importers are untouched. In `import/rota/apply.ts`, key the existing-Unit map **and** the new-Unit dedupe by `unitNameKey` instead of `toLowerCase()`. Failing-before tests in `rota/apply.test.ts`: two months whose spellings differ by a double space make one Unit; "وحدة ١" and "وحدة ۱" make one and "وحدة ٢" stays separate; "Unit 1"/"Unit 2" stay two; an existing "Unit Old" is matched by an imported "UNIT  old". The doctor-import tests pass unchanged (the function moved, not changed).
2. **The review derivations become a pure module.** Extract from `ImportRotaWizard.tsx` into a new `apps/web/src/features/import-rota/review.ts` — the web's own "one language" rule (§44) applied as 206w did for setup: `fixSlotName`, `gradeForHint`, `DEFAULT_HOURS`, `nextMonth`, `skipReason`, `unitTableNames`, `attachmentId`, `spillSet`, the month Calls/label counts, `buildPlan` (the review state → `ImportPlan`), the attachment-end defaults, the `unitNameMap` defaults (with `suggestPerson`), and the `startReview` initial state (Slot choices with the junior balance-group rule and `mostWeekendsSingle` from `prefill.ts`, `collectPeople` defaults, the Saudi `restore` default, first-month suggestion, heading/signatures flags). The wizard keeps only rendering and state; the existing wizard tests (all of them) prove the behaviour did not change, plus one new unit test per exported function.
3. **`applyRotaImport` takes injectable deps**, as 206w gave the setup ops: an optional `deps?: { newId?; now? }` defaulting to `crypto.randomUUID` and `new Date().toISOString()` (used at `apply.ts:268`). Web behaviour unchanged; the core passes Swift's ids and clock so goldens are deterministic.

### Step 3: the core kinds for the import (`apple/core/import.ts`)

A new module beside `setup.ts`, same shape: `{ …, deps }` in, `{ value, idsUsed }` out; ids and clock reach `applyRotaImport` through `deps` (step 2.3) and the `Deps` counter, with `withRandomUUID` lending the few remaining `crypto.randomUUID()` calls exactly as `setup.ts` does. Kinds, added to the protocol and Swift's `EngineKind` (`EngineMessages.swift`; extend, never fork):

| Kind | In / out |
|---|---|
| `readRotaPdf` | `{ name, bytes (base64), grades }` → `PdfRota[]` (step 1) |
| `parseRotaGrid` | the existing core kind, its input widened with optional `grades` (backwards compatible; the wizard's Grade-name Units mapping then happens with department knowledge, as 206i recorded). Excel months read through 206's existing `readTableFile` kind, then this |
| `rotaFilesInit` | `{ parsed: ParsedRota[], department }` → the files-stage decisions the web makes in `loadFiles`/`addRota`: two-month split, per-month labels, duplicate-month and `skipReason` rejections |
| `reviewInit` | `{ parsed, department, presetId }` → `review.ts`'s initial review state |
| `reviewHelpers` | the pure recomputes the stages need after each edit: `suggestMerges`, `suggestPerson`, summary counts |
| `buildPlan` | the reviewed state → `ImportPlan` (`review.ts`) |
| `applyRotaImport` | `{ state, departmentId, plan, warnings }` → the new `AppState` (a record op through `updateRecord`), ids and clock from `deps` |

Warnings and messages are English from the core's `en` catalogue — the accepted §18(iv) limitation, unchanged here.

### Step 4: the Swift screens

1. **Entry:** the Settings section (the screen that holds Backups, `SectionScreen.swift`; the web's `SettingsPage` link) gains the web's link ("Import a rota", `importRota.settingsLink`), opening the import sheet. Hidden when no department exists, as the web's link hides itself.
2. **Files stage** (`ImportRotaSheet.swift`, modelled on `ImportDoctorsSheet.swift`): a `fileImporter` for `.pdf`, `.xlsx`, `.csv`, `.txt`; the sheet picker for multi-sheet workbooks; per-file inline errors in the web's words ("{name} could not be read.", the scanned-PDF refusal, skipped sheets with their reasons); the two-month suffix labels and duplicate-month errors from `rotaFilesInit`. The `sourceGeneration` guard from 206 drops a read that finishes after the Scheduler moved on. Paste is **not** offered (the web's rota import has none).
3. **The review screen — the reusable part (for plan 208).** Its input is **`[ParsedRota]` plus a source label per rota, nothing else**: `RotaImportReview(parsed:labels:model:)`. Every stage after Files is source-agnostic, so 208 (VisionKit camera, `RecognizeDocumentsRequest`) adds only a new source that produces `ParsedRota[]` through the core and pushes this same screen. Stages mirror the web wizard: **Slots** (include, name, Grade, hours, balance group, Weekend Block), **Doctors** (Grade pickers, merge suggestions, the Check badge for suspect spellings, phone restore, Unit), **Units** (attachments, ends, the `unitNameMap` for spellings that match nobody), **Summary** (months, replace-existing checkboxes, first month, heading and signatures), **Applied** (the report). Confirm is disabled until every included Slot has a Grade and every person has one (206i finding 6's gate).
4. **Nothing is saved before Confirm (spec §2).** The whole review lives in the sheet's own state; the store's autosave never sees it. Confirm runs `applyRotaImport` through the core and saves once; the warnings the apply collected show on the Applied stage. Cancelling (swipe or Cancel) at any stage leaves the document byte-identical — proven by a test.

### Step 5: parity goldens — `make-import-goldens.mts`, not an extension of the setup script

A new `apple/scripts/make-import-goldens.mts` in `make-setup-goldens.mts`'s style (counter ids `id-N`, a fixed `TODAY` and a fixed `now`), writing `apple/EvenrotaTests/Fixtures/import-{script,goldens}.json`; `ImportParityTests.swift` mirrors it through the core and compares the `AppState` JSON string after every step, byte-identical, ids used matching. A new script because the setup goldens are pinned by 206's tests ("plan 206's tests still pass untouched"), and the fixtures differ (workbook and PDF bytes). It reuses the setup machinery: the department is prepared through `runSetup` kinds exactly as `SetupParityTests` does, so the import also proves linking against existing doctors and Units. The script covers, with invented data:

- an Excel month (ExcelJS-built in Node; the Apple side writes the same table with 206's `XLSXWriter.swift`) and the `makeRotaPdf` PDF month (bytes base64 in the fixture JSON — text, invented, so the binary policy is untouched), with `makeRotaPdf` gaining an optional continuation page (a page without its own Date/Day header, exercising `itemsToGrid`'s `previous` layout and `mergeRotas`; its existing web tests still pass);
- a two-month sheet (the minority month reviews separately), marker cells (one warning per file, up to five tokens), an unreadable date cell, and a spill row;
- a "Units distribution" table under a `Team` label with a Grade named "Attending" (the 206i round-trip shape);
- a department holding "Unit Old" and "وحدة ١" first, imported with "UNIT  old" and "وحدة ۱" — one Unit each, the R2 proof — plus an existing doctor linked by name across Grades, and a phone filled and a phone kept with its warning (206i finding 7);
- `applyRotaImport` once without `revisionDate` (the injected clock) and once with; the goldens pin the warnings arrays and `idsUsed`.

### Step 6: tests and gates

- **Unit:** the smoke test (step 1); the core kinds against the web's own results; the goldens (step 5).
- **gate a:** an import with every Slot excluded, and a file of only marker cells — nothing is created, the warnings say so, and the record is unchanged until Confirm; then remove everything removable afterwards and compare the document exactly.
- **gate b:** Arabic names and both Arabic digit families through files (markers "لا يوجد", dates in either family) and the review; the R2 Arabic-digit Unit fold.
- **gate c:** attachment `from` defaults and the applied revision timestamps under New York and Riyadh, with the injected clock.
- **UI:** walk a two-month import from an `.xlsx` and the invented PDF end to end — merge one suggested person, map one Units spelling, replace an existing month, confirm; a read cancelled mid-flight; a late read arriving after the sheet was dismissed changes nothing.
- **Gates g–l** on the four device and OS pairs, as 204/205. Gate k adds airplane-mode reads; gate l's scheme log now shows `pdf.worker.min.mjs` and the four font files beside the three files of today, and still nothing else; 0 sockets.
- **Gate e (real files, planner-local):** the real files — the April Excel and the two real PDFs (May, June) — through the Apple app on this Mac, counts only, A/B against `phase-2`'s web import: Slots 5; Calls 455 = 150/155/150 (April/May/June); Units per month 5/6/6; Attachments 7 (017w); the 43-doctor post-017w roster (11/10/6/16 by Grade); the 206i marker warning exactly covering any roster delta; no "could not be read as dates" and no "Units table … could not be matched" warnings. Write the exact steps under "REAL-FILE STEPS FOR THE PLANNER".

## Records

Append the R2 decision to DECISIONS §46 (resolving its item 3) and one line to §49's affected plans; add the 207 row to `plans/README.md`; write `plans/reports/207.md` in the prompt's format.

## Done criteria

- The step 1 smoke test passed: pdf.js read the invented text-PDF in the core with byte-identical results to Node, offline, scheme-only.
- The goldens are byte-identical, Apple against Node, for the whole script including R2; `make-import-goldens.mts --check` is green; `make-setup-goldens.mts --check` is still green, untouched.
- Files, review, Confirm and the Applied report are complete; nothing is saved before Confirm (test-proven); gates a–c and g–l pass with evidence.
- `test.sh` passes on all four pairs, 0 warnings; core size before/after recorded.
- Engine and design source are unchanged; web changes are exactly step 2's (names.ts, import-doctors/apply.ts re-export, rota/apply.ts, review.ts, ImportRotaWizard.tsx, tests), and the web suite is green.
- **Mutation:** drop `grades` from Swift's `readRotaPdf` call → the Units classification changes and a golden fails; drop `gradeHint` from a Slot choice's JSON → `applyRotaImport` resolves the wrong doctor and a golden fails.

## STOP conditions

- The step 1 smoke test fails (pdf.js will not load, or parity breaks): the PDFKit fallback is the planner's decision, not the builder's.
- A step 2 extraction cannot be made without changing web behaviour.
- Byte-identical parity cannot be reached.
- Gate e's counts differ from the 206i expectations (that is evidence for the planner, not a defect to hide).
- An engine change seems needed (none is).

## Planner notes

What I was unsure about, with the file each doubt comes from.

1. **R2's key placement.** I moved `unitNameKey` to `import/names.ts` so both imports share one definition; the alternative (rota's `apply.ts` importing from `features/import-doctors/apply.ts`) keeps the diff smaller but crosses feature boundaries for a shared rule. `import-doctors/apply.ts:17` defines it; `names.ts` is the module both already import.
2. **The PDFKit fallback, costed.** If step 1 stops, the fallback is: Swift extracts `TextItem[]` from `PDFPage` (per-line selections with bounds, y flipped to page-top as `pdf.ts:53` does), sends them through a core kind, and `itemsToGrid`/`parseRotaGrid` still run in the core. The smoke-test acceptance would stay (byte-parity on the invented PDF), but real files would need a standing real-file parity check, because extraction quirks (run splitting, inserted spaces) are exactly where the two libraries differ. That is why it is the fallback, not the plan (ADR 0002's "identical by construction").
3. **`suggestMerges`' same-hint reasons are hardcoded English** (`identity.ts:74`), pre-existing (206i left it out of scope). The core returns them verbatim; Arabic-translation is the Arabic plan's, not 207's.
4. **206i's open doubt 1 (an exotic resident Grade that matches neither "senior" nor "jun|jon" classifies its Units column as junior)** is still open; visible in review, never silent. I did not add a rule; say the word and it becomes a step.
5. **The Settings entry point** mirrors the web (`ImportRotaLink.tsx`). If the owner would rather reach the import from Home (it is a first-run journey for existing departments), it is a one-line move in this plan.
6. **`slotNameKey` keeps no digit folding** (`apply.ts:95`): "وردية ١" and "وردية ۱" would be two Slots. R2 does not touch it (§46 scoped Unit matching); noted as a possible later decision with the same shape.
7. **The app grows ~1.7 MB for pdf.js**: ~432 kB into `core.js` (the web's `pdfjsBrowser` chunk, report 008) plus the 1,265 kB `pdf.worker.min.mjs` asset and four ~10.6 kB font faces in the bundle. Gate d's web budget does not govern the local app bundle (the app is 4.3 MB today, ADR 0002), and 206 accepted ~1 MB for ExcelJS the same way, but the worker asset is the single biggest add of phase 3 so far — say so in the report.
8. **`import-goldens.json` embeds the invented PDF as base64** so both sides read identical bytes; it is text and invented, so the privacy scan's binary policy is not involved. If you would rather generate the PDF on-device, the builder can port `makeRotaPdf`'s calls into the test target — I judged identical bytes worth more than the fixture size.
9. **The invented PDF is one month.** `make-rota-pdf.ts` takes no arguments and draws fixed June 2026 days; I made step 5 extend it with an optional continuation page rather than invent a second generator. If you would rather keep the web fixture untouched, the golden script can build its two-page PDF with pdf-lib directly — I chose the smaller extension because the web's own `pdf.test.ts` then covers the same pages.

## Binding staffing contract from 215b (2026-10-12)

215b must merge before this importer is enabled. `ParsedRota.rows.names` stays raw `(string|null)[]`; collection, prefill and application call the shared `cellNames` codec with each column's reviewed `single`/`list` mode. Exact spaced ` / ` and newline are list separators only after that choice. Never split arbitrary whitespace/comma/bare slash or silently create a composite Doctor. Changing mode recomputes identities and appearances and invalidates affected review choices.

The Slot review carries the same optional weekday/weekend/Holiday count drafts through `slotFromForm`, with both Arabic digit families, zero refusal and no id spent on refusal. Historical occupancy is a suggestion, never an inferred demand; existing Slots preserve configured counts. Confirm refuses over-capacity lists and writes one individual Call per resolved holder. Multi-holder PDF export is paginated with repeated headers and full wrapped names; `pdfGrid` derives page-edge reach from actual row geometry. Keep count-one export/import unchanged. Add native parity fixtures for three holders, wrapped names, continuation pages, mixed Arabic, duplicate identity warnings and a deliberate capacity correction. Apple only collects and displays; no Swift tokeniser or capacity rule.

### 216b compatibility contract

Use the schema-4 shared core migration and preserve optional Slot Call Gap/night caps plus all eight rule settings. Both starting Presets seed existing Slot structures; import never infers or enables shift rules. Preserve imported/published/history Calls when a preset Slot is removed. No native copy of rule enforcement or migration.


## Plan 218b contract note (2026-10-13)

Schema 5 carries optional department session-hour defaults and Doctor contractedFraction (FTE). Monthly inputs and import review use the shared engine/setup validation through the core. FTE is in (0,1], absent means 1; session defaults are finite numbers in [0,24], absent means 0. Refuse malformed drafts without a write or id allocation. Sessions contribute no hours on Leave, approved Day-off or Holiday (G1). Do not compute hours or fair shares in Swift; returned fairness hours and targetHours remain display data. Doctor import accepts the optional fte/contractedFraction header through the shared model/apply; a missing column preserves existing bytes. This note does not implement another plan's screens or schema migration.

## Plan 217b contract note (2026-10-15)

Schema 8 carries optional per-Slot `code` (trimmed, 1-4 letters or digits in either script, Arabic-digit-folded unique per department) and the app-level `codeConventions.tokens` on `DepartmentRecord`: the resolved token meanings a confirmed codes import remembers (a Slot by its id, a Leave type, or off — never `unknown`, never a new-Slot draft, never the per-file blank rule). Both ride the document through the core untouched; Swift never validates or migrates them. The Files stage gains the explicit per-file mode choice (name grid / codes grid) before parsing — never inferred silently; a file whose headers fit a person × date grid is *offered* the codes mode. `rotaFilesInit` grows the workbook/PDF `CodesSource` payloads, `reviewInit` the codes review state (per-file conventions with the token table, ambiguity and blank questions), and the apply kind carries the codes plan (`files`, `people`, `slotGrades`, `replaceMonths`, `firstMonth`) to the shared `applyCodesImport`, which returns the record with the month's imported revision and the remembered conventions. Unresolved tokens, stale Slot ids and duplicate/capacity conflicts refuse atomically with no write; published Revisions are never rewritten. New Slots created from tokens take their reviewed Grade, hours and code. This note annotates the contract only; 217b changed no Swift.
