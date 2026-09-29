# Plan 010 — A Scheduler can generate a Draft, see why every break happened, and fix it by hand with live checks, Pinned Calls, partial regeneration and "what would it take"

> **Builder instructions:** `plans/EXECUTOR-PROMPT.md` governs. Branch
> `plan/010-rota-editor` from `phase-1`; the planner verifies and merges. After this plan merges,
> the owner-approved **reviewer checkpoint** (plans 017→010) runs before plan 011 starts.
>
> **Drift check (run first):** `test -f apps/web/src/components/DueDateBanner.tsx && test -f apps/web/src/components/OpeningBalanceBanner.tsx && test -f apps/web/src/engine/protocol.ts && grep -qi "placeholder" apps/web/src/pages/RotaPage.tsx && grep -q "export function candidatesFor" packages/engine/src/explain.ts && echo OK`

## Status

- **Priority:** P1
- **Effort:** L
- **Risk:** MED (the only engine change of phase 1 lives here; aggregate-rule safety in the UI)
- **Depends on:** plan 009 (its `DueDateBanner`)
- **Category:** direction
- **Planned at:** commit `2fd267e`; refreshed 2026-09-29 by the planner against `phase-1`.

## Project brief (read first)

Rota is a monthly on-call scheduling product for hospital departments. **Phase 1** is a
local-only web app (`apps/web`: React 19, Vite, Tailwind v4, zustand, IndexedDB).

- Free building blocks only; no runtime network. English first, RTL-ready (`t()`, logical CSS,
  `lint:rtl`). No patient data; invented test data.
- The engine is finished (`packages/engine`, see its README). The UI reaches it **only** through
  `getEngine()` (`apps/web/src/engine/client.ts`), which runs it in a Web Worker. Use
  `CONTEXT.md` vocabulary; spec §5 (Engine) and §6 (Monthly workflow).
- Data changes go through `updateRecord(id, r => newRecord)` — immutable.
- `monthInput(record, month)`, `latestCalls`, `isPublished` from
  `apps/web/src/state/selectors.ts`; `emptyMonth()` from `apps/web/src/state/factory.ts`.

The explanations are the product's main difference (ADR 0001): *why* each person got each Call.

## Current state (verified 2026-09-29)

- **Engine API** (`packages/engine/src/index.ts`, `types.ts`):
  ```ts
  generate(input: GenerateInput, solver?): Promise<GenerateResult>
  validateRota(input: ValidateInput): ValidationResult
  whatWouldItTake(input, current, date, slotId, solver?): Promise<WhatWouldItTake>
  interface GenerateInput extends MonthInput { pinned?: Call[]; keep?: Call[]; regenerateFrom?: ISODate; options?: { stageTimeLimitSeconds?; softGap?; seed? } }
  interface RuleBreak { ruleId; strength: 'hard' | 'strict' | 'soft'; cost; doctorId?; dates: ISODate[]; slotIds: Id[]; message: string; candidates?: CandidateNote[] }
  interface EmptySlot { date; slotId; message; candidates: CandidateNote[] }
  interface CandidateNote { doctorId; doctorName; status: 'blocked' | 'busy' | 'would-break' | 'free'; reasons: string[] }
  interface ValidationResult { breaks: RuleBreak[]; empty: EmptySlot[]; fairness: FairnessRow[]; strictCost: number; softCost: number }
  interface GenerateResult extends ValidationResult { status: 'optimal' | 'time-limit' | 'failed'; calls: Call[]; stages: StageReport[]; warnings: string[] }
  interface WhatWouldItTake { date; slotId; possible; message; addedBreaks: RuleBreak[]; newlyEmpty: EmptySlot[]; calls?: Call[] }
  ```
- **Missing public API.** The side panel needs "who else could take this cell, and why not" for
  any cell. The engine has it internally — `packages/engine/src/explain.ts`:
  `candidatesFor(ctx: MonthContext, calls: Call[], date: ISODate, slotId: Id, exclude?: Id)`.
  Step 1 adds the only engine change allowed in phase 1: a public wrapper.
- **Worker protocol** (`apps/web/src/engine/protocol.ts`) has kinds `generate`, `validate`,
  `whatWouldItTake`. The client spawns workers lazily and its `cancel()` rejects every pending
  worker promise and replaces the worker.
- `components/DueDateBanner.tsx` takes `{ month, monthRecord }` (009);
  `components/OpeningBalanceBanner.tsx` already takes `{ record, month }`.
- `pages/RotaPage.tsx` is a placeholder. `MonthRecord` is
  `{ month, draft: Call[], pinned: Call[], lastGeneration?, requestDeadline?, dueDate?, revisions }`.
- Typical timings: a real 43-doctor, 5-Slot month generates in about 2.5 s; 60 doctors × 8 Slots
  about 4 s. Each stage stops at 20 s and returns its best (`time-limit`).

## Commands

| Purpose | Command | Expected |
|---|---|---|
| Engine tests | `npm test -w @rota/engine` | all pass, including the new `slotCandidates` test |
| Typecheck | `npm run typecheck` | exit 0 |
| Web unit tests | `npm test -w @rota/web` | all pass |
| E2E | `npm run e2e -w @rota/web` | all pass (one server, port 4173) |
| RTL lint / build / privacy | `lint:rtl` / `build -w @rota/web` / `check:privacy` | exit 0; build with no new warnings |

## Scope

**In scope:**
- `packages/engine/src/validate.ts`: add `slotCandidates` (below `validateRota`) — **nothing
  else in the engine changes** (candidate/validation/optimisation rules untouched).
- `packages/engine/src/index.ts`: export it.
- `packages/engine/test/rules.test.ts`: the new regression test.
- `apps/web/src/engine/protocol.ts`, `engine.worker.ts`, `client.ts`: the `candidates` kind and
  `EngineClient.candidates(...)` — **migrate every client implementation and fake** in the same
  cutover, including `client.test.ts` and `DiagnosticsPage.test.tsx` (use language-server
  references for the exported type/method change).
- `apps/web/src/features/rota/**`: new (`useRotaMonth`, `RotaGrid`, `SlotPanel`,
  `BreaksPanel`, page assembly, tests).
- `apps/web/src/pages/RotaPage.tsx`: placeholder replaced.
- `apps/web/src/i18n/en.ts`; `apps/web/e2e/rota-editor.spec.ts` (seed with `seedSample(page)`;
  do not modify the helper).

**Out of scope:** publishing, Revisions, swaps, Find cover (011) — **already-published/imported
months stay read-only** with a notice; exports (012); any other engine change (STOP if one seems
necessary); the anonymised fixture never enters app source.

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

- Export from `index.ts`. No rule, validation or optimisation change of any kind.
- **Engine regression** in `test/rules.test.ts`: a department where the holder is omitted, a
  doctor whose Grade is forbidden for the Slot is omitted, a free doctor is listed `free`, and a
  doctor on Leave on the date is listed `blocked` with the Leave reason — statuses and reasons
  correct and ordered.
- Worker protocol: `{ id; kind: 'candidates'; input: ValidateInput; date: ISODate; slotId }`,
  a worker branch calling `slotCandidates`, and `EngineClient.candidates(input, date, slotId)`.
  Migrate every client implementation/fake (see scope).

**Verify:** `npm test -w @rota/engine` (one more than before) and `npm run typecheck` → exit 0.

### Step 2: The month's working state (`useRotaMonth`)

`features/rota/useRotaMonth.ts` → `useRotaMonth(month)` returns:

```ts
{
  record, monthRecord, published: boolean,
  calls: Call[], pinned: Call[],
  validation: ValidationResult | null, validating: boolean,
  generating: { startedAt: number } | null, lastResult: GenerateResult | null,
  generate(opts?: { from?: ISODate; seed?: number }): Promise<void>,
  cancel(): void,
  assign(date, slotId, doctorId | null): void,
  togglePin(date, slotId): void,
  undo(): void, canUndo: boolean,
}
```

Rules:
- **Full Generate** passes `{ ...monthInput(record, month), pinned: monthRecord.pinned,
  options: { seed } }`. **Partial Generate** additionally passes `keep: monthRecord.draft` and
  `regenerateFrom: opts.from` (inclusive). On success save `draft = result.calls`,
  `lastGeneration`, and set `validation` from the result. On failure show the error; **on
  cancel leave the Draft unchanged.**
- **Manual assign** replaces the cell's Call in `draft`, or removes it for `null`, **and pins
  the new Call**; clearing removes the Call and its Pin. **Undo restores both.**
- **Live validation** after any Draft change and on first load:
  `getEngine().validate({ ...monthInput(record, month), calls: draft })`, debounced 150 ms,
  with a request counter so stale responses are ignored (including after cancel or record
  change).
- **Undo**: in-memory stack (max 50) of previous `{ draft, pinned }`, pushed before every
  generate, assign and toggle. Persistence stays immutable (`updateRecord`).
- Create the `MonthRecord` with `emptyMonth(month)` when missing. **Another version changes the
  seed** (`crypto.getRandomValues(new Uint32Array(1))[0]`).
- While `published`, every mutating function throws and the UI hides mutating controls.
- The client's `cancel()` rejects all pending worker promises and replaces the worker: treat
  the rejection as cancellation (state unchanged, no alert), and prove a subsequent request on
  the replacement worker succeeds.

### Step 3: The semantic grid

`features/rota/RotaGrid.tsx`: a `Table`, one row per date, one column per Slot in `dept.slots`
order. Row header "Thu 14 May" (`formatDate` from `@rota/engine`); weekend rows shaded; Holiday
rows show the name; Academic Day rows a small marker. Cells where the Slot doesn't run are
greyed and **disabled**. Each cell is a native `<button>` showing the Doctor's name, "Empty" in
the hard colour when unfilled, a pin marker (text/SVG, not emoji), and a `Badge` counting the
breaks concerning the cell, coloured by the worst strength. A break concerns (date, slotId)
when `b.dates.includes(date) && b.slotIds.includes(slotId) && (!b.doctorId || b.doctorId ===
holder)`. `aria-label` carries date, Slot, Doctor, pin and break information, e.g. "Senior,
Thu 14 May: S2, pinned, 1 Strict break". Clicking selects the cell.

### Step 4: The side panel (explanations, candidates, what would it take)

`features/rota/SlotPanel.tsx`, for the selected cell:
- **Holder**, with pin/unpin and "Clear".
- **Breaks concerning this cell**, each with the engine's `message`; where a break has
  `candidates`, a "Why not someone else?" list with name, status and reasons.
- **"Choose someone else"**: `getEngine().candidates({ ...monthInput(record, month), calls:
  draft }, date, slotId)`, grouped: Free / Would break (reasons) / On call elsewhere that day /
  Blocked (reasons). Clicking a Free or Would-break name assigns; blocked names are listed but
  disabled.
- **Aggregate Hard/Strict safety (never reimplement rules in the UI):** `candidatesFor` output
  alone is not proof — per-cell candidate notes cannot see aggregate rules. **Before committing
  any edit** (candidate assignment or "Apply this"), run the same worker validator on the
  proposed replacement Calls and compare the before/after **break multisets**: reject the edit
  when it introduces a **new Hard break**; allow **Strict trades** with their explanation shown;
  preserve pre-existing imported/Pinned Hard violations rather than silently deleting them. A
  candidate must never be offered as "Free" while full validation finds a new aggregate
  Hard/Strict break. Cache validation results only against the current input/Draft/cell and
  discard stale results.
- **For empty cells**: the `EmptySlot.message`, plus **"What would it take?"** calling
  `getEngine().whatWouldItTake({ ...monthInput(record, month), pinned: monthRecord.pinned },
  draft, date, slotId)` and showing the engine's added-break/new-empty explanation. If
  `possible && calls`, an "Apply this" button sets `draft = calls` (undoable), **retaining only
  Pins still present in `calls`** — and passes the Step-4 validator guard first.

### Step 5: Toolbar, breaks list, page assembly

`RotaPage` (`/rota/:month`), top to bottom:
1. Month header with previous/next links and links to Inputs and Fairness.
2. `OpeningBalanceBanner` and `DueDateBanner`.
3. **Toolbar:** Generate Draft (confirm when the Draft is not empty: "Replace the Draft? Pinned
   Calls stay."); Regenerate from… (date input limited to the month + "Another version" tick);
   Another version (new random seed); Undo; while generating: elapsed seconds, the stage text
   "Filling Slots, then keeping rules, then balancing fairness…", and **Cancel**.
4. **Status bar:** "{n} empty Slots · {s} Strict breaks · {f} Soft · {h} Hard (from pinned
   Calls)"; generation status ("Best possible" / "Good, not proven best (time limit)"; never
   show "optimal"); the last `GenerateResult.warnings` verbatim in a `Card`.
5. **Grid and side panel** side by side on wide screens, stacked on narrow (logical layout).
6. **`features/rota/BreaksPanel.tsx`:** Strict breaks first (cost descending), then empty
   Slots, then Hard (from pins), then Soft (collapsed by default). Clicking a break selects its
   affected date/Slot and shows the panel; **aggregate breaks stay visible and clickable even
   without a `doctorId` or engine-attached candidates.**

For a published month: latest Revision's Calls read-only, with the notice that editing and
Revisions arrive with publishing (plan 011).

**Verify (dev server):** sample department → `/rota/2026-04` → Generate fills 120 cells;
clicking a cell shows candidates; assigning a "Would break" candidate adds a Strict break to
the status bar live; Undo removes it.

### Step 6: Tests

**Unit:**
- `useRotaMonth.test.tsx` (fake engine): generate saves `draft`/`lastGeneration`; manual assign
  pins; **clear removes the Call and its Pin and undo restores both**; pins survive partial
  regeneration **inside** the regenerated interval only via reassignment (cells before `from`
  are unchanged); stale validation responses ignored; **cancelled solve leaves the Draft
  unchanged and the next generate works**; published month rejects mutation.
- `RotaGrid.test.tsx`: break-to-cell mapping including a `doctorId`-less aggregate break marking
  every cell in `slotIds` on those dates; non-running cells disabled; Slot order follows
  `dept.slots`.
- `SlotPanel.test.tsx`: candidate groups render in order; blocked candidates disabled;
  **aggregate Hard guard rejects a candidate that full validation shows introduces a new Hard
  break**; Strict trades are allowed with the explanation shown; "Apply this" replaces the
  Draft and keeps only still-present pins.

**E2E** `apps/web/e2e/rota-editor.spec.ts` (real worker):
1. Seed, open `/rota/2026-04`, Generate — "0 empty Slots · 0 Strict breaks" within 60 s.
2. Assign a "Would break" candidate on 2 Apr → status bar shows the Strict break; the cell
   shows a pin.
3. Undo → back to 0 Strict breaks.
4. Pin a cell on 20 Apr, Regenerate from 2026-04-15 with "Another version": the pinned cell
   keeps its Doctor; cells before the 15th are unchanged.
5. Cancel during a generate, then run a successful operation afterwards.

**Keyboard-only acceptance** (Chromium + WebKit): reach and select a cell, activate a candidate,
pin/unpin, clear, undo, open partial generation, cancel generation, and recover focus — **no
mouse**. Use native buttons and dialogs; do not claim arrow-grid navigation unless implemented.
Non-running cells and forbidden choices are disabled; accessible labels carry date, Slot,
Doctor, pin and break info.

**Real-size browser acceptance (gate e):** run **both** the existing sample and the anonymised
43-Doctor/5-Slot engine fixture (`packages/engine/test/fixtures/dmc-gs.ts` — imported by the
**test process only**, never app source) through the actual UI and Worker in Chromium **and**
WebKit. Require full April coverage (150 Calls for the real-size fixture), record wall time,
status, empty and Strict counts, verify validator/optimiser `strictCost` equality with no
internal-mismatch warning, and demonstrate Cancel plus a subsequent successful operation.
Target remains **about 3 seconds** in both browsers: record the measured values — never a
fabricated promise or a relaxed acceptance threshold.

## Done criteria

- [ ] `npm test -w @rota/engine` → all pass, including the new `slotCandidates` regression.
- [ ] `npm run typecheck && npm test` → exit 0.
- [ ] `npm run e2e -w @rota/web` → all pass (Chromium + WebKit).
- [ ] `npm run lint:rtl -w @rota/web` → exit 0.
- [ ] `npm run build -w @rota/web` → exit 0, no new warnings (record chunk sizes).
- [ ] `npm run check:privacy` → exit 0.
- [ ] `git diff --name-only $BASE...HEAD -- packages/engine` → only `src/validate.ts`,
      `src/index.ts`, `test/rules.test.ts`.
- [ ] `grep -rn "from '@rota/engine'" apps/web/src/features/rota | grep -v "import type"` →
      only pure helpers (e.g. `formatDate`), never `generate`/`validateRota`/`slotCandidates`
      (engine calls go through the worker).
- [ ] Real-size acceptance recorded with measured times/counts (gate e).
- [ ] Scope check: only in-scope paths changed.

## Gates

| Gate | This plan |
|---|---|
| a — removal/zero | Clearing a cell removes the Call and its Pin and undo restores both (save/reload asserted, not UI-only). |
| b — Arabic | Doctor names and break messages render and match in Arabic (both digit families where numbers appear in labels/messages). |
| c — time zones | Date row generation, partial-regeneration boundaries and validation tested under `TZ=America/New_York` and `TZ=Asia/Riyadh`. |
| d — build | Standard + chunk sizes; the fixture never appears in the bundle. |
| e — real files | The real-size fixture run above (the fixture is this plan's "real data", counts only). |
| f — privacy | `npm run check:privacy` exit 0; the anonymised fixture stays anonymised. |

## STOP conditions

- Engine types differ from the "Current state" excerpts.
- The new engine test cannot pass without changing `candidatesFor` or any rule.
- The real-size fixture cannot reach full coverage in a browser within the acceptance target —
  report the measured time and status; the planner decides with the owner, the threshold is not
  relaxed silently.
- Any second engine change seems necessary.

## Maintenance notes

- **Manual edits auto-pin** — deliberate UX (manual work survives "Another version"); keep it
  consistent with plan 011's Find cover.
- Never show "optimal" to users; the status bar wording comes from `GenerateResult.status`.
- Live validation runs on every edit and is fast at these department sizes; measure before
  adding caching.
