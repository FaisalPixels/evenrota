# Plan 015: Phase 1 is proven end to end: one journey test, a spec checklist with no gaps, right-to-left and privacy checks, and a README

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: every earlier plan must have landed:
> `for f in apps/web/src/features/{setup,import-doctors,import-rota,inputs,rota,publish,export,fairness,compare}; do test -d $f || echo "MISSING $f"; done`. No output is expected.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: LOW
- **Depends on**: plans 001–014 (all)
- **Category**: tests
- **Planned at**: commit `PLANNED_AT`, 2026-09-28

## Project brief (read first)

Rota is a monthly on-call scheduling product for hospital departments. **Phase 1** is a local-only web app, `apps/web`: React 19, Vite, Tailwind v4, zustand and IndexedDB. It is built on the finished engine `packages/engine`. Constraints:

- **Free building blocks only.**
- **English, but right-to-left-ready.**
- **No patient data.**

Use `CONTEXT.md` vocabulary. The agreed spec is `docs/spec.md`, and it is the yardstick for this plan.

## Why this matters

Fourteen plans were built separately by different agents. Each has its own tests, but nothing yet proves that a Scheduler can go **from an empty browser to a published, exported Rota** in one sitting, or that every promise in `docs/spec.md` is covered.

This plan closes the loop:
- one realistic journey test;
- a written checklist mapping every spec bullet to the code and test that fulfils it, with gaps listed openly;
- the cross-cutting guarantees (right-to-left safety, no patient data, no network calls, free-only dependencies);
- a root README so a person can run the app.

## Current state

- **Spec sections to check** (`docs/spec.md`):
  1. Product
  2. Setup
  3. Slots and Calls
  4. Rules
  5. Engine
  6. Monthly workflow
  7. Outputs and data
  8. How we will know it works
  9. Engine behaviour settled during the build
  10. Decided later, not now (**not** in phase 1: skip it, but list it)
- **Existing E2E specs** from earlier plans live in `apps/web/e2e/`: `engine`, `persistence`, `setup-people`, `setup-slots-rules`, `import-doctors`, `opening-balance`, `import-rota`, `import-rota-pdf`, `inputs`, `rota-editor`, `publish`, `exports`, `fairness` and `compare`. The seed helper is `apps/web/e2e/helpers/seed.ts`.
- There is **no root `README.md`**. The old one was deleted with the old code.
- The RTL lint (`npm run lint:rtl -w @rota/web`) exists since plan 001.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Everything | `npm run typecheck && npm test && npm run web:build && npm run e2e` | exit 0 |
| RTL lint | `npm run lint:rtl -w @rota/web` | exit 0 |
| Licences | `npx license-checker-rseidelsohn --production --summary --start apps/web` (or `npm ls --prod --all` and inspect) | MIT / Apache-2.0 / BSD / ISC / MPL only |

## Scope

**In scope:**
- `apps/web/e2e/journey.spec.ts` and `apps/web/e2e/guarantees.spec.ts`: new.
- `apps/web/e2e/fixtures/**`: generated inputs, if needed.
- `docs/phase1-checklist.md`: new.
- `README.md` (root): new.
- `apps/web/src/main.tsx`: **only** to honour a `?dir=rtl` query parameter for testing (Step 3).
- `apps/web/package.json`: **only** to add a `check:privacy` script (Step 2).

**Out of scope**: fixing gaps. **This plan finds and documents gaps; it does not fix features.** Each gap becomes a row in the checklist and a line in your report. The reviewer will write follow-up plans.

## Git workflow

Branch `advisor/015-acceptance` from HEAD. Commit per step, with `Co-Authored-By: Claude <noreply@anthropic.com>`. No push or merge.
Before your first commit, record `BASE=$(git rev-parse HEAD)`. Every scope check below compares against it: `git diff --name-only $BASE...HEAD` (committed) plus `git status --short` (uncommitted).

## Steps

### Step 1: The journey test

`apps/web/e2e/journey.spec.ts` is one long test, with `test.setTimeout(300_000)`, that drives **only the UI** and uses made-up names and `05000000xx` numbers:

1. **Home**: create the department "Journey Surgery" with the Saudi (SCFHS) Preset.
2. **Setup, Department**: keep the defaults, and set the Unit label to "Team".
3. **Setup, People**: import doctors by pasting **5 consultants, 6 seniors (R4) and 12 juniors (R2)** (tab-separated, with Grade, Level and phone). Then give each consultant **one** OR weekday (Sunday to Thursday, all different) and one PM clinic, and create 2 Teams. This staffing is deliberate: under the Saudi Preset's limits (at most 6–7 Calls and 2 weekends a month for residents), fewer people makes Strict breaks certain.
4. **Setup, Residents**: attach each resident to a consultant for this quarter, using the quick-fill.
5. **Setup, Slots**: add the "Consultant (24 h, Weekend Block)", "Senior (24 h)" and "Junior Ward + Junior ER (balanced)" templates.
6. **Setup, Rules**: check that "Post-call on the Academic Day" shows Soft (the Saudi Preset default), and set the Call Gap to 3 (unchanged).
7. **Setup, Opening Balance**: set the first month to next month, and fill one previous-month cell.
8. **Finish setup**, which lands on Inputs.
9. **Inputs**: add one Leave (a junior, 3 days), one approved Day-off Request, one Preference ("avoid Fridays") and the Saudi holidays for the year.
10. **Rota**: Generate. Within 90 s, expect **"0 empty Slots"**. Also check the Strict breaks count: if it is above 0, every Strict break in the breaks list must show a "Why not someone else?" list. Do not assert that the count is 0. Also expect:
    - the Leave junior not on call during the Leave;
    - no Call on the approved day off.
11. **Edit**: assign a "Would break" candidate somewhere. The Strict count goes up. Undo.
12. **Publish** and capture the backup download. **Make changes**: Find cover on one cell. **Publish 1st revise**, and capture the second backup.
13. **Share**: download the PDF, Excel and page file. Their sizes are above 0, the PDF starts `%PDF` and the Excel file starts `PK`.
14. **Fairness**: no Calls cell is marked hard.
15. **Compare**: run the engine, and the Engine column shows `0` empty Slots.
16. **Settings**:
    - download a backup;
    - delete the department;
    - restore the backup.
    The department and its Revision "1st revise" are back.

**Verify**: `npm run e2e -w @rota/web -- journey` → passes in Chromium and WebKit.

### Step 2: The guarantees test

`apps/web/e2e/guarantees.spec.ts` covers:
- **No network calls beyond the app's own origin.** During the journey's core actions (seed, generate, export), `page.on('request')` records requests. Every URL's origin equals `baseURL`'s origin. `data:` and `blob:` are allowed.
- **Works offline after load.** After loading `/`, call `context.setOffline(true)`, then generate a Rota for the seeded department. It succeeds: the engine and its `.wasm` are already loaded or cached.
  - If this fails because the `.wasm` is fetched lazily on first use, first trigger one generation online, then go offline and generate again.
  - If it still fails, record it as a gap. Do not add a service worker in this plan.
- **No patient data.** In the source tree, `grep -rniE "patient|mrn|medical record|diagnos" apps/web/src` gives no matches. Run it from the test with Node `fs`, or as a separate npm script `check:privacy`.

### Step 3: Right-to-left smoke test

- In `apps/web/src/main.tsx`, when `new URLSearchParams(location.search).get('dir') === 'rtl'`, set `document.documentElement.dir = 'rtl'`. This is a test hook for the future Arabic phase; document it in a comment.
- In `guarantees.spec.ts`: for each main route (`/`, `/setup`, `/inputs/<m>`, `/rota/<m>`, `/fairness/<m>` and `/settings`), open it with `?dir=rtl` on the seeded department. Assert:
  1. `document.documentElement.scrollWidth <= window.innerWidth + 1`, meaning no horizontal page overflow.
  2. The nav's first link sits on the right half of the screen (`boundingBox().x > viewport.width / 2`).
- Take screenshots into `test-results/` for the reviewer. Do not commit them.

### Step 4: The spec checklist (the gap finder)

Write `docs/phase1-checklist.md`, a table with **one row per bullet** in `docs/spec.md` sections 1–9. Section 10 is listed with the status "Later".

Columns:

| Spec item (quote, short) | Status | Where (file) | Proven by (test) |
|---|---|---|---|

- **Status** is one of Done, Partial, Gap or Later.
- **Where** is the file that implements it.
- **Proven by** is the test file and test name that proves it.
- **Rules for filling it honestly:**
  - "Done" requires a test that would fail if the item broke.
  - If you can only point to code, it is "Partial".
  - If nothing implements it, it is "Gap".
- End the file with a **"Gaps"** section listing every Partial and Gap, each with one line on what is missing.

**Verify**: `grep -c "^|" docs/phase1-checklist.md` is at least the number of bullets in spec sections 1–9. Count them with `awk '/^## 1\./,/^## 10\./' docs/spec.md | grep -cE "^\s*[-*] |^\|"` and note that number in your report.

### Step 5: Licence check and README

**Licences**:
- List the production dependency licences of `apps/web` and `packages/engine`.
- Any licence other than MIT, Apache-2.0, BSD-2/3, ISC, 0BSD or MPL-2.0 is a gap. Note it; do not replace it.
- Put the summary in the checklist under "Free building blocks".

**Root `README.md`**, short and plain:
- What Rota is (two sentences).
- Phase 1: a local-only web app; its data lives in this browser; make backups.
- How to run it:
  - `npm install`
  - `npm run web` → http://localhost:5173
  - `npm run web:build`
- How to check it: `npm test`, `npm run e2e`.
- Links to `CONTEXT.md`, `docs/spec.md`, `docs/adr/`, `packages/engine/README.md` and `docs/phase1-checklist.md`.

**Verify**: `npm run typecheck && npm test && npm run web:build && npm run e2e` → exit 0.

## Test plan

- `journey.spec.ts`: the whole Scheduler journey through the UI.
- `guarantees.spec.ts`: network isolation, offline use, the privacy grep, and right-to-left layout.
- The checklist is the traceability matrix. It is judged on honesty, not on how many rows say "Done".

## Done criteria

- [ ] `npm run typecheck && npm test && npm run web:build && npm run e2e` → exit 0, OR failures happen only in tests that document known gaps. Those tests must be marked `test.fixme` with the gap id from the checklist, and listed in your report.
- [ ] `docs/phase1-checklist.md` exists, covers every bullet of spec sections 1–9, and ends with a Gaps section.
- [ ] Root `README.md` exists and its commands work as written.
- [ ] `npm run lint:rtl -w @rota/web` → exit 0.
- [ ] `git diff --name-only $BASE...HEAD` and `git status --short` list only in-scope paths.

## STOP conditions

- An earlier plan's feature directory is missing. Report which, and do not write tests against features that don't exist.
- The journey fails at a step for a reason that is clearly a bug in an earlier plan's feature. **Do not fix it.** Mark the step `test.fixme` with a checklist gap id, finish the rest, and report it.
- Offline generation fails. Record it as a gap (it matters for a local-only product), and do not add caching or a service worker here.

## Maintenance notes

- `docs/phase1-checklist.md` is the handover document for phase 2 (brand and design, then the Apple app). Keep it updated when gaps are closed.
- The `?dir=rtl` hook is how the Arabic phase will be tested. Keep it.
- The journey test is slow (several minutes). Keep it out of any fast pre-commit hook and run it before releases.
