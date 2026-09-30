# Plan 015 — Phase 1 is proven end to end: one journey test, a spec checklist with no gaps, right-to-left and privacy checks, licences, and a README

> **Builder instructions:** `plans/EXECUTOR-PROMPT.md` governs. Branch
> `plan/015-acceptance` from `phase-1`; the planner verifies and merges. After this plan, the
> final review package (`plans/MASTER-PLAN.md` §7) is assembled at the `phase-1-complete` tag.
>
> **Drift check (run first):** `for f in apps/web/src/features/{setup,import-doctors,import-rota,inputs,rota,publish,export,fairness,compare}; do test -d $f || echo "MISSING $f"; done; test -f apps/web/scripts/check-privacy.ts || echo "MISSING check-privacy"`
>
> No output expected. `dmc-gs` must not appear under `apps/web/src`.

## Status

- **Priority:** P1
- **Effort:** M
- **Risk:** MED (acceptance-only: it must find gaps, not paper over them)
- **Depends on:** plans 001–014 (all), including 017's privacy gate
- **Category:** tests
- **Planned at:** commit `1d144ef`; refreshed 2026-09-29 by the planner against `phase-1`.

## Project brief (read first)

Phase 1 is a local-only web app (`apps/web`: React 19, Vite, Tailwind v4, zustand, IndexedDB)
on the finished engine (`packages/engine`). Free building blocks only; English with RTL-ready
layout; no patient data. Use `CONTEXT.md` vocabulary. `docs/spec.md` is the yardstick.

This plan closes the loop: one realistic journey test; a written checklist mapping every spec
bullet to code and test with gaps listed openly; the cross-cutting guarantees (RTL safety, no
patient data, no network calls, free-only dependencies); and a root README.

**This plan finds and documents gaps — it does not fix features.** Failing named acceptance
returns to a **scoped follow-up plan** that gates before completion; it is never hidden, never
`test.fixme`d away, and never traded for a weaker assertion.

## Current state (verified 2026-09-29)

- Spec sections to check (`docs/spec.md`): 1 Product, 2 Setup, 3 Slots and Calls, 4 Rules,
  5 Engine, 6 Monthly workflow, 7 Outputs and data, 8 How we will know it works, 9 Engine
  behaviour settled during the build, 10 Decided later (**not** in phase 1 — list it as Later).
- Existing E2E specs in `apps/web/e2e/`: `engine`, `persistence`, `setup-people`,
  `setup-slots-rules`, `import-doctors`, `opening-balance`, `import-rota`, `import-rota-pdf`,
  `inputs`, `rota-editor`, `publish`, `exports`, `fairness`, `compare`. Seed helper:
  `apps/web/e2e/helpers/seed.ts`. E2E runs on strict port 4173, `reuseExistingServer: false`.
- There is **no root `README.md`**. The RTL lint (`npm run lint:rtl -w @rota/web`) exists since
  plan 001. The privacy gate exists since plan 017 (`npm run check:privacy`).

## Commands

| Purpose | Command | Expected |
|---|---|---|
| Everything | `npm run typecheck && npm test && npm run build -w @rota/web && npm run e2e -w @rota/web` | exit 0 |
| RTL lint | `npm run lint:rtl -w @rota/web` | exit 0 |
| Privacy | `npm run check:privacy` and `npm run check:privacy -- --history` | exit 0 (history at the final handoff) |
| Licences | `npx license-checker-rseidelsohn --production --summary --start apps/web` (plus the engine workspace, plus `npm ls --prod --all`) | MIT / Apache-2.0 / BSD / ISC / MPL only |

## Scope

**In scope:**
- `apps/web/e2e/journey.spec.ts` and `apps/web/e2e/guarantees.spec.ts`: new.
- `apps/web/e2e/fixtures/**`: generated/in-memory inputs (xlsx for the import step; no committed
  binaries beyond what earlier plans already generate in tests).
- `docs/phase1-checklist.md`: new.
- `README.md` (root): new.
- `apps/web/src/main.tsx`: **only** the `?dir=rtl` test hook (Step 3).
- Playwright config/screenshots ignore rules if needed for synthetic, git-ignored screenshots.

**Out of scope:** fixing gaps (each becomes a checklist row + follow-up plan); engine code;
state types; any new runtime dependency; a service worker.

## Steps

### Step 1: The journey test

`apps/web/e2e/journey.spec.ts` — **one UI-only deterministic journey** (long timeout), same
steps in **Chromium and WebKit**, fabricated data and `05000000xx` numbers, real engine and
real downloads, autosave waits (`waitForSaved`) before reloads, and **substantive assertions**:

1. **Home:** create "Journey Surgery" with the Saudi (SCFHS) Preset.
2. **Setup — Department:** defaults; Unit label "Team".
3. **Setup — People:** import doctors by pasting 5 consultants, 6 seniors (R4), 12 juniors (R2)
   (tab-separated with Grade, Level, phone). Give each consultant one OR weekday (Sun–Thu, all
   different) and one PM clinic; create 2 Teams. (Deliberate staffing: under the Saudi Preset's
   resident limits, fewer people makes Strict breaks certain.)
4. **Setup — Residents:** attach each resident to a consultant for the quarter (quick-fill).
5. **Setup — Slots:** "Consultant (24 h, Weekend Block)", "Senior (24 h)", "Junior Ward +
   Junior ER (balanced)".
6. **Setup — Rules:** "Post-call on the Academic Day" shows Soft (Saudi Preset default); Call
   Gap 3.
7. **Setup — Opening Balance:** first month = next month; fill one previous-month cell.
8. **Finish setup** → Inputs.
9. **Rota import:** import a generated in-memory `.xlsx` (the `make-rota-xlsx` fixture, invented
   names) through the **actual wizard**, accepting defaults; assert the imported month's
   summary counts.
10. **Inputs:** one Leave (a junior, 3 days), one approved Day-off Request, one Preference
    ("avoid Fridays"), Saudi holidays for the year.
11. **Rota — Generate:** within 90 s "0 empty Slots". Substantive checks: the Leave junior is
    not on call during the Leave; no Call on the approved day off; intended coverage held.
12. **Edit:** assign a "Would break" candidate — the Strict count rises with its explanation;
    **Undo** restores it.
13. **Publish** (captures the backup download and asserts the payload contains Revision 0) →
    read-only publication → **Make changes** → Find cover on one cell → **Publish 1st revise**
    (second backup, payload contains Revision 1 with the recorded change).
14. **Share:** download PDF, Excel and page file; assert real content (PDF starts `%PDF`,
    Excel is a zip, HTML contains the month title), never "nonzero size" as proof.
15. **Fairness:** no Calls cell is marked hard.
16. **Compare:** run the engine; the Engine column shows 0 empty Slots.
17. **Settings:** download a backup; delete the department; **restore the backup** — the
    department, its Calls and its "1st revise" Revision come back.

**Never** `test.fixme` a broken step, substitute store seeding for the named UI journey, or
accept a nonzero file size as export proof. A broken step is a **follow-up plan** with gates.

**Verify:** `npm run e2e -w @rota/web -- journey` → passes in Chromium **and** WebKit.

### Step 2: The guarantees test

`apps/web/e2e/guarantees.spec.ts`:
- **No network beyond the app's own assets.** Record requests across **load, generate, import
  and export**. Permit only the app's own bundled assets plus `blob:`/`data:` URLs: no external
  runtime endpoint, CDN, upload, AI or OCR service.
- **Offline generation.** After loading `/`, `context.setOffline(true)`, then generate for the
  seeded department; it must succeed. **Record cold and warmed lazy-asset conditions
  separately** (first use offline vs after one online generation). A warmed pass does **not**
  prove an unexercised first-use offline claim. Exercise the downloaded HTML offline too. If
  required offline behaviour cannot be met, that goes to the owner as a gap — **do not add a
  service worker or weaken the guarantee here**.
- **No patient-data concepts.** Assert storage persists locally, reloads and restores, and that
  domain/backup fields contain no patient-data concepts — a **field-aware** check over the
  persisted model (department/doctor/rota fields), **not** a naive `diagnos` grep that would
  reject the legitimate Diagnostics page. **Reuse 017's privacy tooling; never add a competing
  scanner.**
- **Hygiene checks.** The `?debugBackup=1` publish-dialog diagnostic added by plan 011 is REMOVED from app source (its removal is part of this plan; grep `debugBackup` → no matches in `apps/web/src`). The import of a real rota must not create phantom Doctors: after the journey's rota import, the department's doctor count and Grades match the imported file's included people (the plan 017w phantom-consultant defect is the regression this guards).
- **RTL smoke.** With the Step 3 hook, open every changed route — `/`, `/setup`,
  `/inputs/<m>`, `/rota/<m>`, `/fairness/<m>`, `/compare/<m>`, `/settings` — with `?dir=rtl`:
  no horizontal page overflow
  (`scrollWidth <= innerWidth + 1`) and navigation aligned to the right half
  (`boundingBox().x > viewport.width / 2`). Screenshots are synthetic and **git-ignored**;
  `npm run lint:rtl -w @rota/web` passes. Full Arabic localisation remains later.

### Step 3: The `?dir=rtl` test hook

In `apps/web/src/main.tsx` only: when
`new URLSearchParams(location.search).get('dir') === 'rtl'`, set
`document.documentElement.dir = 'rtl'`, with a comment naming it a test hook for the Arabic
phase. Nothing else in app source changes.

### Step 4: The spec checklist (the gap finder)

`docs/phase1-checklist.md` — **one row per bullet** of spec §§1–9 (§10 listed as **Later**):

| Spec item (short quote) | Status | Where (file) | Proven by (test) |
|---|---|---|---|

- Status ∈ Done / Partial / Gap / Later. "Done" requires a test that would fail if the item
  broke; code-only is "Partial"; nothing is "Gap".
- End with a **Gaps** section: every Partial/Gap, one line on what is missing, each with the
  follow-up plan that must close it before completion. **No unexplained gaps** — a failing
  named acceptance gates completion; it is never a silently skipped test.
- Note the bullet count in the report
  (`awk '/^## 1\./,/^## 10\./' docs/spec.md | grep -cE "^\s*[-*] |^\|"`).

### Step 5: Licence check and README

**Licences** — inventory **every runtime and transitive dependency** of `apps/web` and
`packages/engine`, **plus bundled worker/font/WASM assets and their notices**:
- Accept only the master's MIT / Apache-2.0 / BSD / ISC / MPL families, selecting the allowed
  branch of dual licences (JSZip → MIT). No unexplained or non-approved exception.
- **Check installed package licence text**, not just a direct-dependency list.
- **Audit PDF.js's packaged standard fonts/auxiliary assets** rather than assuming its
  top-level Apache-2.0 covers every asset (017/008 vendored permitted assets — verify their
  notices/checksums are present).
- Record test-only tooling (Playwright, pdf-lib, tsx, license-checker) **separately** from
  runtime dependencies. Put the summary in the checklist under "Free building blocks".

**Root `README.md`** — short and plain:
- What Rota is (two sentences).
- Phase 1: **local-only web app; data lives in this browser; backups are the only copy** —
  state the backup limits honestly.
- **Observed** commands (from this run, not aspirational): `npm install`; `npm run web`;
  `npm run build -w @rota/web`; `npm test`; `npm run e2e -w @rota/web`;
  `npm run lint:rtl -w @rota/web`; `npm run check:privacy`.
- Links: `CONTEXT.md`, `docs/spec.md`, `docs/adr/`, `packages/engine/README.md`,
  `docs/phase1-checklist.md`.

**Verify:** `npm run typecheck && npm test && npm run build -w @rota/web && npm run e2e -w
@rota/web` → exit 0.

## Done criteria

- [ ] `npm run typecheck && npm test && npm run build -w @rota/web && npm run e2e -w @rota/web`
      → exit 0, with the journey green in both browsers. A failing named acceptance is **not**
      shipped as `test.fixme` — it opens a scoped follow-up plan and gates completion.
- [ ] `docs/phase1-checklist.md` covers every bullet of spec §§1–9, §10 is Later, and the Gaps
      section explains every Partial/Gap with its follow-up.
- [ ] Root `README.md` exists and its commands work **as written** (they were observed, not
      invented).
- [ ] `npm run lint:rtl -w @rota/web` → exit 0; `npm run check:privacy` → exit 0.
- [ ] Licence inventory recorded (runtime/transitive + bundled assets + test-only separately).
- [ ] Scope check: only in-scope paths changed.

## Gates

| Gate | This plan |
|---|---|
| a — removal/zero | The journey's delete-department → restore-backup loop proves removal and restore on real persisted data. |
| b — Arabic | RTL smoke over all routes; both digit families through the import/inputs steps already covered — the journey keeps Arabic-digit fixtures where parsing occurs. |
| c — time zones | The journey runs green under a New York timezone context as well as the default; guarantees' date fields assert ISO calendar strings. |
| d — build | Standard, with chunk sizes recorded. |
| e — real files | Not applicable here beyond the owner-file gates already run by 008/012/014 (this plan is synthetic-data acceptance); state the justification. |
| f — privacy | `npm run check:privacy` exit 0; guarantees prove no external requests. |

## STOP conditions

- An earlier plan's feature directory is missing — report; do not test absent features.
- The journey fails at a step for a reason that is clearly an earlier plan's bug — **do not fix
  it here**; record the gap and the follow-up plan needed, finish the rest, and report.
- Required offline behaviour fails cold **and** warmed — record the gap for the owner; no
  service worker in this plan.
- A licence outside the approved families, or an unexplained bundled asset — STOP to the owner.

## Maintenance notes

- `docs/phase1-checklist.md` is the phase-2 handover document (brand/design, then the Apple
  app); keep it updated when gaps close.
- The `?dir=rtl` hook is how the Arabic phase will be tested; keep it.
- The journey test is slow (several minutes); keep it out of fast pre-commit hooks and run it
  before releases.
