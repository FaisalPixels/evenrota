# Rota phase 1: master handoff for the planner

**Written:** 2026-09-29 by the reviewer (Claude), at `phase-1` commit `5e4812d`.
**Owned and executed by:** the planner (Astra). Execution is authorised; the run follows the
supervised loop in §6. Owner decisions live in `plans/DECISIONS.md` (copied from §8 on
2026-09-29, with the owner-approved reviewer checkpoint after 010 added as a dated entry).

**Readers:**
- the **planner**, Astra (xhigh). You own this document from here on.
- through the planner, the **builder**: the coding agent that executes plans.

**Goal:** finish phase 1 in one continuous run. The reviewer then does **one** final review of the whole thing, instead of reviewing plan by plan.

---

## 0. Roles and how to use this document

| Role | Who | Does | Never does |
|---|---|---|---|
| Product owner | Fawwaz | Decides product questions and answers §8 | — |
| Planner | Astra xhigh | Refreshes plans 008–015 against today's code. Writes plan 017 (§4). Drives the builder through the loop in §6, enforces the gates, and assembles the final review package in §7. | Redesign the product, or loosen a constraint in §2 |
| Builder | the executing agent | Executes one plan at a time, following `plans/EXECUTOR-PROMPT.md` plus the gates in §6 | Merge unreviewed work, or improvise around a STOP condition |
| Reviewer | Claude | One final review, following §7 | Build anything |

**Planner, your main job:** plans 008–015 were written at commit `1d144ef`, before any web code existed. Their "Current state" sections, drift checks and code excerpts are out of date. Before handing each plan to the builder:
- re-verify every claim in it against the current code;
- update the excerpts;
- add the plan-specific acceptance checks from §5.

Do not rewrite a plan's intent. The product decisions are settled (spec §9).

When a plan conflicts with the spec, the spec wins. When the spec is silent, ask the product owner (§8). Do not guess.

---

## 1. Sources of truth (read in this order)

1. `docs/spec.md`: the agreed product. §9 records the settled decisions.
2. `CONTEXT.md`: the glossary. Use its words exactly in code, UI text and plans.
3. `docs/adr/0001-optimiser-engine-with-rule-tiers.md`: the engine design (HiGHS MIP; rule strengths Hard, Strict and Soft).
4. `packages/engine/README.md`: the engine API. The engine is finished. The only change allowed in phase 1 is plan 010's `slotCandidates`.
5. `plans/README.md`: the index, plus "Conventions established while building".
6. `plans/EXECUTOR-PROMPT.md`: the builder's loop, including the step 8 self-review.
7. `plans/reports/*.md`: what each plan actually did, including deviations.

---

## 2. Non-negotiable constraints (from the product owner)

- **Free only.**
  - Open-source libraries with MIT, Apache-2.0, BSD, ISC or MPL licences, or an equally permissive licence recorded in `plans/DECISIONS.md` (§19).
  - No paid APIs or services, and no LLM or AI features.
  - No runtime network or CDN. That includes PDF.js's worker and fonts: bundle them.
- **No patient data**, ever. Store only doctors' names, Grades, phone numbers and schedules.
- **English first, right-to-left-ready.**
  - Every user-facing string goes through `t()`.
  - Use logical CSS only; `npm run lint:rtl -w @rota/web` enforces it.
  - Arabic comes after phase 1.
- **Photo and scan reading belongs only to the future iPhone, iPad and Mac apps.** The web app reads Excel and **text** PDFs only. Add no OCR.
- **Saudi Preset:** "Post-call on the Academic Day" ships as **Soft** (spec §9). Do not change the Preset defaults.
- **Git:** work on `phase-1`. Never commit to `main` (the old app is tagged `legacy-local-first`). **Never push.**
- **Real data:**
  - The real DMC files in `/Users/Fawwaz/Downloads/` must never be copied into the repo.
  - Test data is made up: invented names and `05000000xx` numbers.
  - Reports give **counts only**, never names or numbers from real files.

---

## 3. Where things stand (verified independently by the reviewer on 2026-09-29)

**Done and merged into `phase-1`:**

| Plan | What |
|---|---|
| 001 | Scaffold; the engine runs in a Web Worker |
| 002 | IndexedDB autosave, backups, departments |
| 016 | Plan 001 review fixes |
| 003 | Setup wizard: Department, Units, consultants, residents, Attachments |
| 004 | Slots, Call Hours, Academic Day, Rules, plus review fixes |
| 005 | Doctor import |
| 005b | UTC dates, Arabic digits, lazy-loaded Excel/CSV readers |
| 006 | Opening Balance step |
| 006b | Follow-ups to 006 |
| 007 | Excel rota import |
| 007b–d | Follow-ups to 007 |

**Checks, re-run by the reviewer in an isolated worktree at `5e4812d`:**
- typecheck: 0
- tests: engine 38 and web 172, all passing
- E2E: 24/24 (Chromium and WebKit)
- RTL lint: clean
- build: OK. The main chunk is 476 kB; `exceljs` (930 kB) is a lazy chunk.

**Builder quality so far.** Reports are honest and reproducible. Code is clean and in scope, and new tests really fail without their fixes.

The builder's weak spots, on which every review found bugs:
- flows where something is removed or set to 0, and edits of existing records;
- Arabic text and Arabic digits;
- time zones;
- build warnings;
- **skipping the optional real-file steps.** The critical bug in §4 hid there.

The gates in §6 target exactly these.

---

## 4. First: plan 017, which fixes the plan 007 review findings (blocks 008, 012 and 014)

Write this as `plans/017-fix-plan-007-review-findings.md`. Each finding below has its evidence. One commit per finding, each with a test that fails before the fix.

### F1 (critical): the real DMC April Excel file cannot be imported, and the failure is silent

- **Evidence:** `/Users/Fawwaz/Downloads/4- DMC-GS-APRIL 2026 3.xlsx` does not load.
  - ExcelJS throws `Error: Cannot merge already merged cells`, because the sheet XML lists the same merge range twice (`A1:A2`, `B1:B2`, `C1:C2`… are duplicated; there are 66 `<mergeCell>` entries). Files edited by hand in Excel often look like this.
  - In the wizard, choosing the file does nothing: no month is listed and no error is shown.
  - Plan 007's Step 6, the real-file check, was skipped, so this was never seen.
- **Fix:**
  - Make `readTableFile` (in `apps/web/src/import/table.ts`) tolerate duplicate or overlapping merge ranges. The cleanest free approach: open the `.xlsx` with JSZip (already a dependency of ExcelJS; confirm its licence), remove duplicate `<mergeCell>` elements from each `xl/worksheets/*.xml`, then hand the cleaned buffer to ExcelJS. Keep it lazily loaded.
  - Separately, **any file that fails to read must show a clear error** in the wizard, naming the file and saying "could not be read". Never fail silently.
- **Tests:**
  - A unit test builds an `.xlsx` with ExcelJS, post-processes it with JSZip to duplicate one `<mergeCell>`, and asserts that `readTableFile` returns the right grid.
  - A wizard test shows the error text for a corrupt file.
- **Real-file acceptance (required; run on this machine, counts only):**
  - Import the April file through the real wizard, accepting the defaults.
  - Expected: 5 Slots included (PHC and PHC Resident excluded), 150 April Calls, 5 Units, and 40 or more Doctors.
  - Then compare the imported April Calls cell by cell with `realCalls['2026-04']` in `packages/engine/test/fixtures/dmc-gs.ts`, which was built from the April PDF. Resolve names through the git-ignored local mapping from §8.2. Report counts only: identical, spelling variants, different person, missing.

### F2 (privacy): real doctor names and one real mobile number are committed

- **Evidence:** the reviewer's own plans (003, 005 and 007) quoted real names and one real mobile number from the DMC files as examples. The builder copied about ten of those names into committed tests and fixtures:
  - `apps/web/e2e/fixtures/make-rota-xlsx.ts`
  - `apps/web/e2e/import-rota.spec.ts`
  - `apps/web/src/import/rota/{parse,identity,apply}.test.ts`
  - `apps/web/src/import/names.test.ts`
  - a comment in `apps/web/src/import/rota/parse.ts`

  Unit names such as "Unit 1", "Breast" and "PHC" are not personal data and can stay. Plan text in `plans/003-*.md`, `plans/005-*.md` and `plans/007-*.md` also quotes real names.

  The mobile number appears in `plans/005-*.md`, `plans/007-*.md` and `plans/reports/007.md`. It has been in history since `1d144ef`. There is no git remote, so nothing has left this machine.
- **Fix:**
  - Replace every real name in code, tests, fixtures and plan or report text with invented names, keeping the test *shapes*: a shared first name across Grades, a one-letter spelling variant, `A / B` cells, the `Name OR` note, `Dr.` prefixes.
  - Replace the number with `05000000xx`.
  - To find them, compare against the doctor names in `packages/engine/test/fixtures/dmc-gs.ts` and the real files. **Do not list the names in any report.**
- **Add a privacy gate:** `npm run check:privacy`, a script not bundled into the app. When the real files exist in `~/Downloads`, it:
  - reads them at runtime;
  - extracts the doctor names and phone numbers;
  - searches all git-tracked files for them;
  - prints **counts and file paths only**;
  - exits 1 on any hit, with no exceptions once the engine fixture is anonymised (§8.2).
- **Anonymise the engine fixture and rewrite git history:** both are approved. Follow §8.2 and §8.3.

### F3: the Attachment overlap check compares only the same consultant

`apply.ts` skips an Attachment only when the resident already has one **with the same consultant** that overlaps it. Plan 007 requires skipping any overlap for that resident, whichever consultant it is with. Otherwise the import creates overlapping Attachments, which `checkDepartment` then flags.

**Test:** a resident already attached to consultant X for April is imported onto consultant Y's row. The new Attachment is skipped and reported.

### F4: importing a month that already exists replaces it silently

`applyRotaImport` overwrites `months[month]`, including a Draft, Pinned Calls and Revisions, without asking.

**Fix:**
- The Months stage lists each month that already exists, with what would be lost: "May 2026 already has a Draft / Revision 2".
- Replacing needs an explicit tick per month. Unticked months are not imported.

**Test:** an existing month with a Draft is kept unless ticked.

### F5: Calls dated outside the file's month are stored inside that month

`buildPlan` passes every parsed row. A file with spill days (31 March, or 1 May, around April) puts those Calls into April's MonthRecord.

**Fix:**
- Store only rows whose date is in `rota.month`.
- Report the rest: "N rows outside April 2026 were ignored".
- (Optionally, offer to import them into their own month.)

**Test:** included.

### F6: the parser reads dates only from column 0

`parseRotaGrid` finds the `Date` header in any column, but then reads data dates from `row[0]`. A sheet with a leading blank or index column imports 0 rows without a warning.

**Fix:** read dates from the Date header's column. Warn when a header row is found but 0 dated rows follow.

### F7: people left without a Grade silently become the department's first Grade

`apply.ts` falls back to `grades[0]` (Consultant in the Saudi Preset). The wizard lets the Grade stay "none".

**Fix:** disable Confirm while any included person has no Grade, and name them. Remove the silent fallback.

### F8 (minor)

- `parseRotaGrid`'s fallback `month` becomes the string `"20"` when no rows parse (the capture group takes the century).
- The applied-warnings list uses the message text as its React key; identical messages collide.
- The ambiguous day/month warning repeats once per row. Make it once per file.

---

## 5. Remaining plans: refresh, then build in this order

**Order:** 017 → one history rewrite (§8.3) → 008 → 009 → 010 → **reviewer checkpoint** → 011 → 012 → 013 → 014 → 015 → final review package (§7). 009 depends only on 006, so it may run before 008 if 017 is blocked on an owner decision. Builders run strictly one at a time; the checkpoint after 010 stops dispatch until the reviewer accepts (verdict recorded in `plans/reports/CHECKPOINT-010.md`).

**Drift the planner must fold into every refreshed plan.** The code has moved since `1d144ef`:
- `readPastedText` and the table readers are **async** and lazily loaded.
- `nameKey` and `looksLikeName` are Unicode-aware; `asciiDigits` exists in `import/names.ts`.
- Setup screens delete doctors through one shared helper, which also clears Academic Day lists.
- `SetupChecks` maps engine ids to names with a regex over the engine's message text.
- The engine client (`engine/client.ts`) spawns workers lazily and ignores errors from stale workers.
- `NumberInput` in the Rules step keeps a local draft.
- The rota import types live in `import/rota/apply.ts`.

Read the reports for 005b, 006 and 007 before refreshing.

**Every "manual, optional, on the owner's machine" step is now required.** The builder runs on this machine, and these steps are where real bugs hide. Report counts only.

**Add these checks to each plan.** They are what the reviewer will test in the final review:

| Plan | Must be true when done |
|---|---|
| **008 PDF import** | `pdfjs-dist`'s worker and fonts are bundled, lazily loaded, with no network request. Names printed slightly **below** their date's row (about 4 pt) still land on the right date: the real May file's last day depends on this. The real **May and June PDFs** import, and their Calls match `realCalls['2026-05']` and `['2026-06']` cell for cell (counts only). The Revision label and date and the signature lines are read. |
| **009 Monthly inputs** | Leave is Hard. Leave-balance overruns **warn, never block**. Removing a Leave, Day-off Request or Preference is saved (gate a). Holidays are named without a year ("Eid al-Fitr"). The Request Deadline and Due Date work across a time-zone change (gate c). |
| **010 Rota editor** | The only engine change is `slotCandidates`, with engine tests. The validator's strictCost still equals the optimiser's. A real-size month (the DMC fixture) generates in about 3 s in both browsers, and Cancel works. Pinned Calls survive partial regeneration. Every break has a plain-language explanation. The grid can be used by keyboard alone. |
| **011 Publish** | A Published Rota is read-only. Revisions are numbered, and each records its changes. A Swap and Find cover respect Hard rules and show Strict breaks. Every publish triggers a backup download, and it works in Safari. |
| **012 Exports** | The PDF uses the department's layout: the heading and signatures from the import. Fonts are embedded and offline, and must be able to show Arabic later (choose a font with Arabic glyphs now). **Round trip:** an exported Excel file re-imports through plan 007 with identical Calls, including the F1 merge case. The read-only page file is self-contained, with no network, and is the only export showing phone numbers. pdfmake and ExcelJS load lazily, with no new chunk warnings. |
| **013 Fairness** | Bands are per Grade. Excluded or inactive doctors are not counted. A Weekend Block counts as one weekend. Opening Balance and carry-over across the Training Year are included. |
| **014 Compare** | The real-file step is required: counts of empty Slots and OR-Day breaks, real vs engine, per month, April–June, using the fixture's placeholder sessions (owner decision §8.1). Report what is observed; don't assert that the OR-Day breaks are 0. `dmc-gs` is never bundled into `apps/web/src`. |
| **015 Acceptance** | One journey test covers: setup → import → inputs → generate → edit → publish → swap → export → compare → fairness, in both browsers. The guarantees test covers no network, no patient fields and storage. There is an RTL smoke test with `dir="rtl"`. The spec checklist in §1–10 has no unexplained gaps. A licence check covers all runtime dependencies. There is a README. |

---

## 6. The run: loop and gates (the planner enforces these; the builder follows them)

For each plan: the loop in `plans/EXECUTOR-PROMPT.md`, with these gates **before** merging. Everything happens on the plan branch. Follow-up fixes go on `plan/NNNx-…` branches, never straight onto `phase-1`.

- **(a) Removing and zero:** anything a user can remove, clear, untick or set to 0 is saved correctly, including when an existing record is edited again.
- **(b) Arabic:** Arabic text and Arabic digits (٠–٩, ۰–۹) work wherever the plan reads or matches text or numbers.
- **(c) Time zones:** dates are correct east and west of UTC. Test with `process.env.TZ = 'America/New_York'` and `'Asia/Riyadh'`.
- **(d) Build:** `npm run build -w @rota/web` shows no new warnings. Report the main-chunk size.
- **(e) Real files:** every plan that reads, writes, imports, exports, generates or compares runs its real-file step on this machine, with counts only.
- **(f) Privacy:** `npm run check:privacy` passes, once plan 017 has added it. No real names or numbers in code, tests, plans or reports.

**Other rules:**
- **STOP conditions go to the product owner, not the reviewer.** Record the question and the answer in `plans/DECISIONS.md` (date, question, answer, which plan it affects).
- **Parallelism:** plans are sequential because each depends on the last. Do not run two builders on `phase-1` at once. `reuseExistingServer` is `false`, so E2E needs port 4173 free.
- **The planner spot-checks each report before starting the next plan:**
  - re-run the done criteria;
  - revert one meaningful fix in a disposable scratch worktree and confirm its regression test fails, then restore and confirm it passes (for a new feature, remove its load-bearing behavior to show the acceptance scenario detects loss; for privacy, use synthetic mutation, never reintroduce real identities). Record the mutation selected and its result;
  - read the diff for the gate areas above.

  This keeps the final review short.

- **Checkpoint after 010 (owner-approved):** after 010 merges, stop dispatching builders. Commission a fresh-context reviewer for plans 017→010 against §§2, 4–6, giving the plan reports, the rewritten commit range and counts-only real evidence. Findings go to numbered follow-up plan branches and re-run the same gates; the verdict is recorded in `plans/reports/CHECKPOINT-010.md`. Plan 011 starts only after acceptance. Product decisions and STOPs still go to the product owner.

---

## 7. The final review package (what the reviewer needs for the one review)

When 015 is merged:
1. Tag `phase-1-complete` on `phase-1`, locally only.
2. Write `plans/reports/FINAL.md` containing:
   - The commit range, and the list of plans with their merge commits.
   - A summary of **every deviation, judgement call and open doubt** from all reports, in one list. Doubts are welcome: they are where the reviewer looks first.
   - The outputs of every command below, run fresh at the tag:
     - `npm run typecheck`
     - `npm test`
     - `npm run e2e -w @rota/web`
     - `npm run lint:rtl -w @rota/web`
     - `npm run build -w @rota/web`, with chunk sizes
     - `npm run check:privacy`
     - `npm run check:privacy -- --history`
   - The real-file results, counts only:
     - the April xlsx, May and June PDFs imported;
     - the cell-by-cell comparison with the engine fixture;
     - generation time and Strict breaks per month;
     - the compare counts from 014;
     - export → re-import round-trip equality.
   - The spec checklist from 015, with each gap resolved or explained.
   - The checkpoint verdict from `plans/reports/CHECKPOINT-010.md`.
   - The old→new SHA mappings for rewritten refs, and the rewritten baseline/range.
   - Tag discipline: `phase-1-complete` marks the exact completed-code commit and is never moved; `plans/reports/FINAL.md` is written on a report-only plan branch and merged after, so the tested tag and the later report commit stay distinct.
   - `plans/DECISIONS.md`, fully up to date.

**What the reviewer will do** (so you can pre-empt it):
- Check out the tag in an isolated worktree and re-run everything on another port.
- Run the real files through the actual UI in a real browser.
- Probe risky code with throwaway tests: removals and zero values, Arabic, time zones, re-import over existing data, duplicate names, Safari downloads.
- Check offline behaviour (no requests), RTL, backups and restore, and bundle sizes.
- Read every report against its diff.

Everything in §5's table will be tested.

---

## 8. Owner decisions (answered 2026-09-29; copy them into `plans/DECISIONS.md`)

1. **Real OR Days, OPD clinics and Call Hours:** *"It depends; leave it for consumers."* Each department enters its own.
   - Nothing department-specific goes into Presets, defaults or fixtures.
   - Real-file comparisons (plans 014 and 017) run with the fixture's **placeholder** sessions. Report the counts as observed, and drop any expectation that assumes real OR Days, such as "engine 0 OR-Day breaks once entered".
2. **The engine fixture with real names:** the owner left it to the reviewer. **Decision: anonymise it.** It becomes part of plan 017.
   - In the committed `packages/engine/test/fixtures/dmc-gs.ts`, replace every doctor name with an invented one. Keep the ids' *structure*, all Calls, Grades, Units and Attachments, and the naming patterns the tests rely on: a shared first name across Grades, one-letter spelling variants, and initials like "F. X".
   - Put the real-name mapping (id → real name) in a **git-ignored** local file, e.g. `packages/engine/test/fixtures/dmc-gs.names.local.ts`, and add it to `.gitignore`.
   - Only the owner-machine, real-file comparisons use that local file. They must skip cleanly when it is absent.
   - The 38 engine tests must still pass unchanged in behaviour.
3. **Rewrite git history:** *"Yes."*
   - Do it once, after plan 017 has removed every real name and the number from the tip, and before anything is ever pushed.
   - Rewrite every branch and tag that contains them. `phase-1` and the `plan/*`, `advisor/*` and `worktree-agent-*` branches do. The legacy snapshot (`main` / `legacy-local-first`) was checked: 0 phone-like numbers, and at most one common first name. Verify it, and leave `main` alone if it is clean.
   - Afterwards, delete the merged `plan/*`, `advisor/*` and `worktree-agent-*` branches.
   - Prove the result: run `npm run check:privacy` over `git log -p --all` (not just the tip) with 0 hits, and report counts only.
   - Do this between plans, never while a builder has a plan branch open.
4. **The stray `rota-backup-2026-09-28-2151.json`:** *"Yes, if it affects the model outputs."* It does not: it is untracked test data ("Test Department") and nothing reads it. **Decision:** leave the file, and have plan 017 add `rota-backup-*.json` to `.gitignore`, so a backup exported during manual testing can never be committed.
