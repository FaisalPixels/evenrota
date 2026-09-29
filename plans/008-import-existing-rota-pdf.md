# Plan 008 — The existing-rota import also reads text PDFs, using the same parser and review as Excel

> **Builder instructions:** `plans/EXECUTOR-PROMPT.md` governs. Branch
> `plan/008-import-rota-pdf` from `phase-1`; the planner verifies and merges. Run every verify
> command before moving on. STOP conditions go to the planner for the product owner.
>
> **Drift check (run first):** `test -f apps/web/src/import/rota/parse.ts && grep -q "export function parseRotaGrid" apps/web/src/import/rota/parse.ts && grep -q "repairXlsxMerges" apps/web/src/import/table.ts && test -f apps/web/src/features/import-rota/ImportRotaWizard.tsx && grep -q '"check:privacy"' package.json && echo OK`
>
> If `repairXlsxMerges` or the privacy gate are missing, plan 017 has not merged — STOP.

## Status

- **Priority:** P2
- **Effort:** M
- **Risk:** MED (PDF text positions are irregular; font substitution needs proof)
- **Depends on:** plans 007 and **017** (repaired reader, nullable-month `ParsedRota`, per-file
  errors, spill warnings, explicit month replacement, privacy gate; `pdfjs-dist` already
  declared for 017's Node extractor — promote it to a runtime dependency here)
- **Category:** direction
- **Planned at:** commit `2fd267e`; refreshed 2026-09-29 by the planner against `phase-1`.

## Project brief (read first)

Rota is a monthly on-call scheduling product for hospital departments. **Phase 1** is a
local-only web app, `apps/web`: React 19, Vite, Tailwind v4, zustand and IndexedDB.

- **Free building blocks only** (MIT / Apache-2.0 / BSD / ISC / MPL). No paid or cloud AI reader;
  the product owner ruled that out.
- English, but right-to-left-ready: `t()`, logical CSS, `npm run lint:rtl -w @rota/web`.
- No patient data. Test data invented (`05000000xx`).
- Use `CONTEXT.md` vocabulary; spec is `docs/spec.md`.

## Why this matters

Many departments circulate their rota as a PDF exported from Excel. Spec §2: the web reads
**Excel and text PDFs**; photos and scans are exclusive to the Apple app. Scanned PDFs contain
no text and must be refused with a clear message, never guessed at.

Plan 007 (now 017-repaired) has `parseRotaGrid(grid, extraLines)` turning a grid into a
`ParsedRota`. This plan turns a PDF into that same grid. **The shared parser stays untouched.**

## Current state (verified 2026-09-29)

- `apps/web/src/import/rota/parse.ts` exports `parseRotaGrid(grid: string[][], extraLines?:
  { top: string[]; bottom: string[] }): ParsedRota` with `month: MonthKey | null` (017 F8).
  It finds the header row (`Date` followed by `Day`), slot columns after it, date rows **from
  the Date header's column** (017 F6), `NAME`/`MOBILE` contact blocks and a
  `Units`/`Consultant` table anywhere in the grid. The PDF grid must place side tables in
  columns to the **right** of the main table, in reading order, as in the Excel layout.
- `ImportRotaWizard.tsx` accepts `.xlsx` with per-file errors (017 F1), nullable-month
  narrowing, per-file spill warnings (F5) and explicit month replacement (F4). This plan adds
  `.pdf` routing through the same flow.
- The wizard's file reader is async/lazy (`readTableFile`); the PDF reader must be too.

**Real PDF geometry** (measured on the department's real May 2026 PDF; landscape; y downward):
- Main table columns: Date words near x = 24; Day near x = 77; Consultant x ≈ 130–145;
  Assistant Consultant x ≈ 173–195; Senior x ≈ 225–250; Junior ward x ≈ 276–305; Junior ER
  x ≈ 324–352; empty PHC columns follow; contact list and Units table sit further right.
- **The header is three lines.** `Assitant` sits on the line **above** the
  `Date Day Consultant … Senior Jonior ward Jonior ER PHC PHC Resident` line, `Consultant` on
  the line **below**; together they form the one header cell "Assitant Consultant". The upper
  line also carries `NAME MOBILE …` (contact headers), the lower line `CONSULTANT SPECIALISTS`.
- **Rows are not on one baseline.** On 31 May the date words sit at y = 488.2 while that row's
  names are at y = **492.4** (≈ 4 pt lower) because the side table beside it wraps. A naive
  same-y grouping loses the whole row — including the month's last day. **Rows are
  date-anchored logical rows, not one row per text baseline.**
- **Wrapped side cells:** `Fawwaz /` then `Jumana` on the next line; `F. Gharbi /` then
  `Irfan`. A cell ending in `/` continues on the next line in the same column. (Names here
  are illustrative shapes; real values never enter this repo.)
- Top-left: `1st revise` and `04/05/2026`. Top-centre: network/department/month lines.
  Bottom: signature name and title pairs.

## Commands

| Purpose | Command | Expected |
|---|---|---|
| Typecheck | `npm run typecheck` | exit 0 |
| Unit tests | `npm test -w @rota/web` | all pass |
| E2E | `npm run e2e -w @rota/web` | all pass (one server, port 4173) |
| Build | `npm run build -w @rota/web` | exit 0, no new warnings; record chunk sizes |
| Privacy | `npm run check:privacy` | exit 0 |

## Scope

**In scope:**
- `apps/web/package.json`: promote `pdfjs-dist@6.3.289` (declared by 017 as a devDependency for
  the Node extractor) to a runtime dependency; add dev-only `pdf-lib` for generated test PDFs.
  Verify the installed API during implementation (the 6.x API differs from older guides).
- new `apps/web/src/import/rota/{pdfGrid,pdf,pdfjsBrowser}.ts` + tests
- bundled PDF.js assets under `apps/web/src/import/rota/` or `apps/web/public/` (worker + the
  licensed font files + checksums/licence notes), lazily loaded
- `apps/web/src/features/import-rota/ImportRotaWizard.tsx`: accept `.pdf`
- `apps/web/src/i18n/en.ts`
- `apps/web/e2e/import-rota-pdf.spec.ts`

**Out of scope:** `parseRotaGrid` (if the PDF grid seems to need parser changes, STOP with the
smallest failing grid); OCR of any kind; engine code; plan text except this file.

## Steps

### Step 1: Pure gridifier (text items → grid)

`import/rota/pdfGrid.ts`:

```ts
export interface TextItem { text: string; x: number; y: number; width: number; height: number } // y from page top
export function itemsToGrid(items: TextItem[], pageWidth: number): { grid: string[][]; top: string[]; bottom: string[] };
```

1. **Cells.** Group items into lines (same line when y differs ≤ 0.35 × median height). Sort by
   x; merge neighbours when `next.x − (prev.x + prev.width) < 0.9 × median height`, joining with
   a space. Each cell keeps `{ text, x0, x1, y }`.
2. **Header.** Find the line with a `/^date$/i` cell and, to its right, `/^day$/i`. That is the
   header line, `yH`. The **main region** runs from the Date cell's x0 to the x0 of the first
   `NAME` cell within ±2 line heights of `yH` (or the page width). For every main-region cell on
   the header line, append main-region cells on the lines directly above and below (within
   1.6 line heights) whose x-ranges overlap it — line above first. This builds
   "Assitant Consultant". Header anchors are the merged header cells with centre x.
3. **Date rows (logical rows).** Every main-region line below the header whose first cell parses
   as a date (`D-Mon-YY`, `DD/MM/YYYY`, `YYYY-MM-DD`) is a **row anchor**. Row *k* owns every
   main-region cell whose y lies in `[anchor_k.y − 0.5·h, anchor_{k+1}.y − 0.5·h)`; the last row
   runs to `anchor.y + 2.5·h`. Assign owned cells to the header anchor with the nearest centre
   x; two cells in one column join with a space. **This is what keeps the 31 May names, 4 pt
   below their date, in the 31 May row — including the month's last day.**
4. **Side region.** Cluster side cells' x0 values into columns (new column when the gap exceeds
   3 × median height). Build side rows line by line in y order. **Continuation join:** a side
   cell ending in `/` appends the next line's cell in the same side column (within 1.6 line
   heights) and that cell is removed from its own line.
5. **Assemble.** One grid row per y-line, top to bottom. Main-region columns first (header row
   gets merged header texts; date rows get `[date, day, …names]`), then one empty separator
   column, then the side columns. Lines that only held header fragments keep only side cells.
6. **Top/bottom.** Full-line texts above the header band go to `top`; lines below the last table
   content go to `bottom`. The parser reads revision label/date from `top` and signature
   name/title pairs from `bottom` (existing `readHeaderLines`/`readSignatures`).

**Verify:** Step 3's tests.

### Step 2: PDF reader, fonts and wizard wiring

`import/rota/pdf.ts`:

```ts
/** `pdfjs` is injectable so Node tests/private tools pass the legacy build; the browser passes nothing. */
export async function readPdfText(data: ArrayBuffer, pdfjs?: PdfjsLike): Promise<{ pages: { items: TextItem[]; width: number; height: number }[] }>;
export async function readRotaPdf(file: File, pdfjs?: PdfjsLike): Promise<ParsedRota[]>;   // one per page with a header row
```

- Convert pdf.js items to page-top coordinates: `x = transform[4]`,
  `y = pageHeight − transform[5] − height`, `height = item.height || Math.hypot(transform[2], transform[3])`.
- **If the total text over all pages is fewer than 20 characters**, throw
  `Error(t('importRota.scannedPdf'))`. No OCR, no silent empty import.
- Pages without a header row are skipped. Results feed the wizard's existing pipeline: nullable
  month narrowing, per-file errors, spill warnings and explicit month replacement all apply
  unchanged.

`import/rota/pdfjsBrowser.ts` (lazy, browser-only):
- `import * as pdfjs from 'pdfjs-dist'` plus
  `import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'`;
  `pdfjs.GlobalWorkerOptions.workerSrc = workerUrl`. **Never disable the worker** to hide a
  bundling problem.
- Bundle assets locally via Vite; resolve no CDN/remote URL. Asset loads are app-local; no data
  or service network calls. Prove it with build output and browser request evidence.
- **Fonts — do not blindly copy `standard_fonts/`.** The pinned release's Liberation fonts are
  GPL-2 with a font exception — outside §2. Keep the permitted BSD-licensed Foxit licence files
  and vendor the four FoxitSans faces from Mozilla's archived pdfjs-dist font set
  (commit `7b877584ca3b23b47f0be0a83140e3c199853ec8/standard_fonts`), recording licence and
  checksums. Use PDF.js's supported binary-asset factory (`BinaryDataFactory`,
  `useWorkerFetch: false` in the documented current API) to map the four LiberationSans
  requests to the bundled BSD sans faces. Do not patch library source; do not ship Liberation
  bytes. **[INFERENCE]** Cross-version substitution compatibility needs the builder's
  generated-font and real-text extraction smoke before this adapter is accepted. If the
  supported factory cannot supply equivalent extraction, **STOP to the owner with that
  evidence**; never waive §2 or silently omit fonts. Bundle auxiliary assets only when text
  extraction requires them and their licences pass §2. Reuse the same permitted-asset policy in
  017's Node extraction.

Wizard: accept `.pdf` in the picker (accept attribute and error text) and call `readRotaPdf`
lazily; everything after is the existing review flow.

**Verify:** `npm run typecheck -w @rota/web` → exit 0.

### Step 3: Tests

**`pdfGrid.test.ts`** — hand-built `TextItem[]` with made-up names reproducing the geometry:
three-line header merges to `Assitant Consultant`; a row whose names sit 4 pt below its date
(y = 488.2 vs 492.4, height ≈ 6.1) lands in that date's row; `X /` + next-line continuation
joins into one side cell; NAME/MOBILE headers become side columns right of the main table and
are never taken for Slots; `top` contains the revision label; `bottom` contains signature lines.

**`pdf.test.ts`** (Node; first line `// @vitest-environment node`): import
`pdfjs-dist/legacy/build/pdf.mjs` and pass it to `readPdfText`. The browser import lives only in
`pdfjsBrowser.ts`, which Node never loads.
1. Generate a PDF with `pdf-lib`: landscape A4; header lines; a 5-day table; contact and Units
   blocks at the coordinates above; made-up names and `05000000xx` numbers; **offset one row's
   names 4 pt below its date.**
2. `readRotaPdf` on it → 5 rows with all names present (offset row included), slot header
   `Assitant Consultant` with hint `assistant`, revision label `1st revise`, revision ISO date,
   and two signature pairs surviving through the wizard's Confirm.
3. A generated textless PDF (drawn rectangle only) rejects with the scan message.

**E2E** `apps/web/e2e/import-rota-pdf.spec.ts`: upload the generated PDF in the wizard, accept
defaults, expect the imported month — and assert the actual worker/font asset paths load from
the app origin with **no external requests** (request log), in Chromium **and** WebKit.

**Verify:** `npm test -w @rota/web && npm run e2e -w @rota/web` → all pass.

### Step 4: Real files (gate e — required on this machine, counts only)

Import the owner's real May and June PDFs through the actual wizard:

- May: **31 dates, 155 Calls** (31 May has names — inspect the final May day explicitly).
- June: **30 dates, 150 Calls**.
- Revision label `1st revise` and its date parsed for both; two signature pairs each.
- Compare **every Call** with `realCalls['2026-05']` / `['2026-06']` resolving identities through
  the ignored fixture mapping (017). Report counts only: identical / spelling-variant /
  different-person / missing. Extra, missing or different-person cells block acceptance.
- Nothing in the report may expose signature names or contact values.
- Missing owner inputs on this machine = **STOP**, not a skip.

## Done criteria

- [ ] `npm run typecheck && npm test` → exit 0.
- [ ] `npm run e2e -w @rota/web` → all pass, both browsers, no external requests.
- [ ] `npm run lint:rtl -w @rota/web` → exit 0.
- [ ] `npm run build -w @rota/web` → exit 0, no new warnings; PDF.js worker + fonts are lazy
      chunks; record raw/gzip sizes.
- [ ] `git ls-files | grep -iE "\.pdf$"` → no matches (no committed PDFs).
- [ ] `git diff --name-only $BASE...HEAD -- apps/web/src/import/rota/parse.ts` → empty.
- [ ] `npm run check:privacy` → exit 0 (gate f).
- [ ] Real-file Step 4 recorded, counts only.
- [ ] Scope check: only in-scope paths changed.

## Gates

| Gate | This plan |
|---|---|
| a — removal/zero | Not applicable — no removal/zero surface added; state the justification in the report. |
| b — Arabic | Parser/pipeline tests keep both Arabic digit families through date/phone matching paths that PDFs feed (`parseDateCell`, contact phones). |
| c — time zones | Revision-date parsing and month construction tests run under `TZ=America/New_York` and `TZ=Asia/Riyadh`. |
| d — build | Standard + lazy-chunk evidence for worker/fonts. |
| e — real files | Step 4, counts only. |
| f — privacy | `npm run check:privacy` exit 0; no real values in code, tests or report. |

## STOP conditions

- The pdf.js worker cannot be loaded by Vite with `?url`, or the binary-asset factory cannot map
  fonts without patching the library or shipping Liberation bytes.
- `parseRotaGrid` cannot handle the PDF grid without changes (report the smallest failing grid).
- The offset-row test cannot pass with date-anchored assignment (do not loosen to same-y).
- Real May/June PDFs or the ignored mapping are missing on this machine at gate-e time.
- Licence incompatibility in any bundled asset.

## Maintenance notes

- The thresholds (0.35, 0.9, 1.6, 3 × median height) come from one real department's PDF. New
  departments' PDFs become test cases before thresholds are tuned.
- Scans and photos are deliberately out of scope on the web (spec §2; the Apple app will use
  Vision's table reader).
