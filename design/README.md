# Design tokens

`design/tokens.json` is the single source of Evenrota's design tokens: colours, print and export colours, shadows, fonts, motion, radius, spacing and the type scale. Everything else is generated from it, so the web and the Apple app can never drift apart.

## How to change a token

1. Edit `design/tokens.json`.
2. Run `npm run tokens`.
3. Commit the JSON and the generated files together, in the same commit.

Never hand-edit a generated file. `npm run tokens:check` regenerates everything in memory and exits 1, naming each file that differs. `npm test` in `apps/web` runs it first, so a hand edit or a forgotten regeneration fails the tests.

A change to any computed web value also fails `apps/web/e2e/tokens.spec.ts`. When the change is intended, retake the snapshot with `UPDATE_TOKEN_SNAPSHOT=1 npm run e2e -w @rota/web -- tokens.spec.ts` and commit it with the token change.

## Who reads what

`apps/web/scripts/build-tokens.mjs` (Node built-ins only) writes:

| Output | Read by |
|---|---|
| `apps/web/src/styles/tokens.generated.css` | the web: `index.css` imports it. Light values sit in a top-level `@theme`; dark values in `@media (prefers-color-scheme: dark) { :root { … } }`, never a nested `@theme`. |
| `apps/web/src/styles/tokens.generated.ts` | the web exports: `pdf.ts` (`PDF_FILLS`) and `html.ts` (`HTML_PAGE_COLOURS`), plus `THEME_COLOR` and `IDENTITY` (read by `components/doctorColor.ts`). |
| `apps/web/index.html`, between the `tokens:theme-color` marker comments | the browser's `theme-color`. HTML cannot import, so the generator rewrites the value in place and `tokens:check` verifies it. |
| `design/generated/apple/Colors.xcassets/**` and `design/generated/apple/Tokens.swift` | the Apple app, from plan 204. It consumes them as they are and never edits them. |

## The JSON shape

The file follows the W3C design-tokens format (every token has a `$value` and a `$type`), with two pragmatic departures:

- **Themed values** are `"$value": { "light": "…", "dark": "…" }`. A token without a dark value where one is expected is a generator error that names the token.
- **Shadows** are the exact CSS strings (`"0 1px 2px rgb(…)"`), not the W3C shadow objects, so the web regenerates them byte for byte.
- **Identity colours** (`identity`, DECISIONS §34) are `"$value": { "l": …, "c": …, "text": "#rrggbb" | null }`: the OKLCH lightness and chroma of a per-doctor or per-department colour, whose hue comes from the id (`doctorHue`), so it can be any of 0–359. `text` is the colour of text drawn on it, or `null` for a decorative dot. Every use with text must reach 4.5:1 at all 360 hues; `apps/web/src/components/identityContrast.test.ts` sweeps them, so change `l` or `c` only with that test passing. They reach Apple as `Tokens.Identity` (lightness, chroma).

## Apple naming

- **Colour sets:** one per themed colour, 23 in all (the 20 theme colours of plan 019 plus the mark's three, plans 202b and 202c), named in UpperCamelCase (`accent-strong` becomes `AccentStrong.colorset`). Each has a universal entry and a `luminosity: dark` appearance, as sRGB floats with 3 decimals and alpha `1.000`. `backdrop` (alpha 0.45) and `themeColor` (web chrome) have no colour set.
- **The "do not edit" header:** JSON cannot hold a comment, so each `Contents.json` carries it in `info.author`. `Tokens.swift` has it as a comment.
- **`Tokens.swift`:** Swift identifiers cannot start with a digit, so `2xl`, `3xl` and `4xl` become `xl2`, `xl3` and `xl4` in `Tokens.Radius` and `Tokens.TextStyle`. Sizes are points at 1 rem = 16 pt.

## Arabic-ready type

- **Web:** keeps the system font stack. `--font-sans` already lists Noto Sans Arabic and Geeza Pro; `--font-display` lists Noto Sans Arabic.
- **Apple:** uses SF and SF Arabic through Dynamic Type text styles (`Tokens.TextStyle`), with no custom fonts.
- **PDF:** embeds the vendored Droid Naskh Serif (`apps/web/src/features/export/fonts/`, Arabic glyphs, Apache-2.0) and uses plan 018b's `bidi.ts` word-order helper. Known limit: pdfmake does no complex Arabic shaping beyond its own. Arabic PDF output is verified by the Arabic plan (DECISIONS §26), not here.
- **Excel:** uses the viewer's fonts.

# The Evenrota brand (plan 202)

## The name, and the one rule

The product is **Evenrota** (DECISIONS §22). "Rota" is two things: the old product name, and the domain noun, a Department's monthly **Rota** (`CONTEXT.md`). Only product-name uses say Evenrota, and on the web they all go through one constant, `PRODUCT_NAME` in `apps/web/src/brand.ts`:

- the browser title (`apps/web/index.html`; `brand.test.ts` checks it equals `PRODUCT_NAME`);
- the i18n keys `app.title` (the sidebar heading), `state.versionTooNew` and `backup.invalid`, and no others (`brand.test.ts` guards the vocabulary);
- the exports' small print: the PDF footer "Made with Evenrota" and its creator and producer, the Excel note and `workbook.creator`, and the page file's footer. The department's own heading stays the hero.

On Apple, the name is the bundle display name (plan 204).

**These identifiers never change**, because each carries stored data, backups or test ids: the IndexedDB key and BroadcastChannel `rota:state`; the backup marker `app: 'rota'`; the file name `rota-backup-*.json`; the packages `@rota/web`, `@rota/engine` and `rota`; the test ids `rota-grid`, `rota-status` and `rota-loading`; the route `rota/:month`; every `rota.*`, `importRota.*` and `page.rota.*` i18n key; and every domain-noun string ("the Rota").

## The mark

The owner's symmetric loop (DECISIONS §54, owner decision 2026-10-12 — it supersedes plan 202b's seven-day mark, which superseded plan 202's month grid): six white pieces around a mint centre. The geometry was measured from the owner's image and is ported into the generator exactly: on a 32-unit canvas the ring's outer edge runs 5.627..26.373 at thickness 3.649, with a vertical gap at the top and bottom centres and a horizontal gap on each side level with the centre's edges; the mint centre is a 7.6-unit rounded square. There is no margin group — the measured outer edge already carries the owner's margin. Colours, the same values in the icons and in the app: the three mark tokens — `mark-tile` background (light `accent`'s value, dark `on-accent`'s dark value), the white `mark-ring` pieces and the mint `mark-centre` — with the tinted icon keeping a white ring and the grey centre iOS expects. Every piece clears WCAG 1.4.11's 3:1 against the tile in both schemes. At 16 px the gaps close and the loop reads as a solid ring: accepted (§54).

`apps/web/src/components/Logo.tsx` draws the same geometry, its pieces keyed by position (four corners, two side bars): the scheme-following logo uses the `fill-mark-*` classes (what the favicon's `prefers-color-scheme` rule does), and `onDark` (the sidebar) pins the DARK values from `MARK_COLOURS` in `tokens.generated.ts`, which the scheme-swapping classes cannot express. `Logo.test.tsx` checks the geometry and the values against `design/brand/mark.svg`; `markContrast.test.ts` holds every piece at WCAG 1.4.11's 3:1 against the tile in both schemes.

## The wordmark

"Evenrota" in the system rounded display face (`--font-display`), semibold, with tight tracking. **In the app it is live text, never outlines**: SF Rounded's licence does not allow converting it into distributed artwork. `design/brand/wordmark.svg` and `lockup.svg` use `<text>` with the `--font-display` stack and are for documentation and screenshots only.

## Where each asset comes from

`apps/web/scripts/build-icons.mjs` draws everything from one geometry and the colours in `design/tokens.json`; no colour is typed by hand. It renders PNGs with `@resvg/resvg-js` (MPL-2.0, a devDependency) with system fonts off, so the same input always gives the same bytes.

| Output | What it is |
|---|---|
| `design/brand/mark.svg` | the mark, light and dark (`prefers-color-scheme`) |
| `design/brand/wordmark.svg`, `lockup.svg` | documentation only (live text in the app) |
| `design/brand/app-icon.svg`, `-dark.svg`, `-tinted.svg` | the app icon at full bleed on 1024×1024, no text: the light colours on `accent`; the dark colours on `on-accent`'s dark value; the greyscale tinted mark on transparent |
| `design/brand/app-icon-layer-background.svg`, `-layer-mark.svg` | the two layers, for Icon Composer in plan 204 |
| `design/generated/apple/AppIcon.appiconset/` | `AppIcon-1024.png`, `-dark.png`, `-tinted.png`, Xcode's single-size `Contents.json` and `CHECKSUMS.txt` |
| `apps/web/public/apple-touch-icon.png` | 180×180, light, with `CHECKSUMS.txt` beside it |
| `apps/web/index.html`, between the `icons:favicon` markers | the favicon: the themed mark as an inline SVG data URI |

The token generator leaves `AppIcon.appiconset/` alone: it belongs to the icon generator.

**The privacy scan** allows exactly two binary paths, `design/generated/apple/AppIcon.appiconset/*.png` and `apps/web/public/apple-touch-icon.png`, and only while each PNG's bytes match the `CHECKSUMS.txt` beside it. Any other binary still fails the scan.

## How to regenerate

```
npm run tokens && npm run icons
```

Commit the token JSON and every regenerated file together. `npm run icons:check` regenerates in memory and exits 1 naming each file that differs; `npm test` in `apps/web` runs it after `tokens:check`.

## The Apple icon formats

- **Now:** a single-size app icon set. One universal iOS 1024×1024 image, with `luminosity: dark` and `luminosity: tinted` appearances; the system scales it to every size the app needs.
- **Plan 204:** consumes `AppIcon.appiconset` as it is, or builds an Icon Composer `.icon` from the two layer SVGs.
