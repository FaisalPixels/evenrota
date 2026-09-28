# Plan 003: A Scheduler can set up a Department, its Units, consultants and residents, with OR Days, OPD Sessions and Attachments

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat PLANNED_AT..HEAD -- packages/engine/src/types.ts packages/engine/src/check.ts`
> Also confirm plans 001–002 landed: `test -f apps/web/src/state/store.ts && test -f apps/web/src/state/types.ts && test -f apps/web/src/ui/index.ts && echo OK`.

## Status

- **Priority**: P1
- **Effort**: L
- **Risk**: LOW
- **Depends on**: plans/002-app-state-persistence-backups.md
- **Category**: direction
- **Planned at**: commit `PLANNED_AT`, 2026-09-28

## Project brief (read first)

Rota is a monthly on-call scheduling product for hospital departments. **Phase 1** is a local-only web app, `apps/web`: React 19, Vite, Tailwind v4, zustand and IndexedDB. Constraints:

- Free building blocks only.
- English, but right-to-left-ready.
- No patient data.

The engine is finished (`@rota/engine`). Use the vocabulary in `CONTEXT.md` exactly. The spec is `docs/spec.md`.

**Conventions from plans 001–002 (follow them):**
- Text goes through `t('key')` (`apps/web/src/i18n/index.ts`), with keys in `apps/web/src/i18n/en.ts`.
- Logical CSS only; enforced by `npm run lint:rtl -w @rota/web`.
- UI primitives come from `apps/web/src/ui`.
- Data changes only through `useAppStore.getState().updateRecord(id, r => newRecord)` in `apps/web/src/state/store.ts`, with new objects and no mutation. Read the active department with `useActiveRecord()`.
- The persisted types are in `apps/web/src/state/types.ts`: `DepartmentRecord` has `department: Department` (engine type), `unitLabel: 'Unit' | 'Team' | 'Subspecialty'` and `setupComplete`, among others.

## Why this matters

A department cannot get a Rota until the app knows who can be on call and when they are operating or in clinic. The spec (§2) sets out a step-by-step setup:

1. Department and Preset.
2. Units and consultants, with OR Days and morning or afternoon OPD Sessions.
3. Residents, with Grade, Training Level (R1–R5), phone number and an Attachment to one consultant for a month or quarter.
4. Slots and Call Hours.
5. Rules.

This plan builds the wizard frame and steps 1–3. Plan 004 fills steps 4–5 and plan 006 adds the Opening Balance step.

Competitors' biggest complaint is how hard setup is, so every field needs a plain explanation, and mistakes should show early.

## Current state

- `apps/web/src/pages/SetupPage.tsx` is a placeholder (plan 001).
- **Engine types.** Excerpt of `packages/engine/src/types.ts`:
  ```ts
  export interface Grade { id: Id; name: string; isResident: boolean; }
  export interface Unit { id: Id; name: string; }
  export type ClinicPart = 'am' | 'pm';
  export interface SessionPattern {
    orWeekdays?: Weekday[]; orDates?: ISODate[]; orCancelled?: ISODate[];
    clinics?: { weekday: Weekday; part: ClinicPart }[]; clinicDates?: { date: ISODate; part: ClinicPart }[]; clinicCancelled?: ISODate[];
  }
  export interface DoctorException { maxCallsPerMonth?: number; maxWeekendsPerMonth?: number; excludedSlotIds?: Id[]; blockedWeekdays?: Weekday[]; }
  export interface Doctor {
    id: Id; name: string; gradeId: Id; trainingLevel?: number; unitId?: Id; phone?: string;
    activeFrom?: ISODate; activeTo?: ISODate; sessions?: SessionPattern; exception?: DoctorException;
  }
  export interface Attachment { residentId: Id; consultantId: Id; from: ISODate; to: ISODate; }
  ```
  `Weekday` is `0 | 1 | … | 6`, with 0 = Sunday, as in JavaScript.
- `checkDepartment(dept): string[]` (engine, `packages/engine/src/check.ts`) returns plain-English set-up problems. Examples: "X has an unknown Grade", "An Attachment names an unknown consultant", "Resident … has overlapping Attachments", "The department has no Slots". Show these on every step. They are warnings only, never blocking.
- **How the engine uses these fields** (write the help text from this):
  - A resident inherits the OR Days and OPD Sessions of the consultant they are attached to **on that date**, plus any sessions set on the resident themself (`packages/engine/src/context.ts`, `orDayOwner` and `clinicParts`).
  - A consultant's own sessions apply to the consultant. The OR-Day rule applies to resident Grades by default (the Grade's `isResident` flag).
  - A Doctor is on call only between `activeFrom` and `activeTo`. Use these for rotating residents.
  - `DoctorException`: a lower maximum number of Calls per month, a lower maximum number of weekends, Slots never filled, and weekdays never on call.
- Glossary (`CONTEXT.md`), to use verbatim in labels and help:
  - **Unit**: "A group of consultants within a department and the residents attached to them, e.g. Unit 1 or Breast. Departments may call these Teams or Subspecialties."
  - **Attachment**: "A resident's assignment to one consultant for a period, usually a month or a quarter. The resident inherits that consultant's OR Days and OPD Sessions."
  - **Training Level**: "A resident's year of training, e.g. R1 to R5, tracked separately from Grade."
  - **Exception**: "A per-doctor change to the department's rules…"
  - **OR Day**: "A date on which a consultant has an operating list."
  - **OPD Session**: "A consultant's outpatient clinic on a given date, held either in the morning or in the afternoon."

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Typecheck | `npm run typecheck` | exit 0 |
| Unit tests | `npm test -w @rota/web` | all pass |
| E2E | `npm run e2e -w @rota/web` | all pass |
| RTL lint | `npm run lint:rtl -w @rota/web` | exit 0 |

## Scope

**In scope:**
- `apps/web/src/features/setup/**`: new components and helpers.
- `apps/web/src/pages/SetupPage.tsx`
- `apps/web/src/i18n/en.ts`: new keys.
- `apps/web/e2e/setup-people.spec.ts`: new.

**Out of scope**: Slots, Call Hours, the Academic Day and rules (plan 004); importing Doctors (plan 005); the Opening Balance (plan 006); engine code; state types (if a field seems missing, STOP).

## Git workflow

Branch `advisor/003-setup-people` from HEAD. Commit per step, with an imperative summary and `Co-Authored-By: Claude <noreply@anthropic.com>`. No push or merge.
Before your first commit, record `BASE=$(git rev-parse HEAD)`. Every scope check below compares against it: `git diff --name-only $BASE...HEAD` (committed) plus `git status --short` (uncommitted).

## Steps

### Step 1: The wizard frame

`SetupPage` renders `features/setup/SetupWizard.tsx`, with steps driven by the `?step=` query parameter:

| `step` | Title | Owner |
|---|---|---|
| `department` | Department and Preset | this plan |
| `people` | Units and consultants | this plan |
| `residents` | Residents | this plan |
| `slots` | Slots and Call Hours | plan 004 (placeholder now) |
| `rules` | Rules | plan 004 (placeholder now) |
| `opening` | Opening Balance | plan 006 (placeholder now) |

- A side step list (`<nav aria-label>` with `aria-current="step"`), plus Back and Next buttons.
- A persistent "Set-up checks" panel listing `checkDepartment(record.department)` results, or "No problems found".
- If there is no active department, show an `EmptyState` linking to `/`.
- Helper `features/setup/useDepartment.ts` exports:
  - `useDepartmentEditor()` → `{ record, dept, update(fn: (d: Department) => Department), updateRecord(fn) }`, which wraps `updateRecord(record.department.id, …)`.

**Verify**: `npm run dev -w @rota/web`. Create a department on `/`. `/setup` shows six steps, and Next and Back move between them.

### Step 2: Department and Preset step

`features/setup/DepartmentStep.tsx` edits:
- **Name**.
- **Preset**: read-only name, plus a "Re-apply preset rules" button. A `Dialog` warns that this replaces Grades, rules, weekend days and the Academic Day with the Preset's values. Use `saudiScfhsPreset()` or `genericPreset()` from `@rota/engine`, chosen by `record.presetId`.
- **Weekend days**: seven checkboxes with day names from `WEEKDAY_NAMES` (engine export).
- **Training Year start month**: a select of January–December.
- **Unit label**: `unitLabel` select (Unit, Team, Subspecialty). Every later screen shows this label wherever it says "Unit". Add the helper `unitLabel(record): string` in **`apps/web/src/features/setup/labels.ts`**, next to `weekdayLabel(n)`. The option values `'Unit' | 'Team' | 'Subspecialty'` live only in `labels.ts`.
- **Grades editor**: name, "Resident Grade" toggle, add and remove. A new Grade's id is a slug of its name (`crypto.randomUUID()` if the slug clashes). Block removal while any Doctor or Slot uses the Grade, and show which.
- Show the Preset's `notes` (engine `Preset.notes`) as an info box.

**Verify**: change the weekend to Sat and Sun, reload, and it persists.

### Step 3: Units and consultants step

`features/setup/PeopleStep.tsx`:
- **Units list**: add, rename, remove. Removing a Unit clears `unitId` on its members after confirmation.
- **Non-resident Doctors table** (all Grades with `isResident === false`, e.g. Consultant and Assistant Consultant). Columns: name, Grade, Unit, phone, OR Days (short weekday names), clinics (e.g. "Mon PM"), actions.
- "Add doctor" and "Edit" open `features/setup/DoctorForm.tsx`, shared with Step 4. Fields:
  - Name (required).
  - Grade.
  - Unit.
  - Phone: optional. Helper text: "Shown only on this department's rota and PDF". Store as typed, trimmed.
  - Active from / to: optional dates. Helper: "For doctors who join or leave partway through".
  - **OR Days**: weekday checkboxes → `sessions.orWeekdays`.
  - **OPD Sessions**: a list of (weekday, Morning/Afternoon) → `sessions.clinics`.
  - "One-off changes", collapsed by default: date lists for extra OR Days (`orDates`), cancelled OR Days (`orCancelled`), extra clinics (`clinicDates` with part) and cancelled clinics (`clinicCancelled`).
  - **Exception**, collapsed: max Calls per month, max weekends per month, blocked weekdays and excluded Slots. Excluded Slots is a checkbox list of `dept.slots`, shown only when Slots exist, with the note "Add Slots in step 4 first".
- Build a reusable date-list input, `features/setup/DateListInput.tsx`: add a date with `<input type="date">`, remove with ×, keep the list sorted.

**Verify**: add consultant "Test Consultant" with OR Day Sunday and an afternoon clinic on Monday. Reload. The table shows `Sun` and `Mon PM`.

### Step 4: Residents step

`features/setup/ResidentsStep.tsx`:
- Table of Doctors whose Grade has `isResident === true`. Columns: name, Grade, Training Level (R1–R5), Unit, phone, current Attachment (consultant name and date range), actions.
- The form reuses `DoctorForm` and adds:
  - **Training Level**: a select, R1–R5 or blank → `trainingLevel` 1–5.
  - **Attachments**: a list of (consultant select, from, to), stored in `dept.attachments` with `residentId` set to the Doctor's id. Offer quick-fill buttons "This month" and "This quarter", computed from today, giving the first and last date of the month or calendar quarter.
  - Show in plain words what the resident inherits: "On 3–30 Apr, OR Days follow Dr X: Sun. Clinics: Mon PM."
  - Extra sessions for this resident: the same session editors, collapsed, with the helper "Only if this resident has sessions of their own".
- **Deleting a Doctor** also removes their Attachments (as resident or consultant), after a confirmation that lists what goes.

**Verify**: add resident "Test Resident" (Junior Resident, R2) attached to "Test Consultant" for this month. The inherited summary shows `Sun` and `Mon PM`. The Set-up checks show no Attachment warnings.

### Step 5: Tests

**Component tests** (Testing Library, jsdom), in `apps/web/src/features/setup/*.test.tsx`. Render inside a memory router, and seed the store with `createDepartment`.
- `DoctorForm.test.tsx`:
  - Ticking Sunday and adding Monday Afternoon saves `sessions: { orWeekdays: [0], clinics: [{ weekday: 1, part: 'pm' }] }`.
  - A blank name blocks saving and shows the error.
- `ResidentsStep.test.tsx`:
  - Adding an Attachment saves `{ residentId, consultantId, from, to }`.
  - Two overlapping Attachments show the engine's "has overlapping Attachments" text in the Set-up checks.
  - Deleting the consultant removes the Attachment.
- `DepartmentStep.test.tsx`:
  - Removing a Grade in use is blocked and names the Doctor.
  - Changing the unit label to "Team" changes the People step heading.

**E2E** `apps/web/e2e/setup-people.spec.ts`:
1. Create a department.
2. Add a consultant with an OR Day and a clinic.
3. Add a resident attached to them.
4. Reload.
5. Both are still listed, and the Set-up checks show "The department has no Slots".

**Verify**: `npm test -w @rota/web` and `npm run e2e -w @rota/web` → all pass.

## Test plan

The files in Step 5. Model the component tests on `apps/web/src/App.test.tsx` from plan 001 (memory router pattern).

## Done criteria

- [ ] `npm run typecheck && npm test` → exit 0.
- [ ] `npm run e2e -w @rota/web` → all pass.
- [ ] `npm run lint:rtl -w @rota/web` → exit 0.
- [ ] `grep -rn "'Unit'" apps/web/src/features/setup --include=*.tsx` → no matches. The label options live in `labels.ts` (a `.ts` file); components show the label through `unitLabel(record)`.
- [ ] `git diff --name-only $BASE...HEAD` and `git status --short` list only in-scope paths.

## STOP conditions

- The plan 002 types (`DepartmentRecord`, `updateRecord`, `useActiveRecord`) are missing or shaped differently.
- A requirement seems to need a new field in `apps/web/src/state/types.ts` or the engine. Report which field and why.
- `checkDepartment` returns messages that don't match those quoted here. The engine may have changed; report.

## Maintenance notes

- `DoctorForm` is shared by the People step, the Residents step and the import review in plan 005. Keep it presentational: it takes values and gives `onSave`, with no store calls inside.
- Attachments live on the department, not the Doctor. Anything that deletes or renames Doctors must keep `dept.attachments` consistent.
- When the Arabic phase comes, weekday names must come from the text catalogue, not `WEEKDAY_NAMES`. Wrap them in one helper now, `weekdayLabel(n)` in `features/setup/labels.ts`, so there is a single place to change.
