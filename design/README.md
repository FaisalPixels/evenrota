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

- **Colour sets:** one per themed colour, 20 in all, named in UpperCamelCase (`accent-strong` becomes `AccentStrong.colorset`). Each has a universal entry and a `luminosity: dark` appearance, as sRGB floats with 3 decimals and alpha `1.000`. `backdrop` (alpha 0.45) and `themeColor` (web chrome) have no colour set.
- **The "do not edit" header:** JSON cannot hold a comment, so each `Contents.json` carries it in `info.author`. `Tokens.swift` has it as a comment.
- **`Tokens.swift`:** Swift identifiers cannot start with a digit, so `2xl`, `3xl` and `4xl` become `xl2`, `xl3` and `xl4` in `Tokens.Radius` and `Tokens.TextStyle`. Sizes are points at 1 rem = 16 pt.

## Arabic-ready type

- **Web:** keeps the system font stack. `--font-sans` already lists Noto Sans Arabic and Geeza Pro; `--font-display` lists Noto Sans Arabic.
- **Apple:** uses SF and SF Arabic through Dynamic Type text styles (`Tokens.TextStyle`), with no custom fonts.
- **PDF:** embeds the vendored Droid Naskh Serif (`apps/web/src/features/export/fonts/`, Arabic glyphs, Apache-2.0) and uses plan 018b's `bidi.ts` word-order helper. Known limit: pdfmake does no complex Arabic shaping beyond its own. Arabic PDF output is verified by the Arabic plan (DECISIONS §26), not here.
- **Excel:** uses the viewer's fonts.
