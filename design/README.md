# Design tokens

`design/tokens.json` is the single source of Evenrota's design tokens: colours, print and export colours, shadows, fonts, motion, radius, spacing and the type scale. Everything else is generated from it, so the web and the Apple app can never drift apart.

## How to change a token

1. Edit `design/tokens.json`.
2. Run `npm run tokens`.
3. Commit the JSON and the generated files together, in the same commit.

Never hand-edit a generated file. `npm run tokens:check` regenerates everything in memory and exits 1, naming each file that differs. `npm test` in `apps/web` runs it first, so a hand edit or a forgotten regeneration fails the tests.

A change to any computed web value also fails `apps/web/e2e/tokens.spec.ts`. When the change is intended, retake the snapshot with `UPDATE_TOKEN_SNAPSHOT=1 npm run e2e -w @rota/web -- tokens.spec.ts` and commit it with the token change.

## Native iPhone palette and surface roles

The supplied reference screens define the whole app, not only Home:

- `home-canvas` / `home-on-canvas`: deep blue/teal screen and navigation chrome, with warm-white text. The historical `home-*` names remain compatible; these tokens now serve every native section.
- `surface` matches `home-surface`: warm-white cards in light appearance, blue/teal cards in dark appearance. Card content uses `text`, `muted` and `accent-strong`, never chrome text colours.
- `home-highlight` / `home-on-highlight`: apricot primary actions and selected Monthly Inputs tabs, with deep-blue text in both appearances.
- `accent` / `accent-strong`: accessible blue links and native controls on light surfaces; apricot equivalents on dark surfaces. The old mint/green control palette is no longer used. Red/amber/green status colours retain their semantic meanings.
- Native sheets use neutral `canvas` surfaces and the same blue navigation chrome, buttons and cards. System file/photo pickers retain their native presentation.
- Navigation controls use `home-highlight` against `home-canvas` in both appearances. Sheet content and cards scope `accent-strong` to their own controls; keyboard Done uses that content tint too, rather than inheriting the dark navigation chrome's tint.
- Semantic status text is darker in light appearance and lighter in dark appearance. Contrast coverage includes 12% badge fills on neutral surfaces and inside 8% rule-tinted Rota cells, not only plain card backgrounds.

`BrandStyle.swift` centralizes native screen, form, tab-bar and card styling. Actions use rounded rectangles with bounded corners so multiline accessibility text remains on its background; outer cards use continuous 24-point corners, and nested surfaces use the smaller existing token radii. Native controls, growing text, 44-point targets and native navigation remain unchanged.

The token tests guard text contrast and shared palette relationships. Native visual acceptance additionally requires rendered light/dark, largest-text and RTL evidence; token arithmetic or functional tests alone do not establish visual coherence.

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

- **Colour sets:** one per themed colour, 28 in all (20 theme colours, three mark colours and five Home colours), named in UpperCamelCase (`accent-strong` becomes `AccentStrong.colorset`). Each has a universal entry and a `luminosity: dark` appearance, as sRGB floats with 3 decimals and alpha `1.000`. `backdrop` (alpha 0.45) and `themeColor` (web chrome) have no colour set.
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

The owner's supplied seven-dot grid supersedes the symmetric loop described in DECISIONS §54. Six warm-white dots surround an apricot centre on deep teal. On a 32-unit canvas all dots have radius 2.85; the three grid coordinates are 9.5, 16 and 22.5, with the top-right and bottom-left positions absent. The grid has half-turn symmetry, not horizontal or vertical mirror symmetry. These clean vector circles reproduce the reference's arrangement without embedding its raster texture. Colours come only from `mark-tile`, `mark-ring` and `mark-centre`, independently of control accent colours. The tinted icon retains white outer dots and a grey centre. Each dot must clear WCAG 1.4.11's 3:1 against the tile in both schemes.

`apps/web/src/components/Logo.tsx` and `apple/Evenrota/Shell/BrandMark.swift` draw the same grid. The native drawing consumes `BrandMarkGeometry.generated.swift`, emitted directly from the icon generator's `MARK` geometry; do not edit that file by hand. `icons:check` (also run by Apple asset preflight) rejects missing or stale native geometry. Generator tests compare its canvas, tile, radius and every dot with the SVG, including after geometry changes. The scheme-following web logo uses `fill-mark-*` classes (as the favicon's `prefers-color-scheme` rule does); `onDark` pins DARK values from generated `MARK_COLOURS`. `Logo.test.tsx` checks geometry and values against `design/brand/mark.svg`; `markContrast.test.ts` holds every dot at WCAG 1.4.11's 3:1 against its tile.

## The wordmark

"Evenrota" in the system rounded display face (`--font-display`), semibold, with tight tracking. **In the app it is live text, never outlines**: SF Rounded's licence does not allow converting it into distributed artwork. `design/brand/wordmark.svg` and `lockup.svg` use `<text>` with the `--font-display` stack and are for documentation and screenshots only.

## Where each asset comes from

`apps/web/scripts/build-icons.mjs` draws everything from one geometry and the colours in `design/tokens.json`; no colour is typed by hand. It renders PNGs with `@resvg/resvg-js` (MPL-2.0, a devDependency) with system fonts off, so the same input always gives the same bytes.

| Output | What it is |
|---|---|
| `design/brand/mark.svg` | the mark, light and dark (`prefers-color-scheme`) |
| `design/brand/wordmark.svg`, `lockup.svg` | documentation only (live text in the app) |
| `design/brand/app-icon.svg`, `-dark.svg`, `-tinted.svg` | the app icon at full bleed on 1024×1024, no text: the light/dark mark colours on their `mark-tile`; the greyscale tinted mark on transparent |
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
