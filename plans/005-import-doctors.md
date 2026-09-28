# Plan 005: A Scheduler can add all Doctors at once by pasting a list or uploading CSV or Excel

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: confirm plans 003 and 004 landed: `test -f apps/web/src/features/setup/DoctorForm.tsx && test -f apps/web/src/features/setup/SlotsStep.tsx && echo OK`.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: LOW
- **Depends on**: plans/004-setup-slots-hours-rules.md
- **Category**: direction
- **Planned at**: commit `PLANNED_AT`, 2026-09-28

## Project brief (read first)

Rota is a monthly on-call scheduling product for hospital departments. **Phase 1** is a local-only web app, `apps/web`: React 19, Vite, Tailwind v4, zustand and IndexedDB. Constraints:

- **Free building blocks only**, meaning open-source libraries with no paid services.
- English, but right-to-left-ready.
- No patient data.

The engine is finished (`@rota/engine`). Use `CONTEXT.md` vocabulary. The spec is `docs/spec.md`.

**Conventions (follow them):**
- Text goes through `t()`.
- Logical CSS only (`npm run lint:rtl -w @rota/web`).
- UI primitives come from `apps/web/src/ui`.
- Department data changes go through `useDepartmentEditor()` (`apps/web/src/features/setup/useDepartment.ts`), with no mutation.

## Why this matters

A department has 30–60 Doctors. Typing each one is the setup tedium that makes Schedulers give up. The spec (§2) says: "Paste or import a list of doctors (CSV or Excel)… Every import ends on a review screen… nothing is saved until the Scheduler confirms."

This plan also creates the **shared table-reading module** that plan 007 (importing whole rotas) builds on.

## Current state

- **The Residents and People steps** (plan 003) list Doctors and use `DoctorForm`.
- **The Doctor type** (engine):
  ```ts
  interface Doctor {
    id: Id; name: string; gradeId: Id; trainingLevel?: number; unitId?: Id; phone?: string;
    activeFrom?: ISODate; activeTo?: ISODate; sessions?: SessionPattern; exception?: DoctorException;
  }
  ```
  Grades are department-defined: `dept.grades: { id, name, isResident }[]`. Units are `dept.units: { id, name }[]`.
- **Real-world input** looks like the DMC General Surgery contact sheet, which has three column pairs side by side:

  | NAME | MOBILE | NAME | MOBILE | NAME | MOBILE |
  |---|---|---|---|---|---|

  These sit under section rows such as "CONSULTANT", "SPECIALISTS", "Senior Resident" and "Junior Resident", with names written like "Dr. Hamdi". This plan handles the **simple one-row-per-doctor case**. Plan 007 handles contact blocks inside rota files. The parser must still cope with a "Dr." prefix and with blank rows.
- **Library choices** (free, checked 2026-09-28):
  - `papaparse` 5.7 (MIT) for CSV and pasted tab-separated text.
  - `exceljs` 4.4 (MIT) for `.xlsx`, reading and (in plan 012) writing.
  - Do **not** use the npm `xlsx` package: the registry copy is outdated (0.18.5).
  - `.xls` (old binary Excel) is not supported by ExcelJS. Show "Please save as .xlsx".

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Install | `npm install` | exit 0 |
| Typecheck | `npm run typecheck` | exit 0 |
| Unit tests | `npm test -w @rota/web` | all pass |
| E2E | `npm run e2e -w @rota/web` | all pass |
| RTL lint | `npm run lint:rtl -w @rota/web` | exit 0 |

## Scope

**In scope:**
- `apps/web/package.json`: add `papaparse@^5.7.0`, `exceljs@^4.4.0` and dev dependency `@types/papaparse`.
- `apps/web/src/import/table.ts` and `apps/web/src/import/names.ts`, with tests (new; shared with plan 007).
- `apps/web/src/features/import-doctors/**`: new.
- The People and Residents steps: add an "Import doctors" button only (`features/setup/PeopleStep.tsx`, `ResidentsStep.tsx`).
- `apps/web/src/i18n/en.ts`
- `apps/web/e2e/import-doctors.spec.ts`

**Out of scope**: importing rota files (plan 007); engine code; state types.

## Git workflow

Branch `advisor/005-import-doctors` from HEAD. Commit per step, with `Co-Authored-By: Claude <noreply@anthropic.com>`. No push or merge.
Before your first commit, record `BASE=$(git rev-parse HEAD)`. Every scope check below compares against it: `git diff --name-only $BASE...HEAD` (committed) plus `git status --short` (uncommitted).

## Steps

### Step 1: Shared table reader

`apps/web/src/import/table.ts`:

```ts
/** A rectangular grid of trimmed cell strings (empty string for blank). */
export type Grid = string[][];
export async function readTableFile(file: File): Promise<{ grid: Grid; sheetName?: string }[]>; // one entry per sheet (CSV: one)
export function readPastedText(text: string): Grid;   // tab-separated if any tab present, else CSV
export function cellText(v: unknown): string;          // ExcelJS cell value → text (handles rich text, formulas' result, numbers, dates → YYYY-MM-DD)
```

- **`.csv` and `.txt`**: papaparse with `skipEmptyLines: false`, so row positions are kept.
- **`.xlsx`**: ExcelJS `workbook.xlsx.load(await file.arrayBuffer())`, then for each worksheet read `worksheet.getSheetValues()` or iterate rows up to `actualRowCount` and `actualColumnCount`. **Merged cells**: copy the master cell's value only into the master position; leave other cells of the merge empty.
- **`.xls` or anything else**: throw `Error(t('import.unsupportedType'))`.

`apps/web/src/import/names.ts`:
- `cleanName(raw)`:
  - Strips the prefixes `Dr.`, `Dr`, `DR.` and `Dr ` (case-insensitive).
  - Collapses whitespace.
  - Keeps the original capitalisation.
- `nameKey(raw)`: lowercases the cleaned name and removes every character that is not a letter, so "A. Kareem", "A. Kareem" and "A. Kareem" all give `A. Kareem`.
- `normalisePhone(raw)`: keeps a leading `+` and the digits. A number stored by Excel as 0500000001 stays as digits; **do not guess a missing leading zero**, just keep what is there.
- `looksLikeName(raw)`: at least 2 letters, no more than 5 words, and not in the header words list (`name`, `mobile`, `phone`, `consultant`, `specialists`, `senior resident`, `junior resident`, `units`).

**Verify**: this is covered by the Step 4 tests.

### Step 2: Column detection and review model

`apps/web/src/features/import-doctors/model.ts`:
- `detectColumns(header: string[]): { name?: number; grade?: number; level?: number; phone?: number; unit?: number }`. It matches synonyms case-insensitively:
  - name: `name`, `doctor`, `full name`
  - grade: `grade`, `rank`, `position`, `title`
  - level: `level`, `r level`, `training level`, `pgy`, `year`
  - phone: `phone`, `mobile`, `mobile no`, `contact`, `tel`
  - unit: `unit`, `team`, `subspecialty`, `firm`
  If row 1 has no name header, assume column 0 is names and there is no header row.
- `matchGrade(text, grades): { gradeId?: string; confidence: 'high' | 'low' }`:
  - An exact name match, or a match on the first word ("consultant", "senior", "junior", "assistant"), gives `high`.
  - The patterns `R1`–`R5` or `PGY1`–`PGY5` map to a resident Grade: R1–R3 to the Grade whose name contains "junior", R4–R5 to the one containing "senior" (these are the SCFHS General Surgery definitions). Both `low`.
  - Otherwise undefined.
- `matchLevel(text): number | undefined`: `R3` → 3, `PGY2` → 2, `3` → 3, for 1–5 only.
- `buildRows(grid, columns, dept): ImportRow[]`, where
  ```ts
  ImportRow = { include: boolean; name: string; gradeId?: string; gradeConfidence; trainingLevel?: number; phone?: string; unitName?: string; unitId?: string; duplicateOf?: string /* existing doctor id */; problems: string[] }
  ```
  A duplicate means the same `nameKey` as an existing Doctor. Duplicates default to `include: false`, with the problem text "Already in the department".

**Verify**: covered by the Step 4 tests.

### Step 3: Import dialog (paste, upload, map, review, confirm)

Create `features/import-doctors/ImportDoctorsDialog.tsx`, a `Dialog` with three stages:

1. **Source**: a textarea ("Paste from a spreadsheet") or a file input (`.csv`, `.txt`, `.xlsx`). With several sheets, a sheet select.
2. **Columns**: selects to confirm which column is Name, Grade, Training Level, Phone and Unit, pre-filled by `detectColumns`. Also a "First row is a header" toggle.
3. **Review**: an editable table with one row per `ImportRow`:
   - An include checkbox.
   - Name.
   - A Grade select. When `gradeConfidence === 'low'` or the Grade is missing, highlight it (`Badge` strict "Check").
   - Level, phone, and Unit (existing Units, or "New Unit: X" when the text matches no Unit).
   - Problems.
   - A summary line: "N doctors will be added, M new Units".
   - **Confirm is disabled while any included row has no Grade.**

On Confirm, one `update()` call does all of this:
- Creates the missing Units (`crypto.randomUUID()` ids).
- Appends the Doctors (new ids; `phone` from `normalisePhone`; `trainingLevel` only when the Grade is a resident Grade).
- Leaves existing Doctors untouched.

Then close, and show `t('importDoctors.done', { n })`.

Add an "Import doctors" button to the People step and the Residents step (plan 003 files). It opens the dialog.

**Verify**: in the dev server, paste the lines below (a header plus two Doctors, tab-separated) and confirm. Exactly **two** Doctors appear ("Test One", a Consultant, and "Test Two", a Junior Resident at R2), plus one new Unit, "Unit 1".

```
Name	Grade	Level	Mobile	Unit
Dr. Test One	Consultant		0500000001	Unit 1
Test Two	Junior Resident	R2	0500000002	Unit 1
```

### Step 4: Tests

- `src/import/names.test.ts`:
  - `cleanName('Dr. Hamdi')` → `Hamdi`.
  - `nameKey('A. Kareem') === nameKey('A. Kareem')`.
  - `nameKey('Al Munif') === nameKey('Al Munif')`.
  - `normalisePhone(' +966 50-000-0001 ')` → `+966500000001`.
  - `looksLikeName('MOBILE')` → false.
- `src/import/table.test.ts`:
  - `readPastedText` with tabs and with commas.
  - Build an `.xlsx` in the test with ExcelJS (`new ExcelJS.Workbook()`, add rows and one merged cell), write it to a buffer, wrap it in `new File([...])`, and call `readTableFile`. The grid matches and only the merged cell's master position holds the value.
  - An `.xls` file name rejects.
- `features/import-doctors/model.test.ts`:
  - Synonyms detect columns: `['Mobile', 'Name']` → `{ phone: 0, name: 1 }`.
  - `matchGrade('R2', grades)` → the junior Grade with `low` confidence.
  - A duplicate is detected against an existing "Test One".
  - A row without a Grade keeps a problem.
- E2E `apps/web/e2e/import-doctors.spec.ts`:
  1. Create a department.
  2. Open Import on the Residents step.
  3. Paste two resident rows.
  4. Confirm.
  5. Both are listed with Training Level R2.

**Use made-up names and 05000000xx numbers only in tests. Never real people's phone numbers.**

**Verify**: `npm test -w @rota/web && npm run e2e -w @rota/web` → all pass.

## Test plan

As in Step 4. Model the component-test structure on `apps/web/src/features/setup/DoctorForm.test.tsx` (plan 003).

## Done criteria

- [ ] `npm run typecheck && npm test` → exit 0.
- [ ] `npm run e2e -w @rota/web` → all pass.
- [ ] `npm run lint:rtl -w @rota/web` → exit 0.
- [ ] `grep -rn "\"xlsx\"" apps/web/package.json` → no match (ExcelJS only).
- [ ] `grep -rnE "05[0-9]{8}" apps/web/src apps/web/e2e | grep -v "0500000"` → no matches. Only fake numbers are in the repo.
- [ ] `git diff --name-only $BASE...HEAD` and `git status --short` list only in-scope paths.

## STOP conditions

- ExcelJS cannot load in the browser bundle, for example because it needs Node `stream` or `buffer` polyfills and Vite fails. Report the build error. Do not add polyfill packages without approval; the alternative is to swap in SheetJS from `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` (Apache-2.0), and that is a decision for the reviewer.
- plan 003's `DoctorForm` or the setup steps are missing.

## Maintenance notes

- `src/import/table.ts` and `names.ts` are shared with plan 007. Keep them free of UI and store code.
- `nameKey` defines "the same person" across imports. Changing it changes how rota imports merge Doctors, so change both places with tests.
