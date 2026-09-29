# Plan 002: Departments are saved on this computer, survive reloads, and can be backed up and restored

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat 2fd267e..HEAD -- packages/engine/src/types.ts packages/engine/src/presets.ts`
> Also confirm plan 001 landed: `test -f apps/web/src/engine/client.ts && test -f apps/web/src/i18n/index.ts && echo OK`.
> A mismatch or a missing file is a STOP condition.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED (every later plan depends on this data shape)
- **Depends on**: plans/001-web-scaffold-and-engine-worker.md
- **Category**: direction
- **Planned at**: commit `2fd267e`, 2026-09-28

## Project brief (read first)

Rota is a monthly on-call scheduling product for hospital departments. **Phase 1** is a web app that runs entirely on one computer: everything is in browser storage, with no server and no sign-in. Constraints:

- Free building blocks only.
- English, but right-to-left-ready.
- No patient data, ever.

The engine is finished (`packages/engine`, imported as `@rota/engine`). Use the vocabulary in `CONTEXT.md` exactly. The spec is `docs/spec.md`.

**Conventions set by plan 001, which you must follow:**
- Every user-facing string goes through `t('key')` from `apps/web/src/i18n/index.ts`, with keys added to `apps/web/src/i18n/en.ts`.
- Only logical CSS and Tailwind classes (`ms-`/`me-`/`ps-`/`pe-`/`text-start`, never `ml-`/`mr-`/`text-left`). `npm run lint:rtl -w @rota/web` enforces this.
- UI primitives come from `apps/web/src/ui` (`Button`, `Field`, `Select`, `Card`, `Badge`, `Table`, `Dialog`, `Tabs`, `EmptyState`).
- The engine is only reached through `getEngine()` in `apps/web/src/engine/client.ts`.

## Why this matters

Everything a Scheduler enters (Doctors, Slots, rules, Leave, Rotas) must survive closing the browser. Clearing browser data or changing computers must not silently wipe the months that fairness depends on.

This plan defines **the one data shape every later plan reads and writes**, stores it in IndexedDB with autosave, and provides backup export and import. It also adds the ability to hold several Departments (spec §2: "A user can have several Departments. Each one's list of Doctors is completely separate").

Getting the shape right now avoids migrations later.

## Current state

- Plan 001 created `apps/web` with placeholder pages at `/` (`pages/HomePage.tsx`) and `/settings` (`pages/SettingsPage.tsx`). The layout header is in `apps/web/src/App.tsx`.
- Engine types to embed. These are in `packages/engine/src/types.ts`, excerpted:
  ```ts
  export interface Department {
    id: Id; name: string; weekendDays: Weekday[]; trainingYearStartMonth: number;
    grades: Grade[]; units: Unit[]; doctors: Doctor[]; attachments: Attachment[];
    slots: Slot[]; academicDay?: AcademicDay; holidays: Holiday[]; rules: RuleSettings;
  }
  export interface Leave { doctorId: Id; from: ISODate; to: ISODate; type?: string; }
  export interface DayOffRequest { doctorId: Id; date: ISODate; status: 'pending' | 'approved' | 'declined'; }
  export type Preference =
    | { doctorId: Id; kind: 'want-date'; date: ISODate; weight?: number }
    | { doctorId: Id; kind: 'avoid-date'; date: ISODate; weight?: number }
    | { doctorId: Id; kind: 'avoid-weekday'; weekday: Weekday; weight?: number };
  export interface Call { date: ISODate; slotId: Id; doctorId: Id; }
  export interface OpeningTotals { doctorId: Id; total: number; weekend: number; holiday: number; }
  export interface HolidayWorked { doctorId: Id; holidayName: string; year: number; }
  export interface MonthInput {
    department: Department; month: MonthKey; leaves?: Leave[]; dayOffRequests?: DayOffRequest[];
    preferences?: Preference[]; history?: Call[]; openingTotals?: OpeningTotals[]; holidayHistory?: HolidayWorked[];
  }
  export interface StageReport { stage: 'cover' | 'strict' | 'soft' | 'what-would-it-take'; status: string; objective: number; seconds: number; }
  ```
- Presets, in `packages/engine/src/presets.ts`: `saudiScfhsPreset()` and `genericPreset()` return
  ```ts
  { id, name, weekendDays, trainingYearStartMonth, grades, rules, academicDay?, leaveEntitlements, notes }
  ```
  The Saudi preset's id is `'saudi-scfhs'`; the generic one is `'generic'`.
- Glossary terms to use in names (quoted from `CONTEXT.md`):
  - **Draft**: "A Rota that only Schedulers can see, while it is being built or reviewed."
  - **Published Rota**: "A Rota that has been shared with its doctors."
  - **Revision**: "A numbered, dated change to a Published Rota, e.g. '1st revise', listing what changed and whom it affects."
  - **Opening Balance**: "The Calls a department brings in when it starts using the app partway through the year."
- From the spec (§7): "Stored on this computer only. Autosave. An automatic backup file on every publish. Manual export and import of backups. The header shows when the last backup was taken."

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Install | `npm install` | exit 0 |
| Typecheck | `npm run typecheck` | exit 0 |
| Unit tests | `npm test -w @rota/web` | all pass |
| E2E | `npm run e2e -w @rota/web` | all pass |
| RTL lint | `npm run lint:rtl -w @rota/web` | exit 0 |

## Scope

**In scope:**
- `apps/web/package.json`: add `zustand@^5.0.15`, `idb-keyval@^6.3.0`, and dev dependency `fake-indexeddb@^6.2.5`.
- `apps/web/src/state/**`: new.
- `apps/web/src/pages/HomePage.tsx` and `apps/web/src/pages/SettingsPage.tsx`
- `apps/web/src/App.tsx`: header additions only.
- `apps/web/src/i18n/en.ts`: new keys.
- `apps/web/test/setup.ts`: add `import 'fake-indexeddb/auto';`.
- `apps/web/e2e/persistence.spec.ts` and `apps/web/e2e/helpers/seed.ts`: new.

**Out of scope:**
- Setup screens (plans 003, 004), engine code, and any feature pages.
- Do not store derived engine results (validation or fairness) in the persisted state. They are recomputed.

## Git workflow

- Branch `advisor/002-app-state` from HEAD. Commit per step. Commit messages: an imperative summary, then `Co-Authored-By: Claude <noreply@anthropic.com>`.
Before your first commit, record `BASE=$(git rev-parse HEAD)`. Every scope check below compares against it: `git diff --name-only $BASE...HEAD` (committed) plus `git status --short` (uncommitted).
- Do not push or merge.

## Steps

### Step 1: The persisted document (types)

Create `apps/web/src/state/types.ts` with exactly these exported types. Later plans rely on these names; add doc comments as shown.

```ts
import type { Call, Department, HolidayWorked, ISODate, Leave, MonthKey, OpeningTotals, Preference, StageReport, Weekday } from '@rota/engine';

export const SCHEMA_VERSION = 1;

/** Everything the app stores. One document, saved as a whole. */
export interface AppState {
  schemaVersion: number;
  departments: DepartmentRecord[];
  activeDepartmentId: string | null;
  /** ISO timestamp of the last backup file written, or null. */
  lastBackupAt: string | null;
}

export type UnitLabel = 'Unit' | 'Team' | 'Subspecialty';

export interface ExportLayout {
  /** First header line, e.g. "DAMMAM HEALTH NETWORK". */
  organisation: string;
  /** Second header line, e.g. "GENERAL SURGERY ROTA". */
  title: string;
  signatures: { name: string; title: string }[];
  includePhonesInPdf: boolean;
  includePhonesInHtml: boolean;
}

export interface LeaveRecord extends Leave { id: string }
export interface DayOffRequestRecord { id: string; doctorId: string; date: ISODate; status: 'pending' | 'approved' | 'declined'; note?: string; createdAt: string }
export type PreferenceRecord = Preference & { id: string };

export interface RevisionChange {
  date: ISODate;
  slotId: string;
  /** Doctor before and after; undefined means the Slot was empty. */
  from?: string;
  to?: string;
  kind: 'assign' | 'swap' | 'cover';
}

export interface Revision {
  /** 0 = first publication; 1 = "1st revise"; 2 = "2nd revise"… */
  number: number;
  publishedAt: string;
  calls: Call[];
  changes: RevisionChange[];
  note?: string;
  /** Set when the revision came from importing an existing rota file. */
  importedFrom?: string;
}

export interface MonthRecord {
  month: MonthKey;
  /** The Draft: the working Calls for the month (after publishing, the working copy for the next Revision). */
  draft: Call[];
  /** Pinned Calls: a subset of `draft` that generation must keep. */
  pinned: Call[];
  lastGeneration?: { at: string; seed?: number; status: string; stages: StageReport[] };
  requestDeadline?: ISODate;
  dueDate?: ISODate;
  /** Empty until the first publish. The last one is the Published Rota. */
  revisions: Revision[];
}

export interface DepartmentRecord {
  department: Department;
  presetId: string;
  unitLabel: UnitLabel;
  setupComplete: boolean;
  /** First month this department schedules in the app; months before it come from the Opening Balance or imports. */
  firstMonth: MonthKey | null;
  leaves: LeaveRecord[];
  dayOffRequests: DayOffRequestRecord[];
  /** Maximum approved Day-off Requests per doctor per month. Default 2. */
  requestCapPerMonth: number;
  preferences: PreferenceRecord[];
  /** Calls from before the app was used: the Opening Balance and imported history. */
  history: Call[];
  openingTotals: OpeningTotals[];
  openingBalanceSkipped: boolean;
  holidayHistory: HolidayWorked[];
  /** Holidays whose dates are estimates (e.g. Eid from the Umm al-Qura calendar), keyed `${name}|${from}`. */
  estimatedHolidays: Record<string, true>;
  months: Record<MonthKey, MonthRecord>;
  exportLayout: ExportLayout;
}

export type { Weekday };
```

**Verify**: `npm run typecheck -w @rota/web` → exit 0.

### Step 2: Creating departments from a Preset

Create `apps/web/src/state/factory.ts` with:
- `newDepartmentRecord(name: string, presetId: 'saudi-scfhs' | 'generic'): DepartmentRecord`. It uses the engine's `saudiScfhsPreset()` or `genericPreset()` for `weekendDays`, `trainingYearStartMonth`, `grades`, `rules` and `academicDay`. It uses `crypto.randomUUID()` for `department.id`, and starts with empty `units`, `doctors`, `attachments`, `slots` and `holidays`. Defaults:
  - `unitLabel: 'Unit'`
  - `setupComplete: false`
  - `firstMonth: null`
  - `requestCapPerMonth: 2`
  - `openingBalanceSkipped: false`
  - every list empty
  - `exportLayout: { organisation: '', title: name.toUpperCase() + ' ROTA', signatures: [], includePhonesInPdf: true, includePhonesInHtml: false }`
- `emptyMonth(month: MonthKey): MonthRecord`
- `emptyState(): AppState`

**Verify**: this is covered by the Step 7 tests.

### Step 3: The store (zustand) with autosave to IndexedDB

Create `apps/web/src/state/persistence.ts`:
- Uses `idb-keyval` (`get`, `set`) with key `'rota:state'`.
- `loadState(): Promise<AppState | null>`. It returns null when nothing is stored, and throws a typed `StateVersionError` when the stored `schemaVersion` is greater than `SCHEMA_VERSION`.
- `saveState(state): Promise<void>`
- `requestPersistentStorage()`: calls `navigator.storage?.persist?.()` and ignores failures. It reduces the risk of the browser evicting data.
- `migrate(raw: unknown): AppState`: validates the shape (object with `schemaVersion` and a `departments` array) and fills any missing `DepartmentRecord` fields with the defaults from Step 2. That makes a partly-filled older document load safely.

Create `apps/web/src/state/store.ts` with a zustand store `useAppStore` holding:

```ts
interface Store {
  state: AppState;
  status: 'loading' | 'ready' | 'error';
  error?: string;
  load(): Promise<void>;                       // on app start
  createDepartment(name: string, presetId: 'saudi-scfhs' | 'generic'): string; // returns id, makes it active
  setActiveDepartment(id: string): void;
  deleteDepartment(id: string): void;
  /** Functional update of one department record; the only way features change data. */
  updateRecord(id: string, update: (r: DepartmentRecord) => DepartmentRecord): void;
  replaceState(next: AppState): void;          // backup import
  markBackup(at: string): void;
}
```

- **Autosave**: subscribe to `state` changes and call `saveState` debounced by 400 ms. Also flush on `pagehide`.
- If a save fails, set a visible error. The header shows `t('state.saveFailed')`.
- Export selectors:
  - `useActiveRecord(): DepartmentRecord | undefined`
  - `useActiveDepartmentId()`
  - a non-hook `getActiveRecord()` for use in event handlers.

Rule for later plans, written as a comment at the top of `store.ts`: **features never mutate state in place; they call `updateRecord(id, r => ({ ...r, … }))` with new objects.**

**Verify**: `npm run typecheck -w @rota/web` → exit 0.

### Step 4: Backups

Create `apps/web/src/state/backup.ts`:
- `backupFileName(now = new Date()): string` → `rota-backup-YYYY-MM-DD-HHmm.json`, in local time.
- `serialiseBackup(state): string` → JSON of `{ app: 'rota', schemaVersion, exportedAt, state }`, indented 2.
- `parseBackup(text): AppState`. It throws `Error(t('backup.invalid'))` unless `app === 'rota'`, then runs `migrate(parsed.state)`.
- `downloadBackup(reason: 'manual' | 'publish'): void`. It creates a Blob, clicks a temporary `<a download>`, then calls `useAppStore.getState().markBackup(new Date().toISOString())`. **Plan 011 calls `downloadBackup('publish')` on every publish.**

**Verify**: covered by the Step 7 tests.

### Step 5: The engine input for a month

Create `apps/web/src/state/selectors.ts`. It is used by the rota editor, fairness, exports and comparison.

```ts
/** The Calls that count for a month: the latest Revision if published, else the Draft. */
export function latestCalls(m: MonthRecord | undefined): Call[];
export function isPublished(m: MonthRecord | undefined): boolean;
/** English ordinal label for a Revision number: 0 → "Published", 1 → "1st revise", 2 → "2nd revise", 3 → "3rd revise", 4 → "4th revise", 11 → "11th revise", 21 → "21st revise". */
export function revisionLabel(n: number): string;
/**
 * Everything the engine needs for `month`: this department, its Leave, approved-or-not
 * Day-off Requests, Preferences, Opening Balance totals, holiday history, and as history
 * every Call before the month — record.history plus latestCalls() of each earlier month.
 */
export function monthInput(r: DepartmentRecord, month: MonthKey): MonthInput;
```

Map records to engine types by dropping the app-only fields (`id`, `note`, `createdAt`).

**Verify**: covered by the Step 7 tests.

### Step 6: Screens (Home: departments; Settings: backups; header)

- **`HomePage`**:
  - A **"Try a sample department"** button. It creates a department record from `sampleDepartment()` (plan 001, `apps/web/src/engine/sample.ts`) with `presetId: 'generic'`, `setupComplete: true` and `firstMonth: '2026-04'`, makes it active, and navigates to `/rota/2026-04`. It is used for demos and by **every later E2E test** as the seed.
  - Lists departments (name, preset, `setupComplete` badge) with an "Open" button (sets active, then navigates to `/setup` when setup is incomplete, else `/rota/<current month>`).
  - Has a "New department" form: name, and a preset select with "Saudi Arabia (SCFHS)" and "Generic". Create it, then navigate to `/setup`.
  - Has "Delete". A `Dialog` asks the user to type the department name to confirm.
- **Header** (`App.tsx`):
  - A department switcher (`Select` of names, plus "Manage…" linking to `/`).
  - The last-backup indicator: `t('backup.last', { when })`, or a warning badge `t('backup.none')` when `lastBackupAt` is null.
  - While `status === 'loading'`, render a loading line instead of the routes. When `status === 'error'`, show the message and a link to Settings.
- **`SettingsPage`**:
  - "Download backup" → `downloadBackup('manual')`.
  - "Restore from backup": a file input. Parse the file, show a `Dialog` summary ("This replaces everything on this computer: N departments, last saved …") with Confirm → `replaceState`.
  - Keep the diagnostics link from plan 001.
- Call `useAppStore.getState().load()` once in `main.tsx` before rendering routes.

**Verify**: `npm run dev -w @rota/web`, then:
1. Create a department.
2. Reload the page. The department is still listed.
3. Download a backup; a file named `rota-backup-….json` is saved.
4. Delete the department.
5. Restore from the file. It reappears.

### Step 7: Tests

Put unit tests in `apps/web/src/state/*.test.ts`, using Vitest with `fake-indexeddb/auto` from `test/setup.ts`:
- `factory.test.ts`: a Saudi department has `weekendDays [5, 6]`, 4 Grades, `requestCapPerMonth 2`, and `exportLayout.includePhonesInHtml === false`.
- `store.test.ts`:
  - `createDepartment` makes it active.
  - `updateRecord` returns new objects: the old reference is unchanged.
  - `deleteDepartment` clears `activeDepartmentId` when it deletes the active one.
- `persistence.test.ts`:
  - The save → load round trip is deep-equal.
  - A stored `schemaVersion: 99` → `loadState` rejects with `StateVersionError`.
  - `migrate` fills missing `requestCapPerMonth` with 2.
- `backup.test.ts`:
  - `serialiseBackup` → `parseBackup` round trip.
  - `parseBackup('{"app":"other"}')` throws.
  - `backupFileName(new Date(2026, 4, 3, 9, 7))` → `rota-backup-2026-05-03-0907.json`.
- `selectors.test.ts`:
  - `revisionLabel` for 0, 1, 2, 3, 4, 11, 12, 13, 21 and 22.
  - `monthInput` for `2026-06`, given a record with `history` Calls in March, a published April (two Revisions; the last one wins) and a May with only a Draft, returns history = March ∪ April-rev-last ∪ May-draft and nothing from June or later.
  - `latestCalls` prefers the last Revision.

`apps/web/e2e/persistence.spec.ts`: create a department on `/`, reload, and expect it still listed.

**Seed helper for all later E2E tests.** `apps/web/e2e/helpers/seed.ts` exports `seedSample(page)`: `await page.goto('/')`, then click "Try a sample department", then wait for the URL `/rota/2026-04`. Add a test that `seedSample` leaves exactly one department named like the sample, and that it is active.

**Verify**: `npm test -w @rota/web` → all pass, and `npm run e2e -w @rota/web` → all pass.

## Test plan

These are the files listed in Step 7. They cover the round trips (store ↔ IndexedDB, backup ↔ state), migration safety, the monthly history rule, and the Revision labels the PDF will print.

## Done criteria

- [ ] `npm run typecheck && npm test` → exit 0.
- [ ] `npm run e2e -w @rota/web` → all pass (including plan 001's engine test).
- [ ] `npm run lint:rtl -w @rota/web` → exit 0.
- [ ] `grep -rn "localStorage" apps/web/src` → no matches (IndexedDB only).
- [ ] `grep -rn "patient" -i apps/web/src` → no matches.
- [ ] `git diff --name-only $BASE...HEAD` and `git status --short` list only in-scope paths.

## STOP conditions

- `apps/web/src/engine/client.ts` or `apps/web/src/i18n/index.ts` is missing: plan 001 has not landed.
- The engine types differ from the excerpts. For example, `Department` has no `holidays`, or `Call` has different fields.
- `idb-keyval` cannot be used under Vitest even with `fake-indexeddb/auto`. Report; do not switch storage engines on your own.

## As built (reviewer's note, 2026-09-28)

These were added during review. Later plans rely on them:

- `useAppStore` also has `addDepartment(record)`, `saveError` (a banner; never blocks the app) and `pendingSave`.
- The header shows `data-testid="save-status"`, reading "Saving…" or "All changes saved".
- Saves also flush on `visibilitychange` → hidden.
- `e2e/helpers/seed.ts` exports `seedSample(page)` and `waitForSaved(page)`. Call `waitForSaved` before `reload`/`goto` after a change.
- After a failed load, only `/settings` renders, so a backup can be restored.
- The sample department gets a fresh id on each creation.

## Maintenance notes

- **Bump `SCHEMA_VERSION` for any breaking change to `AppState`**, and extend `migrate()` to convert old documents. Backups written today must keep loading.
- `monthInput()` is the single place that defines "history". Engine behaviour across month boundaries (Call Gap, Post-call, fairness carry-over, holiday equity) depends on it being right.
- The Draft remains the working copy after publishing (plan 011). The Published Rota is always `revisions.at(-1)`.
