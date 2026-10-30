# Contributing to Evenrota

Evenrota is a private, proprietary project (see `LICENSE`). This guide is
for named collaborators. It keeps human work and the existing agent
pipeline out of each other's way.

## Before you start (read these five things)

1. [`README.md`](README.md): what the product is and how to run it.
2. [`SAFETY.md`](SAFETY.md): what the solver does and does not guarantee.
   Do not soften or strengthen its claims without the planner.
3. [`CONTEXT.md`](CONTEXT.md): the product's vocabulary. Use these words
   exactly in interface text, code and comments.
4. [`docs/spec.md`](docs/spec.md), especially section 9 (settled
   decisions) and section 10 (what is deliberately later).
5. [`packages/engine/README.md`](packages/engine/README.md) before
   touching anything under `packages/engine`.

If code and spec disagree, stop and ask. Do not guess.

## Branches and pull requests

- Branch from `phase-2`. Name planned work `plan/<slug>` and small human
  fixes `fix/<slug>`. One topic per branch.
- Open a pull request back into `phase-2`. Never push to `phase-2`
  directly.
- Never touch `main`. It is a one-commit snapshot of the old app. Do not
  merge it, rebase onto it or tidy it. Never work on `phase-1`; it is
  frozen history.
- Do not merge your own pull request until the owner or the planner has
  reviewed it.
- Avoid force-pushing a branch under review. If you must, say so in the
  pull request first.
- Commit messages: a short imperative summary line, then a body that
  explains why. Name only the files you changed when staging; avoid
  broad `git add` in a tree you did not clean.

## Run it

Node 22, then at the repo root:

```sh
npm install
npm run web          # dev server
```

Port 4173 must be free for the preview server and for end-to-end tests.
Stop any running preview before running them. Autosave takes about half
a second; end-to-end helpers wait for "All changes saved" before
reloading (`apps/web/e2e/helpers/seed.ts`). Copy that pattern instead of
adding sleeps.

Seed manual and test data with **Try a sample department** on Home
(invented doctors only). Never seed with a real staff list.

## Gates before you open a PR

For any web or engine change, these must pass. Every command below
exists in `package.json`; treat that file as the truth if this list and
the scripts ever drift.

```sh
npm run typecheck
npm run check:schema
npm run lint:rtl -w @rota/web
npm run web:build        # no new warnings; never raise a limit to hide one
```

Plus the unit tests covering what you touched:

```sh
npm test                                   # all workspaces
npx vitest run <file>                      # one file, in its workspace
```

The web `test` script first checks design tokens and icons, then runs
vitest. On a small Mac (16 GB), run the single affected test file or e2e
spec locally and let CI run the rest. Do not run full Playwright suites,
both time-zone test passes, or iOS simulators as a casual local check.

CI (`.github/workflows/web.yml`) runs typecheck, schema checks, the RTL
lint, unit tests under UTC and under Asia/Riyadh, and Playwright on
Chromium and WebKit.

**`check:privacy` is not in CI.** It needs local-only dictionaries that
are never committed, so it runs on the owner's machine. A green pull
request is not privacy-cleared until the owner has run
`npm run check:privacy` against it.

Every bug fix needs a test that fails without the fix. Name that test in
the pull request description. If you change engine defaults, presets or
rule strengths, update `SAFETY.md` and the README table in the same pull
request. If you replace an Apple placeholder screen, update the README
"What works today" table in the same pull request.

## Privacy rules (non-negotiable)

- **Invented data only**, everywhere: tests, fixtures, screenshots,
  plans, reports and pull request descriptions. Invented phone numbers
  use the `05000000xx` pattern.
- Never copy a real rota, staff list or phone number into the repo, even
  briefly in a tracked file "just to test locally".
- Never commit `*.names.local.ts`, `rota-backup-*.json`,
  `evenrota-backup-*.json`, `apple/Config/Signing.local.xcconfig`,
  anything under `apple/.build-out/`, or any file a plan calls
  local-only. `.gitignore` covers them. If git ever shows one as
  untracked and not ignored, stop and ask before committing anything.
- Reports and pull requests give **counts only** from real-file runs.
  Never real names, numbers or rota contents.
- Never store patient data. The product never has any.
- Name the invented example department in new docs and interface text:
  "Example General Hospital: General Surgery (invented)". Never name a
  real department outside the existing `plans/` history.
- The engine fixture `packages/engine/test/fixtures/dmc-gs.ts` is an
  anonymised full-size test department with invented names. Its `dmc-gs`
  name is historical. Never rename it casually: the owner-machine
  privacy comparisons resolve identities through its git-ignored
  `.names.local.ts` mapping and must skip cleanly without it. Never copy
  real data into it.

## Words matter here: CONTEXT.md

Every user-facing string on the web goes through the `t()` catalogue
(`apps/web/src/i18n/`), and layout uses logical CSS only. The RTL lint
enforces the second rule; review enforces the first. Use `CONTEXT.md`
terms exactly (Department, Grade, Slot, Call, Rota, Preset and so on),
including their capitalisation, and avoid the synonyms it lists under
each term.

## How plans/ and DECISIONS work (and your lane in it)

Most of Evenrota was built by a supervised pipeline: a planner, one
builder at a time, and a reviewer. Its paperwork is the project's memory:

- `plans/NNN-<slug>.md`: the build instruction for one unit of work.
- `plans/reports/NNN.md`: what actually happened, including deviations.
- `plans/DECISIONS.md`: the owner's answers, numbered and dated. New
  questions are appended as new entries. Never edit an old entry to make
  history tidier.
- `plans/README.md`: the index and status table.
- `plans/MASTER-PLAN.md` and `plans/EXECUTOR-PROMPT*.md`: the agent
  pipeline's contract. As a human you do not execute under them, but
  read enough to avoid colliding with work in flight.

Your lane: a small fix needs no plan file. Anything larger starts as a
proposed plan file; let the planner assign it so human and agent work
never land on the same surface at once. One builder at a time per plan,
and the builder never merges their own branch. Do not rewrite old plans
or reports: add a short new note or a DECISIONS entry instead.

Commit SHAs quoted inside older plans predate a history sanitisation
and no longer resolve. Cite symbols and file paths, not SHAs, in new
work.

## Apple work

- Prerequisites: Xcode 27, the iOS 26.0 and 27.0 simulator runtimes,
  Node 22, and `npm install` at the repo root. Detail:
  [`apple/README.md`](apple/README.md).
- Always run the host-only preflight first. It needs no simulator:

  ```sh
  apple/scripts/test.sh --preflight
  ```

- The full run (`npm run apple:test`) boots two iPhone simulators one at a
  time and takes a long while. Run it deliberately, never alongside
  Playwright, and shut simulators down afterwards (the script does).
- Never change the bundle identifier. On-device data depends on it.
- Personal signing goes in `apple/Config/Signing.local.xcconfig`, which
  is git-ignored. Simulator builds need no signing setup.
- Internal package names (`@rota/*`) predate the Evenrota name and are
  wired into the Apple core bundle. Do not rename them as a tidy-up.

## What not to do

- No paid APIs, services or libraries. Free building blocks only, with
  permissive licences as recorded in `plans/DECISIONS.md`.
- No runtime network calls, CDN assets or web fonts in the product.
  Bundle what the app needs.
- No OCR on the web. Photo and scan reading is Apple-only and on-device.
- No hard-coded department values in Presets, defaults or fixtures.
  Every value is the department's to edit, with an honest source line.
- No raising a build warning limit or weakening a test to get green.
  Fix the cause, or stop and report.
- No history rewrites, force-pushes to shared branches, or tag moves
  without the owner.
- Do not open local-only private files (`*.names.local.ts`, backup
  JSON files, the owner's Downloads) as part of any task. Counts only.
