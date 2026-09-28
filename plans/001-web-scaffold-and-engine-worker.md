# Plan 001: A web app exists and generates a Rota in a real browser through a Web Worker

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat PLANNED_AT..HEAD -- packages/engine package.json`
> If any of those changed since this plan was written, compare the "Current
> state" excerpts against the live code before proceeding; on a mismatch,
> treat it as a STOP condition.

## Status

- **Priority**: P1 (everything else builds on it)
- **Effort**: M
- **Risk**: MED (the WebAssembly solver has only been verified in Node, never in a browser)
- **Depends on**: none
- **Category**: direction
- **Planned at**: commit `PLANNED_AT`, 2026-09-28

## Project brief (read first)

Rota is a monthly on-call scheduling product for hospital departments. **Phase 1** is a web app that runs entirely on one computer: it stores everything in browser storage, with no server and no sign-in. Hard constraints:

- **Free building blocks only:** open-source libraries or features built into the browser. No paid APIs or services.
- **English only for now, but ready for right-to-left:** every screen must later work in Arabic.
- **No patient data, ever:** only doctors' names, Grades, phone numbers and schedules.

The scheduling engine is **finished** and lives in `packages/engine` (npm workspace `@rota/engine`). Its README is `packages/engine/README.md`.

**Vocabulary:** words come from `CONTEXT.md` at the repo root. Use them exactly in code, UI text and comments: Department, Unit, Doctor, Grade, Resident, Slot, Call, On-call Team, Rota, Draft, Published Rota, Revision, Post-call Day, OR Day, OPD Session, Attachment, Preset, Pinned Call.

**Spec:** `docs/spec.md` is the agreed product specification.

## Why this matters

There is no user interface yet. The engine (an optimiser built on the HiGHS solver compiled to WebAssembly) has only been run in Node. The architecture decision (`docs/adr/0001-optimiser-engine-with-rule-tiers.md`) depends on it running inside a browser **Web Worker**; on the main thread the page freezes while it solves. This plan does four things:

1. Creates the web app skeleton that every later plan extends.
2. Fixes the conventions: text catalogue, right-to-left-safe styling and UI primitives.
3. Proves generation works in real Chromium and WebKit browsers.
4. Provides the one client that every later screen uses to talk to the engine.

If WebAssembly loading fails in a browser, it is far cheaper to find out now.

## Current state

- **Repo layout:** npm workspaces. `/package.json`:
  ```json
  {
    "name": "rota",
    "private": true,
    "type": "module",
    "workspaces": ["packages/*"],
    "scripts": {
      "test": "npm test --workspaces --if-present",
      "typecheck": "npm run typecheck --workspaces --if-present",
      "bench": "npm run bench -w @rota/engine"
    }
  }
  ```
- `packages/engine/package.json` has `"main": "src/index.ts"` and `"types": "src/index.ts"`. It ships TypeScript source; there is no build step. Vite compiles it directly.
- **The engine's public API** is `packages/engine/src/index.ts`:
  ```ts
  export * from './types';
  export * from './dates';
  export { RULES, defaultRuleSettings, type RuleInfo } from './rules';
  export { saudiScfhsPreset, genericPreset, type Preset } from './presets';
  export { generate, whatWouldItTake } from './generate';
  export { validateRota } from './validate';
  export { checkDepartment } from './check';
  export { createHighsSolver, defaultSolver, type Solver, type SolveOptions, type SolveOutcome, type HighsInit } from './solver';
  export { LinearModel, writeLP, type Term, type Row } from './lp';
  ```
- **The solver adapter**, `packages/engine/src/solver.ts` (lines 25–40), takes a loader option that locates the `.wasm` file:
  ```ts
  export interface HighsInit {
    locateFile?: (file: string) => string;
    wasmBinary?: ArrayBuffer;
  }
  export function createHighsSolver(init?: HighsInit): Solver {
    let loaded: ReturnType<typeof highsLoader> | undefined;
    return {
      async solve(model, objective, extraRows, options) {
        loaded ??= highsLoader(init as Parameters<typeof highsLoader>[0]);
  ```
  `generate(input, solver)` and `whatWouldItTake(input, current, date, slotId, solver)` take the solver as an optional last argument. `validateRota(input)` needs no solver.
- **The solver package** `highs` (v1.15.3, MIT) exports its WebAssembly binary under the subpath `highs/runtime`. From `node_modules/highs/package.json`:
  ```json
  "exports": {
    ".": { "types": "./types.d.ts", "import": "./build/highs.mjs", "require": "./build/highs.js", "default": "./build/highs.js" },
    "./runtime": "./build/highs.wasm",
    "./legacy-types": "./types.d.ts"
  }
  ```
  `packages/engine/README.md` currently tells readers to import `'highs/build/highs.wasm?url'`. That path is **not exported** and will fail. Step 8 fixes the README.
- **A ready-made test department** you can copy for the self-test lives in `packages/engine/test/generate.test.ts`, as `standardDepartment()`: 4 consultants, 4 seniors, 8 juniors and 4 Slots. Its helpers are in `packages/engine/test/helpers.ts`. It generates April 2026 with **120 Calls and 0 empty Slots**.
- **No `apps/` directory exists yet.**

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Install | `npm install` (repo root) | exit 0 |
| Typecheck all | `npm run typecheck` | exit 0 |
| Unit tests all | `npm test` | exit 0 (engine: 38 tests) |
| Web build | `npm run build -w @rota/web` | exit 0, `apps/web/dist/index.html` exists |
| Browsers for E2E | `npx playwright install chromium webkit` | exit 0 |
| E2E | `npm run e2e -w @rota/web` | all pass |
| RTL lint | `npm run lint:rtl -w @rota/web` | exit 0 |

## Scope

**In scope** (create or modify only these):
- `package.json` (root): add `"apps/*"` to workspaces, and add scripts `web`, `web:build`, `e2e`.
- `apps/web/**`: everything new.
- `packages/engine/README.md`: only the browser-import snippet (Step 8).
- `.gitignore`: add `apps/web/test-results/` and `apps/web/playwright-report/`.

**Out of scope**:
- Anything else in `packages/engine/` (src, tests, fixtures). The engine is finished. If it seems to need a change, STOP and report.
- State management and persistence (plan 002), and any real feature screens (plans 003+). This plan only creates placeholder pages.

## Git workflow

- Create branch `advisor/001-web-scaffold` from your current HEAD.
- Commit per step where it builds. Style: an imperative summary line, a blank line, a short body, then `Co-Authored-By: Claude <noreply@anthropic.com>`. Example from `git log`: "Snapshot of the old local-first rota app before rewrite".
- Do NOT push, merge or open a PR.
- Before your first commit, record your starting point: `BASE=$(git rev-parse HEAD)`. Scope checks compare against it: `git diff --name-only $BASE...HEAD` plus `git status --short` for uncommitted work.

## Steps

### Step 1: Register the app workspace

- Add `"apps/*"` to the root `workspaces` array, after `"packages/*"`.
- Add these root scripts:
  - `"web": "npm run dev -w @rota/web"`
  - `"web:build": "npm run build -w @rota/web"`
  - `"e2e": "npm run e2e -w @rota/web"`

Create `apps/web/package.json`:

```json
{
  "name": "@rota/web",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "preview": "vite preview --port 4173 --strictPort",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "e2e": "playwright test",
    "lint:rtl": "node scripts/check-rtl.mjs"
  },
  "dependencies": {
    "@rota/engine": "*",
    "react": "^19.3.0",
    "react-dom": "^19.3.0",
    "react-router": "^8.4.0"
  },
  "devDependencies": {
    "@playwright/test": "^1.63.0",
    "@tailwindcss/vite": "^4.3.3",
    "@testing-library/react": "^16.3.3",
    "@types/react": "^19",
    "@types/react-dom": "^19",
    "@vitejs/plugin-react": "^6.1.1",
    "jsdom": "^30.1.1",
    "tailwindcss": "^4.3.3",
    "typescript": "^7.0.2",
    "vite": "^8.3.1",
    "vitest": "^5.0.2"
  }
}
```

(These versions were current on 2026-09-28. If `npm install` fails to resolve one, use the latest release of the same major version and note it in your report.)

**Verify**: `npm install` → exit 0, and `ls node_modules/@rota/` lists `engine` and `web`.

### Step 2: TypeScript, Vite and Vitest config

`apps/web/tsconfig.json`:
- Strict, with `noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax` and `isolatedModules`.
- `"jsx": "react-jsx"`, `"module": "ESNext"`, `"moduleResolution": "Bundler"`, `"target": "ES2022"`.
- `"lib": ["ES2022", "DOM", "DOM.Iterable", "WebWorker"]`.
- `"types": ["vite/client"]`, `"noEmit": true`, `"skipLibCheck": true`.
- `"include": ["src", "e2e", "test", "vite.config.ts", "playwright.config.ts"]`.

The engine's tsconfig is the style reference: `packages/engine/tsconfig.json`.

`apps/web/vite.config.ts`:

```ts
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  worker: { format: 'es' },
  // Pre-bundling rewrites the solver's module and breaks how it finds its .wasm file.
  optimizeDeps: { exclude: ['highs'] },
  test: { environment: 'jsdom', setupFiles: ['./test/setup.ts'], include: ['src/**/*.test.{ts,tsx}'] },
});
```

`apps/web/test/setup.ts`: an empty module with a comment, for now.

`apps/web/index.html`:
- `<html lang="en" dir="ltr">`
- `<meta name="viewport" content="width=device-width, initial-scale=1">`
- `<title>Rota</title>`
- `<div id="root"></div>`
- `<script type="module" src="/src/main.tsx"></script>`

**Verify**: `npx tsc --noEmit -p apps/web` → it may complain only that `src/main.tsx` is missing. Fine until Step 4.

### Step 3: Conventions (text catalogue, right-to-left-safe styling, UI primitives)

These conventions bind every later plan. Write them down exactly.

**a. Text catalogue.** Create `apps/web/src/i18n/en.ts` exporting `export const en = { … } as const`, a flat map of dotted keys to English strings. Start with `app.title`, `nav.home`, `nav.setup`, `nav.inputs`, `nav.rota`, `nav.fairness`, `nav.compare` and `nav.settings`.

Create `apps/web/src/i18n/index.ts`:

```ts
import { en } from './en';
export type TextKey = keyof typeof en;
/** Every user-facing string goes through t(). Placeholders look like {name}. */
export function t(key: TextKey, vars?: Record<string, string | number>): string {
  let s: string = en[key];
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}
export const direction: 'ltr' | 'rtl' = 'ltr';
```

Rule: **no hard-coded user-facing strings in components**. Test files are exempt.

**b. Styling.**
- `apps/web/src/index.css` starts with `@import "tailwindcss";`.
- Define design tokens in a Tailwind v4 `@theme` block: colours `--color-surface`, `--color-surface-2`, `--color-text`, `--color-muted`, `--color-accent`, `--color-hard` (red), `--color-strict` (amber), `--color-soft` (blue) and `--color-ok` (green).
- Add dark values under `@media (prefers-color-scheme: dark)`.
- **Use logical properties only**, so the app flips correctly in Arabic:
  - Tailwind classes `ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`, `end-*`, `text-start`, `text-end`, `border-s`, `border-e`, `rounded-s`, `rounded-e`.
  - **Never** `ml-*`, `mr-*`, `pl-*`, `pr-*`, `left-*`, `right-*`, `text-left`, `text-right`, `border-l`, `border-r`, `rounded-l` or `rounded-r`.
  - In CSS, use `margin-inline-start` rather than `margin-left`, and so on.

Create `apps/web/scripts/check-rtl.mjs`:
- It walks `apps/web/src/**/*.{ts,tsx,css}`.
- It exits 1 and lists `file:line` for any match of `/\b(-?(ml|mr|pl|pr|left|right)-[\w[\]./-]+|text-(left|right)|border-(l|r)(-\w+)?|rounded-(l|r)(-\w+)?)\b/` inside a `className` or `class` string, or of `/margin-(left|right)|padding-(left|right)|\b(left|right):/` inside `.css` files.
- Otherwise it exits 0.

**c. UI primitives** go in `apps/web/src/ui/`, each small, typed and accessible:
- `Button.tsx`: variants `primary | secondary | danger | ghost`; `type="button"` by default.
- `Field.tsx`: a `<label>` wrapping a label and its input, with optional hint and error text.
- `Select.tsx`
- `Card.tsx`
- `Badge.tsx`: variants `hard | strict | soft | ok | muted`, using the colour tokens.
- `Table.tsx`: a thin wrapper that keeps a `<table>` scrollable on narrow screens.
- `Dialog.tsx`: wraps the native `<dialog>`, with an `open` prop and `onClose`.
- `Tabs.tsx`
- `EmptyState.tsx`
- `index.ts`: re-exports all of them.

**Verify**: `npm run lint:rtl -w @rota/web` → exit 0.

### Step 4: App shell and routes (placeholders)

`apps/web/src/main.tsx`:
- Imports `./index.css`.
- Sets `document.documentElement.dir = direction` and `lang = 'en'`.
- Renders the router.

`apps/web/src/routes.tsx` uses `createBrowserRouter` from `react-router`, with a layout route (`App.tsx`: header with `t('app.title')`, nav links and `<Outlet/>`) and these children:

| Path | Component | Purpose (filled by later plans) |
|---|---|---|
| `/` | `pages/HomePage.tsx` | Department list (plan 002) |
| `/setup` | `pages/SetupPage.tsx` | Setup wizard (plans 003, 004, 006) |
| `/inputs/:month` | `pages/InputsPage.tsx` | Monthly inputs (plan 009) |
| `/rota/:month` | `pages/RotaPage.tsx` | Rota editor (plans 010, 011, 012) |
| `/fairness/:month` | `pages/FairnessPage.tsx` | Fairness (plan 013) |
| `/compare/:month` | `pages/ComparePage.tsx` | Comparison (plan 014) |
| `/settings` | `pages/SettingsPage.tsx` | Settings and backups (plan 002) |
| `/settings/diagnostics` | `pages/DiagnosticsPage.tsx` | Engine self-test (this plan) |

- Placeholder pages render a heading from `t()` and an `EmptyState` saying "Coming soon"; add the text keys.
- Nav links for month routes use the current month, as `YYYY-MM` from `new Date()`, through a helper `currentMonth()` in `apps/web/src/lib/month.ts`. Write a unit test for it.

**Verify**: `npm run dev -w @rota/web`, open `http://localhost:5173/`: the layout and nav render, and every link opens its placeholder page without console errors. Stop the dev server afterwards. Then `npm run typecheck -w @rota/web` → exit 0.

### Step 5: The engine worker and client

`apps/web/src/engine/protocol.ts`:

```ts
import type { Call, GenerateInput, GenerateResult, ISODate, ValidateInput, ValidationResult, WhatWouldItTake } from '@rota/engine';
export type EngineRequest =
  | { id: number; kind: 'generate'; input: GenerateInput }
  | { id: number; kind: 'validate'; input: ValidateInput }
  | { id: number; kind: 'whatWouldItTake'; input: GenerateInput; current: Call[]; date: ISODate; slotId: string };
export type EngineResponse = { id: number; ok: true; result: unknown } | { id: number; ok: false; error: string };
export type { GenerateResult, ValidationResult, WhatWouldItTake };
```

`apps/web/src/engine/engine.worker.ts` builds one solver per worker, loading the `.wasm` file through Vite's `?url` import of the **exported** subpath:

```ts
/// <reference lib="webworker" />
import { createHighsSolver, generate, validateRota, whatWouldItTake } from '@rota/engine';
import wasmUrl from 'highs/runtime?url';
import type { EngineRequest, EngineResponse } from './protocol';

const solver = createHighsSolver({ locateFile: () => wasmUrl });

self.onmessage = async (event: MessageEvent<EngineRequest>) => {
  const req = event.data;
  try {
    const result =
      req.kind === 'generate' ? await generate(req.input, solver)
      : req.kind === 'validate' ? validateRota(req.input)
      : await whatWouldItTake(req.input, req.current, req.date, req.slotId, solver);
    self.postMessage({ id: req.id, ok: true, result } satisfies EngineResponse);
  } catch (err) {
    self.postMessage({ id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) } satisfies EngineResponse);
  }
};
```

If TypeScript rejects `import wasmUrl from 'highs/runtime?url'`, add `apps/web/src/engine/wasm.d.ts` containing `declare module 'highs/runtime?url' { const url: string; export default url; }`.

`apps/web/src/engine/client.ts`: **this is the only way the UI reaches the engine.**

```ts
export interface EngineClient {
  generate(input: GenerateInput): Promise<GenerateResult>;
  validate(input: ValidateInput): Promise<ValidationResult>;
  whatWouldItTake(input: GenerateInput, current: Call[], date: ISODate, slotId: string): Promise<WhatWouldItTake>;
  /** Stops any running solve: pending promises reject with Error('cancelled'); a fresh worker starts. */
  cancel(): void;
}
export function getEngine(): EngineClient;              // lazily creates one worker-backed client
export function setEngineForTests(client: EngineClient | null): void; // unit tests inject a fake
```

- Create the worker with `new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' })`.
- Match responses to requests by an incrementing `id`.
- Handle `worker.onerror` by rejecting every pending request.

**Verify**: `npm run typecheck -w @rota/web` → exit 0.

### Step 6: The diagnostics page (engine self-test)

`apps/web/src/engine/sample.ts` exports `sampleDepartment(): Department`. Copy the shape of `standardDepartment()` from `packages/engine/test/generate.test.ts`, together with the `department`, `doctor`, `juniors`, `seniors` and `slot` helpers it uses from `packages/engine/test/helpers.ts`, re-typed inline. Do not import from the engine's `test/` folder. The result:
- 4 consultants, 4 seniors, 8 juniors.
- Slots, with these exact ids and **display names** (later plans' tests refer to them): `cons` "Consultant" (Weekend Block), `senior` "Senior", `ward` "Junior Ward" and `er` "Junior ER". `ward` and `er` share balance group `junior`.
- Doctors named `C1`–`C4`, `S1`–`S4` and `J1`–`J8`, with Grades `consultant`, `senior` and `junior` (named "Consultant", "Senior Resident" and "Junior Resident"; the last two are resident Grades).
- All Calls 24 h from 07:00.
- `defaultRuleSettings()` with `spacing.strength = 'off'` and `weeklyHours.strength = 'off'`.
- Weekend days `[5, 6]`, `trainingYearStartMonth: 10`.

`pages/DiagnosticsPage.tsx`:
- A button "Run engine self-test" calls `getEngine().generate({ department: sampleDepartment(), month: '2026-04' })`.
- While it runs, show elapsed seconds and a Cancel button that calls `cancel()`.
- Then render `data-testid="selftest-result"` containing these lines (text keys, with placeholders):
  - `Status: optimal`
  - `Calls: 120`
  - `Empty Slots: 0`
  - `Strict cost: 0`
  - `Time: 2.3 s`
- On error, render the message in `data-testid="selftest-error"`.

Add a link to this page from `SettingsPage`.

**Verify**: `npm run dev -w @rota/web`, then open `/settings/diagnostics` and click the button. The result shows `Calls: 120` and `Empty Slots: 0` within about 10 s, and the page stays responsive: the elapsed counter keeps ticking.

If the solver fails to load in the worker, try the fallback below before stopping:

```ts
const binary = await fetch(wasmUrl).then((r) => r.arrayBuffer());
const solver = createHighsSolver({ wasmBinary: binary });
```

(Build the solver lazily on first request, since workers cannot await at top level in every browser.)

### Step 7: Tests (unit and browser)

**Unit tests (Vitest, jsdom):**
- `src/i18n/index.test.ts`: `t` replaces placeholders, and every value in `en` is a non-empty string.
- `src/lib/month.test.ts`: `currentMonth()` returns `YYYY-MM`.
- `src/engine/client.test.ts`: `setEngineForTests(fake)` makes `getEngine()` return the fake.
- `src/App.test.tsx`: renders the router with `createMemoryRouter` at `/` and `/settings`. Headings appear.

**Browser tests (Playwright):** `apps/web/playwright.config.ts`:
- `testDir: 'e2e'`, `timeout: 120_000`.
- `webServer: { command: 'npm run build && npm run preview', port: 4173, reuseExistingServer: true, timeout: 180_000 }`.
- `use: { baseURL: 'http://localhost:4173' }`.
- Projects `chromium` (Desktop Chrome) and `webkit` (Desktop Safari). This product targets Apple users first, so WebKit matters.

`apps/web/e2e/engine.spec.ts`:
1. Go to `/settings/diagnostics` and click the self-test button.
2. Expect `getByTestId('selftest-result')` to contain `Calls: 120` and `Empty Slots: 0` within 90 s.
3. Expect no `console` errors, collected via `page.on('console')`.

**Verify**:
- `npm test -w @rota/web` → all pass.
- `npx playwright install chromium webkit && npm run e2e -w @rota/web` → 2 passed (chromium and webkit).

### Step 8: Fix the engine README's browser snippet

In `packages/engine/README.md`, section "Running it in a browser":
- Replace `import wasmUrl from 'highs/build/highs.wasm?url'; // Vite` with `import wasmUrl from 'highs/runtime?url'; // Vite`.
- Replace the sentence "So far only Node has been verified. The phase 1 web app plan includes checking this path in a real browser." with "Verified in Chromium and WebKit by `apps/web/e2e/engine.spec.ts`."
- If you had to use the `wasmBinary` fallback in Step 6, show that snippet instead.

**Verify**: `grep -n "highs/runtime" packages/engine/README.md` → one match, and `grep -c "build/highs.wasm" packages/engine/README.md` → 0.

## Test plan

- Unit: the four test files in Step 7.
- Browser: `e2e/engine.spec.ts` in two browsers. This is the proof ADR 0001 needs.
- Regression: the root `npm test` still runs the engine's 38 tests.

## Done criteria

- [ ] `npm install && npm run typecheck && npm test` → exit 0 (engine 38 tests and web unit tests pass).
- [ ] `npm run build -w @rota/web` → exit 0.
- [ ] `npm run lint:rtl -w @rota/web` → exit 0.
- [ ] `npm run e2e -w @rota/web` → 2 passed (chromium and webkit).
- [ ] `grep -rn "highs" apps/web/src --include=*.tsx` → no matches. Only `src/engine/` touches the solver.
- [ ] `git diff --name-only $BASE...HEAD` and `git status --short` show only `package.json`, `package-lock.json`, `.gitignore`, `apps/web/**` and `packages/engine/README.md`.

## STOP conditions

- The solver fails to load in the worker in either browser after trying **both** `locateFile` and the `wasmBinary` fallback. Report the browser, the console error and the network request for the `.wasm` file.
- Generation in the browser gives a different result from Node for the sample department (not 120 Calls and 0 empty Slots). That would mean an engine bug. Do not patch the engine.
- Any step appears to need changes in `packages/engine/src` or `packages/engine/test`.
- The self-test takes longer than 60 s in Chromium. Performance would then be a real problem; report the stage timings from `result.stages`.

## Maintenance notes

- **Every later plan reaches the engine through `getEngine()`.** Adding an engine capability means one new `kind` in `protocol.ts`, one branch in the worker and one method on the client.
- The `highs` package is excluded from pre-bundling. If a Vite upgrade breaks the `?url` import, the `wasmBinary` fallback is the escape hatch.
- The RTL lint is a cheap guard. Keep it in CI once CI exists, and extend it rather than weaken it.
- The diagnostics page is also the first support tool: "run the self-test and tell me what it says".
