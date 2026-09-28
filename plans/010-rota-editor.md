# Plan 010: A Scheduler can generate a Draft, see why every break happened, and fix it by hand with live checks, Pinned Calls, partial regeneration and "what would it take"

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat PLANNED_AT..HEAD -- packages/engine/src` (expect no changes), then
> `test -f apps/web/src/components/DueDateBanner.tsx && test -f apps/web/src/components/OpeningBalanceBanner.tsx && test -f apps/web/src/engine/protocol.ts && echo OK`

## Status

- **Priority**: P1
- **Effort**: L
- **Risk**: MED
- **Depends on**: plans/009-monthly-inputs.md
- **Category**: direction
- **Planned at**: commit `PLANNED_AT`, 2026-09-28

## Project brief (read first)

Rota is a monthly on-call scheduling product for hospital departments. **Phase 1** is a local-only web app, `apps/web`: React 19, Vite, Tailwind v4, zustand and IndexedDB. Constraints:

- Free building blocks only.
- English, but right-to-left-ready.
- No patient data.

The engine is finished (`packages/engine`, `@rota/engine`, see its README). The UI reaches it **only** through `getEngine()` (`apps/web/src/engine/client.ts`), which runs it in a Web Worker. Use `CONTEXT.md` vocabulary exactly. The spec is `docs/spec.md`, especially §5 Engine and §6 Monthly workflow.

**Conventions (follow them):**
- Text goes through `t()`.
- Logical CSS only (`npm run lint:rtl -w @rota/web`).
- UI primitives come from `apps/web/src/ui`.
- Data changes go through `useAppStore.getState().updateRecord(id, r => newRecord)`, with no mutation.
- `monthInput(record, month)` and `latestCalls` / `isPublished` come from `apps/web/src/state/selectors.ts`.
- `emptyMonth()` comes from `apps/web/src/state/factory.ts`.

## Why this matters

This is the product. The spec (§5) says:

- "An optimiser… Fill every Slot; break as few Strict rules as possible; do the best it can on the Soft rules."
- "**Explanations.** Every broken rule and every empty Slot gets a plain-language reason, including the other candidates and what blocked them. For an empty Slot, the engine can also say 'what would it take' to fill it."
- "**Pinned Calls** and **regenerating part of the month** are supported."
- "The same rule definitions check hand-edited Rotas, so the generator and the validator can never disagree."

In §6, the Scheduler "reviews and edits it in the app, with live rule checks".

The explanations are the product's main difference from competitors (ADR 0001). No other rota tool says *why* each person got each Call.

## Current state

- **The engine API** (`packages/engine/src/index.ts` and `types.ts`):
  ```ts
  generate(input: GenerateInput, solver?): Promise<GenerateResult>
  validateRota(input: ValidateInput): ValidationResult
  whatWouldItTake(input: GenerateInput, current: Call[], date: ISODate, slotId: Id, solver?): Promise<WhatWouldItTake>
  interface GenerateInput extends MonthInput { pinned?: Call[]; keep?: Call[]; regenerateFrom?: ISODate; options?: { stageTimeLimitSeconds?; softGap?; seed? } }
  interface ValidateInput extends MonthInput { calls: Call[] }
  interface RuleBreak { ruleId; strength: 'hard' | 'strict' | 'soft'; cost; doctorId?; dates: ISODate[]; slotIds: Id[]; message: string; candidates?: CandidateNote[] }
  interface EmptySlot { date; slotId; message; candidates: CandidateNote[] }
  interface CandidateNote { doctorId; doctorName; status: 'blocked' | 'busy' | 'would-break' | 'free'; reasons: string[] }
  interface ValidationResult { breaks: RuleBreak[]; empty: EmptySlot[]; fairness: FairnessRow[]; strictCost: number; softCost: number }
  interface GenerateResult extends ValidationResult { status: 'optimal' | 'time-limit' | 'failed'; calls: Call[]; stages: StageReport[]; warnings: string[] }
  interface WhatWouldItTake { date; slotId; possible: boolean; message: string; addedBreaks: RuleBreak[]; newlyEmpty: EmptySlot[]; calls?: Call[] }
  ```
  Example messages from the engine's own tests:
  - `"Jb is Post-call into an afternoon OPD Session (Fri 1 May)"`, with candidates `[{ doctorName: 'Ja', status: 'would-break', reasons: ["is on call on C1's OR Day (Thu 30 Apr)"] }]`
  - `"Jr on Wed 1 Apr is empty: every doctor who could fill it is blocked by a Hard rule. J1 — on annual leave."`
  - `"Filling Ward on Thu 30 Apr would leave Er on Thu 30 Apr empty instead."`
- **Missing engine API.** The side panel needs "who else could take *this* cell, and why not" for **any** cell, not only for breaks and empty Slots. The engine has it internally, in `packages/engine/src/explain.ts`:
  ```ts
  export function candidatesFor(ctx: MonthContext, calls: Call[], date: ISODate, slotId: Id, exclude?: Id): CandidateNote[]
  ```
  It is not exported publicly. Step 1 adds a small public wrapper. **This is the only engine change allowed.**
- **The worker protocol** (`apps/web/src/engine/protocol.ts`, plan 001) has the kinds `generate`, `validate` and `whatWouldItTake`. Step 1 adds `candidates`.
- **Pieces from earlier plans:**
  - `components/DueDateBanner.tsx` (plan 009) and `components/OpeningBalanceBanner.tsx` (plan 006).
  - `pages/RotaPage.tsx`, a placeholder (plan 001).
  - `MonthRecord` has `{ month, draft: Call[], pinned: Call[], lastGeneration?, requestDeadline?, dueDate?, revisions: Revision[] }`.
- **Typical timings**: generating a real 43-doctor, 5-Slot month takes about 2.5 s; a 60-doctor, 8-Slot month about 4 s. Each of the three stages stops at 20 s and returns its best, marked `time-limit`.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Engine tests | `npm test -w @rota/engine` | 39+ pass |
| Typecheck | `npm run typecheck` | exit 0 |
| Web unit tests | `npm test -w @rota/web` | all pass |
| E2E | `npm run e2e -w @rota/web` | all pass |
| RTL lint | `npm run lint:rtl -w @rota/web` | exit 0 |

## Scope

**In scope:**
- `packages/engine/src/validate.ts`: add `slotCandidates` (below `validateRota`) and nothing else.
- `packages/engine/src/index.ts`: export it.
- `packages/engine/test/rules.test.ts`: one new test.
- `apps/web/src/engine/protocol.ts`, `engine.worker.ts` and `client.ts`: the new `candidates` kind and method.
- `apps/web/src/features/rota/**`: new.
- `apps/web/src/pages/RotaPage.tsx`
- `apps/web/src/i18n/en.ts`
- `apps/web/e2e/rota-editor.spec.ts`. Seed with `seedSample(page)` from `apps/web/e2e/helpers/seed.ts` (plan 002). Do not modify the helper.

**Out of scope:**
- Publishing, Revisions, swaps and Find cover (plan 011). **Published months are read-only in this plan**: show them, plus a note that editing comes with publishing.
- Exports (plan 012).
- Any other engine change. STOP if one seems necessary.

## Git workflow

Branch `advisor/010-rota-editor` from HEAD. Commit per step, with `Co-Authored-By: Claude <noreply@anthropic.com>`. No push or merge.
Before your first commit, record `BASE=$(git rev-parse HEAD)`. Every scope check below compares against it: `git diff --name-only $BASE...HEAD` (committed) plus `git status --short` (uncommitted).

## Steps

### Step 1: `slotCandidates` in the engine, and a `candidates` worker kind

In `packages/engine/src/validate.ts`, after `validateRota`:

```ts
/** Who else could take this Slot on this date, and what stops each of them — for any cell, filled or not. */
export function slotCandidates(input: ValidateInput, date: ISODate, slotId: Id): CandidateNote[] {
  const ctx = new MonthContext(input);
  return candidatesFor(ctx, input.calls.filter((c) => ctx.inMonth(c.date)), date, slotId);
}
```

- Import `CandidateNote` and `Id` types as needed.
- Add `slotCandidates` to the `export { validateRota } from './validate';` line in `index.ts`.
- Add a test in `packages/engine/test/rules.test.ts`, "slotCandidates lists every allowed doctor with a status". Use a 3-junior department, where one junior is on leave on the date, another holds that cell, and a third is free. The result excludes the holder and gives `['free', 'blocked']` in that order.

In the web worker, add the protocol kind:
- `{ id; kind: 'candidates'; input: ValidateInput; date: ISODate; slotId: string }`
- a worker branch calling `slotCandidates`
- a client method `candidates(input, date, slotId): Promise<CandidateNote[]>`

**Verify**: `npm test -w @rota/engine` → all pass (one more than before). `npm run typecheck` → exit 0.

### Step 2: The month's working state (a hook)

`features/rota/useRotaMonth.ts` → `useRotaMonth(month)` returns:

```ts
{
  record, monthRecord, published: boolean,
  calls: Call[],                     // always monthRecord.draft; after publishing or importing, the Draft equals the latest Revision
  pinned: Call[],
  validation: ValidationResult | null, validating: boolean,
  generating: { startedAt: number } | null, lastResult: GenerateResult | null,
  generate(opts?: { from?: ISODate; seed?: number }): Promise<void>,
  cancel(): void,
  assign(date, slotId, doctorId | null): void,   // null clears the cell
  togglePin(date, slotId): void,
  undo(): void, canUndo: boolean,
}
```

Rules:
- **Generate**:
  - Input: `{ ...monthInput(record, month), pinned: monthRecord.pinned, keep: opts.from ? monthRecord.draft : undefined, regenerateFrom: opts.from, options: { seed: opts.seed } }`.
  - On success, save `draft = result.calls` and `lastGeneration = { at, seed, status, stages }`, and set `validation` from the result.
  - On failure, show the error. On cancel, leave the Draft unchanged.
- **Manual assign** replaces the cell's Call in `draft`, or removes it for `null`. It **also pins the new Call** (manual choices survive regeneration). Clearing a cell removes its pin.
- **Live validation**: after any Draft change, and on first load, call `getEngine().validate({ ...monthInput(record, month), calls: draft })`, debounced by 150 ms. Ignore stale responses by comparing a request counter.
- **Undo**: an in-memory stack (maximum 50) of previous `{ draft, pinned }`, pushed before every generate, assign and toggle.
- Create the `MonthRecord` with `emptyMonth(month)` when missing.
- While `published`, every mutating function throws and the UI hides mutating controls.

### Step 3: The grid

`features/rota/RotaGrid.tsx` is a `Table` with one row per date and one column per Slot, **in `dept.slots` order**.
- The row header shows the date, e.g. "Thu 14 May" (use `formatDate` from `@rota/engine`).
- Weekend rows are shaded. A Holiday row shows the Holiday name. An Academic Day row shows a small "Academic" marker.
- Cells where the Slot doesn't run that day are greyed and not clickable.
- Each cell is a `<button>` showing the Doctor's name:
  - "Empty" in the hard colour if unfilled.
  - A pin icon (text or SVG, not an emoji) when pinned.
  - A small `Badge` with the count of breaks that concern the cell, coloured by the worst strength.
- A break concerns cell (date, slotId) when `b.dates.includes(date) && b.slotIds.includes(slotId) && (!b.doctorId || b.doctorId === holder)`.
- `aria-label` reads e.g. "Senior, Thu 14 May: Naji, pinned, 1 Strict break".
- Clicking selects the cell.

### Step 4: The side panel (explanations, candidates, what would it take)

`features/rota/SlotPanel.tsx`, for the selected cell:
- **Holder**, with pin and unpin and "Clear".
- **The breaks concerning this cell**, each with its `message`. Where a break has `candidates`, show a "Why not someone else?" list with each candidate's name, status and reasons.
- **"Choose someone else"**: `getEngine().candidates({ ...monthInput(record, month), calls: draft }, date, slotId)`, grouped as:
  1. Free
  2. Would break (reasons)
  3. On call elsewhere that day
  4. Blocked (reasons)

  Clicking a Free or Would-break name calls `assign`. Blocked names are listed but disabled. **Hard rules are never broken by hand from this list.**
- **For empty cells**: the `EmptySlot.message`, plus a **"What would it take?"** button that calls `getEngine().whatWouldItTake(generateInput, draft, date, slotId)` and shows `message`. Here `generateInput = { ...monthInput(record, month), pinned: monthRecord.pinned }`, the same input Generate uses (no `keep` or `regenerateFrom`). If `possible && calls`, add an "Apply this" button that sets `draft = calls` (pushing undo). Keep existing pins that are still present in `calls`.

### Step 5: Toolbar, breaks list and page assembly

`RotaPage` (`/rota/:month`), from top to bottom:
1. A month header with previous and next links, plus links to Inputs and Fairness.
2. `OpeningBalanceBanner` and `DueDateBanner` (existing components).
3. **The toolbar**:
   - **Generate Draft**, with a confirm when the Draft is not empty: "Replace the Draft? Pinned Calls stay."
   - **Regenerate from…**: a date input limited to the month, plus an **"Another version"** tick (sets a random seed), then run.
   - **Another version**: `seed = crypto.getRandomValues(new Uint32Array(1))[0]`.
   - **Undo**.
   - **While generating**: elapsed seconds, the text "Filling Slots, then keeping rules, then balancing fairness…" and **Cancel**.
4. **A status bar**, from `validation`:
   - "{n} empty Slots · {s} Strict breaks · {f} Soft · {h} Hard (from pinned Calls)".
   - The generation status: "Best possible", or, for `time-limit`, "Good, not proven best (time limit)".
   - The `warnings` from the last `GenerateResult`, shown verbatim in a `Card`.
5. **The grid and side panel**, side by side on wide screens and stacked on narrow ones, with logical layout only.
6. **`features/rota/BreaksPanel.tsx`**: Strict breaks first (sorted by cost, descending), then empty Slots, then Hard (from pins), then Soft (collapsed by default). Clicking one selects its cell.

For a published month, show the latest Revision's Calls read-only, with a notice: "Published — editing and Revisions arrive in the next update."

**Verify**: in the dev server, click "Try a sample department" on `/`. On `/rota/2026-04`, Generate fills 120 cells. Clicking a cell shows its candidates. Assigning a "Would break" candidate adds a Strict break to the status bar live, and Undo removes it.

### Step 6: Tests

**Seed**: `seedSample(page)` from `apps/web/e2e/helpers/seed.ts` (plan 002). It opens the sample department on `/rota/2026-04`. Its Slots are "Consultant", "Senior", "Junior Ward" and "Junior ER"; its Doctors are C1–C4, S1–S4 and J1–J8.

**Unit tests:**
- `useRotaMonth.test.tsx` with a fake engine (`setEngineForTests`):
  - Generate saves `draft` and `lastGeneration`.
  - A manual assign pins the Call.
  - Clearing unpins.
  - Undo restores the previous Draft.
  - In a published month, assign throws.
  - A stale validation response is ignored.
- `RotaGrid.test.tsx`:
  - The break-to-cell mapping, including a break without `doctorId` (Night Float Block) that marks every cell in `slotIds` on those dates.
  - Non-running cells are disabled.
  - Slot column order follows `dept.slots`.
- `SlotPanel.test.tsx`:
  - Candidate groups render in order.
  - Blocked candidates are disabled.
  - "Apply this" replaces the Draft.

**E2E** `apps/web/e2e/rota-editor.spec.ts` (real worker and engine):
1. Seed, then open `/rota/2026-04` and Generate. The status bar shows "0 empty Slots" and "0 Strict breaks" within 60 s.
2. Click a Junior Ward cell on 2 Apr and assign a "Would break" candidate. The status bar shows at least one Strict break, and the cell shows a pin.
3. Undo. Back to 0 Strict breaks.
4. Pin a cell on 20 Apr, then Regenerate from 2026-04-15 with "Another version". The pinned cell keeps its Doctor, and cells before the 15th are unchanged.

**Verify**: `npm test -w @rota/web && npm run e2e -w @rota/web` → all pass.

## Test plan

As in Step 6. The engine test guards the new public function. The E2E test proves generation, live validation, pinning and partial regeneration through the real worker.

## Done criteria

- [ ] `npm test -w @rota/engine` → all pass, including the new `slotCandidates` test.
- [ ] `npm run typecheck && npm test` → exit 0.
- [ ] `npm run e2e -w @rota/web` → all pass.
- [ ] `npm run lint:rtl -w @rota/web` → exit 0.
- [ ] `git diff --name-only $BASE...HEAD -- packages/engine` shows only `src/validate.ts`, `src/index.ts` and `test/rules.test.ts`.
- [ ] `grep -rn "from '@rota/engine'" apps/web/src/features/rota | grep -v "import type"` → only pure helpers (e.g. `formatDate`), never `generate` or `validateRota` (engine calls go through the worker).
- [ ] `git diff --name-only $BASE...HEAD` and `git status --short` list only in-scope paths.

## STOP conditions

- The engine types differ from the excerpts in "Current state".
- The new engine test cannot pass without changing `candidatesFor`.
- Generation of the seeded sample in the E2E test gives any empty Slot or Strict break. The sample is known to give 0/0; a different result means something upstream changed.

## Maintenance notes

- **Manual edits auto-pin.** That is a deliberate UX choice (manual work survives "Another version"). Revisit it if Schedulers find it surprising, and keep it consistent with plan 011's Find cover.
- The status bar's "Best possible / Good, not proven best" comes from `GenerateResult.status`. Never show "optimal" to users.
- Live validation runs on every edit. It is fast (milliseconds) at department sizes. If departments reach hundreds of Doctors, measure it before adding caching.
