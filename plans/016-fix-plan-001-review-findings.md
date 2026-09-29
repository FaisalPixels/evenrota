# Plan 016: Close the six review findings on plan 001 (test isolation, RTL guard, engine client, accessibility)

> **Execute this plan right after plan 002 and before plan 003.** It is numbered 016 only because plans are numbered in the order they were written.
>
> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md`.
>
> **Drift check (run first)**: `git diff --stat 52719e7..HEAD -- apps/web/playwright.config.ts apps/web/scripts/check-rtl.mjs apps/web/src/engine/client.ts apps/web/src/pages/DiagnosticsPage.tsx apps/web/src/ui/Tabs.tsx apps/web/src/ui/Field.tsx`
> Any change there since this plan was written is a STOP condition: compare it with the excerpts first.

## Status

- **Priority**: P1 (findings 1–3 can hide or cause bugs in every later plan)
- **Effort**: S
- **Risk**: LOW
- **Depends on**: plans/002-app-state-persistence-backups.md
- **Category**: bug / tests / dx
- **Planned at**: commit `52719e7`, 2026-09-28

## Project brief (read first)

Rota is a monthly on-call scheduling product for hospital departments. **Phase 1** is a local-only web app, `apps/web`: React 19, Vite, Tailwind v4, zustand and IndexedDB. It is built on the finished engine `packages/engine`. Constraints:

- Free building blocks only.
- English, but right-to-left-ready.
- No patient data.

**Conventions:**
- Every user-facing string goes through `t()` (`apps/web/src/i18n`).
- Logical CSS only, enforced by `npm run lint:rtl -w @rota/web`.
- UI primitives come from `apps/web/src/ui`.

## Why this matters

A review of plan 001's merged code found three medium problems and three small ones:

1. The browser tests can silently test **the wrong build**.
2. The right-to-left guard **misses exactly where this codebase keeps its class names**.
3. **One crash of the engine worker makes every later engine call hang forever.**
4. Pressing Cancel in Diagnostics shows "Error: cancelled".
5. Tabs cannot be used with the keyboard.
6. Form fields read their hint and error text as part of their name to screen readers.

All six are cheap to fix now and expensive to discover later.

## Current state (verified at `52719e7`)

1. **`apps/web/playwright.config.ts:9`** has `reuseExistingServer: true`. If any server is already listening on port 4173 (another checkout, another agent's worktree, a forgotten `npm run preview`), Playwright tests **that** server's build instead of this one, and still reports passes.
2. **`apps/web/scripts/check-rtl.mjs`** only checks class strings written directly inside `className=` or `class=` attributes (the `CLASS_ATTR_RE` regex). This codebase keeps class names in lookup objects instead. For example, `apps/web/src/ui/Button.tsx`:
   ```ts
   const VARIANT_CLASSES: Record<ButtonVariant, string> = {
     primary: 'bg-accent text-white hover:opacity-90',
   ```
   `ui/Badge.tsx` does the same. A physical class such as `ml-2` added to one of these maps would pass the lint.
3. **`apps/web/src/engine/client.ts`**: `worker.onerror` rejects the pending requests but does not replace the dead worker:
   ```ts
   worker.onerror = (event: ErrorEvent) => {
     const error = new Error(event.message || 'The engine worker failed to load or crashed.');
     for (const p of this.pending.values()) p.reject(error);
     this.pending.clear();
   };
   ```
   Every later `send()` posts to the dead worker, so its promise never settles. There is also no `onmessageerror` handler.
4. **`apps/web/src/pages/DiagnosticsPage.tsx`**: `cancel()` sets the status to `idle`. The `run()` still awaiting `generate()` then rejects with `Error('cancelled')`, and its `catch` sets the status to `error`. The page ends up showing "Error: cancelled".
5. **`apps/web/src/ui/Tabs.tsx`**: the tabs have `role="tab"`/`tablist` but lack the rest of the WAI-ARIA tabs pattern:
   - no arrow-key navigation;
   - no roving `tabIndex`;
   - no `id`/`aria-controls` on tabs;
   - no `aria-labelledby` on the panel.
6. **`apps/web/src/ui/Field.tsx`**: the hint and error `<span>`s sit **inside** the `<label>`, so they become part of the input's accessible name.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Install | `npm install` | exit 0 |
| Typecheck | `npm run typecheck` | exit 0 |
| Unit tests | `npm test` | engine 38 + web all pass |
| E2E | `npm run e2e -w @rota/web` | all pass |
| RTL lint | `npm run lint:rtl -w @rota/web` | exit 0 |

## Scope

**In scope**:
- `apps/web/playwright.config.ts`
- `apps/web/scripts/check-rtl.mjs`
- `apps/web/src/engine/client.ts` and `client.test.ts`
- `apps/web/src/pages/DiagnosticsPage.tsx` and `DiagnosticsPage.test.tsx` (new)
- `apps/web/src/ui/Tabs.tsx`, `apps/web/src/ui/Field.tsx`, and new tests `apps/web/src/ui/Tabs.test.tsx` and `apps/web/src/ui/Field.test.tsx`

**Out of scope**: everything else, especially `packages/engine`, `apps/web/src/state` and the e2e seed helper.

## Git workflow

Branch `plan/016-review-fixes` from `phase-1`. One commit per finding, each with an imperative summary. Do not push. Merge back into `phase-1` only after the done criteria pass.

## Steps

### Step 1: Never reuse a stranger's server (finding 1)

In `playwright.config.ts`, set `reuseExistingServer: false`. Playwright then fails loudly if port 4173 is busy.

**Verify**:
1. Start `npx vite preview --port 4173 --strictPort` from `apps/web` in the background.
2. Run `npm run e2e -w @rota/web`. It must **fail** with a port-in-use error.
3. Stop the preview.
4. Run `npm run e2e -w @rota/web` again. It must pass.

### Step 2: Make the RTL guard see every class string (finding 2)

In `check-rtl.mjs`, check **every string literal** in `.ts`/`.tsx` files: `'…'`, `"…"` and template literals, **not only** those in `className=`/`class=` attributes. Report a string when any of its whitespace-separated tokens matches the existing `TAILWIND_CLASS_RE` **as a whole token**. Strip Tailwind variant prefixes first: `hover:ml-2` counts as `ml-2`.

To avoid false alarms on prose, skip:
- `apps/web/src/i18n/**`
- comments (`//` lines and `/* … */` blocks)

**Verify**:
- `npm run lint:rtl -w @rota/web` → exit 0 on the current code.
- Temporarily add `ghost: 'ml-2'` to `VARIANT_CLASSES` in `Button.tsx`. The lint now exits 1 and names `Button.tsx`. Revert it.
- Temporarily add the text `'Arabic reads right-to-left'` to `en.ts`. It is not reported. Revert it.

### Step 3: Recover from a crashed engine worker (finding 3)

In `client.ts`, `onerror`:
1. Rejects the pending requests, as today.
2. Terminates the broken worker.
3. Calls `this.worker = this.spawn()`, so the next request gets a fresh worker.

Add `worker.onmessageerror`, which rejects the pending requests with `Error('The engine worker sent a message that could not be read.')`.

**Tests** in `client.test.ts`: stub the global `Worker` with a fake class and construct the real client through `getEngine()` (after `setEngineForTests(null)`).
- Firing `onerror` rejects a pending `validate()`.
- A **second** `validate()` goes to a **new** fake instance, which answers it.
- `cancel()` rejects pending requests with the message `cancelled`.

### Step 4: Cancelling the self-test is not an error (finding 4)

In `DiagnosticsPage.tsx`, the `catch` in `run()` ignores `Error('cancelled')` (message exactly `cancelled`) and returns the page to idle without an error message.

**Verify**: the unit test `DiagnosticsPage.test.tsx` (new, in scope) uses a fake engine whose `generate` rejects with `Error('cancelled')`, clicks Run, and asserts that no `selftest-error` element appears.

### Step 5: Keyboard-accessible Tabs (finding 5)

Implement the WAI-ARIA tabs pattern in `Tabs.tsx`:
- Each tab gets `id="tab-<id>"` and `aria-controls="panel-<id>"`, and the panel gets `id="panel-<id>"` and `aria-labelledby="tab-<id>"`. Prefix ids with a `useId()` value so two Tabs on one page don't clash.
- **Roving tabIndex**: the active tab is 0 and the others are -1.
- **Arrow keys** move between tabs and activate them, respecting `document.dir`: in `rtl`, Right Arrow means previous. **Home** and **End** jump to the first and last tab.

**Test** (`Tabs.test.tsx`):
- ArrowRight activates the next tab.
- End activates the last.
- With `document.documentElement.dir = 'rtl'`, ArrowRight activates the previous tab. Reset `dir` afterwards.

### Step 6: Hint and error are descriptions, not names (finding 6)

In `Field.tsx`:
- Use `useId()` for a stable id when neither `id` nor `name` is given.
- Put the hint and error `<span>`s **after** the `</label>`, inside a wrapper `<div className="flex flex-col gap-1">`.
- Reference them from the input with `aria-describedby`.
- Set `aria-invalid` when `error` is present.

**Test** (`Field.test.tsx`): `getByRole('textbox', { name: 'Name' })` finds the input when a hint is present, with the accessible name exactly "Name". `aria-describedby` points at the hint.

**Verify** (whole plan): `npm run e2e -w @rota/web` still passes. The existing tests use `getByLabel('Name')`, `getByLabel('Department name')` and `getByLabel('Backup file')`, which must keep working.

## Done criteria

- [ ] `npm run typecheck && npm test` → exit 0.
- [ ] `npm run e2e -w @rota/web` → all pass (chromium and webkit), with nothing else on port 4173.
- [ ] `npm run lint:rtl -w @rota/web` → exit 0, and the Step 2 negative check was observed to fail as expected.
- [ ] `grep -n "reuseExistingServer" apps/web/playwright.config.ts` → `false`.
- [ ] Only in-scope files changed.

## STOP conditions

- Any in-scope file differs from the excerpts above.
- Making Field's hint an `aria-describedby` breaks an existing e2e `getByLabel` query that cannot be fixed within scope.
- The stricter RTL lint reports violations in existing code outside `i18n`. List them and stop; do not change files outside scope.

## Maintenance notes

- Later plans put more class maps in `ui/` and `features/`. The stricter lint covers them automatically.
- With `reuseExistingServer: false`, stop any `npm run preview` you started before running the E2E tests.
