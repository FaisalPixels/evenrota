# Plan 201: `design/tokens.json` drives the web, with a committed accessibility baseline

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. The branch is `plan/201-design-tokens`, from `phase-2`, in the worktree the planner names. The planner verifies and merges.
>
> **Drift check (run first):**
> ```
> grep -q "^@theme {" apps/web/src/index.css && grep -q "@media (prefers-color-scheme: dark)" apps/web/src/index.css && grep -q "\-\-color-sidebar-warn: #f2b85a" apps/web/src/index.css && ! grep -rq "axe" apps/web/package.json && test ! -e design && echo OK
> ```

## Status

- **Priority:** P1
- **Effort:** M
- **Risk:** LOW. It must produce no visible change; the risk is a silent token drift, which the tests below pin.
- **Depends on:** tag `phase-1.3` (via `phase-2`).
- **Planned at:** `phase-2` commit `46f511f`, 2026-10-01.

## Why

The brief (§2.3) asks for the design tokens to be exported **once**, as `design/tokens.json`, and for the web's CSS variables and the Apple colour catalogue to be **generated** from it, "so the two can never drift apart".

The brief's "done when" also requires "no new axe violations". There is no committed axe test: plan 019's "0 violations on 13 screens × 2 themes" came from a one-off run. So this plan first commits that check as a permanent test, then moves the tokens.

## Current state (verified 2026-10-01)

**Tokens in `apps/web/src/index.css`** (Tailwind v4 via `@tailwindcss/vite`; there is no `tailwind.config`):
- **Light** values sit in a top-level `@theme { … }` at lines 11–43:
  - `--font-sans`, `--font-display`;
  - 20 `--color-*` tokens;
  - `--shadow-card`, `--shadow-raised`;
  - `--animate-rise`, `--animate-shimmer`.
- **Dark** values sit in `@media (prefers-color-scheme: dark) { :root { … color-scheme: dark; } }` at lines 72–99. It overrides the same colours and the two shadows.
- **The comment at lines 65–71 explains why** a nested `@theme` must never be used: it is hoisted and wins in light mode too.
- **There are no radius or spacing tokens.** Components use Tailwind's defaults (`rounded-md` 47 times, `rounded-full` 28, `-lg` 23, `-xl` 22, `-2xl` 9, `rounded` 7, `-3xl` 1). Those defaults live in `node_modules/tailwindcss/theme.css`: `--spacing: 0.25rem`, `--radius-xs` to `--radius-4xl`, and `--text-*` with line heights.

**Hex values outside the block:**
- `apps/web/index.html:6` `theme-color` `#10302b` (the light sidebar);
- the favicon data URI (plan 202 handles it);
- `index.css:131`, the dialog backdrop `rgb(8 16 14 / 0.45)`;
- `src/features/export/pdf.ts`:
  - the fills at lines 14–17 (`#eceff3`, `#fdf3e3`, `#d9dee5`, `#9aa2ad`), pinned by `pdf.test.ts:65,71`;
  - the DRAFT grey `#8a8a8a` at line 380;
  - the watermark `#c8c8c8` at line 417;
- `src/features/export/html.ts:72-74`, the page file's three `light-dark()` pairs.

**The only test that pins token values:** `e2e/engine.spec.ts:20-28` (body background in light and dark).

**Scripts:**
- `apps/web/scripts/` holds `check-rtl.mjs` (Node ESM) and `check-privacy.ts` (tsx).
- `apps/web/package.json` `test` is `vitest run`.
- `lint:rtl` scans `.css` under `src`.

**Routes** (`src/routes.tsx`): `/`, `/setup?step=…` (six steps, driven by the `step` query in `SetupWizard.tsx`), `/inputs/:month`, `/rota/:month`, `/fairness/:month`, `/compare/:month`, `/settings`, and `*` (not found).

## Commands

```
npm run typecheck
npm test
npm run e2e -w @rota/web
npm run lint:rtl -w @rota/web
npm run build -w @rota/web
npm run check:privacy
```

The new commands added by this plan are `npm run tokens` and `npm run tokens:check`.

## Scope

**In scope:**
- `design/tokens.json`, `design/README.md`, `design/generated/apple/**` (generated text files only);
- `apps/web/scripts/build-tokens.mjs`, `apps/web/scripts/build-tokens.test.ts`;
- `apps/web/src/index.css`, `apps/web/src/styles/tokens.generated.css`, `apps/web/src/styles/tokens.generated.ts`;
- `apps/web/index.html`, `theme-color` only;
- `apps/web/src/features/export/pdf.ts` and `html.ts`: colour constants only, imported from the generated TS;
- `apps/web/e2e/a11y.spec.ts`, `apps/web/e2e/tokens.spec.ts`, `apps/web/e2e/fixtures/token-snapshot.json`;
- `apps/web/package.json` (scripts and the devDependency `@axe-core/playwright`), the root `package.json` (scripts) and `package-lock.json`;
- `plans/reports/201.md`.

**Added by DECISIONS §34:**
- `apps/web/src/pages/HomePage.tsx`, `src/components/doctorColor.ts`, `src/components/OnCallToday.tsx` and `src/features/rota/RotaGrid.tsx`, for per-doctor and per-department colour lightness only;
- their tests, plus a new 360-hue contrast sweep test.

**Out of scope:**
- any change of colour, size or spacing;
- the product name, logo and favicon (plan 202);
- anything under `packages/engine`.

## Steps

### Step 1: commit the accessibility baseline and the token snapshot (before touching tokens)

1. Add `@axe-core/playwright` as a devDependency of `@rota/web`. It is MPL-2.0; record the licence note in the report.
2. Add `e2e/a11y.spec.ts`. For each of the 13 screens it runs `AxeBuilder` with tags `wcag2a`, `wcag2aa`, `wcag21a` and `wcag21aa`, under `page.emulateMedia({ colorScheme: 'light' })` and again under `'dark'`.
   - **The screens:** Home; Rota (`/rota/2026-04`); setup with each of the six `?step=` values the wizard defines (read them from `SetupWizard.tsx`; do not guess); Inputs; Fairness; Compare; Settings; and a not-found URL.
   - **Seeding:** `seedSample(page)`.
   - **Waiting:** wait for each page's own ready signal before scanning, such as the grid or the heading. Never scan while "Checking rules…" or a generate is showing.
   - **Expectation:** `violations` equals `[]`. On failure, print rule ids and target counts only.
   - **Browser:** Chromium only, because axe results do not depend on the engine. Say so in the report.
3. Add `e2e/tokens.spec.ts`. In light and in dark, it reads from `getComputedStyle(document.documentElement)` every custom property whose name starts with `--color-`, `--shadow-`, `--font-`, `--animate-`, `--radius`, `--spacing` or `--text-`, plus the `body` background and colour.
   - The first run writes `e2e/fixtures/token-snapshot.json`, only when `UPDATE_TOKEN_SNAPSHOT=1` is set.
   - Every later run compares against it exactly.
   - Generate the snapshot now, from the untouched code, and commit it in this step.

**Verify:** `npm run e2e -w @rota/web -- a11y.spec.ts tokens.spec.ts` passes.

**Amendment (2026-10-02, DECISIONS §30).** The first run of this step stopped on 3 light-mode `color-contrast` violations: the `danger` button's `text-hard` on its `bg-hard/10` tint, at 4.45:1, on `?step=people`, `residents` and `slots`. The fix is part of this step:

4. In `apps/web/src/index.css`, change the light `--color-hard` from `#c1352a` to `#b02f27`. Change nothing else.
5. Re-run `a11y.spec.ts`. It must report 0 violations in light and dark on all 13 screens.
6. **Only then**, regenerate `e2e/fixtures/token-snapshot.json` with `UPDATE_TOKEN_SNAPSHOT=1`. The snapshot is today's code plus this one fix.

   Prove the fix in the report: with the old value restored, the test fails on those three screens.

**If axe reports any violation other than the three above, STOP to the planner** with rule ids and counts per screen and theme.

### Step 2: `design/tokens.json`

Use the W3C design-tokens format: every token has a `$value` and a `$type`, grouped as follows.
- **`color`:** each of the 20 colour tokens, with `light` and `dark` values copied exactly from `index.css` (the light `hard` is `#b02f27`, after step 1). Also `backdrop` (the dialog backdrop) and `themeColor` (`index.html`).
- **`print`:** `paper` `#ffffff`, `ink` `#000000` and `rule` `#d4d4d4` (DECISIONS §31), emitted as `--color-print-paper`, `--color-print-ink` and `--color-print-rule` and used by the `@media print` rules in `index.css`.
- **`export`:** every hex literal in `pdf.ts` (6) and `html.ts` (3 `light-dark()` pairs), copied exactly. Afterwards, `grep -E '#[0-9a-fA-F]{6}'` finds none left in either file.
- **`shadow`:** card and raised, light and dark, as the exact CSS strings.
- **`font`:** the `sans` and `display` stacks, copied exactly.
- **`motion`:** `rise` and `shimmer` (duration, easing, iteration), so the `--animate-*` values regenerate exactly.
- **`radius`** and **`spacing`:** Tailwind's default values, copied from `node_modules/tailwindcss/theme.css`, never typed from memory. The goal is that Apple can share them; the web's computed values must not change.
- **`typeScale`:** Tailwind's `--text-xs` to `--text-4xl`, with line heights, plus a `appleTextStyle` mapping for each step (for example `xs` → `caption2`, `sm` → `footnote`, `base` → `body`, `lg` → `headline`, `xl` → `title3`, `2xl` → `title2`, `3xl` → `title`, `4xl` → `largeTitle`). Apple scales with Dynamic Type; the web keeps rem.

**Verify:** the file parses (`node -e "JSON.parse(require('fs').readFileSync('design/tokens.json','utf8'))"`).

### Step 3: the generator and its check mode

`apps/web/scripts/build-tokens.mjs` uses Node built-ins only. It reads `design/tokens.json` and writes three outputs, each starting with a "generated from design/tokens.json; do not edit" header comment.

1. **`apps/web/src/styles/tokens.generated.css`.** It keeps exactly the current structure:
   - the light values in a top-level `@theme { … }`;
   - the dark values in `@media (prefers-color-scheme: dark) { :root { … color-scheme: dark; } }`;
   - never a nested `@theme`; copy the explanatory comment over;
   - only logical properties.

   The radius, spacing and text values are emitted inside `@theme`, with the same values Tailwind already defines.
2. **`apps/web/src/styles/tokens.generated.ts`.** Exported constants for the export palette (`PDF_FILLS`, `HTML_PAGE_COLOURS`) and `THEME_COLOR`.
3. **`design/generated/apple/`:**
   - `Colors.xcassets/Contents.json`;
   - one `<Name>.colorset/Contents.json` per colour token, with a universal entry plus a `luminosity: dark` appearance. Components are sRGB floats with 3 decimals, alpha 1.000. Names are in UpperCamelCase, e.g. `AccentStrong`;
   - `Tokens.swift`: `enum Tokens` holding `Radius` and `Spacing` as `CGFloat` constants, and `TextStyle` holding the type-scale-to-`Font.TextStyle` mapping. It needs no imports beyond SwiftUI and does not have to compile in this plan; plan 204 compiles it.

**Modes:**
- `--write`, the default, writes the files.
- `--check` regenerates in memory and exits 1 naming each file that differs.

**Scripts:**
- apps/web: `"tokens": "node scripts/build-tokens.mjs"`, `"tokens:check": "node scripts/build-tokens.mjs --check"`, `"test": "node scripts/build-tokens.mjs --check && vitest run"`.
- root: `"tokens"` and `"tokens:check"`, forwarding to the workspace.

**Unit tests** (`scripts/build-tokens.test.ts`, vitest):
- the CSS has exactly one top-level `@theme` and no `@theme` inside `@media`;
- every colour in the JSON appears in both the light and the dark blocks;
- the hex-to-sRGB conversion is right for `#0a6c5d`;
- `--check` exits 1 after a one-character edit of a generated file (on a temporary copy);
- a token missing its dark value is an error naming the token.

**Verify:** `npm run tokens && npm run tokens:check`.

### Step 4: wire the web to the generated files

1. In `index.css`, replace the hand-written `@theme` block and the dark `@media` block with `@import "./styles/tokens.generated.css";`, placed after `@import "tailwindcss";`.
2. The dialog backdrop uses `var(--color-backdrop)`.
3. `index.html` keeps a literal `theme-color` value, because HTML cannot import. The generator rewrites the attribute in place between marker comments, or `tokens:check` verifies it. Choose one, say which, and test it.
4. `pdf.ts` and `html.ts` import their colours from `tokens.generated.ts`. The output must be byte-identical, so `pdf.test.ts` stays unchanged.

**Verify:**
- `npm run e2e -w @rota/web -- tokens.spec.ts a11y.spec.ts engine.spec.ts` passes against the snapshot committed in step 1, with no change to the snapshot;
- `npm test` passes;
- `npm run lint:rtl -w @rota/web` passes;
- `npm run build -w @rota/web` builds with the same main chunk within ±1 kB. Explain any difference.

### Step 5: `design/README.md`

Document:
- **How to change a token:** edit the JSON, run `npm run tokens`, commit the JSON and the generated files together.
- **Who reads what:** the web reads the CSS and TS; Apple reads `design/generated/apple` from plan 204.
- **Arabic-ready type:**
  - The web keeps the system stack, which already lists Noto Sans Arabic and Geeza Pro.
  - Apple uses SF and SF Arabic through Dynamic Type text styles, with no custom fonts.
  - PDFs embed the vendored Droid Naskh Serif (Arabic glyphs, Apache-2.0) and use plan 018b's `bidi.ts` word-order helper. Known limit: pdfmake does no complex Arabic shaping beyond its own; Arabic PDF output is verified by the Arabic plan (DECISIONS §26), not here.
  - Excel uses the viewer's fonts.

## Done criteria

- `design/tokens.json` exists, and the three generated outputs match it (`npm run tokens:check` exit 0).
- `index.css` holds no hex colour at all; the print colours are tokens too (DECISIONS §31).
- `tokens.spec.ts` passes in light and dark. **Amended (DECISIONS §33):** the snapshot is retaken once after step 4. Against the step 1 snapshot, every key keeps its value, and the only added keys are `--color-backdrop`, `--color-print-paper`, `--color-print-ink` and `--color-print-rule`.
- `a11y.spec.ts`: 13 screens × 2 themes, 0 violations.
- **Mutation proof, kept in the report:**
  - change one dark colour in `tokens.generated.css` by hand: `tokens:check` fails;
  - change the JSON without regenerating: `tokens:check` fails;
  - change one colour in the JSON and regenerate: `tokens.spec.ts` fails.

  Restore after each.
- All standard checks pass: typecheck, `npm test` (engine 52, web ≥ 588 plus the new tests), e2e (104 plus the new specs, Chromium and WebKit), `lint:rtl`, build, `check:privacy` and `--ref plan/201-design-tokens`.

## Gates

- **a** — Not applicable to user data: no persisted state changes. State this.
- **b** — The generated CSS keeps the Arabic-capable font stacks byte-for-byte. Assert it in the generator test.
- **c** — Not applicable: no dates. Say so.
- **d** — The build has no new warnings; record the main-chunk size before and after.
- **e** — Export the real July PDF and Excel through the UI after step 4 and confirm the same page count and fills as before. Counts only.
- **f** — `check:privacy` and `--ref` both exit 0.
- **m** — `tokens:check` exits 0.
- **n** — axe gives 0 violations.

## STOP conditions

- axe reports violations on today's code (step 1).
- The token snapshot differs after step 4, and the difference cannot be removed without changing a token value.
- Tailwind v4 refuses the generated `@theme` structure.
- A new dependency other than `@axe-core/playwright` would be needed.

## Maintenance notes

From now on, every colour, radius or font change starts in `design/tokens.json`. Plan 019's "new colours go into the token block first" now means "into `design/tokens.json` first". The Apple scaffold (plan 204) consumes `design/generated/apple` and must never hand-edit it.
