# Plan 012 — The Rota can be handed out as a PDF in the department's own layout, an editable Excel file, and a read-only page file for WhatsApp

> **Builder instructions:** `plans/EXECUTOR-PROMPT.md` governs. Branch
> `plan/012-exports` from `phase-1`; the planner verifies and merges.
>
> **Drift check (run first):** `test -f apps/web/src/features/publish/revisions.ts && grep -q "exportLayout" apps/web/src/state/types.ts && grep -q "includePhonesInPdf" apps/web/src/state/types.ts && test -f apps/web/src/import/rota/parse.ts && echo OK`
>
> (`includePhonesInPdf` must still exist — this plan is the one that removes it, with a schema
> migration.)

## Status

- **Priority:** P1
- **Effort:** L
- **Risk:** MED (one-page layout boundary; schema migration must really drop a field)
- **Depends on:** plans 011 (revision labels/latestCalls) and 007+017 (the round trip, F1
  merge repair, explicit month replacement)
- **Category:** direction
- **Planned at:** commit `2fd267e`; refreshed 2026-09-29 by the planner against `phase-1`.

## Project brief (read first)

Phase 1 is a local-only web app (`apps/web`: React 19, Vite, Tailwind v4, zustand, IndexedDB).
Free building blocks only (MIT/Apache-2.0/BSD/ISC/MPL); `t()` + logical CSS; no patient data —
doctors' phone numbers are personal data: follow the phone policy exactly. Use `CONTEXT.md`
vocabulary; spec §7. Selectors from `apps/web/src/state/selectors.ts`: `latestCalls(m)`,
`isPublished(m)`, `revisionLabel(n)`.

**Phone policy (owner, clean cutover for phase 1):** phones may appear **only** in the
self-contained HTML page file, **opt-in, off by default** (it can be forwarded anywhere). The
PDF and Excel exports are phone-free. `ExportLayout.includePhonesInPdf` is **removed** with a
schema migration; `includePhonesInHtml` stays as the single toggle.

## Why this matters

Spec §7: "A PDF in the department's own layout, with a contact list, the unit table, a
customisable signature section (names and titles) and the revision label." "An editable Excel
file. It is export only; changes are made in the app." "A read-only rota page file to send on
WhatsApp."

## Current state (verified 2026-09-29)

- **The department's real layout** (landscape, one page — structure to reproduce generically):
  top-left the revision label + date (`1st revise`, `04/05/2026` DD/MM/YYYY); top-centre three
  lines (`exportLayout.organisation`, `exportLayout.title`, month upper-case); main table
  `Date` (`12-May-26`), `Day`, then one column per Slot in `dept.slots` order; right-hand side
  a contact list grouped by Grade in `dept.grades` order (Name/Mobile pairs) and a
  "Units distribution" table (Unit label `record.unitLabel`, then one column per Grade in
  Grade order); bottom signature blocks (bold name over title, `exportLayout.signatures`).
- **Units rows:** one row per Doctor of the first non-resident Grade in each Unit, ordered by
  Unit then name, Unit cell filled only on the Unit's first row. Resident columns list the
  residents attached to that consultant at any time in the month, joined ` / `; other
  non-resident Grades in the Unit (no Attachment link) go in the Unit's first row, ` / `-joined.
- **Stored layout** (`apps/web/src/state/types.ts`): `SCHEMA_VERSION = 1`;
  `ExportLayout { organisation, title, signatures, includePhonesInPdf: boolean,
  includePhonesInHtml: boolean }`; `factory.defaultDepartmentRecordFields` sets
  `includePhonesInPdf: true`, `includePhonesInHtml: false`;
  `persistence.migrateDepartmentRecord` fills gaps by spreading defaults (unknown fields
  survive). Existing tests pin the PDF toggle (`factory.test.ts`) — obsolete incidental-default
  assertions to **delete**, not re-pin.
- **Libraries:** `exceljs` 4.4 (MIT, present). PDF: **pdfmake 0.3.11 (verified MIT)** with a
  **local** VFS and an Arabic-capable font (below) — check the 0.3 browser API in its README
  before coding: `import pdfMake from 'pdfmake/build/pdfmake'`, `import * as vfs from
  'pdfmake/build/vfs_fonts'`, `pdfMake.addVirtualFileSystem(vfs)` (+ `addFonts` per the
  documented API), `pdfMake.createPdf(doc).download(name)`. HTML: string templating, no
  libraries, no external requests.
- **Round trip:** plan 007's `readTableFile` → `parseRotaGrid` → `applyRotaImport` reads the
  department layout; an export must re-import to the same Calls. Since 017: re-importing an
  existing month requires the explicit `replaceExisting` tick; F1's merge repair runs on files
  with duplicate merge ranges.

## Commands

| Purpose | Command | Expected |
|---|---|---|
| Typecheck | `npm run typecheck` | exit 0 |
| Unit tests | `npm test -w @rota/web` | all pass |
| E2E | `npm run e2e -w @rota/web` | all pass (one server, port 4173) |
| RTL lint / build / privacy | standard | exit 0; no new warnings; record chunk sizes |

## Scope

**In scope:**
- `apps/web/package.json`: add `pdfmake@0.3.11` (licence-checked); vendor the Droid Naskh+Serif
  font files + licence notice + checksums under `apps/web/src/features/export/fonts/` (or
  `public/`, lazily loaded).
- `apps/web/src/features/export/**`: new (`model.ts`, `pdf.ts`, `excel.ts`, `html.ts`, tests).
- `apps/web/src/state/types.ts`, `factory.ts`, `persistence.ts`: schema v2 — remove
  `includePhonesInPdf` with an explicit reconstruction in the migration.
- `apps/web/src/pages/RotaPage.tsx` ("Share" section), `SettingsPage.tsx` ("Export layout").
- `apps/web/src/i18n/en.ts`; `apps/web/e2e/exports.spec.ts`.

**Out of scope:** calendar/online links (later phase); engine code; import code (the round trip
must work **without** import changes; parser problems → STOP with the smallest failing grid).

## Steps

### Step 1: Schema migration — remove `includePhonesInPdf` (clean cutover)

- `SCHEMA_VERSION` 1 → **2**. Delete the field from `ExportLayout`, from
  `defaultDepartmentRecordFields`, and from every tests/UI reference (LSP references first).
- **`migrateDepartmentRecord` must explicitly reconstruct** `exportLayout` — keeping
  `organisation`, `title`, `signatures` and `includePhonesInHtml`, **dropping**
  `includePhonesInPdf` from stored and restored data. Mere TypeScript removal is insufficient:
  the current migration spreads unknown fields, so a v1 document's PDF toggle would survive into
  v2.
- Tests: IndexedDB migration (a v1 record loads into v2 without the field) **and** backup
  migration (a v1 backup file restores without the field, everything else preserved).
- Delete the obsolete `factory.test.ts` assertion that pins `includePhonesInPdf: true`; keep
  meaningful defaults tests (`includePhonesInHtml: false`).

### Step 2: One export model for the phone-free formats

`features/export/model.ts`:

```ts
export interface ExportModel {          // phone-free: PDF and Excel
  draft: boolean;
  revisionLabel?: string; revisionDate?: string;          // DD/MM/YYYY
  organisation: string; title: string; monthTitle: string; // "MAY 2026"
  slotNames: string[];
  rows: { date: ISODate; dateLabel: string /* 12-May-26 */; day: string; weekend: boolean; holiday?: string; cells: string[] }[];
  contacts: { heading: string; people: { name: string }[] }[];
  units: { header: string[]; rows: string[][] };
  signatures: { name: string; title: string }[];
}
export interface HtmlExportModel extends ExportModel {  // the only model that may carry phones
  includePhones: boolean;
  contacts: { heading: string; people: { name: string; phone?: string }[] }[];
}
export function buildExportModel(record: DepartmentRecord, month: MonthKey): ExportModel;
export function buildHtmlExportModel(record: DepartmentRecord, month: MonthKey, opts: { includePhones: boolean }): HtmlExportModel;
export function exportFileName(record: DepartmentRecord, month: MonthKey, ext: 'pdf' | 'xlsx' | 'html'): string; // …-2026-05-1st-revise.pdf / …-draft.pdf
```

- **Calls come from `latestCalls(monthRecord)`** — the official newest Revision when published,
  otherwise the Draft; unpublished exports are visibly marked **DRAFT**. Never export
  unpublished edits as the official Rota.
- Contacts: every Doctor active on any day of the month (`activeFrom`/`activeTo` vs the month),
  grouped by Grade in `dept.grades` order, sorted by name. Phones **only** in
  `buildHtmlExportModel` when `includePhones`.
- `dateLabel` uses English month abbreviations and a 2-digit year; weekday names from
  `WEEKDAY_NAMES` (engine export). Preserve the revision label and its calendar date.

**Verify:** Step 6's tests.

### Step 3: PDF

`features/export/pdf.ts` → `exportPdf(model): Promise<void>` (async download);
`buildPdfDefinition(model): TDocumentDefinitions` stays a separate **pure** function.

- A4 landscape, margins 20. Header row: revision label + date left; the three title lines
  centre (bold 10–12 pt); empty right column. Body two columns: left (~60%) the main table,
  7 pt, header background, weekend shading, Holiday tint with the Holiday name after the day;
  right the per-Grade contact tables then the Units table. Signature row at the bottom.
- DRAFT: light diagonal watermark (pdfmake `watermark`).
- **Fonts:** vendor [Droid Naskh+Serif](https://github.com/lrkrol/Droid-Naskh-Serif)
  regular/bold at commit `c14bc100f007d467433c643958ca58f83fbd4311` — Apache-2.0 (record the
  licence file and checksums; documented coverage includes Arabic and Latin). Build a **local,
  lazy** VFS and register both `addVirtualFileSystem` and `addFonts` per the documented 0.3
  API. **No remote font fetch, no OFL substitution, and no default-font payload in the initial
  bundle** — pdfmake loads only when a PDF is exported.
- The whole month fits on **one page** at 31 days × 8 Slots, reducing to the existing minimum
  **6 pt** when `slotNames.length > 6`. **Acceptance inspects actual rendered output** (open
  the produced PDF), not just the definition object or the `%PDF` signature. **STOP** if the
  boundary cannot be met without changing acceptance.
- English UI remains phase-one scope, but **synthetic Arabic text must not render
  missing-glyph boxes** (test with invented Arabic strings).

### Step 4: Excel

`features/export/excel.ts` → `exportExcel(model): Promise<void>`; pure
`buildWorkbook(model): ExcelJS.Workbook`.

- One sheet named like `May 2026`, laid out **like the department's own sheet** so the importer
  reads it back: revision label + date in A1 (`1st revise 04/05/2026`, or `DRAFT`); rows 2–4
  organisation/title/month merged across the main table's columns; header row `Date`, `Day`,
  Slot names; one row per date with the date as a **real Excel date**, number format
  `d-mmm-yy`; two empty separator columns; then the contact list as `NAME`/`MOBILE` column
  pairs per Grade (Grade headings as rows) **with empty MOBILE values** (phone-free export);
  then a `Units distribution` block with a parser-compatible `Units | Consultant | …` header
  (Grade names); bottom: signatures in recognised name/title form and the export-only warning
  cell "Exported from Rota. Changes made here are not seen by the app…".
- Column widths from the longest text; frozen header row; weekend fill. Download via
  `workbook.xlsx.writeBuffer()` → Blob.

### Step 5: Read-only page file

`features/export/html.ts` → escaped pure `buildHtmlPage(model: HtmlExportModel): string` and
`exportHtml(model)`.

- One **self-contained** HTML file: inline `<style>`, small inline `<script>`, **no external
  assets or URLs of any kind**; `<html lang="en" dir="ltr">`; viewport meta; **escape every
  dynamic text value and attribute**.
- Title lines, revision label/date, DRAFT banner; "Find my Calls" search filtering rows by
  name (case-insensitive) with highlighting; main table in a horizontally scrollable wrapper
  with a sticky date column; "By doctor" list (dates and Slots per Doctor); contacts **only**
  when the model has phones; footer "Read-only copy generated {timestamp}. Works offline."
- Logical CSS properties only (`inset-inline-start`, `padding-inline`, …) so a future Arabic
  page needs only `dir="rtl"`.
- The Settings toggle carries the warning that forwarding the file shares any phones it
  contains.

### Step 6: Screens and tests

**Screens:** `RotaPage` "Share" section — PDF, Excel, "Page for WhatsApp", each with a DRAFT
note before publication; the PDF and Excel are always phone-free, the HTML follows
`includePhonesInHtml`. `SettingsPage` "Export layout": organisation, title, signatures
(add/remove/reorder name-title pairs) and the single HTML phone toggle with its helper text.

**Unit tests:**
- `model.test.ts`: Slot order kept; `12-May-26`/`Tuesday` for 2026-05-12; contacts grouped in
  Grade order; phones absent from `ExportModel`; Units `A / B` attachment rows and the
  Assistant-Consultant first-row rule; DRAFT/`1st-revise` filename suffixes; revision label and
  calendar date preserved.
- `pdf.test.ts`: `buildPdfDefinition` structure (landscape, watermark, table sizes,
  signatures) — layout acceptance is the rendered check below.
- `excel.test.ts`: real date cells and Slot headers after a `writeBuffer` → reload;
  **the round trip:** `writeBuffer → readTableFile → parseRotaGrid → applyRotaImport` (with
  017's `replaceExisting: true` where the month exists) reproduces the same Calls — compare
  Calls, not Draft/publication-state equality (re-import creates an imported Revision by
  design); plus a **duplicate-merge variant** of the generated workbook to exercise 017's F1
  repair on the round-trip path.
- `html.test.ts`: no `http(s)://` or `src=`; injection-shaped names render as text; phones
  absent when off and present when on; `dir="ltr"` present; timestamp footer.

**E2E `apps/web/e2e/exports.spec.ts`** (Chromium + WebKit): seed, generate, publish; click each
export and capture the download; **open the downloaded HTML file itself with the network
blocked** (it works offline); the PDF is a real document and the workbook a real zip.
Settings: removing/reordering/clearing signatures and clearing/unticking the phone toggle
persist (save/reload, gate a).

**Real files (gate e, owner machine, counts only):** run all three exports for an imported
owner Rota (April–June via the actual wizard) and round-trip the Excel back to **identical
Calls**, including the repaired-merge path. Report cell equality/missing/extra/different
counts and the PDF's actual layout/font/page results — **never personal values**. Missing
owner inputs = STOP.

## Done criteria

- [ ] `npm run typecheck && npm test` → exit 0.
- [ ] `npm run e2e -w @rota/web` → all pass (Chromium + WebKit).
- [ ] `npm run lint:rtl -w @rota/web` → exit 0.
- [ ] `grep -rnE "https?://" apps/web/src/features/export/html.ts` → no matches.
- [ ] `npm run build -w @rota/web` → exit 0, **no new warnings** (threshold untouched);
      pdfmake + fonts + exceljs are lazy chunks; record raw/gzip sizes.
- [ ] `npm run check:privacy` → exit 0.
- [ ] Schema v2 migration proven for IndexedDB and backups; no stored/restored
      `includePhonesInPdf` anywhere.
- [ ] Real-file export/round-trip recorded, counts only.
- [ ] Scope check: only in-scope paths changed.

## Gates

| Gate | This plan |
|---|---|
| a — removal/zero | Signature removal/reorder/clear and the unticked phone toggle persist through save/reload; the removed `includePhonesInPdf` is gone from storage, backups and UI (schema migration test). |
| b — Arabic | The embedded font renders synthetic Arabic without missing-glyph boxes; Arabic digits in date/phone-shaped text survive escaping and matching. |
| c — time zones | `dateLabel`/`monthTitle`/revision-date tests under `TZ=America/New_York` and `TZ=Asia/Riyadh`; true date cells, not strings. |
| d — build | Standard + lazy-chunk evidence; warning limit untouched. |
| e — real files | Imported owner Rota exports + Excel round trip, counts only. |
| f — privacy | `npm run check:privacy` exit 0; phone-free PDF/Excel models asserted. |

## STOP conditions

- pdfmake 0.3's browser/font API differs from the README such that fonts cannot load locally —
  report; never load fonts from a CDN.
- The Excel round trip fails because `parseRotaGrid` cannot read the exported layout — report
  the smallest failing grid; do not change the importer here.
- A 31-day × 8-Slot month does not fit on one PDF page even at 6 pt — report; the layout
  decision goes to the product owner.
- The font licence or checksums cannot be verified.

## Maintenance notes

- One shared phone-free model; per-format layout tweaks live in the renderer, never the model.
- Arabic UI comes later: the HTML page is already logical-CSS; the PDF already embeds an
  Arabic-capable font (pdfmake RTL options to be evaluated then).
- If the department's layout changes, update `buildWorkbook` **and** the round-trip test
  together.
