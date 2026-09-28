# Plan 007: A Scheduler can start from their existing Excel rota: Slots, Doctors, phones, Units, Attachments and past Calls are read in and reviewed

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `test -f apps/web/src/import/table.ts && test -f apps/web/src/import/names.ts && grep -q "openingBalanceResolved" apps/web/src/features/setup/openingBalance.ts && echo OK`

## Status

- **Priority**: P2
- **Effort**: L
- **Risk**: MED (real-world sheets are messy; a wrong merge of two doctors corrupts fairness)
- **Depends on**: plans/005-import-doctors.md, plans/006-opening-balance.md
- **Category**: direction
- **Planned at**: commit `PLANNED_AT`, 2026-09-28

## Project brief (read first)

Rota is a monthly on-call scheduling product for hospital departments. **Phase 1** is a local-only web app, `apps/web`: React 19, Vite, Tailwind v4, zustand and IndexedDB. Constraints:

- Free building blocks only.
- English, but right-to-left-ready.
- No patient data.

The engine is finished (`@rota/engine`). Use `CONTEXT.md` vocabulary. The spec is `docs/spec.md`.

**Conventions (follow them):**
- Text goes through `t()`.
- Logical CSS only (`npm run lint:rtl -w @rota/web`).
- UI primitives come from `apps/web/src/ui`.
- Data changes go through `useAppStore.getState().updateRecord(id, r => newRecord)` (`apps/web/src/state/store.ts`), with no mutation.

**Shared import helpers from plan 005:**
- `readTableFile(file)` → `{ grid: string[][], sheetName }[]`, where cells are text and Excel dates come out as `YYYY-MM-DD`.
- `cleanName`, `nameKey`, `normalisePhone` and `looksLikeName`, in `apps/web/src/import/`.

## Why this matters

The spec (§2) says: "Import existing rotas, **several months at once**. On the web this reads **Excel and text PDFs**. The import fills in Slots from the column headers, Doctors with a guessed Grade, Units, consultants and Attachments from the unit table, phone numbers from the contact list, and past Calls (which become the Opening Balance and fairness history)." Every import ends on a review screen, and nothing is saved until the Scheduler confirms.

This is the fastest way for a real department to start. Past months also give fairness a history. This plan builds the **source-independent rota parser and review screen**, plus the Excel reader. Plan 008 adds PDFs by producing the same grid.

## Current state: what real rota files look like

This is the department's real layout: DMC General Surgery, April 2026, `.xlsx`, one sheet. Reproduce this **structure** in test fixtures with **made-up names and `05000000xx` phone numbers**. Never commit the real files or real phone numbers.

- **Row 1** has the main-table headers, each merged down into row 2:
  - A `Date`
  - B `Day`
  - C `Consultant `
  - D `Assitant Consultant` (sic)
  - E `Senior `
  - F `Jonior ward` (sic)
  - G `Jonior ER` (sic)
  - H `PHC`
  - I `PHC Resident `

  Then, to the right, three contact-list column pairs: K `NAME`, L `MOBILE`, M `NAME`, N `MOBILE`, O `NAME`, P `MOBILE`.
- **Row 2** has section labels: K2 `CONSULTANT` (merged K2:L2) and M2 `SPECIALISTS` (merged M2:P2).
- **Rows 3–32** have one date per row. Column A is a date (Excel serial `46113` = 2026-04-01; `cellText` already turns it into `2026-04-01`), and B is the weekday name. C–G hold one name each, like `Dahban` or `F. Gharbi`. H and I are **always empty**, because those columns are not used.
- **The contact list** sits in K–P beside the table:
  - Rows 3–13: consultants in K/L as `Dr. Hamdi` + a number, and specialists (= Assistant Consultants) in M/N.
  - Row 14: K14 `Senior Resident` (merged K14:P14), then seniors in pairs K/L and M/N.
  - Row 19: K19 `Junior Resident` (merged), then juniors in three pairs K/L, M/N, O/P.
  - Phone numbers were stored as numbers, so the leading 0 is lost: `0500000001` rather than `0500000001`.
- **The Units table** starts with row 25, K25 `Units distribution` (merged K25:P25). Row 26 is the header: K `Units`, L `Consultant`, M `A.Consultant`, N `Senior`, O `Junior` (merged O:P). Rows 27–37:
  - A unit name appears in K only on the first row of each Unit (`Unit 1`, `Unit 2`, `Units 3` (sic), `Breast`, `PHC`).
  - Continuation rows have K blank and belong to the Unit above.
  - One consultant per row. Their assistant consultant, senior and junior(s) are on the same row, and junior cells may hold two names: `Fawwaz / Jumana`.
  - One cell reads `Hazim OR`: the name `Hazim` with a note, not a doctor called "Hazim OR".
- **Spelling varies between tables** for the same person: rota `Hamdi`, contact `Dr. Hamdi`, units table `Hamdi`; rota `Gharbi`, units table `Gharbi`; contact `Fawwaz`, rota `Fawwaz`.
- **Two different people share a name**: `Ziyad (junior)` the consultant (Consultant column) and `Ziyad (junior)` the junior (Junior columns). **Identity is name + Grade, never name alone.**
- **A date row can be blank** across all columns in some departments' files. That means empty Slots, not an error. (In a PDF, names can also sit slightly below their date; see plan 008.)
- **PDF versions** of the same rota also carry:
  - top-left, a Revision label and date: `1st revise` / `04/05/2026`;
  - three header lines: `DAMMAM HEALTH NETWORK`, `GENERAL SURGERY ROTA`, `MAY 2026`;
  - at the bottom, signature pairs: `Dr.Hamdy Alotaymi` / `Head of General Surgery` and `Dr.Awwad A. Amjad` / `Excutive Director, Medical Clinical Affairs`.

  An Excel file may have the same lines above or below the table. Detect them if present.

**Stored target shapes** (`apps/web/src/state/types.ts`):
- `DepartmentRecord.department` holds engine `slots`, `doctors`, `units` and `attachments`.
- `months[month]: MonthRecord` has `draft`, `pinned`, `revisions: Revision[]` and `requestDeadline`/`dueDate`.
- `Revision` is `{ number, publishedAt, calls, changes, note?, importedFrom? }`.
- `exportLayout: { organisation, title, signatures[], … }`.
- `firstMonth`.

**Slot shape** (engine): `{ id, name, gradeIds: Id[], hours: { weekday: { start, hours }, weekend?, holiday? }, weekdays?, balanceGroup?, weekendBlock? }`.

**Opening Balance**: plan 006's `openingBalanceResolved(r)` counts Calls from earlier `MonthRecord`s, so imported months before `firstMonth` satisfy it automatically.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Typecheck | `npm run typecheck` | exit 0 |
| Unit tests | `npm test -w @rota/web` | all pass |
| E2E | `npm run e2e -w @rota/web` | all pass |
| RTL lint | `npm run lint:rtl -w @rota/web` | exit 0 |

## Scope

**In scope:**
- `apps/web/src/import/rota/**`: new. Contains `parse.ts` (source-independent), `identity.ts`, `apply.ts` and their tests.
- `apps/web/src/features/import-rota/**`: new. The wizard UI.
- `apps/web/src/features/setup/DepartmentStep.tsx`: add a "Start from an existing rota" entry point only.
- `apps/web/src/pages/SettingsPage.tsx`: add an "Import a rota" link only.
- `apps/web/src/i18n/en.ts`
- `apps/web/e2e/import-rota.spec.ts` and `apps/web/e2e/fixtures/` (generated test files)

**Out of scope**: PDF reading (plan 008; design `parse.ts` so it accepts the same grid plus optional top/bottom text lines); engine code; state types.

## Git workflow

Branch `advisor/007-import-rota-excel` from HEAD. Commit per step, with `Co-Authored-By: Claude <noreply@anthropic.com>`. No push or merge.
Before your first commit, record `BASE=$(git rev-parse HEAD)`. Every scope check below compares against it: `git diff --name-only $BASE...HEAD` (committed) plus `git status --short` (uncommitted).

## Steps

### Step 1: The source-independent parser

`import/rota/parse.ts`:

```ts
export interface ParsedRota {
  month: MonthKey;                       // majority month of parsed dates
  slotColumns: { col: number; header: string; gradeHint: GradeHint; empty: boolean }[];
  rows: { date: ISODate; names: (string | null)[] }[];   // names aligned with slotColumns; null = blank
  contacts: { name: string; phone?: string; section?: GradeHint }[];
  units: { unit: string; consultant?: string; assistant?: string[]; seniors: string[]; juniors: string[]; notes: string[] }[];
  header: { organisation?: string; title?: string; revisionLabel?: string; revisionDate?: ISODate };
  signatures: { name: string; title: string }[];
  warnings: string[];
}
export type GradeHint = 'consultant' | 'assistant' | 'senior' | 'junior' | 'unknown';
export function parseRotaGrid(grid: string[][], extraLines?: { top: string[]; bottom: string[] }): ParsedRota;
```

Rules:
- **Header row**: the first row with a cell matching `/^date$/i` and a following cell matching `/^day$/i`. Slot columns are the non-empty headers after `Day`, up to the first fully empty column or the first `NAME` header.
- **`gradeHint` from the header text**, lowercased, with typo-tolerant keywords:
  - `assi`/`asst`/`specialist` → assistant (check this **before** consultant).
  - `consult` → consultant.
  - `senior` → senior.
  - `jun`/`jon` → junior.
  - Otherwise unknown.
- A column is `empty` when no data row has a value in it. Such columns are offered as "not a Slot" in review.
- **Data rows**: parse the first cell as a date. Accept:
  - `YYYY-MM-DD`
  - Excel serial numbers 20000–80000, where 1899-12-30 + n days is the date
  - `D-Mon-YY` or `DD-Mon-YYYY` (e.g. `12-May-26`)
  - `D/M/YYYY`, treated as day/month; add a warning if both parts are ≤ 12

  Stop at the first row after data that has no date and no names.
- **The contact list**: the header cells `NAME` followed by `MOBILE`/`PHONE`, anywhere in the grid.
  - A section label is a row whose first cell in the block matches `consultant`, `specialist`, `senior resident` or `junior resident`.
  - Walk down each NAME/MOBILE pair. `cleanName` removes the `Dr.` prefix.
  - Skip header words. Stop at `Units distribution`.
- **The Units table**:
  - Find a row with `Units` followed by `Consultant`.
  - Read the rows below. A blank unit cell continues the previous Unit.
  - Split cells on `/`.
  - Strip trailing tokens `OR` or `OPD` into `notes`, e.g. `Hazim OR` gives the name `Hazim` and the note `Hazim: OR`.
  - Assistant Consultants go in `assistant` (a list).
- **Header lines** (grid rows above the header row, or `extraLines.top`):
  - A line with `ROTA` → `title`.
  - An all-caps line before it with no digits → `organisation`.
  - `/(\d+)(st|nd|rd|th)\s+revis/i` → `revisionLabel`.
  - A nearby `DD/MM/YYYY` → `revisionDate`.
- **Signatures** (`extraLines.bottom`, or grid rows below all tables): consecutive pairs of a line starting `Dr` (the name) and the next non-empty line (the title).

**Verify**: covered by Step 5's tests.

### Step 2: Identity and matching

`import/rota/identity.ts`:
- `personKey(name, hint) = hint + ':' + nameKey(name)`. This is the identity.
- `levenshtein(a, b)`.
- `suggestMerges(people: {key, name, hint}[]): { keep: string; merge: string; reason: string }[]`. It suggests merging two keys with **the same hint** whose name keys are 1 edit apart, or 2 edits apart when both are at least 6 letters. The Units table's consultant/senior/junior columns give the hint; its assistant column gives hint `assistant`.
  - Examples: `Hamdi`/`Hamdi`, `Gharbi`/`Gharbi`, `Hathal`/`Hathal`.
  - **Never suggest across hints**: junior `F. Gharbi` vs consultant `Gharbi` is not suggested, and consultant `Ziyad (junior)` vs junior `Ziyad (junior)` are separate people.
- `collectPeople(parsed: ParsedRota[]): Person[]`:

  ```ts
  Person = { key; name /* most frequent spelling across rota cells */; hint; phone?; unit?; appearances: number }
  ```

  It merges people across all files. Contacts attach to people with the same key: the contact section gives the hint, and the Specialists section means `assistant`. If a contact matches no rota person, it becomes a Person with `appearances: 0`, e.g. consultants who never take Calls.

### Step 3: The review wizard

`features/import-rota/ImportRotaWizard.tsx` is a large `Dialog` (**not** a new route) reachable from the Department step ("Start from an existing rota") and from Settings. It has five stages:

1. **Files**: pick one or more `.xlsx` files (`.pdf` is enabled by plan 008). Each file becomes one `ParsedRota` per sheet with a header row. List the months found (e.g. "April 2026, 30 days, 150 Calls") and any `warnings`. Reject a second file for the same month with a message.
2. **Slots**: one row per slot column across files, matched by header text. Each row has:
   - an include checkbox (default off when `empty`, with the note "No names in this column");
   - a Slot name, pre-filled with the header, trimmed and typo-fixed with a small map (`assitant→assistant`, `jonior→junior`), then title-cased;
   - the Grade (a department Grade picked from `gradeHint` via name keywords; highlighted if unknown);
   - Call Hours, defaulting to weekday 16:00 for 15 h and weekend or holiday 07:00 for 24 h, with a strong note: "**Check these; they decide every Post-call Day**";
   - a balance group, pre-filled `junior` for two or more junior columns;
   - a Weekend Block tick, pre-ticked for consultant columns where most weekends had one person on both days.
3. **Doctors**: one row per `Person`:
   - name (editable), Grade (from the hint), phone, Unit, and the number of Calls found;
   - flag rows with an unknown hint or no Calls;
   - show the merge suggestions from `suggestMerges`, each with "Merge" and "Keep separate" buttons, defaulting to **not merged**;
   - offer a checkbox, pre-ticked when the department's preset is `saudi-scfhs`: "Restore the leading 0 on 9-digit numbers starting with 5 (Saudi mobiles)";
   - match existing department Doctors by `personKey`, showing "Already in the department: will be linked".
4. **Units and Attachments**: Units from the Units table (existing ones matched by name). Attachments: each senior and junior on a consultant's row is attached to that consultant, from the first day of the earliest imported month to an editable end date. The default end date is the last day of the third month after the latest imported month. Show the notes, e.g. "Hazim: OR".
5. **Months and summary**:
   - "Start scheduling in" → `firstMonth`, defaulting to the month after the latest imported month.
   - For each imported month, state how it is stored:
     - Months before `firstMonth` are "history (counts for Call Gap and fairness)".
     - Later months are "published rota (read-only; can be compared with the engine)".
   - Offer the header and signatures found as ticks: "Use 'DAMMAM HEALTH NETWORK' / 'GENERAL SURGERY ROTA' as the export heading" and "Use these 2 signatures on exports".
   - A **Confirm** button.

### Step 4: Applying the import (one store update)

`import/rota/apply.ts`:

```ts
export function applyRotaImport(record: DepartmentRecord, plan: ImportPlan): DepartmentRecord;
```

`ImportPlan` is the reviewed choices from the wizard. It must:
1. Add the new Slots, in header order, after any existing Slots, with `crypto.randomUUID()` ids.
2. Add the new Doctors with Grade, phone and `unitId`. Link existing ones by `personKey`.
3. Add the missing Units and the Attachments. **Skip** an Attachment that would overlap one the resident already has, and report it.
4. For each imported month, create or replace `months[month]`:
   ```ts
   { month, draft: calls, pinned: [], revisions: [{ number: n, publishedAt, calls, changes: [], importedFrom: fileName }] }
   ```
   `n` is the parsed Revision number, or 0. `publishedAt` is `revisionDate` at 12:00 if found, else now. `calls` holds one Call per non-blank cell of an included Slot column: `{ date, slotId, doctorId }`.
5. Set `firstMonth`, and optionally `exportLayout.organisation`, `title` and `signatures`.
   - **Never also write imported Calls into `record.history`.** `monthInput()` already counts earlier months' Calls, so writing them twice would double-count them in the Call Gap and fairness.
6. Return a new record. **Do not touch other departments.**

The wizard calls `updateRecord(id, r => applyRotaImport(r, plan))` once, then navigates to `/setup?step=slots`, so the Scheduler checks the Slots and Call Hours.

### Step 5: Tests (made-up data only)

**`e2e/fixtures/make-rota-xlsx.ts`** is a script that builds a DMC-shaped workbook **with made-up names**. Generate it inside tests with ExcelJS rather than committing a binary. It must include:
- a 30-day April 2026 table with 5 used columns and 2 empty ones (`PHC`, `PHC Resident`), with the header typos kept;
- a contact list with `Dr.` prefixes and 9-digit phone numbers `50000000n`;
- a Units table with a continuation row, an `A / B` junior cell and a `Name OR` cell;
- a consultant and a junior sharing one first name;
- a units-table spelling variant, one letter different from the rota spelling.

**Unit tests:**
- `import/rota/parse.test.ts`:
  - The header row is found.
  - 7 slot columns, 2 of them `empty`.
  - Assistant is detected from `Assitant Consultant`.
  - `rows.length === 30`.
  - Serial dates convert (`46113` → `2026-04-01`) and `12-May-26` → `2026-05-12`.
  - Contact sections and hints are right.
  - The Units table: continuation rows, `A / B` splitting, and the `OR` note.
  - Header lines and signatures are read when supplied in `extraLines`.
- `import/rota/identity.test.ts`:
  - Same name, different hint → two people.
  - `Hamdi`/`Hamdi` (same hint) → a suggestion.
  - Junior `F. Gharbi` vs consultant `Gharbi` → no suggestion.
  - The most frequent spelling wins as the display name.
- `import/rota/apply.test.ts`:
  - Slots are created in order.
  - The month record has `revisions[0].importedFrom`.
  - Calls count 150 for 5 × 30 filled cells.
  - An existing Doctor is linked, not duplicated.
  - An overlapping Attachment is skipped and reported.
  - Applying the same import twice does not duplicate Doctors or Slots.

**E2E** `apps/web/e2e/import-rota.spec.ts`:
1. Generate the fixture into a temp directory.
2. Create a Saudi department.
3. Open "Start from an existing rota" and upload the file.
4. Accept the defaults.
5. Confirm.
6. Expect: 5 Slots in `/setup?step=slots`; an April 2026 month shown as imported; `firstMonth` of May 2026; the Opening Balance step shows April's last 3 days read-only.

**Verify**: `npm test -w @rota/web && npm run e2e -w @rota/web` → all pass.

### Step 6 (manual, optional, on the product owner's machine only)

If `/Users/Fawwaz/Downloads/4- DMC-GS-APRIL 2026 3.xlsx` exists, import it in the dev server and write the observed counts in your report:
- Slots included: 5 (PHC and PHC Resident excluded).
- April Calls: 150.
- Units: 5.
- Doctors: 40 or more.

**Do not copy that file into the repo, and do not paste its names or numbers into your report.** Counts only.

## Test plan

As in Step 5. The parser is pure, so almost everything is unit-testable without a browser. The E2E test proves the file-input, review, store and wizard path end to end.

## Done criteria

- [ ] `npm run typecheck && npm test` → exit 0 (the new parse, identity and apply tests pass).
- [ ] `npm run e2e -w @rota/web` → all pass.
- [ ] `npm run lint:rtl -w @rota/web` → exit 0.
- [ ] `git ls-files | grep -iE "\.xlsx$|\.pdf$"` → no matches. No binary rota files are committed.
- [ ] `grep -rnE "5[0-9]{8}" apps/web/src apps/web/e2e | grep -v 50000000` → no matches. There are no real-looking phone numbers.
- [ ] `git diff --name-only $BASE...HEAD` and `git status --short` list only in-scope paths.

## STOP conditions

- `readTableFile` (plan 005) does not return Excel dates as `YYYY-MM-DD`, or loses the merged header cells in a way that hides the header row. Report the grid you get for the fixture's first three rows.
- The identity rules (name + hint) cannot express a case you meet. Describe it; do not invent a new rule silently.
- A step seems to need a change to `apps/web/src/state/types.ts`.

## Maintenance notes

- Plan 008 (PDF) must turn a PDF into the same `grid`, plus `extraLines`, and reuse `parseRotaGrid` unchanged. If PDFs need parser changes, add tests for both sources.
- Merges default to **off** on purpose. A wrong merge silently joins two doctors' fairness histories; a missed merge is visible and fixable.
- Imported months after `firstMonth` become read-only published Rotas. Plan 014 (comparison) uses them to show "the engine vs what was published".
