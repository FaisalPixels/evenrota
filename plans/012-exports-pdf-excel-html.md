# Plan 012: The Rota can be handed out as a PDF in the department's own layout, an editable Excel file, and a read-only page file for WhatsApp

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `test -f apps/web/src/features/publish/revisions.ts && grep -q "exportLayout" apps/web/src/state/types.ts && test -f apps/web/src/import/rota/parse.ts && echo OK`

## Status

- **Priority**: P1
- **Effort**: L
- **Risk**: LOW
- **Depends on**: plans/011-publish-revisions-swaps-cover.md, plans/007-import-existing-rota-excel.md (the round-trip test)
- **Category**: direction
- **Planned at**: commit `PLANNED_AT`, 2026-09-28

## Project brief (read first)

Rota is a monthly on-call scheduling product for hospital departments. **Phase 1** is a local-only web app, `apps/web`: React 19, Vite, Tailwind v4, zustand and IndexedDB. Constraints:

- **Free building blocks only.**
- **English, but right-to-left-ready.**
- **No patient data.** Doctors' phone numbers are personal data: follow the phone rules below exactly.

Use `CONTEXT.md` vocabulary. The spec is `docs/spec.md` §7.

**Conventions:**
- Text goes through `t()`.
- Logical CSS only (`npm run lint:rtl -w @rota/web`).
- UI primitives come from `apps/web/src/ui`.
- Data changes go through `updateRecord`.
- Selectors come from `apps/web/src/state/selectors.ts`: `latestCalls(m)`, `isPublished(m)` and `revisionLabel(n)`.

## Why this matters

Doctors get the Rota from what the Scheduler hands out. The spec (§7) lists:

- "A PDF in the department's own layout, with a contact list, the unit table, a customisable signature section (names and titles) and the revision label."
- "An editable Excel file. It is export only; changes are made in the app."
- "A read-only rota page file to send on WhatsApp."

On phone numbers (from the product owner): stored in the app and "shown only on the department's own rota and PDF, never public". A page file forwarded on WhatsApp can travel anywhere, so **phones are off by default in the HTML page and on by default in the PDF**. `ExportLayout.includePhonesInHtml` and `includePhonesInPdf` control this.

## Current state

- **The department's real layout** (DMC General Surgery, May 2026, landscape, one page). Reproduce its structure generically:
  - **Top-left**: the Revision label and date, e.g. `1st revise`, `04/05/2026` (DD/MM/YYYY).
  - **Top-centre**, three lines: `DAMMAM HEALTH NETWORK` (`exportLayout.organisation`), `GENERAL SURGERY ROTA` (`exportLayout.title`), `MAY 2026` (the month, upper case).
  - **The main table**: `Date` (e.g. `12-May-26`), `Day` (e.g. `Tuesday`), then one column per Slot **in `dept.slots` order**, with each cell holding the Doctor's name.
  - **The right-hand side**:
    - A **contact list** grouped by Grade in `dept.grades` order, with section headings such as "Consultant", "Assistant Consultant", "Senior Resident" and "Junior Resident", and Name / Mobile pairs.
    - Under it, a **"Units distribution"** table with the columns: the Unit label (`record.unitLabel`), then Consultant, Assistant Consultant, Senior and Junior. In general: one column per Grade, in Grade order.
  - **At the bottom**: signature blocks side by side, each a bold name over a title (`exportLayout.signatures`).
- **Data sources:**
  - Calls come from `latestCalls(monthRecord)` for a published month, or from `draft` when unpublished. Unpublished exports must be marked **DRAFT**.
  - Doctors, Units, Grades and Slots come from `record.department`.
  - Attachments come from `department.attachments` (`{ residentId, consultantId, from, to }`).
  - **Units table rows**: one row per Doctor of the **first non-resident Grade** (usually Consultant) in each Unit, ordered by Unit then name. Fill the Unit cell only on each Unit's first row.
    - Resident columns: the residents attached to that consultant at any time in the month, joined by ` / `.
    - Other non-resident Grades in the Unit, e.g. Assistant Consultants, which have no Attachment link: list them in the Unit's **first** row, joined by ` / `.
- **Libraries** (free, checked 2026-09-28):
  - PDF: `pdfmake` 0.3.x (MIT), declarative tables, with its bundled Roboto font (English).
    - **Check the 0.3 browser API in its README before coding.** The expected shape is `import pdfMake from 'pdfmake/build/pdfmake'`, `import * as vfs from 'pdfmake/build/vfs_fonts'`, then `pdfMake.addVirtualFileSystem(vfs)` and `pdfMake.createPdf(doc).download(name)`.
    - If the README shows a different call, follow the README and note it in your report.
  - Excel: `exceljs` 4.4 (MIT), already a dependency since plan 005.
  - HTML: string templating. **No libraries, no external requests.**
- **Round trip**: plan 007's `parseRotaGrid` reads the department layout. An Excel file exported here must import back to the same Calls. That is this plan's strongest test.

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
- `apps/web/package.json`: add `pdfmake@^0.3.11`, plus `@types/pdfmake` if published for 0.3.
- `apps/web/src/features/export/**`: new.
- `apps/web/src/pages/RotaPage.tsx`: add a "Share" section.
- `apps/web/src/pages/SettingsPage.tsx`: add an "Export layout" section.
- `apps/web/src/i18n/en.ts`
- `apps/web/e2e/exports.spec.ts`

**Out of scope**: calendar links and online links (a later, online phase); engine code; state types; any import code.

## Git workflow

Branch `advisor/012-exports` from HEAD. Commit per step, with `Co-Authored-By: Claude <noreply@anthropic.com>`. No push or merge.
Before your first commit, record `BASE=$(git rev-parse HEAD)`. Every scope check below compares against it: `git diff --name-only $BASE...HEAD` (committed) plus `git status --short` (uncommitted).

## Steps

### Step 1: One export model for all three formats

`features/export/model.ts`:

```ts
export interface ExportModel {
  draft: boolean;
  revisionLabel?: string; revisionDate?: string;          // DD/MM/YYYY
  organisation: string; title: string; monthTitle: string; // "MAY 2026"
  slotNames: string[];
  rows: { date: ISODate; dateLabel: string /* 12-May-26 */; day: string /* Tuesday */; weekend: boolean; holiday?: string; cells: string[] }[];
  contacts: { heading: string; people: { name: string; phone?: string }[] }[];
  units: { header: string[]; rows: string[][] };
  signatures: { name: string; title: string }[];
}
export function buildExportModel(record: DepartmentRecord, month: MonthKey, opts: { includePhones: boolean }): ExportModel;
export function exportFileName(record: DepartmentRecord, month: MonthKey, ext: 'pdf' | 'xlsx' | 'html'): string; // e.g. general-surgery-2026-05-1st-revise.pdf, or …-draft.pdf
```

- **Contacts**: every Doctor active on any day of the month (`activeFrom` and `activeTo` compared with the month). Group by Grade in `dept.grades` order and sort by name. Include `phone` only when `includePhones`.
- **Units**: as in "Current state".
- **Dates**: `dateLabel` uses English month abbreviations and a 2-digit year. Weekday names come from `WEEKDAY_NAMES` (engine export).

**Verify**: covered by the Step 5 tests.

### Step 2: PDF

`features/export/pdf.ts` → `exportPdf(model): Promise<void>`. Keep `buildPdfDefinition(model): TDocumentDefinitions` a **separate pure function** so it can be tested.

- Page A4 landscape, margins of 20.
- The header row is three columns: the Revision label and date on the left, the three title lines in the centre (bold, 10–12 pt), and an empty column on the right.
- The body is two columns:
  - **Left** (about 60% width): the main table, 7 pt, with a header background, weekend rows shaded light grey and Holiday rows tinted with the Holiday name after the day.
  - **Right**: the contact tables per Grade, then the Units table.
- A signatures row at the bottom.
- `draft` puts a light diagonal "DRAFT" watermark on the page (pdfmake `watermark`).
- The whole month must fit on **one page** for 31 days × up to 8 Slots. Reduce the font to 6 pt when `slotNames.length > 6`.

### Step 3: Excel

`features/export/excel.ts` → `exportExcel(model): Promise<void>`, with a pure `buildWorkbook(model): ExcelJS.Workbook`.

- One sheet, named like `May 2026`, laid out **like the department's own sheet** so that plan 007's importer can read it back:
  - Row 1: the Revision label and date in A1 (e.g. `1st revise 04/05/2026`, or `DRAFT`).
  - Rows 2–4: organisation, title and month, each merged across the main table's columns.
  - Then a header row with `Date`, `Day` and the Slot names.
  - Then one row per date. **Write the date as a real Excel date** with number format `d-mmm-yy`.
  - Leave two empty columns to the right of the main table. Then the contact list, as a `NAME` / `MOBILE` header pair per column pair, with Grade headings as rows. Then a `Units distribution` block with the header `Units | Consultant | …` (Grade names).
  - At the bottom: the signatures, and a note cell: "Exported from Rota. Changes made here are not seen by the app. Edit in the app to keep fairness and history right."
- Column widths come from the longest text. Freeze the header row. Weekend rows get a light fill.
- Download via `workbook.xlsx.writeBuffer()` → Blob.

### Step 4: Read-only page file

`features/export/html.ts` → `buildHtmlPage(model): string` and `exportHtml(model)`.

- A **single self-contained HTML file**: inline `<style>` and a small inline `<script>`, and **no external URLs of any kind**.
- `<html lang="en" dir="ltr">` and the viewport meta. **Escape every text value** with a `escapeHtml` helper.
- Contents:
  - The title lines, the Revision label and date, and a DRAFT banner if `draft`.
  - A search box "Find my Calls" that filters the table rows to the typed name, case-insensitive, and highlights matching cells.
  - The main table in a horizontally scrollable wrapper, with a sticky date column.
  - A "By doctor" list: each Doctor with their dates and Slots.
  - Contacts, **only if** the model has phones.
  - The footer: "Read-only copy generated {timestamp}. Works offline."
- CSS uses logical properties only (`inset-inline-start`, `padding-inline`, …), so a future Arabic page only needs `dir="rtl"`.

### Step 5: Screens and tests

**Screens:**
- **`RotaPage`**: a "Share" section with three buttons: PDF, Excel and "Page for WhatsApp". Before a month is published, the buttons carry a "DRAFT" note. The PDF uses `includePhonesInPdf`; the HTML uses `includePhonesInHtml`.
- **`SettingsPage` "Export layout"**: edit the organisation, the title, the signatures (add, remove, reorder name/title pairs) and the two phone toggles. The HTML toggle has the helper "The page file can be forwarded to anyone, so phones are off by default."

**Unit tests** in `features/export/*.test.ts`:
- `model.test.ts`:
  - Slot order is kept.
  - `12-May-26` / `Tuesday` for 2026-05-12.
  - Contacts are grouped in Grade order, and phones are omitted when `includePhones` is false.
  - Units rows: a consultant with two attached juniors gives `A / B`, and an Assistant Consultant appears in the Unit's first row.
  - The DRAFT filename suffix when unpublished, and `1st-revise` after one Revision.
- `pdf.test.ts`: `buildPdfDefinition` puts the landscape orientation and watermark in the right places, the main table body has `rows.length + 1` rows, and the signatures appear.
- `excel.test.ts`:
  - `buildWorkbook` → `writeBuffer` → load it again with ExcelJS → the date cells are real dates, and the header row holds the Slot names.
  - **The round trip**: build the grid from the workbook with plan 005's `readTableFile`, pass it to plan 007's `parseRotaGrid`, and get the same rows and names as the model.
- `html.test.ts`:
  - Contains no `http://`, `https://` or `src=`.
  - A name containing `<script>` is escaped.
  - Without phones, no phone number string appears.
  - `dir="ltr"` is present.

**E2E** `apps/web/e2e/exports.spec.ts`:
1. Seed with `seedSample(page)` from `e2e/helpers/seed.ts` (plan 002), generate, and publish.
2. Click each export and wait for the download.
3. The PDF starts with `%PDF`, the Excel file is a zip (starts with `PK`), and the HTML file contains the month title and no `https://`.

**Verify**: `npm test -w @rota/web && npm run e2e -w @rota/web` → all pass.

## Test plan

As in Step 5. The Excel round trip ties the exporter to the importer, so "their own layout" stays true in both directions.

## Done criteria

- [ ] `npm run typecheck && npm test` → exit 0.
- [ ] `npm run e2e -w @rota/web` → all pass.
- [ ] `npm run lint:rtl -w @rota/web` → exit 0.
- [ ] `grep -rnE "https?://" apps/web/src/features/export/html.ts` → no matches.
- [ ] `git diff --name-only $BASE...HEAD` and `git status --short` list only in-scope paths.

## STOP conditions

- pdfmake 0.3's browser or font API differs from the README, and the fonts cannot be loaded without a network request. Report it; do not load fonts from a CDN.
- The Excel round trip fails because `parseRotaGrid` cannot read the exported layout. Report the smallest failing grid; do not change the importer in this plan.
- A 31-day, 8-Slot month does not fit on one PDF page even at 6 pt. Report the size; the layout decision goes back to the product owner.

## Maintenance notes

- The export model is shared by all three formats. Layout tweaks for one format belong in its renderer, not the model.
- For Arabic later: the HTML page is already logical-CSS. The PDF will need an Arabic font and pdfmake's RTL options, or a switch to printing the HTML page; decide then.
- If the department's layout changes (new columns, a different contact grouping), update both `buildWorkbook` and the round-trip test together.
