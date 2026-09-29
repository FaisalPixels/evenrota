You are implementing phase 1 of **Rota**, a monthly on-call scheduling web app for hospital departments. The work is already fully planned. Your job is to **execute the plans exactly as written**, one at a time, verifying each one before moving on.

## Where things are

- Repository: `/Users/Fawwaz/Rota app` (git). Work on branch **`phase-1`**. **Never commit to or merge into `main`. Never push.**
- **Already done and merged into `phase-1`:**
  - `packages/engine`: the scheduling engine, finished.
  - Plan 001: the web app skeleton, with the engine running in a Web Worker.
  - Plan 002: saving in the browser, backups and departments.
- **Your plans, in this order:**
  1. **016** (fixes from the review of plan 001; do it first)
  2. then **003, 004, 005, 006, 007, 008, 009, 010, 011, 012, 013, 014, 015**

  All are in `plans/`. The index `plans/README.md` has the order, dependencies and a status column.

## Read before you start (once)

1. `plans/README.md`, especially **"Conventions established while building"**.
2. `CONTEXT.md`: the product's vocabulary. Use these words exactly in code, UI text and comments.
3. `docs/spec.md`: the agreed product. The plans implement it.
4. `packages/engine/README.md`: the engine's API.

## For each plan, in order

1. **Read the whole plan file** before touching anything. Check that every plan in its "Depends on" line shows `DONE` in `plans/README.md`.
2. **Run its drift check.** If files it describes have changed in ways that contradict its "Current state", stop and report.
3. **Create a branch from `phase-1`**, named `plan/NNN-short-slug`. Record `BASE=$(git rev-parse HEAD)`.
4. **Follow the steps in order.** Run every **Verify** command and confirm the expected result before the next step. Commit after each step, with an imperative summary line.
5. **Stay in scope.** Touch only the files in the plan's "In scope" list. The engine (`packages/engine`) is finished; the only engine change allowed in all of phase 1 is the one plan 010 describes.
6. **Run every item in "Done criteria"** and keep the outputs.
7. **If a STOP condition happens, stop.** Do not improvise around it. Write the report (below) and end your run there.
8. **Review your own diff before merging, not after.** Re-read the whole `git diff $BASE...HEAD` and check these four things. Fix anything you find on the plan branch, with a test that fails before the fix:
   - **(a) Removing and zero:** anything a user can remove, clear, untick or set to 0 is saved correctly, including when an existing record is edited and saved again.
   - **(b) Arabic:** Arabic text and Arabic digits (٠–٩ and ۰–۹) work in every name, text or number the plan reads or matches.
   - **(c) Time zones:** dates stay correct for users both east and west of UTC. A useful test sets `process.env.TZ = 'America/New_York'` at the top of a test file.
   - **(d) Build output:** `npm run build -w @rota/web` prints no new warnings, including chunk-size warnings.

   Record what you checked, and what you found, under a "Self-review" heading in the report's NOTES.
9. When all done criteria pass and the self-review is done:
   - merge into `phase-1` with `git checkout phase-1 && git merge --no-ff plan/NNN-short-slug`;
   - set the plan's row in `plans/README.md` to `DONE`;
   - commit.
10. **Write the plan's report** to `plans/reports/NNN.md` (create the folder if needed), commit it on `phase-1`, then continue with the next plan.

## Rules that apply to every plan

- **Every user-facing string goes through `t()`**, with keys in `apps/web/src/i18n/en.ts`. English only, but right-to-left-ready: **logical CSS only** (`ms-`/`me-`/`ps-`/`pe-`/`text-start`, never `ml-`/`mr-`/`left`/`right`/`text-left`). `npm run lint:rtl -w @rota/web` must pass.
- **Free building blocks only**: open-source packages with MIT, Apache-2.0, BSD, ISC or MPL licences. No paid services. **No CDN or network requests at runtime.**
- **No patient data**, ever. Doctors' names, Grades, phone numbers and schedules only.
- **Test data is made up.** Use made-up names and phone numbers like `0500000001`. Never commit real rota files, and never commit real names or phone numbers from them.
  - The real DMC files in `/Users/Fawwaz/Downloads/` may be used **only** for the optional manual steps some plans describe, and you report **counts only**.
  - The existing engine fixture `packages/engine/test/fixtures/dmc-gs.ts` must stay out of the web app.
- **E2E tests:**
  - Seed with `seedSample(page)` from `apps/web/e2e/helpers/seed.ts`.
  - **Call `await waitForSaved(page)` before any `page.reload()` or `page.goto()` that follows a change.** Autosave takes about 0.4 s.
  - **Port 4173 must be free** when you run `npm run e2e -w @rota/web`, so stop any `npm run preview` you started.
- **Environment:** Node 22 or later. Run `npm install` at the repo root. Install browsers once with `npx playwright install chromium webkit`.
- **Useful commands:**
  - `npm run typecheck`
  - `npm test` (engine 38 tests plus the web unit tests)
  - `npm run build -w @rota/web`
  - `npm run e2e -w @rota/web`
  - `npm run lint:rtl -w @rota/web`

## Report format (`plans/reports/NNN.md`)

```
PLAN: NNN — <title>
STATUS: COMPLETE | STOPPED
BRANCH / MERGE COMMIT: plan/NNN-… / <sha on phase-1, or "not merged">
STEPS: per step — done/skipped + the verification command and its actual result
DONE CRITERIA: each criterion + actual output
STOPPED BECAUSE: (only if STOPPED) which STOP condition, what you observed
FILES CHANGED: list (must match the plan's scope)
NOTES: deviations, surprises, judgment calls — anything a reviewer must know
  Self-review: (a) removing/zero, (b) Arabic, (c) time zones, (d) build output — what you checked and what you found
```

**Only report what you can point to evidence for.** If a verification failed or was skipped, say so plainly. When all plans are done, or you stop, finish with a one-paragraph summary of what was built and what is left.
