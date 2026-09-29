# Plan 013 — A Scheduler can see, per Grade, whether Calls, weekends and Holidays are shared fairly this month and across the Training Year

> **Builder instructions:** `plans/EXECUTOR-PROMPT.md` governs. Branch
> `plan/013-fairness-view` from `phase-1`; the planner verifies and merges.
>
> **Drift check (run first):** `test -f apps/web/src/features/publish/revisions.ts && grep -q "latestCalls" apps/web/src/state/selectors.ts && grep -qi "placeholder" apps/web/src/pages/FairnessPage.tsx && grep -q "carryOver" packages/engine/src/types.ts && echo OK`

## Status

- **Priority:** P2
- **Effort:** M
- **Risk:** LOW (display only — but the Training Year maths has a known double-count trap)
- **Depends on:** plan 011
- **Category:** direction
- **Planned at:** commit `2fd267e`; refreshed 2026-09-29 by the planner against `phase-1`.

## Project brief (read first)

Phase 1 is a local-only web app (`apps/web`: React 19, Vite, Tailwind v4, zustand, IndexedDB).
Free building blocks only; `t()` + logical CSS; no patient data; invented test data. The engine
is reached only through `getEngine()` (worker). Use `CONTEXT.md` vocabulary; spec is
`docs/spec.md`. Selectors: `monthInput(record, month)`, `latestCalls(m)`.

Perceived unfairness is the number one source of rota complaints; the fairness rules only earn
trust if Schedulers can see them. Glossary **Fair Share**: "A doctor's portion of their Grade's
Calls, weekends worked and Holiday Calls, in proportion to the days they could work." Spec §9:
"Fair shares are bands. A share of 7.5 Calls means 7 or 8 are equally fair… Weekend fairness
counts weekends worked, not weekend days."

## Current state (verified 2026-09-29)

- **The engine computes fairness in every validation.**
  `getEngine().validate({ ...monthInput(record, month), calls })` returns
  `ValidationResult.fairness: FairnessRow[]`:
  ```ts
  interface FairnessRow {
    doctorId; doctorName; gradeId;
    total: number;        // Calls this month that count as Calls
    weekend: number;      // weekends worked this month (a Weekend Block is one weekend)
    holiday: number;      // Calls on Holidays this month
    priorTotal; priorWeekend; priorHoliday;   // carried in from earlier in the Training Year (only when carry-over is on)
    targetTotal: number;  // this month's fair share (fractional, e.g. 7.5)
    bySlot: Record<SlotId, number>;
    availableDays: number;
  }
  ```
  Rows exist only for Doctors who can fill at least one Slot; Doctors excluded from every Slot
  are left out. **The engine's `FairnessRow` is authoritative** — never reconstruct targets or
  reinsert excluded/inactive Doctors in the UI.
- Carry-over is on when `record.department.rules.fairness.carryOver` is true.
- Balance groups: Slots sharing `slot.balanceGroup` (e.g. Junior Ward and Junior ER) should be
  even **within** each Doctor; half a Call either side of the mean is perfect.
- Official Calls of a month: `latestCalls(monthRecord)` — latest Revision if published, else
  Draft.
- `pages/FairnessPage.tsx` (`/fairness/:month`) is a placeholder (plan 001).

## Commands

| Purpose | Command | Expected |
|---|---|---|
| Typecheck | `npm run typecheck` | exit 0 |
| Unit tests | `npm test -w @rota/web` | all pass |
| E2E | `npm run e2e -w @rota/web` | all pass (one server, port 4173) |
| RTL lint / build / privacy | standard | exit 0; no new warnings |

## Scope

**In scope:**
- `apps/web/src/features/fairness/**`: new (`bands.ts`, components, tests).
- `apps/web/src/pages/FairnessPage.tsx`: placeholder replaced.
- `apps/web/src/i18n/en.ts`; `apps/web/e2e/fairness.spec.ts`.

**Out of scope:** engine code (the fairness maths is final); the Rota editor; state types; no
charting dependency.

## Steps

### Step 1: Pure helpers

`features/fairness/bands.ts`:
- `band(target: number): { lo; hi }` → `{ lo: Math.floor(target + 1e-9), hi: Math.ceil(target - 1e-9) }`,
  clamped at ≥ 0. Epsilon-tolerant **integer** bands: `7.5 → 7–8`, `7 → 7–7`, `0.3 → 0–1`,
  negative/fractional boundaries clamp into range.
- `bandStatus(value, target): 'within' | 'above' | 'below'`.
- `balanceGaps(row, slots): { group; counts: Record<slotId, number>; uneven }[]` — split by the
  **actual** `slot.balanceGroup`; Slots missing from `bySlot` count 0; `uneven` iff some Slot's
  count differs from the group mean by **more than 0.5**.
- **Year-to-date** helpers, with the double-count trap handled explicitly:
  - The Training Year starts at `dept.trainingYearStartMonth`; the yearly tab covers its months
    up to and including the shown one. **Never sum every month's cumulative `prior*`.**
  - With carry-over **on**: for each Doctor, use their **latest available row's**
    `priorTotal + total` / `priorWeekend + weekend` / `priorHoliday + holiday` as the YTD
    figures (this counts Opening Totals/history exactly once). Monthly columns in the tab use
    **current** counts only.
  - With carry-over **off**: YTD = the **sum of the current Training Year's monthly current
    counts**, and the UI must not claim Opening Totals affect fairness.
  - Do **not** add `holidayHistory` (or any history ledger) as worked Calls.
  - Doctors who departed before some months still appear if they have rows in the shown months,
    using their own latest available row — but they are **not** added to the current month's
    eligible bands.

**Verify:** Step 3's tests.

### Step 2: The page

`FairnessPage` (`/fairness/:month`):
- Month header with previous/next links and a "Using: Published Rota ({label}) / Draft" note.
- Data: `getEngine().validate({ ...monthInput(record, month), calls: latestCalls(m) })` through
  the worker, with a request guard so **stale route or input responses are ignored**. Spinner
  while loading; `EmptyState` when the month has no Calls.
- **Month tab** — one `Card` per Grade **in `dept.grades` order**, grouping the engine's
  returned rows by `gradeId`; columns: Doctor; **Calls** (value + fair band, e.g. `8 (7–8)`,
  coloured `ok` within band, `strict` outside by 1, `hard` outside by 2 or more — distance-based
  colours); **Weekends worked**; **Holiday Calls**; one column per Slot the Grade fills showing
  `bySlot` counts, with a `strict` "Uneven {Slot}/{Slot}" badge when a balance group is uneven;
  **Available days**; and, when carry-over is on, the YTD columns (per Step 1).
- Explanation lines (text keys): fair shares follow available days; 7.5 means 7 or 8 are equally
  fair; weekends count weekends worked — a Friday–Saturday block is one weekend.
- **Training Year tab**: Doctors × months of the Training Year so far (monthly **current**
  counts) with a YTD column per Step 1; validates each month with that month's `latestCalls`
  through the worker, in sequence, caching results in component state.
- Bars: CSS-only horizontal bars proportional to Calls with the band as a lighter segment.
  Existing UI primitives and styles; **no chart dependency**.

### Step 3: Tests

- `bands.test.ts`: `band(7.5)` → 7–8; `band(7)` → 7–7; `band(0.3)` → 0–1; negative and
  epsilon boundaries clamp; `bandStatus(9, 7.5)` → `above`; `balanceGaps` flags Ward 5 vs ER 2
  and not 4 vs 3; a Slot absent from `bySlot` counts as 0; Slots without a `balanceGroup` form
  no group.
- Year-to-date tests (fixed `FairnessRow`s): Opening Balance counted **once** with carry-over
  on (latest row's `prior* + current`); no `prior*` summation; carry-over off sums current
  months only; Training Year rollover (the month before `trainingYearStartMonth` belongs to the
  previous year); a departed Doctor's YTD uses their own latest row and does not join the
  current month's bands.
- `FairnessPage.test.tsx` (fake engine): groups by Grade in configured order; out-of-band
  colours; excluded/inactive Doctors omitted (not reinserted); Weekend Block = one weekend in
  the displayed counts; different Grades show different bands; carry-over columns hidden when
  off; "Uneven" badge on the right threshold; stale validation responses ignored.
- **E2E** `apps/web/e2e/fairness.spec.ts` (real worker, Chromium + WebKit): seed with
  `seedSample(page)`, generate April, open `/fairness/2026-04`; every Junior's Calls cell shows
  a band and no cell is `hard` (a generated sample month is fair by construction); month/year
  tabs navigate with real worker results.

**Verify:** `npm test -w @rota/web && npm run e2e -w @rota/web` → all pass.

## Done criteria

- [ ] `npm run typecheck && npm test` → exit 0.
- [ ] `npm run e2e -w @rota/web` → all pass (Chromium + WebKit).
- [ ] `npm run lint:rtl -w @rota/web` → exit 0.
- [ ] `npm run build -w @rota/web` → exit 0, no new warnings; `npm run check:privacy` → exit 0.
- [ ] `grep -rn "chart" -i apps/web/package.json` → no charting library added.
- [ ] `grep -rn "dmc-gs" apps/web/src` → no matches (the fixture is never imported into app
      source).
- [ ] Scope check: only in-scope paths changed.

## Gates

| Gate | This plan |
|---|---|
| a — removal/zero | A Doctor with zero Calls/weekend/holiday shows exact zeros and a `below`/`above` status derived from the band, not a blank; missing `bySlot` entries count 0 (test). |
| b — Arabic | Doctor/Slot/Grade names and band labels render in Arabic; both digit families wherever counts are displayed or parsed. |
| c — time zones | Month navigation, Training Year bounds and rollover tests under `TZ=America/New_York` and `TZ=Asia/Riyadh`. |
| d — build | Standard; no new dependency at all. |
| e — real files | Not applicable — display-only over engine results; the browser smoke runs the real worker (state the justification). |
| f — privacy | `npm run check:privacy` exit 0. |

## STOP conditions

- `FairnessRow` differs from the excerpt — in particular `weekend` meaning weekend **days**
  instead of weekends worked contradicts the engine README.
- The generated sample month shows a Doctor outside their band by 2 or more (possible engine
  fairness regression) — report the rows.
- A stored field needed for the YTD rules (e.g. `trainingYearStartMonth`) is missing.

## Maintenance notes

- The fairness numbers come only from the engine; never recompute "fair share" in the UI — show
  the engine's `targetTotal`.
- The Training Year tab validates one month at a time; move to a single engine call later if it
  becomes slow.
