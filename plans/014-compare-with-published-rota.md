# Plan 014 — For any published or imported month, a Scheduler can compare the real Rota with the engine's side by side

> **Builder instructions:** `plans/EXECUTOR-PROMPT.md` governs. Branch
> `plan/014-compare` from `phase-1`; the planner verifies and merges.
>
> **Drift check (run first):** `test -f apps/web/src/features/fairness/bands.ts && test -f apps/web/src/features/import-rota/ImportRotaWizard.tsx && test -f packages/engine/bench/compare-dmc.mts && grep -q "repairXlsxMerges" apps/web/src/import/table.ts && echo OK`
>
> (Older versions of this plan asserted fixture drift against commit `1d144ef`; history was
> rewritten in the sanctioned sanitisation — reference current symbols, never old SHAs.)

## Status

- **Priority:** P2
- **Effort:** M
- **Risk:** LOW
- **Depends on:** plans 013 and 008
- **Category:** direction
- **Planned at:** commit `1d144ef`; refreshed 2026-09-29 by the planner against `phase-1`.

## Project brief (read first)

Phase 1 is a local-only web app (`apps/web`: React 19, Vite, Tailwind v4, zustand, IndexedDB).
Free building blocks only; `t()` + logical CSS; no patient data — reports are counts only. The
engine is reached only through `getEngine()` (worker). Use `CONTEXT.md` vocabulary; spec is
`docs/spec.md`; selectors `monthInput`/`latestCalls` from `apps/web/src/state/selectors.ts`.

Spec §8 ("How we will know it works"): "Import the DMC General Surgery April–June 2026 rotas…
generate those months, and compare them side by side with the real rotas. Compare OR and
Post-call breaks, Call Gaps, Calls per doctor, weekend Calls and the Ward/ER split." This is
also the sales moment: "import last month and see what the engine would have done".

**Owner decision (`plans/DECISIONS.md` §1):** the engine fixture's OR Days, OPD Sessions and
Call Hours are **placeholders**. Real-file comparisons run with the fixture's placeholder
sessions; **report observed counts — never assume zero OR-Day breaks** and never assert a
prescribed success value.

## Current state (verified 2026-09-29)

- `packages/engine/bench/compare-dmc.mts` has the developer-level `summary` metrics to port —
  generalise them: one entry per Grade in the department (no hard-coded ids), and per
  `slot.balanceGroup` a gap = max over Doctors of (highest − lowest) count across the group's
  Slots.
- **Imported months** (plans 007/008) are `MonthRecord`s whose `revisions[0].importedFrom` is
  set; published months have `revisions.length > 0`. `latestCalls(m)` is the official Calls.
- **The engine fixture** `packages/engine/test/fixtures/dmc-gs.ts` is the **anonymised**
  department (43 Doctors, 20 Attachments, 5 Slots, 455 April–June Calls; placeholder sessions —
  plan 017), with `realCalls` for 2026-04/05/06. **Never bundle it into the web app**; the
  private identity mapping lives in the git-ignored `dmc-gs.names.local.ts`.
- `pages/ComparePage.tsx` is a placeholder; the Rota page can link to it for eligible months.

## Commands

| Purpose | Command | Expected |
|---|---|---|
| Typecheck | `npm run typecheck` | exit 0 |
| Unit tests | `npm test -w @rota/web` | all pass |
| E2E | `npm run e2e -w @rota/web` | all pass (one server, port 4173) |
| RTL lint / build / privacy | standard | exit 0; no new warnings |

## Scope

**In scope:**
- `apps/web/src/features/compare/**`: new (`metrics.ts`, components, tests).
- `apps/web/src/pages/ComparePage.tsx`: placeholder replaced.
- `apps/web/src/pages/RotaPage.tsx`: a "Compare with the engine" link, shown only for
  published/imported months.
- `apps/web/src/i18n/en.ts`; `apps/web/e2e/compare.spec.ts`.

**Out of scope:** engine code including the bench script; importing (007/008); state types.

## Steps

### Step 1: Metrics (pure, test first)

`features/compare/metrics.ts`:

```ts
export interface RotaMetrics {
  empty: number; strictCost: number;
  breaksByRule: Record<string, number>;              // `${strength}:${ruleId}`, Hard and Strict only
  callsRange: Record<gradeId, [number, number]>;     // eligible Doctors (availableDays > 0)
  weekendsRange: Record<gradeId, [number, number]>;
  balanceGap: Record<groupName, number>;
  shortestGapDays: number | null;                    // shortest within-month counted-Call gap, same Doctor
}
export function rotaMetrics(dept: Department, v: ValidationResult, calls: Call[]): RotaMetrics;
```

- `strictCost` is the engine's authoritative value — never recomputed.
- "Calls that count": skip `nightFloat` Slots unless `countsAsCall === true`; skip any Slot with
  `countsAsCall === false`. Gaps are computed **within the month**.
- **Empty eligible groups produce a displayed dash — never an invented `0–0` range.**
- Translated rule labels come from `RULES[ruleId]` via `t()` at presentation.

### Step 2: The page

`ComparePage` (`/compare/:month`), available **only for published/imported months**:
1. Validate the real Rota: `getEngine().validate({ ...monthInput(record, month), calls:
   latestCalls(m) })`.
2. "Run the engine for this month" runs `getEngine().generate(monthInput(record, month))` with
   **no Pinned Calls**, then validates the result. Both sides use the **identical** `monthInput`
   — placeholder sessions and previous-month history included — so the comparison isolates the
   Calls themselves. **Running a comparison never mutates storage.**
3. Two-column table (Real | Engine), one row per metric: empty Slots; Strict cost; each rule's
   Hard/Strict count with its translated label; Calls per Grade "min–max"; weekends per Grade;
   each balance-group gap; shortest gap. Highlight the better value: lower is better for
   empty/cost/breaks/balance gap, **narrower** ranges are better, **higher** minimum spacing is
   better.
4. "Differences" section: the exact equal/different date × Slot cells (`real → engine` names),
   plus the equal-cell count.
5. **"Use the engine's version as a new Draft"** behind an explicit confirm `Dialog` ("This
   replaces the working copy. The Published Rota and its Revisions stay as they are."):
   replaces `draft` with the generated Calls, **clears the now-obsolete Pins**, and preserves
   every Revision and official Call unchanged until a later publish (plan 011 then shows it as
   unpublished changes).
6. The placeholder-session caveat is **always** shown: "Comparison is only as good as the OR
   Days and clinics entered in Setup" (owner decision §1).

### Step 3: Tests

- `metrics.test.ts` (hand-built `ValidationResult` + Calls): per-Grade ranges; balance gap for
  a 2-Slot group (5 vs 2 → 3); Night Float ignored unless `countsAsCall`; only Hard/Strict
  counted; empty eligible group → dash/null, not 0–0; shortest gap within one month only.
- `ComparePage.test.tsx` (fake engine): both columns render with the better value highlighted;
  the confirmation gate; "Use as Draft" writes `draft`, clears Pins, and leaves `revisions` and
  official Calls byte-identical; **cancelling writes nothing** (no storage mutation).
- **E2E** `apps/web/e2e/compare.spec.ts` (real worker, Chromium + WebKit, synthetic data):
  `seedSample(page)`, Generate and Publish through plan 011's UI, open `/compare/2026-04`, run
  the engine; the Engine column shows 0 empty Slots for the generated month; confirmed
  "Use as Draft" survives reload with Revisions intact.
- `grep -rn "dmc-gs" apps/web/src` → no matches (never bundled).

**Verify:** `npm test -w @rota/web && npm run e2e -w @rota/web` → all pass.

### Step 4: Real files (gate e — mandatory on this machine, counts only)

1. Import April, May and June through the **actual wizard** (plans 007/008), "Start scheduling
   in" **April 2026**, so all three store as Published Rotas.
2. **Enter the fixture's placeholder sessions** so OR-Day/clinic comparisons are non-trivial: for
   every consultant in the imported department, transfer that consultant's placeholder OR
   weekdays and OPD sessions from the fixture (`dmcGeneralSurgery().department.doctors[*].sessions`)
   into the UI department — via the Setup forms or a private, UNTRACKED store script run against
   the local development store — matching each consultant through the git-ignored mapping
   (real name in the imported department ↔ invented id in the fixture). Record the count of
   consultants updated. **STOP** if any consultant is unmatched or matched twice.
3. Compare each month using those placeholder sessions.
4. Report the **three-row counts table**:

   | Month | Real empty | Engine empty | Real OR-Day breaks | Engine OR-Day breaks |
   |---|---|---|---|---|

   plus generation time, status and Strict breaks per month, for the final evidence.
5. **Report what is observed.** The old expectation "engine 0 OR-Day breaks once the real OR
   Days are entered" is **removed** — the fixture's sessions are placeholders by owner
   decision (DECISIONS §1), so differing OR-Day counts are an expected observation, not a
   failure. Never paste names. Missing owner inputs on this machine = **STOP**, not a skip.
## Done criteria

- [ ] `npm run typecheck && npm test` → exit 0.
- [ ] `npm run e2e -w @rota/web` → all pass (Chromium + WebKit).
- [ ] `npm run lint:rtl -w @rota/web` → exit 0.
- [ ] `npm run build -w @rota/web` → exit 0, no new warnings; `npm run check:privacy` → exit 0.
- [ ] `grep -rn "dmc-gs" apps/web/src` → no matches.
- [ ] Real-file comparison table recorded, counts only (Step 4).
- [ ] Scope check: only in-scope paths changed.

## Gates

| Gate | This plan |
|---|---|
| a — removal/zero | Cancelling the comparison and the "Use as Draft" confirmation leaves storage untouched (assert); a month with zero empty Slots shows exact zeros. |
| b — Arabic | Translated rule labels and names render in Arabic; both digit families wherever counts are parsed/displayed. |
| c — time zones | Metric gap/range tests and month navigation under `TZ=America/New_York` and `TZ=Asia/Riyadh`. |
| d — build | Standard; the fixture never appears in the bundle. |
| e — real files | Step 4, counts only, with the placeholder-session caveat. |
| f — privacy | `npm run check:privacy` exit 0. |

## STOP conditions

- `latestCalls`/`monthInput` missing or misbehaving (e.g. a month's own Calls leaking into its
  `history` is a plan 002 defect — report it).
- The generated engine version for a seeded month has empty Slots where the real one has none —
  investigate and report, never hide.
- Real April–June files or the private mapping are missing on this machine at gate-e time.

## Maintenance notes

- `metrics.ts` is the reusable answer to "is the engine better than what we did by hand?"; new
  rules appear automatically through `breaksByRule`.
- The bench script remains the engine-level check; this page is the product-level one.
