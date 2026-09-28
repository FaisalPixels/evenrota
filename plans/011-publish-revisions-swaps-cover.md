# Plan 011: A Scheduler can publish a Rota, then change it through numbered Revisions, recorded Swaps and Find cover, with an automatic backup on every publish

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `test -f apps/web/src/features/rota/useRotaMonth.ts && grep -q "candidates" apps/web/src/engine/client.ts && grep -q "downloadBackup" apps/web/src/state/backup.ts && grep -q "revisionLabel" apps/web/src/state/selectors.ts && echo OK`

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED (Revisions are the department's official record)
- **Depends on**: plans/010-rota-editor.md
- **Category**: direction
- **Planned at**: commit `PLANNED_AT`, 2026-09-28

## Project brief (read first)

Rota is a monthly on-call scheduling product for hospital departments. **Phase 1** is a local-only web app, `apps/web`: React 19, Vite, Tailwind v4, zustand and IndexedDB. Constraints:

- Free building blocks only.
- English, but right-to-left-ready.
- No patient data.

The engine is reached only through `getEngine()` (`apps/web/src/engine/client.ts`). Use `CONTEXT.md` vocabulary exactly. The spec is `docs/spec.md`.

**Conventions (follow them):**
- Text goes through `t()`.
- Logical CSS only (`npm run lint:rtl -w @rota/web`).
- UI primitives come from `apps/web/src/ui`.
- Data changes go through `updateRecord(id, r => newRecord)`, with no mutation.

## Why this matters

Publishing is the moment the Rota becomes official. From the spec:

- §6: the Scheduler "publishes it, making it a **Published Rota**. Later changes become numbered **Revisions** ('1st revise', dated), each listing what changed and whom it affects. **Swaps and Find cover** are available after publishing. Fairness counts the Calls actually worked."
- §7: "An automatic backup file on every publish."
- Glossary:
  - **Revision**: "A numbered, dated change to a Published Rota, e.g. '1st revise', listing what changed and whom it affects."
  - **Swap**: "Two doctors exchanging Calls after the Rota has been shared."

Departments already work this way. Their real PDFs carry "1st revise" and a date.

## Current state

- **Stored types** (`apps/web/src/state/types.ts`, plan 002):
  ```ts
  interface RevisionChange { date: ISODate; slotId: string; from?: string; to?: string; kind: 'assign' | 'swap' | 'cover' }
  interface Revision { number: number /* 0 = first publication */; publishedAt: string; calls: Call[]; changes: RevisionChange[]; note?: string; importedFrom?: string }
  interface MonthRecord { month; draft: Call[]; pinned: Call[]; lastGeneration?; requestDeadline?; dueDate?; revisions: Revision[] }
  ```
  - `selectors.ts`: `latestCalls(m)` returns the last Revision's Calls if any, else the Draft. `isPublished(m)` and `revisionLabel(n)` give 0 → "Published", 1 → "1st revise", 2 → "2nd revise", and so on.
  - `backup.ts`: `downloadBackup(reason: 'manual' | 'publish')` saves a JSON file and sets `lastBackupAt`.
- **The Rota editor** (plan 010), `features/rota/useRotaMonth.ts`:
  - Exposes `published`, `calls`, `assign`, `togglePin`, `generate`, `undo` and `validation`.
  - In a published month, its mutating functions currently **throw**, and the UI is read-only.
  - The engine client has `candidates(input, date, slotId)`, which returns `CandidateNote[]` (`{ doctorId, doctorName, status: 'free' | 'would-break' | 'busy' | 'blocked', reasons }`).
- **Design decided here**:
  - After publishing, `draft` remains the **working copy**: it starts equal to the latest Revision's Calls.
  - The month is "published with unpublished changes" when `draft` differs from `latestCalls`.
  - "Publish Revision" appends Revision N+1 with the computed changes.
  - "Discard changes" resets `draft` to the latest Revision.
  - This keeps plan 010's editor usable after publishing: its read-only guard becomes "read-only unless editing".

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Typecheck | `npm run typecheck` | exit 0 |
| Unit tests | `npm test -w @rota/web` | all pass |
| E2E | `npm run e2e -w @rota/web` | all pass |
| RTL lint | `npm run lint:rtl -w @rota/web` | exit 0 |

## Scope

**In scope:**
- `apps/web/src/features/publish/**`: new.
- `apps/web/src/features/rota/useRotaMonth.ts` and `apps/web/src/features/rota/SlotPanel.tsx`: the editing-after-publish mode, and the Find cover and Swap entry points.
- `apps/web/src/pages/RotaPage.tsx`: toolbar additions.
- `apps/web/src/i18n/en.ts`
- `apps/web/e2e/publish.spec.ts`

**Out of scope**: exports (plan 012), which will read `revisions`; engine code; state types.

## Git workflow

Branch `advisor/011-publish-revisions` from HEAD. Commit per step, with `Co-Authored-By: Claude <noreply@anthropic.com>`. No push or merge.
Before your first commit, record `BASE=$(git rev-parse HEAD)`. Every scope check below compares against it: `git diff --name-only $BASE...HEAD` (committed) plus `git status --short` (uncommitted).

## Steps

### Step 1: Pure revision helpers (test first)

`features/publish/revisions.ts`:

```ts
/** Cell-by-cell differences from `before` to `after` (same month). kind defaults to 'assign'. */
export function diffCalls(before: Call[], after: Call[], kind?: RevisionChange['kind']): RevisionChange[];
/** Doctors whose Calls changed (appear in from or to): unique ids, sorted by `nameOf(id)`. */
export function affectedDoctors(changes: RevisionChange[], nameOf: (doctorId: string) => string): string[];
export function hasUnpublishedChanges(m: MonthRecord): boolean;   // published && draft ≠ latestCalls (order-insensitive)
export function publish(m: MonthRecord, now: string, note?: string, kindOverrides?: Map<string, RevisionChange['kind']>): MonthRecord;
/** The swap: exchange the doctors of two Calls (can be different dates/Slots). Returns the new Calls. */
export function swapCalls(calls: Call[], a: { date; slotId }, b: { date; slotId }): Call[];
```

- `publish` on an unpublished month appends `{ number: 0, publishedAt: now, calls: draft, changes: [], note }`.
- `publish` on a published month appends `{ number: last.number + 1, …, changes: diffCalls(last.calls, draft) }`, with each change's `kind` taken from `kindOverrides`, keyed `date|slotId`, when present.
- `publish` always clears `pinned`: pins are a Draft tool. It keeps `draft` equal to the new Revision's Calls.

**Verify**: covered by the Step 5 tests.

### Step 2: Editing after publishing

In `useRotaMonth.ts`, replace the "published → throw" guard with:
- `editing = !published || hasUnpublishedChanges(m) || editMode`, where `editMode` is local state set by a "Make changes" button.
- Mutations are allowed only when `editing`.
- **In a published month, regeneration is only offered as "Regenerate from…"** (partial), never whole-month, to protect the Calls already worked.
- Track `kindOverrides` for the session in the hook: Find cover sets `'cover'` for its cell, and Swap sets `'swap'` for both cells.

### Step 3: Publish controls and history

On `RotaPage`, next to the toolbar:
- **Not yet published**: a **"Publish"** button opens a `Dialog`:
  - Summary: "{n} empty Slots · {s} Strict breaks".
  - A warning if there are empty Slots or any Hard breaks.
  - An optional note.
  - Checkbox, checked and not removable: "A backup file will be saved".

  On Confirm, run `updateRecord` with `publish(...)`, then call `downloadBackup('publish')`.
- **Published, no changes**: a "Published · {revisionLabel} · {date}" `Badge` and a **"Make changes"** button.
- **Published, with changes**:
  - A banner "Unpublished changes: {k} Calls changed, affecting {names}".
  - **"Publish {next label}"** (e.g. "Publish 1st revise") opens a `Dialog` that lists every change as "{Slot} on {date}: {from} → {to}", tagged Swap or Cover where marked, with the affected Doctors and a note. Confirm publishes the Revision and calls `downloadBackup('publish')`.
  - **"Discard changes"** (with confirm) sets `draft` to `latestCalls` and clears the overrides.
- **"History"** (`features/publish/HistoryPanel.tsx`): all Revisions, newest first, with label, date and time, note, `importedFrom` if present, changes and affected Doctors. A read-only "View" per Revision shows its Calls in the grid (pass a `calls` override prop to `RotaGrid`).

### Step 4: Find cover and Swap

In `SlotPanel` (plan 010), when editing a published month:
- **"Find cover"** (e.g. someone is sick): lists `getEngine().candidates(...)` for the cell, **excluding the current holder**, in this order:
  1. Free
  2. Would break (with reasons)
  3. Busy
  4. Blocked (disabled)

  Within each group, fewer Calls this month come first; use `validation.fairness` totals.

  Choosing one calls `assign` and marks the cell `'cover'`. Show the live validation effect as usual.
- **"Swap with…"**: `features/publish/SwapDialog.tsx`:
  1. The first Call is the selected cell.
  2. Choose the second Call from a list of every other filled cell in the month, filterable by Doctor name.
  3. Preview by running `getEngine().validate` on `swapCalls(...)` and show the **difference in breaks** as two lists: "New breaks" and "Breaks removed". Compare by `ruleId|doctorId|dates|message`.
  4. Confirm applies it (pushing undo) and marks both cells `'swap'`.

**Verify**: in the dev server, publish the sample month. The Revision badge shows "Published" and a backup file downloads. Make changes, Find cover for one cell, then Swap two Calls. "Publish 1st revise" lists 3 changes (1 Cover, 2 Swap). After publishing, History shows "1st revise" with those changes.

### Step 5: Tests

- `features/publish/revisions.test.ts`:
  - `diffCalls`: an assignment, a clearing (`to` undefined), and a filling (`from` undefined).
  - `publish`: the first gives number 0 with no changes. The second gives number 1, with changes, cleared pins and `draft` equal to the Revision.
  - `swapCalls` exchanges Doctors across dates.
  - `hasUnpublishedChanges` ignores ordering.
  - `affectedDoctors` is unique.
- `features/publish/SwapDialog.test.tsx`: with a fake engine returning different validation results before and after, the "New breaks" and "Breaks removed" lists render correctly.
- E2E `apps/web/e2e/publish.spec.ts`:
  1. Seed with `seedSample(page)` from `e2e/helpers/seed.ts` (plan 002), and Generate.
  2. Publish, using Playwright's `page.waitForEvent('download')` → the suggested filename matches `/^rota-backup-\d{4}-\d{2}-\d{2}-\d{4}\.json$/`.
  3. Make changes: Find cover on one cell.
  4. Publish 1st revise. A second download happens.
  5. History lists "1st revise" with 1 change of kind Cover.
  6. Reload. Everything persists.

**Verify**: `npm test -w @rota/web && npm run e2e -w @rota/web` → all pass.

## Test plan

As in Step 5. The revision maths is pure and fully unit-tested. The E2E test proves the official-record flow and the automatic backups.

## Done criteria

- [ ] `npm run typecheck && npm test` → exit 0.
- [ ] `npm run e2e -w @rota/web` → all pass.
- [ ] `npm run lint:rtl -w @rota/web` → exit 0.
- [ ] Publishing always triggers `downloadBackup('publish')`. There is a unit test with the function mocked.
- [ ] `git diff --name-only $BASE...HEAD` and `git status --short` list only in-scope paths.

## STOP conditions

- `useRotaMonth` from plan 010 does not have the shape described, e.g. there is no `published` or `assign`.
- The engine client has no `candidates` method (plan 010 incomplete).
- Browsers block the automatic backup download in the E2E test even though Publish is a user click. Report which browser; do not remove the backup.

## Maintenance notes

- Revisions are append-only. Never edit or delete an existing Revision in code; the history is the department's record.
- Because the Draft is the working copy after publishing, any feature that reads "the official Rota" must use `latestCalls()`, never `draft`. Exports (plan 012) and fairness (plan 013) depend on this.
- When the online version arrives, Revisions become what Doctors are notified about. `affectedDoctors` is already the recipient list.
