# Share-ready: make FaisalPixels/evenrota safe to share

Status: BUILT (round 2, 2026-10-16) on branch `plan/share-ready`. See the
build log at the end of this file. Round 1 text below is kept as written,
except Owner decisions, which record the planner's resolutions.
Base audited: `phase-2` at `9a0b9f0` (802 tracked files). Method: read and
grep only. No simulator, Playwright or test suite was run. No git-ignored
fixture, `*.names.local.ts`, `rota-backup-*.json` or `~/Downloads` file was
opened. No person's name from any fixture is quoted here.

## Goal

A stranger opening the private repo should understand, in minutes: what
Evenrota is; what works today; how to run it; what is unsafe or unfinished;
and how to contribute without colliding with the planner / builder / reviewer
pipeline in `plans/`. Two audiences, in order:

1. A trusted developer, who gets full repo access (code, plans, history).
2. Doctors, who later see a hosted web demo only. They never get the repo.

Share-ready therefore means two different things. For the developer it means
honest docs and guardrails. For doctors it means a demo build whose visible
surfaces never name the owner's real department and never look like test data.
Scrubbing history helps neither audience much and is explicitly out of scope
(see item 6).

## Audit corrections to the brief (verified on `phase-2`)

- The brief's fatigue list is incomplete. `defaultRuleSettings()` in
  `packages/engine/src/rules.ts` sets **eight** rules to `strength: 'off'`:
  `maxConsecutiveNights`, `maxConsecutiveLongShifts`, `maxConsecutiveDays`,
  `noQuickReturn`, `postCallOff`, `rollingHours`, `dayOffPer7` and
  `maxShiftLength`. `weeklyHours` defaults to **Soft** (80 h over 28 days,
  weight 1), not Off. The Saudi SCFHS Preset additionally sets
  `academicPostCall` to Soft. Any safety doc must list all eight Off rules.
- A demo loader already ships. Home has a "Try a sample department" button
  (`apps/web/src/pages/HomePage.tsx`, `sampleDepartmentRecord` in
  `apps/web/src/state/factory.ts`, `sampleDepartment()` in
  `apps/web/src/engine/sample.ts`). Item 5 is therefore "polish and host",
  not "build from nothing".
- Case-insensitive `dmc` matches 97 tracked files, but one is a false
  positive: `package-lock.json` only matches inside base64 integrity hashes.
  True DMC files: **96**. Word-boundary `DMC` matches 95; the remainder carry
  only lowercase `dmc-` identifiers. Breakdown of the 96: `plans/` 57,
  `apps/web` 10, `packages/` 10, `apple/` 9, `spikes/` 4, `docs/` 3, root 3
  (`README.md`, `CONTEXT.md`, `.gitignore`).
- Apple routing is in `apple/Evenrota/Shell/SectionScreen.swift`: only
  `.setup` and `.monthlyInputs` render real screens; every other section
  renders the placeholder card. Settings is a partial exception: its
  placeholder also hosts working backup controls and rota import. So "Setup
  and Inputs built, the rest placeholder" is right, with that Settings nuance.
- Only `plans/210-apple-rota-editor.md` exists for the next Apple steps.
  There are no 211 to 214 plan files on `phase-2` yet. Docs must not cite
  plan numbers that do not exist.
- CI (`.github/workflows/web.yml` on `plan/ci-web`, absent on `phase-2`)
  deliberately does **not** run `check:privacy`. That gate needs local-only
  dictionaries and stays on the owner's Mac. CONTRIBUTING must say so, or a
  contributor will assume green CI means privacy was checked.
- Root `package.json` on `phase-2` has more scripts than the old README
  shows: `check:schema`, `tokens:check`, `icons:check`, `apple:core`,
  `apple:build`, `apple:test`, `web:build`. The web `test` script already
  runs the tokens and icons checks before vitest.

Effort key: S = under half a day, M = one to two days. Tier: "mechanical" =
a builder can execute verbatim; "judgement" = needs planner or reviewer eyes
on wording or clinical claims.

---

## 1. README rewrite

**Decision:** Rewrite `README.md` in place as the front door for Evenrota.
Keep it short enough to read on one GitHub screen (about 150 lines). Link
out for depth; do not duplicate `docs/spec.md` or the engine README. The
title, pitch and safety block must survive being read alone, because a
doctor who is sent a screenshot or a repo link may read nothing else.

**Files:** edit `README.md` only. No code change. Depends on items 2, 4 and
6a landing first (or in the same PR) so every link resolves.

**Key content (exact headings, in order):**

```md
# Evenrota
<one-paragraph pitch, see below>
> Clinical safety: <block quote, see item 4 for the exact words>

## What works today
<table: Capability | Web | Apple (iPhone, iPad, Mac)>

## Quick start (web)
## Quick start (Apple)
## Try it without typing real data
## Repository map
## Privacy model: local-first, no server
## Safety and limits
## Status and roadmap
## Contributing
## Licence
```

Pitch paragraph (use verbatim, then let the owner tune tone in review):

> Evenrota builds the monthly on-call rota for a hospital department. You
> enter the department once: its doctors and Grades, its Slots and Call
> Hours, its clinics and operating days, and the rules it works to. Each
> month you add Leave, approved days off and Preferences, and Evenrota
> generates a rota that fills every Slot it can, shares the Calls fairly,
> and explains every rule it had to bend and why. Nothing is tied to one
> specialty or country: every value starts from an editable Preset.

"What works today" table. Use Done / Partial / Not yet. Never use ticks
without the word; screen readers and screenshots need the word.

| Capability | Web | Apple |
|---|---|---|
| Setup: department, people, Slots, rules, imports | Done | Done |
| Monthly inputs: Leave, requests, Preferences, Holidays | Done | Done |
| Generate, edit, pin, check and explain a Rota | Done | Not yet (placeholder; plan 210) |
| Publish, Revisions, Swaps, Find cover | Done | Not yet |
| Exports: PDF, Excel, page file | Done | Not yet |
| Fairness view | Done | Not yet (placeholder) |
| Compare with an imported or published Rota | Done | Not yet (placeholder) |
| Backups (file export and restore, web and Apple compatible) | Done | Done |
| Import an existing rota (Excel, text PDF) | Done | Done |
| Import from a photo or scan (on-device) | Never (by design) | Done in Setup import |
| Accounts, server sync, sharing links, notifications | Not yet (needs a server; `docs/spec.md` section 10) | Not yet |

Quick start (web). Verified against `package.json` on `phase-2`. State
Node 22 (CI pins it; there is no `.nvmrc` or `engines` field, so say so):

```sh
npm install                 # once, at the repo root
npm run web                 # Vite dev server
npm run web:build           # production build: tsc --noEmit, then vite build
npm run typecheck           # all workspaces
npm run check:schema        # schema-bump pins agree
npm test                    # engine + web unit tests (web runs tokens/icons checks first)
npm run e2e -w @rota/web    # Playwright, Chromium + WebKit; needs port 4173 free
npm run lint:rtl -w @rota/web
npm run check:privacy       # owner machine only; skips explicitly without local files
```

Add one line under it: on a 16 GB Mac, do not run the full Playwright suite
or both time-zone test passes locally; CI does. Run the single spec or test
file you touched.

Quick start (Apple). Point to `apple/README.md` for detail; show only:

```sh
npm run apple:core                      # build the engine core bundle
apple/scripts/test.sh --preflight       # host checks only, no simulator
npm run apple:build                     # clean Debug simulator build; warnings must be 0
```

Prerequisites line: Xcode 27, iOS 26.0 and 27.0 simulator runtimes, Node 22.
Simulator runs (`npm run apple:test`) belong in CI or a deliberate local run,
never as a casual check on the owner's Mac.

"Try it without typing real data": two sentences. Open the web app, click
**Try a sample department**, click Generate. The sample uses invented
doctors only. See item 5.

Repository map (one line each, no more): `apps/web` (the complete product
today), `packages/engine` (TypeScript optimiser, HiGHS via WebAssembly),
`packages/highs-wasm` (patched solver build), `apple/` (native SwiftUI app
hosting the same engine), `design/` (tokens and brand sources; generated
files are committed on purpose), `docs/` (spec, ADRs, checklists),
`plans/` (the build history and agent pipeline; start at `plans/README.md`),
`spikes/` (throwaway experiments that informed ADR 0002; not product code),
`scripts/` (schema check, worktree bootstrap).

Privacy model paragraph: no sign-in, no server, no runtime network calls.
Web data lives in IndexedDB in one browser on one computer; Apple data lives
in the app's document on the device. Backups are files the user exports and
carries; there is no other copy. Clearing site data without a backup loses
the data. The app stores doctors' names, Grades, phone numbers and schedules
only, never patient data.

Status and roadmap pointer: phase 1 (web) complete; phase 2 (brand) applied;
phase 3 (Apple) in progress, Setup and Inputs built. Detail lives in
`docs/spec.md` section 1 and section 10 and in `plans/README.md`. Do not
maintain a second roadmap in the README.

**Risks:** The table goes stale the week Apple plan 210 lands. Mitigation:
the table names the plan, and the round-2 builder brief for plan 210 must
include updating this table in the same PR that replaces a placeholder.
Second risk: quick-start
drift. Mitigation: every command above was copied from `package.json`, and
CONTRIBUTING (item 3) tells contributors to treat `package.json` as truth.

**Effort:** S. **Tier:** mechanical to assemble; judgement (planner) to
approve the pitch, the table and the safety block quote.

---

## 2. LICENSE (proprietary, all rights reserved)

**Decision:** Add a root `LICENSE` file with a short proprietary notice.
The repo stays private. The file exists so nobody who receives access can
claim they assumed open-source terms, and so GitHub shows a licence entry
that a stranger can find. Do not use an OSI template. Do not add `license`
fields claiming otherwise in `package.json`; the existing `"private": true`
already blocks accidental npm publish and stays.

**Files:** create `LICENSE`; add the README "Licence" section (item 1).

**Key content (use verbatim; owner confirms the holder name once, see
Owner decisions):**

```text
Evenrota

Copyright (c) 2026 FaisalPixels. All rights reserved.

This repository and its contents are proprietary and confidential. No part
of this software may be copied, modified, distributed, published,
sublicensed or used outside the purposes for which access was granted,
without the prior written permission of the copyright holder.

Access is granted to named collaborators for evaluation and for work the
copyright holder asks them to do. Access does not transfer any ownership,
and it can be withdrawn at any time.

Third-party components keep their own licences. In particular the HiGHS
solver build in packages/highs-wasm is MIT-licensed (see
packages/highs-wasm/LICENSE), and bundled fonts keep the licences recorded
next to them in the tree. Those licences cover those components only, not
Evenrota itself.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND. See
SAFETY.md: Evenrota is a planning aid, not a medical device, and every
rota it produces must be reviewed by a human before use.
```

README line: "Evenrota is not open source. See `LICENSE`."

**Risks:** A one-name copyright line may not match the legal name the owner
would use in a dispute. This is a notice, not legal advice; the plan keeps
it deliberately plain and leaves formal registration to the owner. Second
risk: the `LICENSE` filename makes GitHub's licence detector look for a
known licence and report "Other". That is the correct outcome here.

**Effort:** S. **Tier:** mechanical, once the holder name is confirmed.

---

## 3. CONTRIBUTING.md (for a human developer)

**Decision:** One `CONTRIBUTING.md` at the root, written for a competent
developer who has never seen the agent pipeline. It must make the safe path
the easy path: branch, build, gate, PR, stop. It must also explain, in half
a page, why `plans/` looks the way it does, so a human neither fights the
pipeline nor accidentally impersonates it.

**Files:** create `CONTRIBUTING.md`. No other file needs to change, except
the README link (item 1).

**Key content (exact headings):**

```md
# Contributing to Evenrota
## Before you start (read these five things)
## Branches and pull requests
## Run it
## Gates before you open a PR
## Privacy rules (non-negotiable)
## Words matter here: CONTEXT.md
## How plans/ and DECISIONS work (and your lane in it)
## Apple work
## What not to do
```

Content requirements, section by section:

- **Before you start:** read `README.md`, `SAFETY.md`, `CONTEXT.md` (use its
  words exactly in UI text, code and comments), `docs/spec.md` section 9 and
  section 10 (settled decisions; what is deliberately later), and
  `packages/engine/README.md` before touching the engine. If code and spec
  disagree, stop and ask; do not guess.
- **Branches and pull requests:** never push to `phase-2` directly. Branch
  from `phase-2` as `plan/<slug>` for planned work or `fix/<slug>` for a
  small human fix; keep one topic per branch; open a PR back into `phase-2`.
  Never touch `main` (a one-commit snapshot of the old app; do not merge it,
  rebase onto it or "tidy" it) and never work on `phase-1` (frozen history).
  Do not merge your own PR until the owner or planner has reviewed it. Do
  not force-push a branch someone else is reviewing; say so in the PR if you
  must. Commit messages: imperative summary line, body explains why.
- **Run it:** the same quick-start block as the README (item 1), plus:
  port 4173 must be free for e2e and preview; autosave takes about 0.4 s,
  so e2e helpers wait for "All changes saved" (`apps/web/e2e/helpers/seed.ts`);
  seed test data with the sample department, never with real lists.
- **Gates before you open a PR:** list the real scripts and what each
  proves. Minimum for any web or engine PR:
  `npm run typecheck`, `npm run check:schema`,
  `npm run lint:rtl -w @rota/web`, the unit tests covering the area touched
  (`npm test` runs all workspaces; the web suite first checks design tokens
  and icons), and `npm run web:build` with no new warnings. CI
  (`.github/workflows/web.yml`, once merged to `phase-2`) then runs the full
  matrix: typecheck, schema, RTL lint, unit tests under `TZ=UTC` and
  `TZ=Asia/Riyadh`, and Playwright on Chromium and WebKit. On a small Mac,
  run the single affected spec locally (`npm run e2e -w @rota/web -- <spec>`)
  and let CI run the rest. `check:privacy` is **not** in CI; it runs on the
  owner's machine because its dictionaries are local-only. A green PR is
  therefore not privacy-cleared until the owner runs it. State this in bold.
  Every bug fix needs a test that fails without the fix; say which test in
  the PR description.
- **Privacy rules:** invented data only, everywhere: tests, fixtures,
  screenshots, plans, reports, PR descriptions. Invented phone numbers use
  the `05000000xx` pattern. Never copy a real rota, staff list or phone
  number into the repo, even "just to test locally" in a tracked file.
  Never commit `*.names.local.ts`, `rota-backup-*.json`,
  `apple/Config/Signing.local.xcconfig`, anything under `apple/.build-out/`
  or any file a plan calls local-only; `.gitignore` already covers them, so
  if git shows one as untracked-and-not-ignored, stop and ask. Reports and
  PRs give counts only, never real names or numbers. Never store patient
  data; the product never has any.
- **How `plans/` works:** `plans/NNN-*.md` are the build instructions;
  `plans/reports/NNN.md` record what actually happened, including
  deviations; `plans/DECISIONS.md` records the owner's answers (numbered,
  dated; new questions are appended, never edited into old entries);
  `plans/README.md` is the index and status table; `plans/MASTER-PLAN.md`
  and `plans/EXECUTOR-PROMPT*.md` are the agent pipeline's contract. A human
  contributor does not need to write a plan for a small fix, but must not
  rewrite history inside old plans or reports: add a short new note or a
  DECISIONS entry instead. For anything larger than a small fix, propose a
  plan file first and let the planner assign it, so human and agent work
  never land on the same surface at once. One builder at a time per plan;
  the builder never merges their own branch.
- **Apple work:** Xcode 27; iOS 26.0 and 27.0 simulator runtimes; Node 22;
  `npm ci` at the root. Always run `apple/scripts/test.sh --preflight`
  first (tokens/icons, engine core, golden `--check`s, schema pins; no
  simulator). Full `npm run apple:test` boots four simulators one at a time
  and is heavy; run it deliberately, not habitually, and never alongside
  Playwright. Never change the bundle identifier. Signing for a personal
  device goes in the git-ignored `apple/Config/Signing.local.xcconfig`.
  Detail: `apple/README.md`.
- **What not to do:** no paid APIs, services or libraries (free building
  blocks only; permissive open-source licences as recorded in DECISIONS);
  no runtime network calls, CDN assets or web fonts in the product; no OCR
  on the web (photo and scan reading is Apple-only, on-device); no new
  hard-coded department values in Presets, defaults or fixtures; no raising
  a build warning limit to hide a regression; no history rewrites without
  the owner.

**Risks:** The biggest risk is a well-meaning contributor "cleaning up"
`main`, old plans or the `@rota/*` package names (item 7). The "What not to
do" section and the branch rules are the mitigation; branch protection on
GitHub (owner-side setting, noted in item 7) is the enforcement.

**Effort:** S to write, M if the planner wants every claim re-verified
against `MASTER-PLAN.md` section 6. **Tier:** mechanical draft, judgement
review by the planner (it describes their pipeline).

---

## 4. SAFETY.md (clinical safety, in plain words)

**Decision:** Create `SAFETY.md` at the root, and put a four-line version
of it in the README directly under the pitch (item 1) and a one-line
pointer in `LICENSE` (item 2). GitHub also surfaces `SAFETY.md` poorly
compared with `SECURITY.md`, so do not rely on discovery: link it from the
README, from CONTRIBUTING and from the web app's Settings link list if one
exists at build time (check `apps/web/src/pages/SettingsPage.tsx`; link
only, no new UI in this round).

**Files:** create `SAFETY.md`; edit `README.md` (block quote + link).

**Key content.** README block quote (use verbatim):

> Clinical safety: Evenrota is a planning aid, not a medical device. A
> human must review every rota before it is published or worked. Fatigue
> limits ship **Off** by default, and rules set to Strict can still be
> relaxed by the solver to avoid an empty Slot. Read `SAFETY.md` before
> using a generated rota for real cover.

`SAFETY.md` headings and required substance:

```md
# Safety: what Evenrota does and does not guarantee
## The short version
## Rule strengths, in plain words
## What the solver guarantees
## What the solver does not guarantee
## Defaults that matter (check these before first use)
## Rule packs are starting points, not certifications
## Data safety
## Reporting a safety concern
```

- **Short version:** planning aid only; not a medical device; not a
  compliance certificate; a named human (the Scheduler) reviews and owns
  every published Rota. The engine explains its breaks; an unexplained or
  unreviewed rota must not be worked.
- **Rule strengths** (mirror `CONTEXT.md`): **Hard** rules are never broken
  by generated Calls. **Strict** rules are broken only when the Slot would
  otherwise be empty, and then as rarely and as cheaply (by weight) as the
  solver can manage. **Soft** rules are traded against fairness. **Off**
  rules are not checked at all. Solving runs cover first, then Strict, then
  Soft, each stage locked before the next (`packages/engine/README.md`).
- **Guarantees** (only claim what the code does): generated Calls never
  break the structural Hard rules in `packages/engine/src/rules.ts`: Leave,
  approved Day-off Requests, Grade not allowed on the Slot, a doctor's
  excluded Slots and blocked weekdays, dates outside the doctor's time in
  the department, double-booking (one Call per person per date, staffing
  counts respected), overlapping Calls, and Calls on days a Slot does not
  run. Every break of a non-Hard rule in the result is listed with a
  message. The validator re-checks the produced Rota from scratch; a
  mismatch surfaces as an "Internal check failed" warning rather than a
  silent bad rota. Pinned Calls are the exception a human creates: they
  are kept even when they break a rule, and the break is reported. Say
  this exception in bold; it is the sentence most likely to be
  misremembered.
- **Does not guarantee:** that a rota complies with any law, contract,
  training rule or local policy; that cover is clinically adequate (the
  engine fills Slots as configured; it does not know whether the
  configuration is safe); that fatigue is controlled unless the department
  switches the relevant rules on and sets sane values; that imported or
  hand-typed data is correct (imports end on a human review screen for
  this reason); that a `time-limit` result is the best possible rota; or
  anything about work the department has not entered (locums, moonlighting,
  work at home, sessions with no hours set). Empty Slots are possible and
  are reported as empty, with candidates and the Hard rule blocking each;
  an empty Slot is a staffing decision for a human, never something to
  publish past.
- **Defaults that matter:** table of the eight Off-by-default rules with
  their inert values, copied from `defaultRuleSettings()`: consecutive
  nights (max 4, 46 h recovery), consecutive long shifts (max 4, over
  10 h), consecutive working days (max 7), no quick return (16 h),
  post-call off, rolling hours (72 h in 168 h), days off per seven (each 7),
  maximum shift length (uses the 30 h continuous-duty number). Plus:
  `weeklyHours` is Soft at 80 h averaged over 28 days (weight 1, easily
  outweighed); `minRest` is Strict at 8 h; Call Gap is Strict at 3 days;
  in the Saudi SCFHS Preset, post-call on the Academic Day is Soft by
  owner decision. Instruction: before first real use, the department must
  open Rules, switch on the fatigue rules it intends to enforce, and set
  Hard for anything that must never happen, accepting that Hard can leave
  Slots empty. This plan does **not** change any default; changing clinical
  defaults is an owner decision with its own plan and tests (see Owner
  decisions).
- **Rule packs:** `PACKS` in `packages/engine/src/packs.ts` (`eu-wtd`,
  `eng-tcs`, `acgme-general`, `acgme-em`) are cited starting settings with
  stated approximations and unmodelled provisions. Applying a pack does
  not certify compliance. There is no universal Saudi pack. Preset and
  pack source strings say where each number came from, including
  "unconfirmed" where that is the truth; keep those strings honest when
  editing (item 6 touches one of them).
- **Data safety:** local-first (item 1). Backups are the only copy; a
  backup file contains names and phone numbers, so store and send it like
  the staff list it is. Exports (PDF, Excel, page file) are the sharing
  mechanism; check phone-number options before sending one.
- **Reporting:** private repo, so: open a GitHub issue only if issues are
  enabled and the report contains no real names, numbers or rota data;
  otherwise contact the owner directly. Never attach a real backup file to
  an issue, PR or chat message.

**Risks:** Over-claiming is the risk. Every guarantee above was traced to
`rules.ts` structural flags and the engine README's stage description; the
builder must not add guarantees (for example about fairness or optimality)
that are not in those sources. Second risk: the Off-by-default table
drifts if defaults change. Mitigation: cite `defaultRuleSettings()` by
name in the file, and note in CONTRIBUTING that a defaults change updates
`SAFETY.md` in the same PR.

**Effort:** S. **Tier:** judgement. The planner or reviewer must approve
every clinical sentence; a builder must not improvise safety wording.

---

## 5. Demo data: reuse the sample, add a doctor-facing skin

**What exists (verified):** a shipped, user-facing sample loader.
`sampleDepartment()` in `apps/web/src/engine/sample.ts` builds
"Sample department" (3 Grades; 4 consultants, 4 seniors, 8 juniors;
Slots "Consultant", "Senior", "Junior Ward", "Junior ER"; generic rules
with spacing and weekly hours off). `sampleDepartmentRecord` in
`apps/web/src/state/factory.ts` wraps it as a complete department
(`presetId: 'generic'`, `firstMonth: '2026-04'`, no months yet). Home's
"Try a sample department" button adds it and opens `/rota/2026-04`; the
same button seeds every e2e test via `apps/web/e2e/helpers/seed.ts`.
Doctor names are single-letter codes (consultant, senior and junior codes
with numbers). The Diagnostics page reuses the same department for its
in-browser solver self-test. The engine's `standardDepartment()` in
`packages/engine/test/generate.test.ts` is the shape it mirrors; the app
copy exists so the app never imports engine test code.

**Decision:** Keep the sample exactly as it is for developers and tests.
Do not rename its doctors, Slots or month: dozens of e2e specs assert on
them. For doctors, add the smallest possible second loader that clones
the sample's shape and replaces only the display names, then host a
static production build. A doctor demo that opens on code-named doctors
reads as a test screen, not a product; that one impression is worth one
small file.

**Files:**

- Create `apps/web/src/engine/demo.ts`: `demoDepartment()` returns a deep
  copy of `sampleDepartment()` with `name: 'Example General Hospital:
  General Surgery (invented)'` and each doctor's `name` replaced from an
  in-file list of 16 freshly invented full names (mixed, ordinary, not
  copied from any fixture; do not reuse names from
  `packages/engine/test/fixtures/dmc-gs.ts` or the Apple goldens, whose
  value is structural similarity to a real department and which must not
  become the public face). Keep ids, Grades, Slots and rules identical to
  the sample so behaviour, timings and screenshots stay comparable. Add
  invented Units only if the UI needs them to look complete; prefer none.
  Phones: leave unset. A demo with `05000000xx` numbers looks fake in the
  wrong way; no number looks like a choice.
- Create `demoDepartmentRecord` next to `sampleDepartmentRecord` in
  `apps/web/src/state/factory.ts` (same canonical shape; `setupComplete:
  true`). Do not put record logic in `demo.ts`; `factory.ts` owns records.
- Edit `apps/web/src/pages/HomePage.tsx` and `apps/web/src/i18n/en.ts`:
  add `?demo=1` support. When the query is present and no department
  exists yet, Home offers one primary action, "Open the demo department",
  which adds the demo record and navigates to its Rota; the existing
  sample button stays unchanged for local use. All new strings go through
  `t()`; keep logical CSS (`lint:rtl` must pass). Do not auto-create data
  on page load without a click: a doctor who lands on a pre-filled app
  cannot tell what they did, and a second visit must not duplicate the
  department (guard on "no departments", and make repeat clicks add an
  independent copy, matching `sampleDepartmentRecord` semantics).
- Add one unit test next to the factory tests (follow the pattern in
  `apps/web/src/state/store.test.ts`): demo record is schema-valid, has 16
  doctors with unique non-code names, and generates without error through
  the same path the sample test uses. Add no new e2e spec; the sample e2e
  coverage already proves the shared machinery, and CI time is the
  constraint. If the planner disagrees, one `?demo=1` happy-path spec is
  the maximum addition.
- Hosting (no repo file; document in the release notes, item 8): the demo
  is `npm run web:build` output served as static files from any static
  host. It needs no server, no environment variables and no analytics.
  Each visitor's data stays in their own browser. Label the demo page
  footer or the hosting page (not the app) with: "Demo with invented
  doctors. Do not enter real staff details here; data stays in this
  browser and backups are the only copy." The hosted demo must be built
  from a tagged commit (item 8), never from a dirty tree.

**Rejected alternatives:** (a) Ship a pre-generated month. Rejected:
generation is the product's best moment, it takes seconds, and a frozen
month teaches doctors nothing about rules or breaks. The demo opens on an
empty April draft, one click from Generate. (b) Rename the sample
doctors to full names. Rejected: it churns every e2e assertion and
snapshot for zero test value. (c) Copy the engine fixture department as
the demo. Rejected: its structure mirrors a real department (item 6b);
the public demo must be visibly generic.

**Risks:** Demo names resembling a real colleague by coincidence.
Mitigation: invent common full names, then run `npm run check:privacy`
on the owner's machine before the demo build is hosted; it exists for
exactly this. Second risk: `?demo=1` becomes a back door support burden.
It creates only invented data in the visitor's own browser, so the burden
is bounded; say so in the release notes.

**Effort:** S (one new file, one factory function, one Home branch, one
test). **Tier:** mechanical, with planner review of the invented name list
and the department name.

---

## 6. DMC exposure: neutralise surfaces, leave machinery and history

**Framing.** "DMC" identifies the owner's real department. The privacy
gate already proves no real person's name, phone or id is in the tip; it
does not hide provenance. Anyone with repo access gets full git history,
where the same strings appear in earlier commits, so a tip-only scrub
cannot make provenance secret from the trusted developer. It can and
should stop the *product* (docs a doctor might be sent, text inside the
app, the demo) from announcing it. That split drives the three groups.
Counts below are the 96 true files (raw grep 97 minus the
`package-lock.json` hash false positive). The builder must regenerate
the list on their base commit (`git grep -l -i dmc`) and account for
every file against these groups; counts moving by one or two is fine,
unexplained files are not.

### 6a. User-facing surfaces: neutralise now (7 files)

Replace the real worked example with the invented one from item 5:
"Example General Hospital: General Surgery (invented)" or, where the
sentence is about provenance rather than example data, "the department
Evenrota was first built with". Never invent a plausible rival hospital
name without the "(invented)" marker.

| File | What says DMC today | Change |
|---|---|---|
| `README.md` | "DMC General Surgery is the worked example" | Replaced by item 1 rewrite; no department named |
| `CONTEXT.md` | "e.g. General Surgery at DMC" (Department definition) | "e.g. General Surgery at Example General Hospital (invented)" |
| `docs/spec.md` | Worked-example line naming the department and network; comparison and performance sections | Worked-example line: invented department. Historical test-description lines: "the first department's real rotas (owner's machine only; counts only in reports)". Keep the decisions, drop the name |
| `docs/phase1-checklist.md` | Two acceptance rows naming the department | Same treatment: "the first department's rotas". It is a historical checklist; add a dated footnote that names were neutralised for sharing, do not rewrite verdicts |
| `packages/engine/README.md` | Bench command comment and fixture paragraph naming the department | "a full-size invented department modelled on a real one; the private name mapping is git-ignored". Keep the placeholder-sessions warning word for word in substance |
| `packages/engine/src/presets.ts` | Rule source string shown in the app: department practice as the source for Call Gap 3 | "First department's practice; SCFHS publishes no figure". This string reaches users; it is the only in-app surface. Add or update the presets test that pins source text (`packages/engine/test/presets.test.ts`) in the same PR |
| `apple/README.md` | Fixture regeneration paragraph naming the department | "the full-size engine fixture for July 2026 (invented names)". Keep the regeneration instructions |

Verified clean, no change needed: all UI strings
(`apps/web/src/i18n/en.ts`, Apple string catalogs) contain no DMC; the
shipped sample (`apps/web/src/engine/sample.ts`) contains no DMC;
export headers use the department's own entered name, not a built-in one.
State these three facts in the PR description so the reviewer does not
re-hunt them.

Also in this group, one judgement call: `docs/adr/0002-apple-app-architecture.md`
mentions the fixture. ADRs are decision history; do **not** edit the ADR
body. It is read by developers, not doctors. It stays in group 6c.

### 6b. Code identifiers and test fixtures: leave, document (27 files)

These name the anonymised full-size fixture and the local-only real-data
gate. Renaming them touches fixture filenames, import paths, golden
generators, the privacy dictionary sources and the git-ignored name
mapping contract (`packages/engine/test/fixtures/dmc-gs.names.local.ts`,
ignored in `.gitignore`). The owner-machine comparisons resolve
identities through that mapping and must skip cleanly without it
(DECISIONS section 2). A rename here buys no privacy from anyone who can
already read the code, and risks silently breaking the one gate that
protects real names. **Decision: do not rename in this round.** Instead,
CONTRIBUTING (item 3) and the engine README (6a) explain once: "`dmc-gs`
is the anonymised full-size test department. The name is historical.
Never rename it, copy real data into it, or commit its `.names.local.ts`
mapping." If the owner later wants the rename, it is its own plan with
the privacy gate run before and after on the owner's machine.

Files (identifiers, fixtures, goldens, generators, privacy sources):
`apps/web/e2e/fixtures/make-rota-xlsx.ts`,
`apps/web/e2e/import-rota.spec.ts`, `apps/web/e2e/rota-editor.spec.ts`,
`apps/web/scripts/privacy/sources.ts`,
`apps/web/scripts/privacy/sources.test.ts`,
`apps/web/src/features/export/excel.test.ts`,
`apps/web/src/features/inputs/__snapshots__/ops.characterisation.test.tsx.snap`,
`apps/web/src/features/setup/__snapshots__/ops.characterisation.test.tsx.snap`,
`apps/web/src/import/rota/parse.ts` (one comment about legacy sheet
vocabulary; code comment, not UI text, leave it),
`apps/web/src/import/rota/parse.test.ts`,
`packages/engine/bench/compare-dmc.mts`,
`packages/engine/test/fixtures/dmc-gs.ts`,
`packages/engine/test/generate.test.ts`,
`packages/engine/test/make-staffing-default-golden.mts`,
`packages/engine/test/preferences.test.ts`,
`packages/engine/test/regressions.test.ts`,
`packages/highs-wasm/README.md` (benchmark provenance; developer doc),
`packages/highs-wasm/scripts/measure.mts`,
`apple/Evenrota/Debug/EngineCheckSample.swift` (Debug-only),
`apple/EvenrotaTests/Fixtures/fixture-july.json`,
`apple/EvenrotaTests/Fixtures/fixture-july-arabic.json`,
`apple/EvenrotaTests/Fixtures/inputs-goldens.json`,
`apple/EvenrotaTests/Fixtures/setup-goldens.json`,
`apple/EvenrotaTests/WorstSeedTests.swift`,
`apple/Fixtures/ScanObservations/invented-april-ui.json`,
`apple/scripts/make-reference.mts`, and `.gitignore` (the ignore rule
itself; it must keep matching the local mapping filename).

Plus the spike copies, same reasoning (4 files):
`spikes/apple/README.md`, `spikes/apple/shared/export-fixture.mts`,
`spikes/apple/shared/fixture-july.json`,
`spikes/apple/shared/fixture-july-arabic.json`. Item 7 decides what
happens to `spikes/` as a whole; either way, do not hand-edit spike
fixtures.

Large goldens are fine and stay: the biggest tracked files are the
solver (`packages/highs-wasm/wasm/highs.wasm`, about 3.5 MB) and JSON
goldens under 1 MB each. They are generated, pinned and necessary; size
is not a sharing problem at this scale.

### 6c. Historical plans and reports: leave untouched (58 files)

`plans/` contributes 57 files: `plans/005-import-doctors.md`,
`plans/007-import-existing-rota-excel.md`, `plans/010-rota-editor.md`,
`plans/013-fairness-view.md`,
`plans/014-compare-with-published-rota.md`,
`plans/015-phase1-acceptance.md`,
`plans/017-fix-plan-007-review-findings.md`,
`plans/203-apple-spike-adr.md`, `plans/204a-highs-wasm-cut-hash-fix.md`,
`plans/206e-engine-review-fixes.md`, `plans/206i-import-export-fixes.md`,
`plans/215-slot-staffing-counts.md`, `plans/216-shift-duty-rules.md`,
`plans/217-shift-codes-grid-import.md`, `plans/218-duty-hours-fte.md`,
`plans/219-cycles-and-blocks.md`, `plans/220-call-types.md`,
`plans/221-fairness-measures.md`, `plans/222-rule-packs.md`,
`plans/DECISIONS.md`, `plans/EXECUTOR-PROMPT.md`,
`plans/EXECUTOR-PROMPT-P23.md`, `plans/MASTER-PLAN.md`,
`plans/PHASE-2-BRIEF.md`, and reports `plans/reports/007.md`, `013.md`,
`014.md`, `017.md`, `017w.md`, `018c.md`, `201.md`, `202.md`, `203.md`,
`203x.md`, `204.md`, `204a.md`, `205.md`, `205w.md`, `206.md`, `206d.md`,
`206e.md`, `206i.md`, `206w.md`, `207.md`, `215a.md`, `215b.md`,
`216a.md`, `216b.md`, `217a.md`, `217b.md`, `218a.md`, `219a.md`,
`220a.md`, `221a.md`, `222a.md`, `230a.md`, `FINAL-2.md`. Plus
`docs/adr/0002-apple-app-architecture.md` (see 6a). Group totals:
6a 7 + 6b 27 + 4 spikes + 6c 58 (57 plans + 1 ADR) = 96.

**Decision:** edit none of them. They are the audit trail the planner
verifies against; reports record counts only and were written under the
privacy rules. Rewriting them would falsify the record, churn every
cross-reference, and still leave the originals in git history. The one
addition allowed: the share-ready PR itself records this decision, and
CONTRIBUTING tells newcomers that plans and reports are history, written
when the real worked example was named openly inside the project.

**History note (must appear in the PR description, worded plainly):**
git history retains every DMC mention regardless of this scrub,
including in branches and tags. Neutralising group 6a stops the current
docs and app from broadcasting provenance; it does not and cannot hide
it from anyone given clone access. Hiding it would require a history
rewrite across all branches and tags plus force-pushes, breaking every
worktree and recorded SHA. Recommended: do not rewrite. Give the trusted
developer access on that understanding. Doctors never see the repo, so
history is not their exposure path; the demo build (item 5) and exports
are, and both are clean after 6a.

**Risks:** A 6a edit to `presets.ts` is a product-code edit inside a docs
PR. Keep it to the one source string plus its pinning test, and run the
engine presets test file in CI (it runs anyway). Second risk: someone
later reintroduces the name in a new doc. Mitigation: CONTRIBUTING's
privacy section gains one line: "Name the invented example department in
new docs and UI text; never name a real department outside `plans/`
history." No new lint is proposed; a grep in the PR checklist is enough
at this team size.

**Effort:** S for 6a (seven small edits, one with a test). Nothing for
6b and 6c beyond the explanatory lines. **Tier:** mechanical edits,
judgement review of every replacement sentence (provenance wording is
exactly where a careless edit over- or under-claims).

---

## 7. Repository hygiene

**Decision:** Small, boring, reversible. No directory moves, no package
renames, no deletions of history. A newcomer forgives clutter they can
classify; they do not forgive a tidy-looking repo whose build broke last
week for cosmetic reasons.

**Files and changes:**

| Change | Files | Detail |
|---|---|---|
| Remove the stray agent file | delete `.zcode/plans/plan-sess_a3b71548-56a5-4298-b657-2bfde61e2bdc.md` (the only tracked file under `.zcode/`) | It is a superseded pre-rewrite plan (Expo mobile app, old data model). It contradicts the current product and will mislead the first reader who finds it. Deletion is safe: nothing references it (builder verifies with grep before deleting). Add `.zcode/` to `.gitignore` in the same commit so it cannot return |
| Keep `spikes/`, label it | edit first lines of `spikes/apple/README.md` only if it lacks a status line; otherwise no edit | 41 tracked files: the three-way Apple architecture spike behind ADR 0002. It earns its place as evidence. The README repository map (item 1) already says "throwaway experiments; not product code". Do not delete, do not maintain, do not copy code from it without re-reading ADR 0002 |
| Keep `design/` as is | none | 40 files: token source (`design/tokens.json`), brand SVGs, and committed generated output (`design/generated/`) that both apps consume and CI checks with `tokens:check` / `icons:check`. Generated-and-committed is the design here, not an accident. The repo map says so |
| Add a `docs/` index | create `docs/README.md` | One screen: `spec.md` (agreed product; section 9 decisions, section 10 deferred), `adr/0001` (why an optimiser), `adr/0002` (Apple architecture), `phase1-checklist.md` (historical acceptance map), `research/pricing.md` (deferred payments research). Mark which are living (spec) and which are frozen records (checklist). Link it from the README documents list |
| Explain, do not delete, agent files | edit `plans/README.md`: add 3 lines near the top | "New here? `MASTER-PLAN.md` and `EXECUTOR-PROMPT*.md` are instructions for the coding agents that built this. Humans: read `CONTRIBUTING.md` instead; use plans and reports as history." Same for `plans/drafts/` and `plans/proposals/` (one file each today): one index line each, no moves |
| Close `.gitignore` gaps | edit `.gitignore` | Add: `.zcode/`, `.env.*` with `!.env.example` un-ignored if one is ever added, `*.names.local.ts` as a general pattern alongside the existing exact path (defence in depth for the real-name mapping), `evenrota-backup-*.json` next to `rota-backup-*.json` (the app still writes `rota-backup-*`; ignore the future name before the rename, not after), `apple/**/xcuserdata/` and `*.xcuserstate`, `DerivedData/`. Keep every existing rule. Do not ignore `design/generated/` or any golden: they are tracked on purpose |
| Leave `@rota/*` names alone | none | Root `name: "rota"`, `@rota/web`, `@rota/engine`, `@rota/highs-wasm` appear across 260+ files (imports, scripts, CI, docs). Renaming to `@evenrota/*` is a mechanical churn bomb with real breakage risk (workspace links, lockfile, Apple core bundling) and zero user benefit: no user ever sees a package name. The product name in every visible surface is already Evenrota. Decision: note it in CONTRIBUTING ("internal package names predate the Evenrota name; do not rename them casually") and move on. Same for `rota-backup-*.json` and the `app: 'rota'` backup marker in `apps/web/src/state/backup.ts`: renaming backup filenames is a compatibility decision for its own plan, with restore tests for both names. Not now |
| Note branch state (planner-owned) | none in this plan | For the planner's list, not the builder's: `main` is the frozen old-app snapshot and must never be merged or changed; the remote currently exposes only `main`, `phase-1`, `phase-2` and `plan/ci-web`, while many local `plan/*` worktree branches exist. Deleting merged `plan/*` branches and confirming `phase-2` as the GitHub default branch are planner actions with owner approval. This plan only records that a newcomer should branch from `phase-2` (item 3). Recommended GitHub settings for the owner at share time: default branch `phase-2`, branch protection requiring PR + green `web` workflow on `phase-2`, and no force-pushes |

Newcomer embarrassments worth one line each in the repo map or
CONTRIBUTING, not separate fixes: `plans/README.md` still titles itself
"Phase 1 web app" (add a phase-2 banner line pointing at live status
instead of retitling history); `docs/spec.md` still titles itself
"Rota" (the spec predates the name; the docs index says "Rota was the
working name; the product is Evenrota"); commit SHAs inside old plans
predate the 2026-09-30 history sanitisation and do not resolve (already
noted at the top of `plans/README.md`; keep that note).

**Risks:** Deleting `.zcode` is the only destructive step; grep for
references first and keep the deletion in its own commit so it is
trivially revertible. `.gitignore` additions must be checked with
`git check-ignore` on the share-ready branch (whose `.gitignore` is the
phase-2 one) for one path per new pattern, and with `git status` to
prove nothing currently tracked becomes ignored.

**Effort:** S. **Tier:** mechanical. The `@rota/*` non-rename is a
judgement call already made here; a builder must not relitigate it
inside the hygiene PR.

---

## 8. Release: tag the web version once CI is green

**Decision:** Tag the web product, not the repo's internal phases.
Existing tags (`phase-1.1` to `phase-1.3`, `phase-1-complete`,
`phase-2-complete`, `legacy-local-first`) describe build history. A
shareable release needs a product version a developer or doctor can
quote in a bug report. Adopt semver for the web app from the share
point forward, starting below 1.0 because the Apple app and hosted
sharing are unfinished.

- **Tag:** `web-v0.1.0`, annotated, on the `phase-2` commit where all of
  these hold: `.github/workflows/web.yml` merged from `plan/ci-web` and
  green on `phase-2` (gates job plus Playwright), items 1 to 7 of this
  plan merged, and `check:privacy` run green on the owner's machine
  against the tagged tree (CI cannot run it). Do not reuse or move any
  `phase-*` tag. Bump `apps/web/package.json` `version` from `0.1.0` in
  step with future tags (`web-v0.1.1`, and so on); root and engine
  versions stay internal for now. The hosted doctor demo (item 5) is
  built from this tag and rebuilt only from later tags.
- **Release notes** (GitHub Release on the tag; keep under one screen).
  Draft, to be dated at release time:

> **Evenrota web 0.1.0: first shareable version.**
> The web app is the complete product today: set up a department once,
> add each month's Leave and requests, generate a rota that explains
> every rule it bends, publish it, and export PDF, Excel or a page file.
> Everything runs locally in your browser. There is no account and no
> server; backup files are the only copy of your data.
> **Try it:** open the app and choose "Try a sample department", or use
> the hosted demo (`?demo=1`) with invented doctors. Do not enter real
> staff details into the hosted demo.
> **Safety:** planning aid only, not a medical device. Fatigue limits
> default Off and Strict rules can be relaxed to avoid an empty Slot. A
> human must review every rota before use. See `SAFETY.md`.
> **Not in this release:** the Apple app's Rota, Fairness and Compare
> screens (Setup and Monthly Inputs are built; the rest show
> placeholders), accounts and online sharing, Arabic interface text.
> **Known limits:** large departments can hit the solver time limit and
> return a `time-limit` rota (still checked, not proven best); web
> imports read Excel and text PDFs only, never photos or scans.

- Attach nothing to the GitHub Release except optionally the built
  `dist` zip for offline evaluation. The repo, not release assets, is
  the developer's source. Never attach a backup file.

**Risks:** Tagging before CI lands on `phase-2` would bless an
unverified tree; the green-CI precondition is the whole point, so the
tag waits for `plan/ci-web`. Second risk: version drift between the tag,
`apps/web/package.json` and the hosted demo. The notes name the tag; the
demo rebuild rule above keeps them together.

**Effort:** S (tag plus notes), gated on CI. **Tier:** mechanical to
execute; the owner presses "publish release".

---

## Build order (for round 2)

One PR per row, in order, each branched from `phase-2`. Rows 1 to 3 are
the minimum before giving the trusted developer access. Row 4 is the
minimum before hosting the doctor demo. Row 5 waits for CI.

| # | PR | Items | Gate that proves it |
|---|---|---|---|
| 1 | Docs front door | 2 (LICENSE), 4 (SAFETY), 6a, 1 (README) | Link check by eye; `git grep -i dmc` shows zero hits in the 6a files; presets test green in CI |
| 2 | Contributor on-ramp | 3 (CONTRIBUTING), 7 (docs index, `.gitignore`, `.zcode` removal, plans banner) | `git check-ignore` spot checks; `git status` clean; a fresh-clone read-through by the reviewer |
| 3 | CI on `phase-2` | Merge `plan/ci-web` (planner-owned; already in flight) | `web` workflow green on `phase-2`: typecheck, `check:schema`, RTL lint, unit tests in UTC and Asia/Riyadh, Playwright Chromium + WebKit |
| 4 | Doctor demo | 5 (`demo.ts`, factory, `?demo=1`, unit test) | Unit test green; `lint:rtl` green; owner runs `check:privacy` on the new names. Hosting waits for row 5: build from the tag, never from this branch |
| 5 | Release | 8 (tag `web-v0.1.0` + notes) | Tag commit is the CI-green `phase-2` tip; notes reviewed by owner |

Validation for the whole round (respecting the 16 GB Mac rule): no local
full test suites, simulators or Playwright. Local checks are greps,
`git check-ignore`, `git status`, and reading the rendered Markdown.
Everything executable is proven by CI, plus the owner's `check:privacy`
run, which CI deliberately cannot do.

## Disagreements with the planner's framing

1. **Demo data is not missing; it is mis-labelled for doctors.** The
   brief asks whether a sample loader exists and implies building one if
   not. It exists and already ships on Home. The gap is presentational
   (code-named doctors), so item 5 adds a display-name clone instead of
   a second data pipeline. Any larger "demo department" build would
   duplicate the e2e seed and drift from it.
2. **The fatigue-defaults list in the brief undercounts by three.**
   Five rules were named; eight default Off, and weekly hours defaults
   Soft rather than Off. Safety docs built from the brief's list would
   have quietly omitted rolling hours, days off per seven and maximum
   shift length. Item 4 corrects this from `defaultRuleSettings()` and
   treats that function, not this plan, as the durable source.
3. **Scrubbing DMC is the wrong unit of success.** Framed as exposure
   reduction it invites a 96-file rename and a history rewrite, both
   high-risk and ineffective against the actual access model (clone
   access includes history). Item 6 reframes the goal as: the product
   never broadcasts provenance; the archive keeps its record. Seven
   files change; the privacy gate's machinery and the audit trail do
   not. If the owner wants provenance hidden from the developer too,
   the honest options are a history rewrite with force-push (not
   recommended) or not sharing this repo, and that is an owner call,
   not a bigger scrub.
4. **Package-name "Rota" is not hygiene debt worth paying now.** A
   newcomer will notice `@rota/*`; renaming it touches 260+ files, the
   lockfile, CI and the Apple core bundle for zero user-visible gain.
   Item 7 documents it and forbids casual renames. Revisit only if
   packages are ever published.
5. **A release tag should version the product, not the phase.**
   `phase-2-complete` already exists and means something internal.
   Item 8 starts `web-v0.1.0` semver instead of adding another phase
   tag, so bug reports from the demo can name a product version.
6. **`SAFETY.md` alone will not be found.** The brief allows "SAFETY.md
   (or a section)". A file nobody opens is compliance theatre. Item 4
   therefore mandates the README block quote as the primary surface and
   demotes `SAFETY.md` to the linked detail.

## Owner decisions

Kept to the two that genuinely block or bind. Everything else in this
plan is decided.

1. **Copyright holder name for `LICENSE`. RESOLVED (planner, round 2):**
   printed as "FaisalPixels", year 2026. The owner can
   edit it later. No longer an owner decision.
2. **Fatigue defaults: OPEN ITEM before any real-department pilot.**
   Status: no code change. README and `SAFETY.md` tell the Scheduler to
   switch the eight Off-by-default fatigue rules on before real use.
   Before a real department works a generated rota, the owner decides,
   as its own planned change with engine tests: keep Off-by-default
   with that instruction, or ship a safer default (for example selected
   fatigue rules at Strict in the Presets). Sharing the repo and hosting
   the invented-data demo do not wait on this.

Explicitly **not** owner decisions (decided in this plan): the invented
example department name, keeping `spikes/` and goldens, leaving `dmc-gs`
identifiers and all of `plans/` history untouched, the `web-v0.1.0` tag
scheme, and deleting the stray `.zcode` file.

---

## Build log (round 2, 2026-10-16)

Built on `plan/share-ready` as one branch, one commit per item, per the
planner's adjustments. CI merge (build-order row 3) and the
`web-v0.1.0` tag (row 5) were not done: they are the planner's.

Commits, in order (this log's own commit follows them):

1. `7555e65` round-1 plan (already present).
2. `bec48f1` LICENSE + SAFETY: `LICENSE` with holder "FaisalPixels", 2026; `SAFETY.md` as specified in item 4.
3. `1a5be7d` 6a: `CONTEXT.md`, `docs/spec.md`,
   `docs/phase1-checklist.md` (with a dated sharing note; verdicts
   untouched), `packages/engine/README.md`, `apple/README.md`, and the
   `presets.ts` Call Gap source string, now "First department practice;
   SCFHS publishes no figure", pinned by a new test in
   `packages/engine/test/presets.test.ts` (no prior pin existed).
4. `6b9c59f` README: full rewrite per item 1. No plan numbers beyond
   210 are cited; unfinished Apple work says "planned".
5. `4261735` CONTRIBUTING + hygiene: `CONTRIBUTING.md`,
   `docs/README.md`, `.gitignore` additions, and a newcomer banner in
   `plans/README.md`. Then `51e03f2`, `.zcode` deletion in its own
   commit (grep confirmed no references before removal).
6. `1b60d49` Demo: `apps/web/src/engine/demo.ts`, `demoDepartmentRecord` in
   `factory.ts`, `?demo=1` on Home (empty Home only, click to create,
   sample button untouched), three new `t()` strings, and two tests in
   `factory.test.ts`. All 32 name parts were checked with
   `git grep -i -w -l` against the whole repo; six first-draft parts
   with hits were replaced and re-checked to zero hits before use.

Gates run (scoped per instructions; `npm ci --ignore-scripts` first,
tree stayed clean):

- `npm run typecheck`: pass (engine and web).
- `npm run lint:rtl -w @rota/web`: pass.
- `npm run check:schema`: pass at schema 9.
- `npx vitest run test/presets.test.ts` (engine): 3 passed.
- `npx vitest run src/state/factory.test.ts` (web): 10 passed.
- `git check-ignore -v`: one path per new pattern matched
  (`.env.*`, `*.names.local.ts`, `evenrota-backup-*.json`, `.zcode/`,
  `xcuserdata`, `DerivedData`); `.env.example` correctly not ignored.
  `git ls-files -ci --exclude-standard`: empty.
- `git grep -l -i dmc`: 94 files = 6b 27 + spikes 4 + 6c 58, plus five
  accounted files (deviation below).
- Not run, by instruction: full test suites, Playwright, simulators,
  `check:privacy` (owner machine gate).

Deviations from round 1, each deliberate:

- Two 6a files still appear in a raw `dmc` grep:
  `packages/engine/README.md` and `apple/README.md` reference the real
  6b file paths (`bench/compare-dmc.mts`,
  `test/fixtures/dmc-gs.ts`). Those paths are functional, so they stay.
  Proof of intent: `git grep -w DMC` over all seven 6a files returns
  nothing. The other three files beyond 6b + 6c are the
  `package-lock.json` hash false positive and two new files that
  discuss the identifier on purpose: `CONTRIBUTING.md` (the do-not-rename
  warning) and this plan.
- The demo unit test asserts shape identity with the sample (ids,
  Grades, Slots, rules) instead of calling the solver. Solver behaviour
  for that shape is already covered by the sample's existing tests, and
  a WASM solve does not belong in a factory unit test.
- `SAFETY.md` is linked from README, CONTRIBUTING and `LICENSE` only.
  No in-app Settings link was added: item 4 allowed link-only if a list
  existed, and adding UI surface was not needed for sharing.




## Planner follow-up (2026-10-16): preset source rename deferred

The 6a change to the Saudi SCFHS Preset's Call Gap `source` string was reverted before merge. That string is
carried into the web ops characterisation snapshots, the Apple setup/inputs goldens and the July fixtures, so
renaming it means regenerating those files. Plans 220b and 221b regenerate the same goldens at the moment, so
this rename is now a small follow-up after both merge: change `packages/engine/src/presets.ts`, the presets
test, both `ops.characterisation` snapshots (`vitest -u`), and regenerate the Apple goldens and fixtures with
their `make-*.mts` scripts. Leave `spikes/` unchanged.
