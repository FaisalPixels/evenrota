# Plan 011 — A Scheduler can publish a Rota, then change it through numbered Revisions, recorded Swaps and Find cover, with an automatic backup on every publish

> **Builder instructions:** `plans/EXECUTOR-PROMPT.md` governs. Branch
> `plan/011-publish-revisions` from `phase-1`; the planner verifies and merges. This plan starts
> only after the post-010 reviewer checkpoint is accepted.
>
> **Drift check (run first):** `test -f apps/web/src/features/rota/useRotaMonth.ts && grep -q "candidates" apps/web/src/engine/client.ts && grep -q "downloadBackup" apps/web/src/state/backup.ts && grep -q "revisionLabel" apps/web/src/state/selectors.ts && echo OK`

## Status

- **Priority:** P1
- **Effort:** M
- **Risk:** MED (Revisions are the department's official record; the Safari download must really work)
- **Depends on:** plan 010
- **Category:** direction
- **Planned at:** commit `2fd267e`; refreshed 2026-09-29 by the planner against `phase-1`.

## Project brief (read first)

Phase 1 is a local-only web app (`apps/web`: React 19, Vite, Tailwind v4, zustand, IndexedDB).
Free building blocks only; `t()` + logical CSS; no patient data; invented test data. The engine
is reached only through `getEngine()` (worker). Use `CONTEXT.md` vocabulary; spec is
`docs/spec.md`. Data changes go through `updateRecord(id, r => newRecord)` — immutable.

From the spec:
- §6: the Scheduler "publishes it, making it a **Published Rota**. Later changes become numbered
  **Revisions** ('1st revise', dated), each listing what changed and whom it affects. **Swaps
  and Find cover** are available after publishing. Fairness counts the Calls actually worked."
- §7: "An automatic backup file on every publish."
- Glossary — **Revision**: "A numbered, dated change to a Published Rota…"; **Swap**: "Two
  doctors exchanging Calls after the Rota has been shared."

Departments already work this way; their real PDFs carry "1st revise" and a date.

## Current state (verified 2026-09-29)

- **Stored types** (`apps/web/src/state/types.ts`, plan 002 — unchanged by this plan):
  ```ts
  interface RevisionChange { date: ISODate; slotId: string; from?: string; to?: string; kind: 'assign' | 'swap' | 'cover' }
  interface Revision { number: number /* 0 = first publication */; publishedAt: string; calls: Call[]; changes: RevisionChange[]; note?: string; importedFrom?: string }
  interface MonthRecord { month; draft: Call[]; pinned: Call[]; lastGeneration?; requestDeadline?; dueDate?; revisions: Revision[] }
  ```
  `selectors.ts`: `latestCalls(m)` (last Revision's Calls, else Draft), `isPublished(m)`,
  `revisionLabel(n)` (0 → "Published", 1 → "1st revise", …). `backup.ts`:
  `downloadBackup(reason: 'manual' | 'publish')` saves a JSON file and sets `lastBackupAt`
  (with a delayed object-URL revocation).
- **The Rota editor** (plan 010): `useRotaMonth` exposes `published`, `calls`, `assign`,
  `togglePin`, `generate`, `undo`, `validation`; in a published month its mutations currently
  **throw** and the UI is read-only. `EngineClient.candidates(input, date, slotId)` returns
  `CandidateNote[]`. Plan 010's SlotPanel already applies the full-validator Hard guard before
  committing an edit and previews Strict effects.
- **Design decided here:** after publishing, `draft` remains the **working copy**, starting
  equal to the latest Revision's Calls. "Published with unpublished changes" =
  `draft` differs from `latestCalls`. "Publish Revision" appends N+1 with computed changes;
  "Discard changes" resets `draft` to the latest Revision. Plan 010's read-only guard becomes
  "read-only unless editing". **Imported Revisions are valid starting points** — an imported
  month (`revisions[0].importedFrom`) is already published and can be revised the same way.

## Commands

| Purpose | Command | Expected |
|---|---|---|
| Typecheck | `npm run typecheck` | exit 0 |
| Unit tests | `npm test -w @rota/web` | all pass |
| E2E | `npm run e2e -w @rota/web` | all pass (one server, port 4173) |
| RTL lint / build / privacy | standard | exit 0; no new build warnings |

## Scope

**In scope:**
- `apps/web/src/features/publish/**`: new (`revisions.ts`, `HistoryPanel.tsx`,
  `SwapDialog.tsx`, tests).
- `apps/web/src/features/rota/useRotaMonth.ts`, `SlotPanel.tsx`: editing-after-publish mode;
  Find cover and Swap entry points; kind-override tracking.
- `apps/web/src/pages/RotaPage.tsx`: toolbar additions.
- `apps/web/src/i18n/en.ts`; `apps/web/e2e/publish.spec.ts`.

**Out of scope:** exports (012); engine code; persisted state types (missing field → STOP).

## Steps

### Step 1: Pure revision helpers (test first)

`features/publish/revisions.ts` — these exact signatures:

```ts
/** Cell-by-cell differences from `before` to `after` (same month). kind defaults to 'assign'. */
export function diffCalls(before: Call[], after: Call[], kind?: RevisionChange['kind']): RevisionChange[];
/** Doctors whose Calls changed: unique ids, resolved to names only at presentation. */
export function affectedDoctors(changes: RevisionChange[]): string[];
export function hasUnpublishedChanges(m: MonthRecord): boolean;   // published && draft ≠ latestCalls (order-insensitive)
export function publish(m: MonthRecord, now: string, note?: string, kindOverrides?: Map<string, RevisionChange['kind']>): MonthRecord;
/** Exchange the doctors of two Calls (may differ in date/Slot). Returns the new Calls. */
export function swapCalls(calls: Call[], a: { date; slotId }, b: { date; slotId }): Call[];
```

- Key cells by **date/Slot**; compare Calls **order-independently**; the diff deterministically
  represents fill (`from` undefined), clear (`to` undefined) and replacement; inputs are never
  mutated.
- First publication appends `{ number: 0, publishedAt: now, calls: draft, changes: [], note }`.
  A later publication appends `{ number: last.number + 1, …, changes: diffCalls(last.calls,
  draft) }` — always **against the last official Calls**, with each change's `kind` from
  `kindOverrides` (keyed `date|slotId`) when present.
- `publish` always clears `pinned` (pins are a Draft tool) and synchronises `draft` to the new
  Revision's Calls.

**Verify:** Step 5's tests.

### Step 2: Editing after publishing

In `useRotaMonth.ts`, replace the "published → throw" guard with:
- `editing = !published || hasUnpublishedChanges(m) || editMode`, `editMode` being local state
  set by **"Make changes"** (which enables the persisted Draft working copy). **"Discard
  changes"** restores the latest Revision.
- Mutations allowed only when `editing`.
- In a published month, generation is offered **only as "Regenerate from…"** (partial), never
  whole-month — protecting Calls before the Scheduler-selected boundary. **No clock-based
  past-date lock and no actual-worked ledger:** the existing selectors deliberately use the
  latest official Revision as recorded Calls for history and fairness.
- Track `kindOverrides` for the session in the hook: Find cover sets `'cover'` for its cell;
  Swap sets `'swap'` for both cells; **a direct later edit of a cell clears its stale
  override**.

### Step 3: Publish controls and history

On `RotaPage`, next to the toolbar:
- **Not yet published:** "Publish" opens a `Dialog` with the empty/Strict counts, a warning
  about any Hard breaks, an optional note, and the clear, non-removable statement that a backup
  file will be saved. The Confirm button's **direct click handler synchronously** runs
  `updateRecord(id, r => … publish(…))` and then calls `downloadBackup('publish')` (retaining
  the existing delayed object-URL revocation). **No `await` may sit between the click and the
  download call** — an asynchronous gap loses Safari's user activation.
- **Published, no changes:** "Published · {revisionLabel} · {date}" `Badge` + **"Make
  changes"**.
- **Published, with changes:** a banner "Unpublished changes: {k} Calls changed, affecting
  {names}" (ids resolved to names at presentation, safe fallback for unknown ids);
  **"Publish {next label}"** opens a `Dialog` listing every change "{Slot} on {date}: {from} →
  {to}", tagged Swap/Cover where marked, with affected Doctors and the note; Confirm publishes
  the Revision and downloads the backup (same synchronous-handler rule). **"Discard changes"**
  (confirm) resets `draft` to `latestCalls` and clears the overrides.
- **History** (`features/publish/HistoryPanel.tsx`): all Revisions, newest first, with label,
  date/time, note, `importedFrom` if present, changes and affected Doctors. A read-only "View"
  shows that Revision's Calls in the grid via a `calls` override prop — **without** the
  current Draft's pins or break badges.

### Step 4: Find cover and Swap

In `SlotPanel`, when editing a published month. Both reuse **plan 010's full-validator Hard
guard** (reject any newly introduced Hard break; never reimplement rules in the UI) and preview
**added/removed Strict breaks**, requiring confirmation:

- **"Find cover"**: lists `getEngine().candidates(...)` for the cell, excluding the current
  holder, grouped Free / Would break (reasons) / Busy / Blocked (disabled). Within each group,
  candidates sort by **current fairness Call total, then name, then id** (`validation.fairness`
  totals). Choosing one assigns, marks the cell `'cover'`, and shows the live validation
  effect; the Hard guard runs before committing.
- **"Swap with…"** (`features/publish/SwapDialog.tsx`):
  1. First Call is the selected cell.
  2. Second Call chosen from every other filled cell in the month, filterable by Doctor name.
  3. Preview: `getEngine().validate` on `swapCalls(...)`; show the break-multiset difference as
     "New breaks" / "Breaks removed" (compare by `ruleId|doctorId|dates|message`); reject on any
     **new Hard break** with the engine's message; confirm before applying.
  4. Confirm replaces both Pins with the resulting Calls, pushes **one** undo snapshot, and
     marks both cells `'swap'`. **Same-cell swap is a no-op; a missing or empty second cell
     fails with a clear message.**

**Verify (dev server):** publish the sample month → Revision badge "Published", backup
downloads. Make changes; Find cover one cell; Swap two Calls; "Publish 1st revise" lists the
changes (1 Cover, 2 Swap); History shows "1st revise" with those changes.

### Step 5: Tests

- `revisions.test.ts`: `diffCalls` assignment/clear/fill; `publish` first → number 0, no
  changes; second → number 1 against the last official Calls, with changes, **pins cleared**,
  `draft` synchronised; `swapCalls` exchanges Doctors across dates; `hasUnpublishedChanges`
  ignores ordering; kind overrides appear in changes and are cleared by a direct later edit;
  inputs never mutated.
- `SwapDialog.test.tsx` (fake engine): new/removed Strict breaks render; a new Hard break
  rejects with the message; same-cell no-op and empty-cell failure.
- **E2E `apps/web/e2e/publish.spec.ts` — real downloads, not mocked call assertions:** seed and
  Generate; Publish with `page.waitForEvent('download')`; **parse the downloaded backup and
  assert its payload contains the just-published Revision**; Find cover one cell; Publish
  "1st revise" → second download whose payload contains Revision 1; History lists it with the
  Cover change; reload confirms Calls, history and backup state. Run in Chromium **and**
  WebKit.
- **Safari (gate e, owner machine):** separately exercise an actual publish + download in
  Safari on this Mac. Report WebKit and Safari results **separately**. If Safari is unavailable
  or the download cannot be exercised, that named gate stays **blocked** — WebKit is not a
  substitute.

**Verify:** `npm test -w @rota/web && npm run e2e -w @rota/web` → all pass.

## Done criteria

- [ ] `npm run typecheck && npm test` → exit 0.
- [ ] `npm run e2e -w @rota/web` → all pass (Chromium + WebKit), including real downloaded
      backups whose payloads contain the published Revisions.
- [ ] `npm run lint:rtl -w @rota/web` → exit 0.
- [ ] `npm run build -w @rota/web` → exit 0, no new warnings; `npm run check:privacy` → exit 0.
- [ ] Safari download exercised, or the gate recorded as blocked (STOP).
- [ ] Scope check: only in-scope paths changed.

## Gates

| Gate | This plan |
|---|---|
| a — removal/zero | "Discard changes" restores the latest Revision exactly (assert on reload); pins are cleared by publish and restored nowhere; a cleared cell appears in the changes list as a `to`-undefined change. |
| b — Arabic | Doctor names, notes and history labels render in Arabic; both digit families wherever counts/labels are parsed or displayed. |
| c — time zones | `publishedAt`/label and discard/has-changes tests run under `TZ=America/New_York` and `TZ=Asia/Riyadh`. |
| d — build | Standard. |
| e — real files | The actual Safari publish/download on this Mac, reported separately from WebKit. |
| f — privacy | `npm run check:privacy` exit 0. |

## STOP conditions

- `useRotaMonth` does not have the plan 010 shape (no `published`/`assign`), or the engine
  client has no `candidates` method.
- Browsers block the automatic backup download even though Publish is a direct user click —
  report which browser; never remove the backup.
- A new Hard break cannot be rejected without changing engine code.

## Maintenance notes

- Revisions are **append-only**: never edit or delete an existing Revision in code; the history
  is the department's record.
- Anything reading "the official Rota" uses `latestCalls()`, never `draft` — plans 012 and 013
  depend on this.
- When the online version arrives, Revisions become what Doctors are notified about;
  `affectedDoctors` is already the recipient list.
