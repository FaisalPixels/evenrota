# Plan 013: A Scheduler can see, per Grade, whether Calls, weekends and Holidays are shared fairly this month and across the Training Year

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `test -f apps/web/src/features/publish/revisions.ts && grep -q "latestCalls" apps/web/src/state/selectors.ts && echo OK`

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: LOW
- **Depends on**: plans/011-publish-revisions-swaps-cover.md
- **Category**: direction
- **Planned at**: commit `PLANNED_AT`, 2026-09-28

## Project brief (read first)

Rota is a monthly on-call scheduling product for hospital departments. **Phase 1** is a local-only web app, `apps/web`: React 19, Vite, Tailwind v4, zustand and IndexedDB. Constraints:

- Free building blocks only.
- English, but right-to-left-ready.
- No patient data.

The engine is reached only through `getEngine()` (`apps/web/src/engine/client.ts`). Use `CONTEXT.md` vocabulary. The spec is `docs/spec.md`.

**Conventions:**
- Text goes through `t()`.
- Logical CSS only (`npm run lint:rtl -w @rota/web`).
- UI primitives come from `apps/web/src/ui`.
- Selectors come from `apps/web/src/state/selectors.ts`: `monthInput(record, month)` and `latestCalls(m)`.

## Why this matters

Perceived unfairness is the number one source of rota complaints. Competitors show fairness tallies (Amion, ShiftAdmin, TigerConnect), and the spec's fairness rules only earn trust if Schedulers can see them.

- Glossary, **Fair Share**: "A doctor's portion of their Grade's Calls, weekends worked and Holiday Calls, in proportion to the days they could work."
- Spec §9: "Fair shares are bands. A share of 7.5 Calls means 7 or 8 are equally fair… Weekend fairness counts weekends worked, not weekend days."

## Current state

- **The engine computes fairness in every validation.** `getEngine().validate({ ...monthInput(record, month), calls })` returns `ValidationResult.fairness: FairnessRow[]`:
  ```ts
  interface FairnessRow {
    doctorId; doctorName; gradeId;
    total: number;      // Calls this month that count as Calls
    weekend: number;    // weekends worked this month (a Weekend Block is one weekend)
    holiday: number;    // Calls on Holidays this month
    priorTotal; priorWeekend; priorHoliday;   // carried in from earlier in the Training Year (only when carry-over is on)
    targetTotal: number;                      // this month's fair share of total Calls (fractional, e.g. 7.5)
    bySlot: Record<SlotId, number>;
    availableDays: number;
  }
  ```
  Rows exist only for Doctors who can fill at least one Slot. Doctors excluded from every Slot are left out.
- Carry-over is on when `record.department.rules.fairness.carryOver` is true.
- Balance groups: Slots with the same `slot.balanceGroup` (e.g. Junior Ward and Junior ER) should be even **within** each Doctor. The engine treats half a Call either side of the mean as perfect.
- The "official" Calls of a month are `latestCalls(monthRecord)`: the latest Revision if published, else the Draft.
- The page `pages/FairnessPage.tsx` (`/fairness/:month`) is a placeholder (plan 001).

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Typecheck | `npm run typecheck` | exit 0 |
| Unit tests | `npm test -w @rota/web` | all pass |
| E2E | `npm run e2e -w @rota/web` | all pass |
| RTL lint | `npm run lint:rtl -w @rota/web` | exit 0 |

## Scope

**In scope:**
- `apps/web/src/features/fairness/**`: new.
- `apps/web/src/pages/FairnessPage.tsx`
- `apps/web/src/i18n/en.ts`
- `apps/web/e2e/fairness.spec.ts`

**Out of scope**: engine code (the fairness maths is final); the Rota editor; state types.

## Git workflow

Branch `advisor/013-fairness-view` from HEAD. Commit per step, with `Co-Authored-By: Claude <noreply@anthropic.com>`. No push or merge.
Before your first commit, record `BASE=$(git rev-parse HEAD)`. Every scope check below compares against it: `git diff --name-only $BASE...HEAD` (committed) plus `git status --short` (uncommitted).

## Steps

### Step 1: Pure helpers

`features/fairness/bands.ts`:
- `band(target: number): { lo: number; hi: number }` → `{ lo: Math.floor(target + 1e-9), hi: Math.ceil(target - 1e-9) }`, clamped at ≥ 0.
- `bandStatus(value, target): 'within' | 'above' | 'below'`
- `balanceGaps(row, slots): { group: string; counts: Record<slotId, number>; uneven: boolean }[]`. `uneven` means some Slot differs from the group mean by more than 0.5.
- `yearToDate(rowsByMonth: Map<MonthKey, FairnessRow[]>): Map<doctorId, { total; weekend; holiday }>`. It sums the given months' `FairnessRow` values (`total`, `weekend`, `holiday`). The caller passes the Training Year's months up to and including the one shown (see Step 2).

### Step 2: The page

`FairnessPage` (`/fairness/:month`):
- A month header with previous and next links, and a "Using: Published Rota ({label}) / Draft" note.
- Data: `getEngine().validate({ ...monthInput(record, month), calls: latestCalls(m) })`. Show a spinner while it loads, and an `EmptyState` when the month has no Calls.
- **One `Card` per Grade**, in `dept.grades` order, with a table of these columns:
  - Doctor.
  - **Calls** (value, plus the fair band, e.g. `8` with `(7–8)`). Colour it `ok` when within the band, `strict` when outside by 1, `hard` when outside by 2 or more.
  - **Weekends worked**.
  - **Holiday Calls**.
  - One column per Slot the Grade fills, showing `bySlot` counts. If a balance group is `uneven`, mark it with a `strict` `Badge` "Uneven Ward/ER", using the Slot names.
  - **Available days**.
  - When carry-over is on: **Year to date**, meaning prior plus this month, for Calls, weekends and Holidays.
- Above the tables, a short explanation (text keys):
  - "Fair shares follow the days each doctor could work."
  - "A share of 7.5 means 7 or 8 are equally fair."
  - "Weekends count weekends worked; a Friday–Saturday block is one weekend."
- A **Training Year summary** tab: a table of Doctors × months of the Training Year so far (totals), with a year-total column. It calls `validate` per month with that month's `latestCalls`. Run the months in sequence and cache results in component state.
- Bars: a CSS-only horizontal bar per Doctor, with width proportional to Calls and the band shown as a lighter segment. No chart library.

### Step 3: Tests

- `bands.test.ts`:
  - `band(7.5)` → 7–8.
  - `band(7)` → 7–7.
  - `band(0.3)` → 0–1.
  - `bandStatus(9, 7.5)` → `above`.
  - `balanceGaps` flags Ward 5 vs ER 2 and not 4 vs 3.
- `FairnessPage.test.tsx`, with a fake engine returning fixed `FairnessRow`s:
  - Groups by Grade in Grade order.
  - Colours out-of-band cells.
  - Hides the year-to-date columns when carry-over is off.
  - Shows the "Uneven Ward/ER" badge.
- E2E `apps/web/e2e/fairness.spec.ts`:
  1. Seed with `seedSample(page)` (`e2e/helpers/seed.ts`, plan 002) and generate April.
  2. Open `/fairness/2026-04`.
  3. Every Junior's Calls cell shows a band, and no cell has the `hard` colour. A generated sample month is fair by construction.

**Verify**: `npm test -w @rota/web && npm run e2e -w @rota/web` → all pass.

## Test plan

As in Step 3.

## Done criteria

- [ ] `npm run typecheck && npm test` → exit 0.
- [ ] `npm run e2e -w @rota/web` → all pass.
- [ ] `npm run lint:rtl -w @rota/web` → exit 0.
- [ ] `grep -rn "chart" -i apps/web/package.json` → no charting library added.
- [ ] `git diff --name-only $BASE...HEAD` and `git status --short` list only in-scope paths.

## STOP conditions

- `FairnessRow` differs from the excerpt. In particular, `weekend` meaning weekend **days** instead of weekends worked would contradict the engine README; report it.
- The generated sample month shows a Doctor outside their band by 2 or more. That would suggest an engine fairness regression; report the rows.

## Maintenance notes

- The fairness numbers come only from the engine. Never recompute "fair share" in the UI; show the engine's `targetTotal`.
- The Training Year tab validates one month at a time. With many months, it could move to a single engine call later if it becomes slow.
