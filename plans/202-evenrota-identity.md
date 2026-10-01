# Plan 202: The Evenrota identity (name, mark, wordmark, favicon, app icon art, export small print)

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. The branch is `plan/202-evenrota-identity`, from `phase-2` after plan 201 has merged. The planner verifies and merges.
>
> **Drift check (run first):**
> ```
> test -f design/tokens.json && npm run tokens:check >/dev/null && test -f apps/web/e2e/a11y.spec.ts && grep -q "'app.title': 'Rota'" apps/web/src/i18n/en.ts && grep -q "Exported from Rota" apps/web/src/features/export/excel.ts && echo OK
> ```

## Status

- **Priority:** P1
- **Effort:** M
- **Risk:** MEDIUM. "Rota" is also the domain noun, and a careless rename would break the vocabulary, old backups and the importer.
- **Depends on:** plan 201.
- **Planned at:** `phase-2`, 2026-10-01.

## Why

The owner chose the name **Evenrota** (DECISIONS §22). The brief (§2.2) asks for:
- a wordmark and logo (keep or replace the month-grid mark);
- app icon source art for the Apple app;
- a favicon;
- exports that keep the department's own heading, with the product name only in small print.

## The one rule

**"Rota" is two things.** It is the old product name, and it is the domain noun: a Department's monthly **Rota** (`CONTEXT.md`).

**Only these product-name uses change:**

| Where | Today |
|---|---|
| `apps/web/index.html:9` | `<title>Rota</title>` |
| `src/i18n/en.ts:8` | `'app.title': 'Rota'` (the sidebar `<h1>`, `App.tsx:57`) |
| `en.ts:79` | `state.versionTooNew`: "…a newer version of Rota…" |
| `en.ts:81` | `backup.invalid`: "This file is not a Rota backup." |
| `src/features/export/excel.ts:157` | "Exported from **Rota**. … edit the Rota in **Rota** and export again." The first and last are the product; the middle "the Rota" is the domain noun. |

**These identifiers never change.** Each one carries stored data, backups or test ids:
- the IndexedDB key `rota:state` (`persistence.ts:18`);
- the BroadcastChannel `rota:state` (`store.ts:66`);
- the backup marker `app: 'rota'` (`backup.ts:28`, `:34`);
- the file name `rota-backup-*.json` (`backup.ts:23`, which is also the `.gitignore` pattern);
- the packages `@rota/web`, `@rota/engine` and `rota`;
- the test ids `rota-grid`, `rota-status` and `rota-loading`;
- the route `rota/:month`;
- every `rota.*`, `importRota.*` and `page.rota.*` i18n key, and every domain-noun string.

## Current state (verified 2026-10-01)

- **The mark:** `src/components/Logo.tsx` draws the mark: a 32×32 rounded tile with a 3×3 grid of cells, the centre cell lit, coloured with token classes. It is used in two places, the sidebar (`App.tsx:55`, `onDark`) and `ErrorPage.tsx:53`. The SVG has `aria-hidden`; the name comes from the `<h1>` next to it.
- **The favicon:** an inline data URI in `index.html:8`, with the same geometry and hard-coded `#0a6c5d` and `#fff`.
- **The PDF** (`pdf.ts:377-420`):
  - header: the revision label or DRAFT, plus organisation, title and month;
  - signatures follow;
  - a DRAFT watermark;
  - **no footer and no metadata**.
- **Excel** (`excel.ts:54-157`): the heading rows, the table, the signatures, then the one "Exported from Rota…" line. No `creator`.
- **The page file** (`html.ts:37-114`): heading; footer "Read-only copy generated <ISO>. Works offline.", pinned by `html.test.ts:57`.
- **Tests pinning product-name text:**
  - `App.test.tsx:21,29`;
  - `i18n/index.test.ts:15`;
  - `excel.test.ts:163`;
  - `e2e/exports.spec.ts:107`;
  - `backup.test.ts:22`;
  - `import/rota/parse.test.ts:300`, which feeds "Exported from Rota." through the importer as a row after the signatures.
- **The privacy scan** (`apps/web/scripts/privacy/scan.ts` `binaryPolicy`, DECISIONS §11): any tracked binary fails, except vendored fonts matching their `CHECKSUMS.txt`. A committed PNG fails today.

## Scope

**In scope:**
- `apps/web/src/brand.ts` (new), `src/i18n/en.ts` (the three keys above only), `index.html`, `src/components/Logo.tsx`, `src/App.tsx` (the lockup only), `src/pages/ErrorPage.tsx`;
- `src/features/export/{pdf,excel,html}.ts` and their tests, plus `e2e/exports.spec.ts`;
- `src/import/rota/parse.test.ts` (new cases only);
- `src/state/backup.test.ts` and `persistence.test.ts` (new compatibility cases);
- `design/brand/*.svg`, `design/generated/apple/AppIcon.appiconset/**`, `design/generated/web/**`, `apps/web/public/apple-touch-icon.png`;
- `apps/web/scripts/build-icons.mjs` plus its test;
- `apps/web/scripts/privacy/scan.ts` and `binary-policy.test.ts` (the icon allowance);
- `apps/web/package.json` and `package-lock.json` (the devDependency `@resvg/resvg-js`);
- `design/README.md` (a brand section);
- `plans/reports/202.md`.

**Out of scope:**
- any token value change (plan 201's JSON may gain only brand-mark colours, if needed);
- renaming any identifier listed above;
- the Apple project (plan 204).

## Steps

### Step 1: the product name as one constant

1. `src/brand.ts` exports `PRODUCT_NAME = 'Evenrota'`.
2. The three i18n strings use a `{product}` placeholder, filled from `PRODUCT_NAME` by the `t()` call sites. Alternatively, `en.ts` imports the constant and interpolates it. Pick whichever fits how `t()` already handles parameters, and say which.
3. `index.html` gets `<title>Evenrota</title>`, with a comment pointing to `brand.ts`. A unit test asserts the HTML title equals `PRODUCT_NAME`, so the two cannot drift.

**New tests, which must fail before the change:**
- the sidebar `<h1>` reads "Evenrota";
- `backup.invalid` and `state.versionTooNew` contain "Evenrota";
- **a vocabulary guard:** `en.ts` still contains `'nav.rota': 'Rota'` and `'page.rota.title': 'Rota'`, and no value contains "Evenrota" apart from the three product-name keys.

**Compatibility tests:**
- a v1 and a v2 backup with `app: 'rota'`, named `rota-backup-2026-01-01-0900.json`, restore after the rebrand;
- `STORAGE_KEY` is still `'rota:state'`;
- the downloaded backup is still named `rota-backup-…`.

**Verify:** `npm test`.

### Step 2: mark, wordmark and lockup

1. **Keep the mark's idea:** a month grid with one lit cell, the Call someone covers tonight. Refine it so it stays legible at 16 px: cells at least 3 px at 16 px, the lit cell at full contrast, the rest at about 35%. Then write `design/brand/mark.svg` with a `viewBox` of 0 0 32 32 and colours from tokens: `accent` and `on-accent`, and `sidebar-accent` and `sidebar` on dark.
2. **The wordmark:** "Evenrota" set in the system rounded display face (`--font-display`) at semibold, with tight tracking.
   - **In the app it is live text, never outlines.** SF Rounded's licence does not allow converting it into distributed artwork.
   - `design/brand/wordmark.svg` and `lockup.svg` use `<text>` with the `--font-display` stack. They are for documentation and screenshots only, and say so in a comment.
3. **`Logo.tsx`:** draw the refined mark, with the same props (`className`, `onDark`) and token classes.
4. **The sidebar lockup** (`App.tsx`): the mark, then `<h1>{t('app.title')}</h1>`, which is now "Evenrota". The tagline is unchanged ("Fair on-call, made simple").

**Verify:**
- the `e2e` tests and the axe suite pass with 0 violations;
- screenshots at 375 px and at desktop width, light and dark, kept outside the repository.

### Step 3: favicon, touch icon and app icon art (generated)

1. **`design/brand/app-icon.svg`:** the mark at full bleed, on 1024×1024, with no text. Make three variants:
   - **light:** a teal tile with light cells;
   - **dark:** a dark tile with teal cells;
   - **tinted:** a greyscale mark on a transparent background, as Apple's tinted mode expects.

   Also make two layers (background and mark) as separate SVGs, for importing into Icon Composer later in plan 204.
2. **`apps/web/scripts/build-icons.mjs`** uses `@resvg/resvg-js` (MPL-2.0; a devDependency; the licence note goes in the report). It renders:
   - `design/generated/apple/AppIcon.appiconset/`:
     - `AppIcon-1024.png`, `AppIcon-1024-dark.png` and `AppIcon-1024-tinted.png`;
     - a `Contents.json` in Xcode's single-size format: one universal iOS 1024 entry, plus `appearances` `luminosity: dark` and `luminosity: tinted`.

     Every size the app needs comes from this one 1024 image; the system scales it.
   - `apps/web/public/apple-touch-icon.png` (180×180, light);
   - the inline favicon: a minified SVG string with an embedded `@media (prefers-color-scheme: dark)` style, written into `index.html` between marker comments and checked by `--check`.
   - a `CHECKSUMS.txt` next to each PNG directory, in the existing `<sha256>␣␣<file>` format.

   Rendering must be deterministic: rendering twice gives byte-identical PNGs (test it). The icon script also supports `--check`. Add `npm run icons` and `npm run icons:check`, and chain `icons:check` into `npm test` the same way as `tokens:check`.
3. **The privacy-scan binary policy** (`scan.ts`): add exactly two path patterns, `^design/generated/apple/AppIcon\.appiconset/[^/]+\.png$` and `^apps/web/public/apple-touch-icon\.png$`. Both are skippable only while their bytes match the `CHECKSUMS.txt` beside them. Tests in `binary-policy.test.ts`:
   - a matching icon is skipped;
   - an icon with one byte changed is flagged;
   - a PNG anywhere else is flagged;
   - a PNG at an allowed path with no checksum record is flagged.

   Run `npm run check:privacy -- --history` and `--ref` on the branch, and report what they do with the new binaries.
4. **`index.html`:** `<link rel="apple-touch-icon" href="/apple-touch-icon.png">`, plus the regenerated favicon.

**Verify:**
- `npm run icons:check`;
- the privacy tests;
- `npm run check:privacy` exits 0 with the new PNGs tracked;
- `npm run build -w @rota/web`: the touch icon is copied and nothing is fetched from the network.

### Step 4: export small print (the department's heading stays the hero)

1. **PDF:**
   - add a pdfmake `footer` on every page: "Made with Evenrota", 6 pt, the muted export grey, aligned to the end edge. Use `alignment: 'right'` only if pdfmake has no logical option, and note it in the report; pdfmake is outside `lint:rtl`;
   - add `info: { creator: PRODUCT_NAME, producer: PRODUCT_NAME }`;
   - the header, signatures and DRAFT watermark do not change.
2. **Excel:**
   - the last line becomes "Exported from Evenrota. Changes made here are not seen by the app; edit the Rota in Evenrota and export again.";
   - set `workbook.creator = PRODUCT_NAME`.
3. **The page file:** the footer becomes "Read-only copy generated <ISO>. Works offline. Made with Evenrota."
4. **The importer must still read both generations of export.** In `parse.test.ts`, add cases where the row after the signatures is the new footer, and keep the existing old-footer case. Both must parse the signatures and Calls identically. If `parse.ts` needs a change, write a test that fails first.
5. **Update the pinned strings** in `excel.test.ts`, `html.test.ts` and `e2e/exports.spec.ts`. Update them; do not add duplicates. Add PDF tests that:
   - the footer text is present on every page of a two-page export;
   - `info.creator` is set;
   - the heading content is unchanged (compare it against the pre-change model output).

**Verify:** `npm test` and `npm run e2e -w @rota/web -- exports.spec.ts`.

### Step 5: `design/README.md`, the brand section

Document:
- the name and the one rule (product name versus domain noun, and the identifiers that never change);
- the mark's meaning;
- the wordmark is live text (the SF Rounded licence);
- where each asset is generated from;
- how to regenerate (`npm run tokens && npm run icons`);
- the Apple icon formats: a single-size appiconset now, with the layer SVGs ready for Icon Composer in plan 204.

## Done criteria

- "Evenrota" appears in the browser title, the sidebar heading, the favicon tab, the backup and version messages, the PDF footer and metadata, the Excel note and creator, and the page-file footer.
- **"Rota" as the domain noun is untouched.** Prove it: `git diff phase-2 -- apps/web/src/i18n/en.ts` shows changes to the three keys only.
- Old backups restore, the storage key is unchanged, and backups are still named `rota-backup-…`.
- The importer reads files exported both before and after this plan.
- `icons:check` and `tokens:check` pass, the PNGs are deterministic, and the privacy scan passes with the narrow allowance plus its four policy tests.
- axe: 0 violations, 13 screens × 2 themes.
- **Mutation proof, in the report:**
  - put "Rota" back in `app.title`: the sidebar test fails;
  - change one byte of `AppIcon-1024.png`: `check:privacy` flags it;
  - drop the new-footer handling, if `parse.ts` changed: the new parse test fails.
- All standard checks pass: typecheck; `npm test`; e2e in Chromium and WebKit; `lint:rtl`; build (main chunk recorded); `tokens:check`; `icons:check`; `check:privacy`; `check:privacy -- --ref plan/202-evenrota-identity`.

## Gates

- **a** — Not applicable: no persisted fields change. The compatibility tests above stand in for it.
- **b** — The PDF footer renders with the vendored Arabic-capable font. Add a test: a department named in Arabic, with Arabic-digit revision dates, exports with its heading intact and the footer present.
- **c** — The page-file footer's ISO time stamp is unchanged by this plan. Run `export-tz-new-york.test.ts` and `export-tz-riyadh.test.ts`.
- **d** — The build has no new warnings; record the main chunk.
- **e** — Real files: export the real July (PDF, Excel and page file) through the UI.
  - PDF: page count, the footer on every page, 0 phone-like strings.
  - Excel: 0 phone cells; re-importing it gives 155/155 identical Calls.
  - Counts only.
- **f** — `check:privacy` passes with the binary allowance, plus `--ref` for the branch.
- **m, n** — `tokens:check` passes and axe gives 0 violations.

## STOP conditions

- Any identifier on the "never change" list would have to change.
- `@resvg/resvg-js` cannot render deterministically, or cannot be installed without network at build time. It is a devDependency, and installing it once is allowed.
- The privacy allowance would need anything broader than the two exact paths.
- A domain-noun string appears to need renaming. Ask; do not guess.

## Maintenance notes

New product-name text always goes through `PRODUCT_NAME`. Plan 204 (Apple):
- sets `CFBundleDisplayName` to "Evenrota";
- consumes `design/generated/apple/AppIcon.appiconset`, or builds an Icon Composer `.icon` from the layer SVGs;
- keeps the bundle identifier free of the word "rota" only if the owner says so. It is a one-way decision, so ask at plan 204.
