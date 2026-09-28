# Plan 008: The existing-rota import also reads text PDFs, using the same parser and review as Excel

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `test -f apps/web/src/import/rota/parse.ts && grep -q "export function parseRotaGrid" apps/web/src/import/rota/parse.ts && test -f apps/web/src/features/import-rota/ImportRotaWizard.tsx && echo OK`

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: MED (PDF text positions are irregular)
- **Depends on**: plans/007-import-existing-rota-excel.md
- **Category**: direction
- **Planned at**: commit `PLANNED_AT`, 2026-09-28

## Project brief (read first)

Rota is a monthly on-call scheduling product for hospital departments. **Phase 1** is a local-only web app, `apps/web`: React 19, Vite, Tailwind v4, zustand and IndexedDB. Constraints:

- **Free building blocks only.** There is no paid or cloud AI reader; the product owner ruled that out.
- English, but right-to-left-ready.
- No patient data.

Use `CONTEXT.md` vocabulary. The spec is `docs/spec.md`.

**Conventions (follow them):**
- Text goes through `t()`.
- Logical CSS only (`npm run lint:rtl -w @rota/web`).
- UI primitives come from `apps/web/src/ui`.

## Why this matters

Many departments circulate their rota as a PDF exported from Excel. The spec (§2) says: "On the web this reads **Excel and text PDFs**. Reading photos and scans is **exclusive to the Apple app**." So scanned PDFs, which contain no text, must be refused with a clear message, not guessed at.

Plan 007 built `parseRotaGrid(grid, extraLines)`, which turns a grid of cell strings into a `ParsedRota`. This plan turns a PDF into that same grid. Nothing downstream changes.

## Current state

- `apps/web/src/import/rota/parse.ts` (plan 007) exports `parseRotaGrid(grid: string[][], extraLines?: { top: string[]; bottom: string[] }): ParsedRota`. It finds the header row (a `Date` cell followed by `Day`), the slot columns after it, data rows by date, and `NAME`/`MOBILE` contact blocks and a `Units`/`Consultant` table **anywhere in the grid**. So the PDF grid must place side tables in columns to the **right** of the main table, in reading order, as in the Excel layout.
- `ImportRotaWizard.tsx` (plan 007) accepts `.xlsx`. This plan enables `.pdf`.
- **Real PDF geometry.** Measured on the department's real May 2026 PDF: landscape; y grows downward in the measurements below (pdftotext coordinates).
  - **Main table columns**: Date words start near x = 24; Day near x = 77; Consultant x ≈ 130–145; Assistant Consultant x ≈ 173–195; Senior x ≈ 225–250; Junior ward x ≈ 276–305; Junior ER x ≈ 324–352. The empty PHC columns follow. The contact list and Units table sit further right.
  - **The header is three lines.** `Assitant` sits on the line **above** the `Date Day Consultant … Senior Jonior ward Jonior ER PHC PHC Resident` line, and its second word `Consultant` sits on the line **below**. Together they are the one header cell "Assitant Consultant". The same upper line carries `NAME MOBILE NAME MOBILE NAME MOBILE`, and the lower line carries `CONSULTANT SPECIALISTS` (contact-list headers).
  - **Rows are not always on one baseline.** On 31 May, `31-May-26`/`Sunday` are at y = 488.2, while that row's names `Fawzi Hazim Naji Irfan …` are at y = **492.4**, about 4 pt lower, because the side table beside it wraps. A naive "same y" grouping loses the whole row. **This exact bug happened once in this project and was only caught later.** Rows must be anchored on the date cells.
  - **Wrapped cells in the side table**: `Fawwaz /` then `Jumana` on the next line, and `F. Gharbi /` then `Irfan`. A cell ending in `/` continues on the next line in the same column.
  - **Top-left**: `1st revise` and `04/05/2026`. **Top-centre**: `DAMMAM HEALTH NETWORK`, `GENERAL SURGERY ROTA`, `MAY 2026`. **Bottom**: signature name and title pairs.
- **Library**: `pdfjs-dist` 6.3 (Apache-2.0). In the browser it needs its worker:
  ```ts
  import * as pdfjs from 'pdfjs-dist';
  import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  ```
  In Vitest (Node), import `pdfjs-dist/legacy/build/pdf.mjs` instead.
  - `page.getTextContent()` returns items `{ str, transform: [a, b, c, d, e, f], width, height }`.
  - Here x = `e` and y = `f`, measured from the **bottom** of the page, so convert to top-based with `pageHeight − f`.
- **Test PDFs** are generated in tests with `pdf-lib` (MIT, dev only), which draws text at exact coordinates. No real PDF is committed.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Install | `npm install` | exit 0 |
| Typecheck | `npm run typecheck` | exit 0 |
| Unit tests | `npm test -w @rota/web` | all pass |
| E2E | `npm run e2e -w @rota/web` | all pass |

## Scope

**In scope:**
- `apps/web/package.json`: add `pdfjs-dist@^6.3.289`, and dev dependency `pdf-lib@^1`.
- `apps/web/src/import/rota/pdf.ts`, `pdfjsBrowser.ts`, `pdfGrid.ts` and their tests (new).
- `apps/web/src/features/import-rota/ImportRotaWizard.tsx`: accept `.pdf` and route it to the new reader.
- `apps/web/src/i18n/en.ts`
- `apps/web/e2e/import-rota-pdf.spec.ts`

**Out of scope**: `parseRotaGrid` (plan 007). If PDFs seem to need parser changes, STOP and report which input breaks it. Also out: OCR of any kind; engine code.

## Git workflow

Branch `advisor/008-import-rota-pdf` from HEAD. Commit per step, with `Co-Authored-By: Claude <noreply@anthropic.com>`. No push or merge.
Before your first commit, record `BASE=$(git rev-parse HEAD)`. Every scope check below compares against it: `git diff --name-only $BASE...HEAD` (committed) plus `git status --short` (uncommitted).

## Steps

### Step 1: Pure gridifier (text items → grid)

`import/rota/pdfGrid.ts`:

```ts
export interface TextItem { text: string; x: number; y: number; width: number; height: number } // y from top
export function itemsToGrid(items: TextItem[], pageWidth: number): { grid: string[][]; top: string[]; bottom: string[] };
```

The algorithm:

1. **Cells.** Group items into lines, where items are on one line when their y differs by ≤ 0.35 × median height. Within a line, sort by x. Merge neighbours into one cell when `next.x − (prev.x + prev.width) < 0.9 × median height`, joining with a space. Each cell keeps `{ text, x0, x1, y }`.
2. **Header.** Find the line containing a cell `/^date$/i` and, to its right, `/^day$/i`. That is the header line, `yH`.
   - The **main region** runs from the Date cell's x0 up to the x0 of the first `NAME` cell found within ±2 line heights of `yH`, or up to the page width if there is none.
   - For every main-region cell on the header line, append the text of main-region cells on the lines directly above and below (within 1.6 line heights) **whose x-ranges overlap it**. The line above goes first. This builds `Assitant Consultant`.
   - Header anchors are the merged header cells, each with centre x.
3. **Date rows.** Every main-region line **below** the header whose first cell parses as a date (`D-Mon-YY`, `DD/MM/YYYY`, `YYYY-MM-DD`) is a **row anchor**. Row *k* owns every main-region cell whose y lies in `[anchor_k.y − 0.5·h, anchor_{k+1}.y − 0.5·h)`. The last row runs to `anchor.y + 2.5·h`.
   - Assign each owned cell to the header anchor with the nearest centre x. If two cells land in one column, join them with a space.
   - **This is what keeps the 31 May names, 4 pt lower, in the 31 May row.**
4. **Side region** (cells right of the main region).
   - Cluster the side cells' x0 values into columns: sort them, and start a new column when the gap is greater than 3 × median height.
   - Build side rows line by line in y order.
   - **Continuation join**: if a side cell's text ends with `/`, append the text of the next line's cell in the same side column, within 1.6 line heights, and remove that cell from its own line.
5. **Assemble the grid.** Emit one grid row per y-line in top-to-bottom order.
   - Main-region columns come first. The header row gets the merged header texts, and date rows get `[date, day, …names]`.
   - Then one empty separator column.
   - Then the side columns.
   - Lines that only held header fragments (the lines above and below the header) keep only their side cells.
6. **Top and bottom lines.** Full-line texts above the header band go in `top`. Lines below the last table content, where no side or main cells follow, go in `bottom`.

**Verify**: covered by Step 3's tests.

### Step 2: PDF reader and wizard wiring

`import/rota/pdf.ts`:

```ts
/** `pdfjs` is injectable so Node tests can pass the legacy build; the browser passes nothing and gets the default. */
export async function readPdfText(data: ArrayBuffer, pdfjs?: PdfjsLike): Promise<{ pages: { items: TextItem[]; width: number; height: number }[] }>;
export async function readRotaPdf(file: File, pdfjs?: PdfjsLike): Promise<ParsedRota[]>;   // one per page that contains a header row
```

- It converts pdf.js items: `x = transform[4]`, `y = pageHeight − transform[5] − height`, `height = item.height || Math.hypot(transform[2], transform[3])`.
- **If the total text over all pages is fewer than 20 characters**, throw `Error(t('importRota.scannedPdf'))`: "This PDF has no text in it, probably a scan. Scans can be read by the Apple app; on the web, please use the Excel file."
- Pages without a header row are skipped.

Wizard: accept `.pdf` in the file picker and call `readRotaPdf`. Everything after that is plan 007's review flow.

**Verify**: `npm run typecheck -w @rota/web` → exit 0.

### Step 3: Tests

**`import/rota/pdfGrid.test.ts`**: hand-built `TextItem[]` reproducing the geometry above with made-up names:
- A three-line header produces the header cell `Assitant Consultant`.
- A row whose names sit 4 pt below its date still lands in that date's row. Use the real numbers: date y = 488.2 and names y = 492.4, height about 6.1.
- `Fawwaz /` plus `Jumana` on the next line gives one side cell, `Fawwaz / Jumana`.
- The NAME/MOBILE headers end up in side columns to the right of the main table.
- `top` contains `1st revise`, and `bottom` contains the signature lines.

**`import/rota/pdf.test.ts`** (Node, legacy pdf.js). The first line of the file is `// @vitest-environment node`. The test imports `* as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'` and passes it to `readPdfText(await bytes, pdfjs)`. The default browser import (with its worker) lives in a separate module, `import/rota/pdfjsBrowser.ts`, so Node never loads it.
1. Generate a PDF in the test with `pdf-lib`: landscape A4, draw the header lines, a 5-day table, a contact block and a units block at the coordinates above, using made-up names and `05000000xx` numbers. **Offset one row's names 4 pt below its date.**
2. Run `readRotaPdf` on it.
3. Expect 5 rows with all names present (including the offset row), a slot header `Assitant Consultant` with hint `assistant`, and a revision label `1st revise`.

A second generated PDF with **no text**, just a drawn rectangle, must reject with the "scan" message.

**E2E** `apps/web/e2e/import-rota-pdf.spec.ts`:
1. Upload the generated PDF in the import wizard.
2. Accept the defaults.
3. Expect 5 Slots and the imported month.

**Verify**: `npm test -w @rota/web && npm run e2e -w @rota/web` → all pass.

### Step 4 (manual, optional, on the product owner's machine only)

If `/Users/Fawwaz/Downloads/5- DMC-GS-MAY 2026#1st revise-1.pdf` and `/Users/Fawwaz/Downloads/6- DMC-GS-JUNE 2026#1st revise.pdf` exist, import each one in the dev server and report **counts only**:
- May: 31 rows, and **155 Calls**, because 31 May has names.
- June: 30 rows and 150 Calls.
- Revision label `1st revise` for both.
- 2 signatures.

Do not copy the files or their contents into the repo or your report.

## Test plan

As in Step 3. The pure gridifier gets the real-geometry cases. The integration test proves pdf.js works end to end in Node. The E2E test proves the browser worker set-up.

## Done criteria

- [ ] `npm run typecheck && npm test` → exit 0.
- [ ] `npm run e2e -w @rota/web` → all pass.
- [ ] `npm run lint:rtl -w @rota/web` → exit 0.
- [ ] `git ls-files | grep -iE "\.pdf$"` → no matches.
- [ ] `git diff --name-only $BASE...HEAD -- apps/web/src/import/rota/parse.ts` → no output (the parser is untouched).
- [ ] `git diff --name-only $BASE...HEAD` and `git status --short` list only in-scope paths.

## STOP conditions

- The pdf.js worker cannot be loaded by Vite with `?url`. Report the error. The fallback of disabling the worker makes large PDFs freeze the page, so it needs a reviewer's decision.
- `parseRotaGrid` cannot handle the PDF grid without changes. Report the smallest grid that fails.
- The offset-row test fails with the date-anchored assignment. Do not loosen it to "same y"; report.

## Maintenance notes

- The thresholds (0.35, 0.9, 1.6, 3 × median height) come from one real department's PDF. When new departments' PDFs fail, add their geometry as a test case before tuning.
- Scans and photos are deliberately out of scope on the web. The Apple app will use Vision's table reader (spec §2).
