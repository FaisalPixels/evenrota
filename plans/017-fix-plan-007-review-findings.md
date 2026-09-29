# Plan 017 — Fix plan 007 review findings (F1–F8): import safety, fixture anonymisation, privacy gate

> **Builder:** this plan comes from master §4 (`plans/MASTER-PLAN.md`), with the owner decisions
> from `plans/DECISIONS.md` §1–§4 materialised into it. Read `plans/EXECUTOR-PROMPT.md` first.
> One commit per finding **F1–F8**, each with a behaviour test that fails before the fix.
> F1 first (privacy extraction needs repaired XLSX), F2 next, F3–F8 after. Real-file acceptance
> runs once, after all eight fixes land. **This plan changes no scheduling algorithm, Preset,
> placeholder session or Call topology.**

## Status

TODO (planner-owned; run first, before 008–015 and the history rewrite).

## Constraints (unchanged from the master)

- Free building blocks only (MIT / Apache-2.0 / BSD / ISC / MPL; pick the allowed branch of dual
  licences). No runtime network. No OCR, no AI.
- Every user-facing string through `t()`; logical CSS; `lint:rtl` clean.
- **Privacy applies to prose as well as code.** No real doctor name or number may appear in any
  commit, test, fixture, plan or report from this plan on — including inside the privacy tool's
  own tests. Real-file evidence is counts only.
- Test data is invented; phones look like `05000000xx`.
- Never push. Follow-up fixes go on `plan/017x-slug` branches, never on `phase-1`.

## Current state (verified 2026-09-29 at `phase-1` `2124f92`)

- `apps/web/src/import/table.ts`: `readTableFile(file: File): Promise<Sheet[]>` loads ExcelJS
  lazily but passes the original buffer straight to `workbook.xlsx.load`. A workbook whose sheet
  XML repeats a merge range makes ExcelJS throw `Cannot merge already merged cells`, and the
  wizard swallows it.
- `apps/web/src/features/import-rota/ImportRotaWizard.tsx`: `loadFiles` has no `try`/`catch`, one
  scalar `error` string that any successful sibling file clears (`setError(null)`), and
  `onChange={(e) => void loadFiles(e.target.files ?? new FileList())}` constructs a `FileList`.
  Nothing saves before Confirm.
- `apps/web/src/import/rota/parse.ts`: `parseRotaGrid` finds the `Date` header in any column but
  reads data dates from `row[0]`; the no-rows month fallback captures only the century
  (`'0000-00'`, or `'20…'` from a year line). `ParsedRota.month` is a non-nullable `MonthKey`.
- `apps/web/src/import/rota/apply.ts`: `applyRotaImport` (1) checks Attachment overlap only
  against the same consultant, (2) unconditionally replaces `months[month]`, (3) falls back to
  `grades[0]` when a person has no `gradeId` (matching and creation both), (4) stores every
  parsed row regardless of its month.
- `ImportMonthChoice.slotChoices[].col` indexes `rows[].names` positions (parsed columns), not
  spreadsheet columns. The existing generic parse test retains parsed positions 0, 2, 3, 4 and
  checks 120 valid Calls — **preserve that contract**.
- `apps/web/src/state/types.ts`: `MonthRecord { month, draft, pinned, requestDeadline?, dueDate?,
  revisions: Revision[] }`, `Revision { number, publishedAt, calls, changes, importedFrom? }`.
- Engine fixture consumers: `packages/engine/test/regressions.test.ts` and
  `packages/engine/bench/compare-dmc.mts` import `dmcGeneralSurgery`/`realCalls` from
  `packages/engine/test/fixtures/dmc-gs.ts`; `packages/engine/README.md` describes the fixture.
  38 engine tests currently pass.

## In scope

- `apps/web/src/import/table.ts` (+ `table.test.ts`)
- new `apps/web/src/import/xlsxMerges.ts` (+ test)
- `apps/web/src/import/rota/{parse,apply}.ts` (+ tests, including `identity.test.ts` identity
  literals and `names.test.ts`)
- `apps/web/src/features/import-rota/ImportRotaWizard.tsx` (+ new component test)
- `apps/web/src/import/names.ts` reused as-is (`nameKey`, `cleanName`, `asciiDigits`,
  `normalisePhone`, `looksLikeName` — no signature changes)
- `apps/web/src/i18n/en.ts` (new `importRota.*` keys)
- `apps/web/e2e/fixtures/make-rota-xlsx.ts`, `apps/web/e2e/import-rota.spec.ts`
- new `apps/web/scripts/check-privacy.ts` + synthetic matcher helper modules under
  `apps/web/scripts/privacy/` (+ tests) — **Node-only, never imported by `src/` or the engine**
- `apps/web/package.json` (deps: `jszip` 3.10.2, `@xmldom/xmldom` 0.9.12, `tsx`,
  `pdfjs-dist` 6.3.289 devDependency for the Node extractor), root `package.json`
  (`check:privacy` forwarder)
- `.gitignore`
- **Every tracked occurrence of real personal data**, including: `plans/003-*.md`,
  `plans/005-*.md`, `plans/007-*.md`, `plans/reports/007.md`, the committed test files the
  master's F2 lists, the comment in `apps/web/src/import/rota/parse.ts`,
  `packages/engine/test/fixtures/dmc-gs.ts` (names, ids containing name slugs, comments),
  `packages/engine/test/regressions.test.ts`, `packages/engine/bench/compare-dmc.mts`,
  `packages/engine/README.md` wording, and any other hit the scanner finds.

Out of scope: engine scheduling algorithms, `packages/engine/src/**` production code, Presets,
placeholder sessions, Call topology, `import/names.ts` behaviour, the PDF import (plan 008).

## Steps

### Step 1 — F1 (critical): tolerant XLSX reading, visible file failures

**Commit 1.** Fix duplicate/overlapping merge ranges before ExcelJS sees the buffer, and make
every file-level failure visible.

1. New `apps/web/src/import/xlsxMerges.ts`:

   ```ts
   export async function repairXlsxMerges(data: ArrayBuffer): Promise<ArrayBuffer>
   ```

   - Open the ZIP with **JSZip 3.10.2** (the version already installed transitively by ExcelJS;
     declare it directly in `apps/web/package.json`, choosing its MIT licence option) and parse
     each `xl/worksheets/*.xml` with **`@xmldom/xmldom` 0.9.12** (MIT) — both load only through
     this lazy path, like ExcelJS. In Node, construct the JSZip input from an exact
     `ArrayBuffer` view (e.g. the buffer's own byte range), never a Buffer's larger unrelated
     backing store.
   - Use the portable `DOMParser`/`XMLSerializer` pair so the same code runs in browser and Node.
   - **Collapse identical merge references** (the same range listed twice). **Remove all members
     of non-identical overlapping groups** — do not guess which merge owns a cell. Keep disjoint
     merges untouched.
   - Preserve every cell element and value; update the `<mergeCells>` `count` attribute; remove
     the container element entirely if no merges remain.
   - Return the original buffer unchanged when nothing needed repair. Never write a cleaned copy
     of a real file anywhere.
   - Invalid ZIP/XML must reject normally. Parser errors throw without logging the source XML
     (no `<mergeCells>` payloads in stack traces/logs).
2. `readTableFile` routes `.xlsx` buffers through `repairXlsxMerges` before
   `workbook.xlsx.load`. `readPastedText` stays as is. Everything stays lazy.
3. Wizard file loading:
   - Wrap each file's read/parse independently. Replace the scalar `error` with per-file errors;
     a good file can never clear a sibling file's error.
   - New `t()` key: `"{name} could not be read."` — the message includes the filename, never a
     library stack.
   - Disable Continue while a read is in flight; retain files that succeeded; allow choosing
     files again after a failure.
   - Pass the nullable `FileList` through (`e.target.files`) instead of constructing
     `new FileList()`.
   - Still nothing saves before Confirm.

**Tests (write first, watch them fail):**
- Unit: build an `.xlsx` with ExcelJS, inject a duplicated `<mergeCell>` with JSZip, then
  `readTableFile` returns the exact grid with master-only text and the other sheets intact.
- Unit: a non-identical overlap has both cells preserved (no merge), while a disjoint merge
  stays merged.
- Wizard (component test): a corrupt `.xlsx` shows the filename and the error; a mixed
  good/bad selection retains the successful month and the error.

Verify: `npx vitest run src/import` (web workspace) green; the new tests fail on the pre-fix code.

### Step 2 — F2 (privacy): sanitise the tip, add the privacy gate

**Commit 2 (fixture + tracked text) and commit 3 (privacy tool), in that order.**

1. **Before replacing any identity**, create the git-ignored
   `packages/engine/test/fixtures/dmc-gs.names.local.ts` holding the id → real-name mapping plus
   inverse id substitutions for every id whose slug contains a name. Capture the topology using
   stable synthetic ids only — never via a report or file containing names.
2. Replace every personal name in tracked files — slug ids, comments, old plan/report examples —
   with deterministic invented identities. Preserve the shapes tests rely on: the name shared
   across Grades, one-letter spelling variants, initials like "F. X", slash-separated cells,
   the `OR`/`OPD` notes, `Dr.` prefixes. Invented phones use `05000000xx`. Keep Grades, Units,
   Calls, Attachments, placeholder sessions and Call Hours structurally identical. Consumer
   assertions (regressions/bench) change only identity literals.
3. `.gitignore`: add the fixture mapping file, any private audit file this plan writes, and
   `rota-backup-*.json`. **Leave the existing stray backup file untouched** (owner decision §4).
4. New Node-only privacy gate, `apps/web/scripts/check-privacy.ts` (+ helper modules under
   `apps/web/scripts/privacy/`), run as:
   - `apps/web/package.json`: `"check:privacy": "tsx scripts/check-privacy.ts"` with `tsx`
     declared directly; root `package.json` forwards:
     `"check:privacy": "npm run check:privacy -w @rota/web --"`.
   - The scanner is never imported by production web or engine code.
   - Its dictionary is built **at runtime** from the three owner files (exact names, nothing
     else under `~/Downloads` is ever read):
     `4- DMC-GS-APRIL 2026 3.xlsx`, `5- DMC-GS-MAY 2026#1st revise-1.pdf`,
     `6- DMC-GS-JUNE 2026#1st revise.pdf` — plus the ignored mapping file's original
     ids/names/explicit aliases. No committed blacklist of real values, ever.
   - XLSX extraction reuses `repairXlsxMerges` (F1) and the existing name/contact parsing.
     PDF extraction uses **`pdfjs-dist` 6.3.289 (Apache-2.0)** in Node (legacy build confined to
     scripts), extracting local text/name/contact regions. No OCR, no network, no cleaned copies.
     Unsupported extraction **fails** (exit 2); it never yields an empty "clean" dictionary.
   - Matching reuses `nameKey`/`cleanName`/`asciiDigits`/`normalisePhone`. Match canonical
     full names on token boundaries plus the observed variants: slug ids, initials, `Dr.`/
     title-prefixed forms. Not fuzzy; no arbitrary common-name substrings. Phone formats are
     equivalent with or without the leading zero and across both Arabic digit systems.
   - CLI modes:
     - `npm run check:privacy` — scan every git-tracked working-tree path. **No exclusions:**
       source, tests, plans, reports and docs are all scanned.
     - `npm run check:privacy -- --history` — additionally stream `git log -p --all`, inspect
       annotated-tag messages, ref/path names and author/committer metadata; never echo raw
       history.
     - `npm run check:privacy -- --ref <ref>` — scan one ref's reachable content/history, for
       pre-rewrite clean-ref classification. The default tip check must work **before** the
       rewrite; all-history cleanliness is NOT a prerequisite for merging 017.
   - Exit codes: 0 only for a completed zero-hit requested scan; 1 for any hit; 2 for missing
     inputs/parsers/scan failures (owner files absent → exit 2 with the missing path named,
     and the gate reports "cannot run", not "clean").
   - Output discipline: counts, category and repo-relative path only. Never the matched term,
     an excerpt, a sensitive stack trace, or a sensitive value in a command argument.
5. Synthetic matcher tests (no real values anywhere): Unicode/case/spacing/slug variants;
   formatted phones with and without the leading zero; both Arabic digit systems; a benign
   longer word that merely contains a short token must NOT hit. Do not test the replacement
   text itself. Add tests that prove neither stdout nor stderr ever contains the synthetic
   dictionary term on a hit.

The real gate exiting 0 at the tip, plus the 38 engine tests still passing with unchanged
behaviour, is the proof of anonymisation. The history rewrite itself is the planner's,
after this plan merges (owner decision §3).

Verify: `npm test -w @rota/engine` → 38 passing; `npm run check:privacy` → exit 0;
`git status --short` shows the mapping file as ignored.

### Step 3 — F3: resident-wide Attachment overlap

**Commit 4.** In `applyRotaImport`, keep the inclusive overlap test
`existing.from <= attachment.end && existing.to >= from` but drop the
`existing.consultantId === consultantId` conjunct — overlap is per **resident**, whichever
consultant. Localise the skip warning via `t()` and remove "with this consultant".

Tests: a resident already attached to consultant X for April imported onto consultant Y's row →
the new Attachment is skipped and reported, the original retained; a sequential Attachment
starting the next day remains valid.

### Step 4 — F4: explicit replacement of existing months

**Commit 5.**

1. Add `replaceExisting?: boolean` to `ImportMonthChoice`.
2. The summary stage lists each existing `MonthRecord`: Draft Call count, Pinned count, all
   Revision numbers, and any Request Deadline/Due Date the replacement would remove — then an
   **unchecked** per-month replacement checkbox. New months need no tick. Choices survive Back;
   unchecking again protects the whole MonthRecord.
3. `applyRotaImport` skips an existing month unless `replaceExisting === true`. Preserve
   `rows[].names` positions and the shared slot-choice object identity (the wizard builds one
   `ImportSlotChoice` per header — do not clone per month).
4. Confirm is disabled when no month is eligible (all existing and none ticked).
5. Department-wide reviewed setup (Doctors/Slots/Units/Attachments) still applies once; the
   summary says explicitly that unticked MonthRecords stay unchanged while reviewed
   Doctors/Slots are shared setup.
6. Tests intentionally reapplying month data must pass `replaceExisting: true` explicitly.

Tests: an existing month with a Draft, Pins, two Revisions and deadlines — default apply leaves
it byte-identical; ticking replaces exactly that month; unticking protects it again; another,
new month still imports.

### Step 5 — F5: contain spill dates

**Commit 6.** Filter rows with `monthOf(row.date) === rota.month` when the wizard constructs its
months, and again inside `applyRotaImport` (other callers exist). Never create adjacent
MonthRecords automatically. Show one per-file `t()` warning "{n} rows outside {month} were
ignored" in the review stage and in the applied results. Imported counts use kept rows and
included Slots. Attachment end-date defaults are computed from kept rows, so a spill date cannot
extend them.

Tests: an April file with 31 March and 1 May rows saves only April Calls in April, creates no
adjacent MonthRecords, and warns once counting **two rows** (not ten Calls). Direct
`applyRotaImport` and the wizard agree.

### Step 6 — F6: actual Date column

**Commit 7.** Derive `dateCol` from the recognised `Date` header and read row dates from that
column instead of column zero. Find `Day` to its right. Leading index/blank columns survive, and
slot positions stay relative to `rows[].names`. A header row with no dated rows produces one
localised warning. The wizard rejects this unusable sheet before any date arithmetic; valid
sibling sheets still load.

Tests: a sheet with a leading index column yields identical dates and ordered names; a
header-only sheet shows the warning and cannot advance the wizard alone.

### Step 7 — F7: require a Grade

**Commit 8.** Keep `ImportPersonChoice.gradeId` optional, but delete the `grades[0]` fallback
for both matching and creation. The wizard already includes every non-merged person; merged
sources resolve through their target and need no independent Grade. Missing-Grade checks apply
to non-merged targets and also reject unknown Grade ids. Name the affected people in a
localised Doctors/summary error and disable Confirm. Validate **before** apply constructs
records: an invalid plan throws the same diagnostic with no mutation and no partial record.

Tests: replace the obsolete fallback-Grade test (`apply.test.ts`, "matched by the fallback
Grade") with rejection plus unchanged input, and keep a valid-reimport test. Wizard: clearing a
Grade disables Confirm and names the person; selecting a valid Grade succeeds; a Grade-less
merged source with a valid target succeeds.

### Step 8 — F8: month and warning correctness

**Commit 9.**

1. Change `ParsedRota.month` to `MonthKey | null`; no rows means `null` — never an invented
   date or a century string. **Use language-server references before this exported-type
   change** and narrow every caller before date arithmetic or string construction. The
   wizard's accepted `FileState` carries a non-null month. Update parser/identity fixtures and
   the planned PDF reader contract (008 builds on the nullable shape).
2. One generic localised ambiguous day/month warning per file (the interpretation itself is
   retained). Per-file warning keys use file identity + ordinal; applied-result messages use
   their ordinal, never the text alone, as the React key.

Tests: empty input and header/year-only input return `month: null` and save nothing; repeated
ambiguous dates warn once; two identical applied warnings both render without a React key
collision.

### Step 9 — real-file acceptance (gate e; planner/owner machine, counts only)

Run **after all eight fixes**, through the actual wizard in a disposable department, accepting
defaults, with the owner's April workbook:

- 5 included Slots (both PHC Slots excluded), **150 April Calls**, 5 Units, ≥ 40 Doctors.
- Compare all 150 date/Slot cells with `realCalls['2026-04']` resolving identities through the
  ignored mapping. Report only: identical / spelling-variant / different-person / missing
  counts. A spelling variant is accepted only with explicit alias evidence recorded in the
  private mapping — never automatic fuzzy matching. Any different-person or missing Call blocks
  acceptance.
- Keep real screenshots, traces, downloads and raw logs outside tracked paths.
- Portable form: every real-file check above **skips explicitly** when the owner inputs or the
  ignored mapping are absent (CI behaviour); **on this owner machine a missing prerequisite is a
  STOP**, never a passing skip.

## Done criteria

- [ ] `npm run typecheck` → 0 errors.
- [ ] `npm test` → engine 38 + all web unit tests passing, including every new F1–F8 test shown
      to fail before its fix (record the failing command/output per finding).
- [ ] `npm run e2e -w @rota/web` → import suite passes in Chromium and WebKit (one server,
      port 4173, `reuseExistingServer: false`).
- [ ] `npm run lint:rtl -w @rota/web` → exit 0.
- [ ] `npm run build -w @rota/web` → exit 0, no new warnings; record main-chunk raw/gzip sizes
      and the lazy chunks (exceljs, and the privacy tool must not appear at all).
- [ ] `npm run check:privacy` → exit 0 (gate f). Working tree, including all plan/report prose.
- [ ] Real-file acceptance recorded, counts only (Step 9).
- [ ] Engine fixture: 43 Doctors, 20 Attachments, 5 Slots and 455 April–June Calls preserved
      under the identity substitution (structural test asserts the counts; names are invented).
- [ ] `git diff --name-only $BASE...HEAD` and `git status --short` list only in-scope paths; the
      ignored mapping file and the stray backup never appear.

## Gates

| Gate | This plan |
|---|---|
| a — removal/zero | Unticking an existing month's replacement checkbox protects the whole MonthRecord (F4 test saves/reloads and asserts identity). |
| b — Arabic | Privacy matcher tests cover both Arabic digit systems; parser tests keep Arabic day/month and digit coverage (both families) through `parseDateCell` and warning paths. |
| c — time zones | New date tests run under `TZ=America/New_York` and `TZ=Asia/Riyadh` (spill filtering, month construction, revision dates). |
| d — build | Standard; also proves the privacy tooling and its deps stay out of the app bundle. |
| e — real files | Step 9, counts only; STOP on this machine if inputs/mapping are missing. |
| f — privacy | `npm run check:privacy` exits 0 at the tip; `--ref phase-1` classification recorded for the planner's rewrite; `--history` is run by the planner after the rewrite, not a merge prerequisite here. |

## STOP conditions

- Real April workbook or the ignored mapping file missing on this machine at gate-e time.
- A real-file comparison shows a different-person or missing Call that private alias evidence
  cannot explain.
- Anonymisation cannot preserve one of the test-sensitive naming shapes without weakening an
  engine test.
- Licence incompatibility in any new dependency (expected: none — all four are MIT/Apache).

## Report

`plans/reports/017.md` per `plans/EXECUTOR-PROMPT.md`, on this branch, including per-finding
failing-before evidence, the gate matrix, dependency/licence notes (jszip, @xmldom/xmldom, tsx,
pdfjs-dist), and counts-only real-file evidence. **No real names, numbers, file excerpts or
stack traces anywhere in the report.**
