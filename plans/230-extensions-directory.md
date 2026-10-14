# Plan 230 (X1): Extensions — the hospital phone directory

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. **This draft is three sequential builder runs — 230a (web directory and schema), 230b (web import), 230c (Apple list and search) — not permission to execute them in one run.** The planner assigns exactly one. Branches: `plan/230a-extensions-directory`, `plan/230b-extensions-import`, `plan/230c-apple-extensions`, each from `phase-2` in a planner-created isolated worktree; each starts only after the previous one merges. Record `BASE=$(git rev-parse HEAD)` first. Commit after each numbered step. **Do not push, merge, open a PR, or modify the audited worktree.** No engine change is in scope; nothing in `packages/engine` is edited.
>
> **Where you run:** web implementation and tests in the cloud per DECISIONS §28; Apple builds and gates g–l on the owner's Mac, one simulator at a time, all shut down afterwards. The full privacy dictionary/ref/history checks are planner-local. **Never open `~/Downloads`, any `*.names.local.ts` file, or any `rota-backup-*.json` file, in any run.** All directory fixtures are invented data: never copy a real hospital's numbers into a test, fixture, screenshot or report. This planning session read the repository only and writes this file outside git.
>
> **Scope:** exact files are listed below. 230a adds the data model, schema bump, backup inclusion and the web list/search/edit UI. 230b adds Excel/CSV/paste import with repeated-pair column detection. 230c adds the Apple screen via the core. Photo import is **designed here but built later as 230d, after plan 208's machinery merges** (see Contract §5). X2 (on call now) and X3a (directory file sharing) are **design-only hooks** in this plan; X3b (any server or live cross-hospital sharing) is **explicitly out of scope** and waits on an owner decision. No new dependencies, fonts, tokens, mark, shell redesign, accounts, server, paging or messaging.

**Read first:** the outside-git `../_research/2026-10-12/REPORT.md` Part C (lines 273–318: existing approaches, publication reality, verification, privacy and the recommendation list) and its import-table row "Phone-list columns" (line 170); `../_research/2026-10-12/ROADMAP-every-specialty.md` (X1–X3b table and safety rules); `plans/215-slot-staffing-counts.md` (the format and rigour this plan copies); `CONTEXT.md`, `docs/spec.md` (§1 product, §2 departments, §7 outputs and data, §10 later), `plans/DECISIONS.md` (particularly §22 identifiers, §26 Arabic, §28 where builders run, §44 shared ops, §45/§48 bundle budget, §55 plan 215 status), `plans/README.md`, `plans/005-import-doctors.md`, `plans/208-apple-photo-scan-import.md`.

## Drift check

Audited 2026-10-12: branch `phase-2`, HEAD `9ea8548` ("Merge plan 206b: Apple setup part 2…"), clean tree; 215a is merged (`2c2c7f8`) but **215b is not** (status rows `plans/README.md:116–117`). References below are relative to `/Users/faisal/Rota app/.claude/worktrees/rota-phases-2-3-c8c533`. Use current source, not this audit's offsets, if they disagree.

Run these real greps, not a HEAD-only assertion, before each run:

```sh
test "$(git branch --show-current)" = plan/230a-extensions-directory   # or 230b/230c branch
git status --short
rg -n -F 'export const SCHEMA_VERSION = 2' apps/web/src/state/types.ts
rg -n -F 'static let schemaVersion = 2' apple/Evenrota/Store/DocumentStore.swift
rg -n -F "const STORAGE_KEY = 'rota:state'" apps/web/src/state/persistence.ts
rg -n -F "app: 'rota'" apps/web/src/state/backup.ts
rg -n -F 'export function migrate(' apps/web/src/state/persistence.ts
rg -n -F 'export const CORE_KINDS' apple/core/protocol.ts
rg -n -F 'const navItems' apps/web/src/App.tsx
rg -n -F "'nav.compare'" apps/web/src/i18n/en.ts
test -f apple/core/setup.ts
! rg -n 'hospitalId|HospitalRecord|DirectoryEntry' apps/web/src/state apps/web/src/import apple/core \
  -g '*.{ts,tsx}' -g '!*.names.local.ts'
```

(The word "hospital" already appears in an unrelated comment, `apps/web/src/state/types.ts:36`; the assertion pins the feature's identifiers, not the English word.)

**Schema number is merge-order dependent.** At this base the constant is 2 (`apps/web/src/state/types.ts:8`, `apple/Evenrota/Store/DocumentStore.swift:40`). Written but unmerged plans own 3 (215b, `plans/README.md:117`), 4 (216b, `plans/README.md:118`) and 5 (218, per the roadmap sequence). **230 takes 6 only if 215b, 216b and 218 have merged first; otherwise it takes the next free number in actual merge order, and both constants plus every golden move together.** The planner states the number in the run assignment; a builder finding a different constant at BASE stops and asks (see STOP conditions). If the greps above fail because 215b/216/218 already merged, re-anchor every schema assertion to the current constant before starting.

## Why

The owner's idea (roadmap X1): a hospital phone-extension directory for services — kitchen, IT, maintenance, lab, pharmacy, switchboard, radiology — filled in by hand or from pictures of printed lists, so that **everyone in the hospital**, not only rota Schedulers, has a reason to install the app. Research Part C recommends exactly this first step: "Build Extensions first as a hospital-owned, private bilingual directory, populated manually or through reviewed photo/Excel import" (`REPORT.md:316–318`), and records the market gap (Accurx Switch closed outside the UK on 3 Oct 2026, `REPORT.md:284`) — while warning that crowd input "does not imply every number was verified by the hospital" (`REPORT.md:292–296`).

Nothing in the app today stores this. The state is departments only (`apps/web/src/state/types.ts:12–18`), each with its own completely separate Doctors (`docs/spec.md` §2), and the doctor importer deliberately treats phone as a *person* attribute (`apps/web/src/features/import-doctors/model.ts:23–29`). A kitchen extension is not a Doctor and must never become one (`REPORT.md:170`).

Why three runs: 230a changes the persisted shape both platforms read (a schema bump that must be coordinated with Apple, as §55 required for 215b) and adds the manual UI — that is one bounded, reviewable checkpoint. 230b is a self-contained import pipeline with its own review screen and its own "never staff" regressions. 230c is Apple-only. Combining them would hide an import defect behind passing UI tests and would couple a schema bump to unbuilt Apple screens.

## Contract to implement

### 1. The data model: a Hospital is a new top-level entity

**Decision: `hospitals` is a new top-level array on `AppState`, and each `DepartmentRecord` grows an optional `hospitalId`.** Justification:

- **Ownership is hospital-wide, not departmental.** The switchboard, kitchen and lab serve every department of one hospital; the roadmap's stated aim is hospital-wide installation. Research recommends a "private hospital workspace" whose directory is hospital-owned (`REPORT.md:305`, `:316`). Attaching entries to a department would duplicate the directory once per department with no way to keep copies equal (the app is local-first: no server, no sync; `docs/spec.md` §1).
- **Departments stay exactly as separate as the spec demands.** `docs/spec.md` §2 ("A user can have several Departments. Each one's list of Doctors is completely separate") is preserved: `hospitalId` is an optional link, not a container; a department without one simply sees no directory, and two hospitals' directories are as separate as two departments' doctors (mirroring `REPORT.md:304` on multiple memberships).
- **The X3a sharing unit is a hospital's file**, and X2's fallback is the hospital switchboard; both need a hospital-scoped object to exist later without a second migration.
- **The engine never learns about it.** Hospitals are app state, not rota input; no `packages/engine` file changes, so no engine regression surface and no Apple reference-output churn.

```ts
// apps/web/src/state/types.ts (new types; no engine import needed)
export interface HospitalRecord {
  id: string;
  name: string;                 // e.g. "Dammam Medical Complex" (invented examples only)
  /** Optional Arabic name of the hospital, searched and displayed, never required. */
  nameAr?: string;
  entries: DirectoryEntry[];
}

export type ContactType = 'extension' | 'direct' | 'switchboard' | 'pager';
export type EntryStatus = 'suggested' | 'confirmed' | 'retired';
export type EntryProvenance = 'manual' | 'excel' | 'photo';

export interface DirectoryEntry {
  id: string;
  /** Canonical service name in English, e.g. "Kitchen". */
  service: string;
  /** Canonical Arabic name, e.g. "المطبخ"; optional, searched like the English one. */
  serviceAr?: string;
  /** Extra aliases in either language a search should also match ("Catering", "التموين"). */
  aliases?: string[];
  contactType: ContactType;
  /** Exact digits as dialled, leading zeros kept: "0123" ≠ "123". Never re-formatted on save. */
  number: string;
  /** How to reach it: "internal only", "dial 9 first", the outside line it sits behind. Free text. */
  diallingContext?: string;
  /** Free-text hours, e.g. "Sun–Thu 07:00–15:00". Not parsed in X1. */
  hours?: string;
  notes?: string;
  provenance: EntryProvenance;
  /** "Checked on": the last date a person confirmed the number. Set only by an explicit action. */
  verifiedAt?: string;          // ISODate
  /** When the entry should be re-checked; shown as "review overdue" when past. */
  reviewDue?: string;           // ISODate
  status: EntryStatus;
}
```

Rules:

- **There is no `mobile` contact type.** Personal mobiles are out by design (`REPORT.md:304–314`; roadmap safety rules). A `Doctor`'s existing optional `phone` (`packages/engine/src/types.ts:48,55`) is never copied into a directory entry.
- **Numbers are exact.** Save normalises only digit family and separators, reusing `normalisePhone` (`apps/web/src/import/names.ts:40–50`), which keeps a leading `+`, keeps leading zeros and explicitly "does not guess a missing leading zero". No padding, no prefixing: "Never infer that a five-digit extension is externally reachable by adding a hospital prefix" (`REPORT.md:290`).
- **`status` lifecycle:** `suggested` (an unverified suggestion — imported or typed but never checked) → `confirmed` (a person has checked it) → `retired` (kept for history and re-review, never offered as a top result). There is **no "hospital approved" state in X1**: this app is one user's local directory, and research is explicit that contributor confirmation is not hospital authorisation (`REPORT.md:292–296`). The UI must never render a `suggested` entry with wording that implies institutional approval.
- **`verifiedAt`/`reviewDue` are dates, never timestamps**, so they are time-zone-safe by construction (contrast the inputs' ISO-instant `createdAt`, DECISIONS §51(ii)). Confirming an entry sets `verifiedAt` to today and, if the user accepts the default, `reviewDue` = today + 12 months (a plain constant, editable per entry; see open questions).
- Validation is strict: a malformed entry (missing `id`/`service`/`number`, unknown `contactType`/`status`, empty-digit `number`) refuses load/restore with nothing written — the same refusal shape 215b mandates for a malformed count. Malformed entries are never silently dropped or defaulted: a dropped number is data loss, and an old reader must refuse rather than guess (the `parseBackup` principle, `apps/web/src/state/backup.ts:29–38`).

### 2. The web UI (230a)

- A new route `extensions` (`apps/web/src/routes.tsx:29–37` is the route table) and nav item after Compare (`apps/web/src/App.tsx:30–37`; label key `nav.extensions` beside `apps/web/src/i18n/en.ts:43–49`). The page works with **no hospital yet**: a functional empty state (one sentence of purpose, "Add hospital" and "Add entry by hand" buttons) — not a marketing skeleton; the owner's anti-slop law applies.
- **Searchable list.** One search box matching, after `asciiDigits` + case/space normalisation (`apps/web/src/import/names.ts:35–38`, the `unitNameKey` recipe of DECISIONS §46): service, `serviceAr`, every alias, and the number in **both Arabic digit families** (٠١٢٣ and ۰۱۲۳ find "0123"). Searching "مطبخ" finds the Kitchen; searching "123" finds "١٢٣".
- **Digits never reverse in RTL.** The number is rendered inside a bidi-isolated element (`<bdi>` or `unicode-bidi: isolate`), the table uses the app's logical CSS (enforced by `lint:rtl`), and the `?dir=rtl` e2e walk asserts the rendered order of a mixed Arabic-name + digits row. This is a roadmap safety rule, not a nicety.
- **Tap to call.** `direct`, `switchboard` and `pager` entries render a `tel:` link using the stored digits exactly. An `extension` renders the number as selectable text with a **copy** action, not a `tel:` link: a mobile cannot dial an internal extension, and pretending otherwise invents reachability. Nothing ever synthesises a diallable number from an extension plus a prefix.
- **Add / edit / retire** through a dialog built from the existing Field/Select/Checkbox/Button primitives (the Slot form's set, `apps/web/src/features/setup/SlotForm.tsx:4–5`), including bilingual service names, type, dialling context, hours, notes, status transitions and "Mark checked" (sets `verifiedAt`/`reviewDue`). Retiring hides an entry from default results but keeps it; retired entries stay searchable behind a filter so history is never rewritten.
- Every status is visible as plain text in the existing table hierarchy ("Unverified suggestion", "Confirmed", "Retired"; "Review overdue since …" when `reviewDue` is past). No decorative pill/badge system (the anti-slop law; the empty-Slot badge precedent is a *state* signal, not a metadata style, DECISIONS §48).
- All new strings go through `t()` (`apps/web/src/i18n/en.ts`); English UI now, Arabic translation later per §26 — the data (aliases, hospital names) is bilingual from day one.

### 3. Import (230b): Excel/CSV/paste with column-detection review

- Reuse the shared readers unchanged: `readTableFile` (.csv/.txt/.xlsx, ExcelJS lazy, `apps/web/src/import/table.ts:21–37`) and `readPastedText` (`apps/web/src/import/table.ts:39`). No new dependency.
- **New pure detector** `apps/web/src/import/directory/detect.ts`, modelled on the doctor import's `detectColumns` (`apps/web/src/features/import-doctors/model.ts:23–42`) but with one decisive difference: the doctor importer records only the **first** column per field (`found[field] === undefined`, `model.ts:35`), so a printed list's repeated side-by-side `Department | Extension | Department | Extension` pairs would lose every later pair. The directory detector returns **a list of pairs**: `pairs: { service: number; number: number }[]`, each pair a (service-column, number-column) couple, plus optional singleton columns (hours, notes, a type column distinguishing extension/direct/pager). Header synonyms cover both languages — service: `department, service, section, الوحدة, القسم, الخدمة`; number: `ext, extension, no, number, direct, pager, التحويلة, الرقم, رقم التحويلة, البيجر, المقسم` — the exact synonym list is settled in review with the planner (open question 3; invented only).
- **Review before anything is saved** (spec §2: every import ends on a review screen). The screen shows the detected pairs, lets the user re-assign any column, lists every row with its extracted service (EN/AR captured as aliases when two language columns pair the same numbers), a guessed `contactType` from the column header, and problems: blank/dash marker cells counted and skipped (the `isMarkerCell` philosophy, `apps/web/src/import/names.ts:59–66`), duplicate service+number within the file unticked, same service with a different number kept for the user's decision (kitchen main vs satellite), and a digit-family note when a number was stored in Arabic digits.
- **It must never import contacts as staff.** Structural guarantee, not a promise: the wizard's Confirm calls a new pure `applyDirectoryImport(hospital, rows, deps)` that writes only `hospitals`; it never touches a `DepartmentRecord`, and the doctor importer's `applyDoctorImport` (`apps/web/src/features/import-doctors/apply.ts:32`) is never in its import graph. Two regression tests pin it: (a) importing a directory-shaped file changes no department's `doctors`; (b) importing a Name/Grade/Phone-shaped file through the directory wizard adds zero entries and shows the "no service/number pairs found" refusal. The review screen counts **services**, never "doctors" or "people".
- Imported rows land as `status: 'suggested'`, `provenance: 'excel'` (paste shares it), so an unverified spreadsheet is never presented as checked.
- Re-importing the same list is a reviewed diff (tick/untick per row against the existing hospital), not a second copy — the doctor import's in-file duplicate lesson (plan 206y step 2, `plans/README.md:108`) applied from the start.

### 4. Backup/restore inclusion and the schema bump (230a)

- The directory rides the existing whole-state backup automatically once it is part of `AppState`: `serialiseBackup` writes the entire state (`apps/web/src/state/backup.ts:27`), and publish/manual backups need no change. Backup identity is untouched: `rota:state`, `app: 'rota'`, `rota-backup-*` (DECISIONS §22; `apps/web/src/state/persistence.ts:18`, `backup.ts:27,17`).
- **Schema bump, both platforms in the same run (230a):** web `SCHEMA_VERSION` (`apps/web/src/state/types.ts:8`) and Apple `DocumentStore.schemaVersion` (`apple/Evenrota/Store/DocumentStore.swift:40`) move together to the next free number (6 at today's writing; see Drift check). A bump is *required*, not optional: `migrate()` rebuilds `AppState` field-by-field (`apps/web/src/state/persistence.ts:181–198`), so an older build opening a state that contains `hospitals` would silently drop the whole directory — the exact silent-drop the future-version guards exist to prevent (`backup.ts:29–38`, `persistence.ts:204–210`). Optional-field escape hatches (the `pendingKinds` route of §50(iii)) work only when an older reader can safely *ignore* the data; a user's directory is not ignorable. Migration N−1 → N: `hospitals` absent → `[]`; present → validated strictly, malformed → refuse with nothing written. Older readers reject the new backups through their existing outer/inner version checks (`backup.ts:39–46`); prove it with a frozen old-reader harness exactly as 215b does, and move the Apple future-version golden to N+1 (`apple/scripts/make-backup-goldens.mts` family, 215b's pattern). No stored identifier changes (§22).
- Apple's empty document and setup goldens regenerate against the new constant (the `make-setup-goldens.mts --check` step, header `apple/scripts/make-setup-goldens.mts:18–24`; 215b's pattern for 3).

### 5. Apple (230c): list and search via the core

- Directory edits become **shared pure operations** per DECISIONS §44: a locale-free `apps/web/src/features/directory/ops.ts` (no `t()`, no DOM/React/clock — avoiding the §50(iv) trap that still afflicts setup `ops.ts`), taking `OpDeps`-shaped injectable ids/today and returning new records without mutation. The web components call it; `apple/core` exposes it as new core kinds alongside the setup kinds (`apple/core/protocol.ts:15–27`, the `SETUP_KINDS` pattern of `apple/core/setup.ts:38–67`): `directoryHospitalUpsert`, `directoryEntryUpsert`, `directoryEntryRetire`, `directoryMarkChecked`, and a read-only `directorySearch` so Swift never re-implements the bilingual normalisation (bidi and `tel:` stay Swift-side presentation).
- Swift collects input and displays results only (ADR 0002 / §44): one `ExtensionsView` with list, search field, and the same add/edit/retire dialogs, following the setup screens' established patterns. Store/save flows through `DocumentStore` exactly as setup does; no second JSON rebuild, no new schema of its own.
- **Photo import is 230d, later, on plan 208's machinery** (`plans/README.md:111`: Vision `RecognizeDocumentsRequest` → the web's `PdfPage` boxes → core parsing → review). When 208 is merged, 230d reuses its document camera and recognition pipeline but feeds a *directory* extractor into 230b's review screen: rows are staged suggestions (`provenance: 'photo'`, `status: 'suggested'`), each shown beside its source text for row-by-row confirmation; **extraction may abstain** (a low-confidence cell stays empty and flagged, never guessed) and **never invents a digit** (roadmap safety rules; `REPORT.md:179`, acceptance requirement 8). The image is not retained after the session and is never sent anywhere (on-device only, `docs/spec.md` §1; `REPORT.md:306`).

### 6. X2 hook (design only, no code in 230)

"Surgery on call now": for a department's Slot, resolve today's on-call team from the **published** rota — the latest `revisions` entry of the covering month (`apps/web/src/state/types.ts:66–76`), each Call checked against its Slot's Call Hours window at the query instant — and, when the rota is absent, stale or the window has no holder, fall back to the hospital's **switchboard** entry (the `switchboard`-typed confirmed entry of the department's `hospitalId`). Design constraints recorded now so X1 does not preclude it: resolution is a pure read-time selector over existing state (no denormalised copy); it returns *people from the rota* but **dials the switchboard**, never a doctor's `phone`, unless a future owner decision opts in; several Calls today must be handled as a team (215b's list semantics) once staffing counts merge; and the fallback entry's own `verifiedAt` is shown so a stale switchboard number is visible. Implementation belongs to its own plan after 215b.

### 7. X3a hook (design only, no code in 230)

Share one hospital's directory as a file (AirDrop/WhatsApp/email; no server): export writes `evenrota-extensions-<hospital>-YYYY-MM-DD.json`, envelope `{ app: 'rota', kind: 'extensions-directory', directorySchema: 1, exportedAt, hospital: { name, nameAr }, entries }` — a **directory file version independent of the state schema**, so a shared file outlives app schema bumps. Importing one is a reviewed diff against the existing hospital (added / changed / would-retire, per entry, tickable), never a blind merge; imported entries keep their `provenance` and land as `suggested` unless the receiver explicitly confirms. The file carries service contacts only — never doctors, rotas, or backups — and a `tel:`-diallable direct number only if the sender included it. No cross-hospital federation, no moderation: that is X3b and needs an owner decision plus a server (`ROADMAP-every-specialty.md` X3b row).

### 8. Explicitly out of scope

- **X3b in any form:** no server, accounts, moderation, live cross-hospital sharing, or crowd-sourced contribution flow (`ROADMAP-every-specialty.md` X3b; `REPORT.md:312`). Waits on an owner decision.
- Personal mobiles, messaging, paging acknowledgement or clinical communication ("a tap-to-call action and a push notification are not equivalent services", `REPORT.md:314`).
- Multi-curator permissions, audit trails or "hospital approved" publication states (`REPORT.md:308–309` assume accounts; one-user local-first for now).
- Arabic *UI translation* (§26: after the first Apple release; aliases and hospital names are bilingual data now).
- Engine changes of any kind; PDF/image directory export (X3a file only); printing.

## Exact source scope and evidence

Every listed existing source file is a permitted edit at the cited anchor. **Verify-only** files are intentionally not edits. New files have no pre-existing lines. All test/fixture scope is enumerated in Tests.

### 230a source files

| File:line | Change |
|---|---|
| `apps/web/src/state/types.ts:8,12–18,82–116` | Schema bump; `AppState.hospitals`; `DepartmentRecord.hospitalId?`; the directory types above. |
| **new** `apps/web/src/features/directory/ops.ts` | Pure hospital/entry operations (create/rename hospital, upsert/retire/mark-checked entry, search normalisation), locale-free, injectable deps. |
| **new** `apps/web/src/features/directory/search.ts` | Pure bilingual search/normalisation (`asciiDigits`-based key, RTL-safe display helpers). |
| `apps/web/src/state/persistence.ts:181–198` | `migrate()` carries and strictly validates `hospitals`; refuse malformed; absent → `[]`. |
| `apps/web/src/state/backup.ts:27,39–46` | Comment the schema-N envelope semantics; future-version guard already general — no logic change. |
| `apps/web/src/state/factory.ts:24–48` | Optional `hospitalId` defaulting rules (absent, never injected). |
| `apps/web/src/state/store.ts:28–34` (the action interface) | `addHospital`/`updateHospital` mirroring `addDepartment`/`updateRecord`; no new storage key. |
| **new** `apps/web/src/pages/ExtensionsPage.tsx` | List, search, hospital switcher, empty state, add/edit/retire dialog, `tel:`/copy actions. |
| `apps/web/src/routes.tsx:29–37` | `extensions` route. |
| `apps/web/src/App.tsx:30–37` | Nav item (existing icon vocabulary from `lucide-react`, `App.tsx:2`). |
| `apps/web/src/i18n/en.ts:43–49` + string sections | `nav.extensions` and all directory strings via `t()`. |
| `apple/Evenrota/Store/DocumentStore.swift:39–41,83` (schema constant/guard) | Schema N in the same run; empty-document bytes via the core migrate. |
| `apple/Evenrota/Store/BackupFile.swift:44–45,82` (version write and outer guard) | Version comment and guard parity; no separate Swift migration. |
| `apple/scripts/make-backup-goldens.mts:12–16` (future-version fixture, currently `backup-v3.json`) | Future fixture becomes N+1; add a valid schema-N directory backup fixture. |
| `apple/scripts/make-setup-goldens.mts:18–24` (the `--check` contract) | Regenerate against the new constant. |
| `plans/README.md` (register, after line 118) and `plans/DECISIONS.md` (append next free §) | Register all runs; record the hospital-entity and schema decisions. |
| **new** `plans/reports/230a.md` | P23 report, gates, mutation evidence. |

**Verify only:** `packages/engine/**` (no edit, whole tree); `apps/web/src/import/table.ts`; `apple/core/*` until 230c; `apps/web/src/features/import-doctors/*`.

### 230b source files

| File:line | Change |
|---|---|
| **new** `apps/web/src/import/directory/detect.ts` | Pure repeated-pair column detection + singleton columns + bilingual synonyms. |
| **new** `apps/web/src/import/directory/rows.ts` | Pure row extraction: markers skipped with counts, in-file duplicates unticked, digit-family notes, EN/AR alias pairing. |
| `apps/web/src/features/directory/ops.ts` (230a's new file) | Add `applyDirectoryImport(hospital, rows, deps)` — writes hospitals only. |
| **new** `apps/web/src/features/directory/ImportDirectoryDialog.tsx` | Wizard: file/paste → detected pairs → review rows → confirm. Mirrors `ImportDoctorsDialog.tsx` structure (`apps/web/src/features/import-doctors/ImportDoctorsDialog.tsx`, 300 lines, cited as the pattern). |
| `apps/web/src/pages/ExtensionsPage.tsx` (230a's new file) | "Import" entry point and post-import summary. |
| `apps/web/src/i18n/en.ts` | Import strings via `t()`. |
| **new** `plans/reports/230b.md` | P23 report. |

**Verify only:** `apps/web/src/import/table.ts:21–49` (used unchanged); `apps/web/src/import/names.ts` (used unchanged); `apps/web/src/features/import-doctors/**` (the never-staff regression reads it, never edits it).

### 230c source files

| File:line | Change |
|---|---|
| **new** `apple/core/directory.ts` | Core kinds wrapping `features/directory/ops.ts` (the `apple/core/setup.ts:38–67` Deps/idsUsed pattern). |
| `apple/core/protocol.ts:15–27` | Add the directory kinds to `CORE_KINDS`. |
| `apple/core/entry.ts:38–46` (the kind dispatch) | Route the new kinds. |
| **new** `apple/Evenrota/Views/ExtensionsView.swift` (+ form views) | List, search, add/edit/retire via the core; `tel:`/copy semantics per contact type; bidi-isolated digits. |
| `apple/Evenrota` navigation/shell files (as plan 206's screens were added) | Tab/nav entry; follows the existing shell. |
| `apple/EvenrotaTests/` (+ UI tests, enumerated in Tests) | Directory tests and parity goldens vs the web ops. |
| **new** `plans/reports/230c.md` | P23 report, gates g–l. |

**Verify only:** `apple/core/setup.ts` (pattern reference); `apple/core/canonical.ts` (engine references untouched — no engine change, so the three reference goldens stay byte-identical).

## Steps

### 230a — the directory, the schema, and the manual UI

1. **Freeze the current contract.** Capture a BASE-produced golden of `migrate()` round-tripping the current schema state and of a backup export/parse cycle (invented department only), plus the three untouched Apple reference hashes. Record the current `SCHEMA_VERSION` from both platforms. No product file changes yet.
2. **Types and migration.** Add the directory types, `hospitals`, `hospitalId`, the strict validator, and `migrate()` handling; bump both schema constants to N. Add the frozen old-reader rejection harness (schema N−1 reader refuses an N backup and an N IndexedDB document, nothing written; new reader accepts 1..N, refuses N+1, including mismatched outer/inner). Regenerate the schema-dependent Apple goldens; keep legacy source backups and all engine reference fixtures unchanged.
3. **Pure ops and search.** Implement `ops.ts`/`search.ts` with unit tests for every operation and the bilingual normalisation matrix (EN, AR, mixed, both digit families, leading zeros, `+`). No UI yet.
4. **UI.** Route, nav, page, dialogs, `tel:`/copy, status/overdue text, `t()` strings. Empty state with real actions only. Bidi isolation for digits; `lint:rtl` clean.
5. **Tests, gates, report.** Full web gates (below), the `?dir=rtl` walk, axe light/dark on the new page, mutation checks, `plans/reports/230a.md`. Register the run; append the DECISIONS entry (hospital entity, schema number, privacy rules). Stop for planner verification.

### 230b — import

1. **Detector.** `detect.ts` with the repeated-pair algorithm; unit tests: side-by-side repeated pairs (2, 3 pairs), one pair, no header (first two columns proposed), bilingual headers, type/hours/notes singletons, a Name/Grade/Phone sheet proposing **zero** pairs.
2. **Rows.** `rows.ts` extraction and review model; marker/duplicate/digit-family problems; nothing saved.
3. **Apply + wizard.** `applyDirectoryImport` and the dialog; confirm writes only `hospitals`; re-import produces a reviewed diff. The two never-staff regressions run in CI.
4. **Tests, gates, report.** Real Excel and CSV round trips (generated invented files; Excel write via the existing export stack is not needed — build fixtures with ExcelJS directly in tests), paste path, gates, `plans/reports/230b.md`.

### 230c — Apple

1. **Core kinds.** `directory.ts`, protocol entries, dispatch; Node goldens proving the web ops and the core write identical bytes (the `make-setup-goldens.mts` parity pattern).
2. **Screen.** `ExtensionsView` and forms via the core; navigation entry; `tel:`/copy per type; RTL-safe digits.
3. **Apple gates g–l on the owner's Mac** (§28): build both schema readers with no new warnings; storage/backup/reference/setup parity plus new DirectoryTests on iPhone/iPad pairs; layout on SE3/17 Pro Max/iPad portrait/landscape; accessibility dark/AX5; offline core test; no-network resource log. Report and stop.

### 230d — photo import (not scheduled; design recorded for plan 208's machinery)

After 207/208 merge: Vision document camera → recognition boxes → directory extractor (service/number grid heuristics with **abstain** on low confidence) → 230b's review screen → apply as `photo`/`suggested`. On-device only; image discarded after the session; never invents a digit; rows shown beside source text. Its contract is written when its base exists; this plan records only the invariants above so 208 does not foreclose them.

## Tests and gates

### Exact test/fixture scope

**230a:** new `apps/web/src/features/directory/ops.test.ts`, `search.test.ts`, `apps/web/src/pages/ExtensionsPage.test.tsx`, `apps/web/src/state/directory-migration.test.ts`; extend `apps/web/src/state/persistence.test.ts` and `backup.test.ts` with schema-N/old-reader/future-version cases (existing assertions stay); new `apps/web/e2e/extensions.spec.ts` (manual journey + `?dir=rtl` + axe light/dark); Apple: new `apple/EvenrotaTests/DirectoryTests.swift`, `Fixtures/fixture-directory.json`, generated `backup-v{N}-directory.json` + parsed/exported goldens, future fixture `backup-v{N+1}.json`; `BackupFileTests`/`DocumentStoreTests` version cases extended. Existing engine, setup, import and reference fixtures are read-only inputs.

**230b:** new `apps/web/src/import/directory/detect.test.ts`, `rows.test.ts`, `apps/web/src/features/directory/ImportDirectoryDialog.test.tsx`; extend `ops.test.ts` with `applyDirectoryImport`; e2e `extensions-import.spec.ts` (file upload via generated fixture, review edits, confirm, never-staff assertion against the department). No real files; every fixture invented.

**230c:** new `apple/EvenrotaTests/DirectoryParityTests.swift` (web-ops vs core bytes), `apple/EvenrotaUITests/ExtensionsUITests.swift`; golden additions under `apple/EvenrotaTests/Fixtures/` per the storage scripts. No new binaries committed.

### Required cases

Bilingual search matrix (EN↔AR aliases, both digit families, leading zeros, `+`, punctuation); digits never reverse in RTL (asserted substring order, not screenshots only); status transitions incl. retire→re-review; `verifiedAt`/`reviewDue` display and overdue; `tel:` per type and copy for extensions; no mobile type exists (type exhaustiveness test); malformed entry refusal (each field) with no write; schema old/new/future/corrupt/mismatched; empty `hospitals` round-trip; department without `hospitalId` sees no directory; repeated pairs 1/2/3; bilingual headers; no-pair refusal of a staff-shaped sheet; markers counted and skipped; in-file duplicates unticked; re-import diff; imported rows are `suggested`/`excel`; Apple parity bytes for every op; offline/no-network core search.

### Gates

Standard P23 gates a–f and m–n for 230a/230b (web, cloud), g–l for 230c (owner's Mac, §28). Specifics:

- **a removal/zero:** delete the last entry, delete a hospital (confirm dialog: removes the directory and unlinks its departments, never deletes departments), retire/unretire, empty search results.
- **b Arabic:** Arabic service names/aliases in list, search, edit, import, backup round trip; `?dir=rtl` full walk with digit-order assertions; both digit families everywhere.
- **c time zones:** `verifiedAt`/`reviewDue` are dates — run the new suites under `TZ=America/New_York` and `TZ=Asia/Riyadh` and require identical bytes; overdue boundary at local midnight tested with an injected `today`.
- **d web build:** before/after raw+gzip main and chunks; STOP at main growth >5 kB gzip or any new chunk >50 kB gzip (§45/§48); the directory page is small and must not pull ExcelJS into the main chunk (import dialog loads readers lazily, as `table.ts:25–32` already does).
- **e real files:** **N/A by design** — the directory has no real inputs yet and this plan forbids real numbers in fixtures; the planner records the N/A explicitly rather than inventing a substitute gate.
- **f privacy:** `check:privacy`, `--ref`, `--history` planner-local, 0 hits; no real hospital names/numbers anywhere in tracked files; screenshots in reports use invented data only.
- **m tokens:** `tokens:check` unchanged. **n axe:** new page/dialog/import review light/dark/RTL, 0 violations.

```sh
npm run typecheck
npm test
TZ=America/New_York npm test -w @rota/web
TZ=Asia/Riyadh npm test -w @rota/web
npm run lint:rtl -w @rota/web
npm run build -w @rota/web
npm run tokens:check
npm run e2e -w @rota/web
npm run check:privacy
```

(Engine suites run unmodified as a no-change proof; the three Apple reference outputs must stay byte-identical through all runs.)

## Done criteria

- **230a:** schema N live on web and Apple together; directory CRUD/search works bilingually; digits never reverse in RTL (tested); backups include the directory; old readers refuse new backups and nothing is silently dropped; engine and reference outputs byte-identical.
- **230b:** repeated-pair import with reviewed confirmation; imported entries always `suggested`; the two never-staff regressions pass; re-import is a diff.
- **230c:** Apple list/search/edit via the core with parity goldens; gates g–l reported with device/OS or reasoned N/A.
- All gates report actual pass, planner-local/cloud, or reasoned N/A — never a blanket assertion; P23 reports and assumption searches complete; no new dependency, token, font or mark change; source scope exactly matched.
- **Mutation checks (restore each afterwards):** (1) strip leading zeros on save → leading-zero test fails; (2) drop the `<bdi>` isolation → RTL digit-order test fails; (3) make an old reader accept schema N → frozen old-reader harness fails; (4) let the directory wizard call `applyDoctorImport` or write `departments` → never-staff regression fails; (5) default a `suggested` import to `confirmed` → provenance/status test fails; (6) take only the first detected pair → repeated-pair test fails; (7) pad or prefix an extension into a `tel:` link → tel-per-type test fails.

## STOP conditions

- Any drift-check grep fails, or the schema constant at BASE is not what the planner's assignment stated (another schema-owning plan merged first): stop with the observed number and re-anchored scope proposal.
- 215b, 216b or 218 merge mid-run in a way that touches `migrate()`, backup goldens or `AppState`: stop for a refreshed scope, as §55 required of 215b against 206b.
- Any requirement would need an engine change, a new dependency, a server, an account, a personal-mobile field, or sending a photo/image anywhere off-device.
- A digit could not be preserved exactly through save/search/import/backup on any path: do not "clean it up"; stop and report.
- Gate d budget exceeded (§48), or the import wizard would need ExcelJS eagerly in the main chunk.
- The owner's answers to open questions 1–3 (hospital entity, review interval, synonym list) have not reached the planner when 230a is assigned: the planner resolves them first — the builder never guesses a data-model choice of this size.

## Planner decisions (2026-10-12, binding on all runs)

The planner (Opus) reviewed this draft against phase-2 `9ea8548`.

- **1. Hospital entity: accepted.** The planner makes this call; it is technical and reversible before 230a merges. The owner will be told and may overrule it before assignment.
- **2. Schema: plan 217's ruling S applies.** Take the next free number on phase-2 when the builder starts, as one incremental `migrate()` step. **230a depends only on 215b being merged**, not on 216b or 218. Whichever plan merges first takes the next number.
- **3. Synonyms.** The number column's `الجوال المستشفى` is removed: it is ungrammatical, and it names a mobile, which this plan excludes. It is replaced by `رقم التحويلة, البيجر, المقسم`. The builder ships the list and the owner, a native Arabic speaker, checks it in review. Review interval: 12 months by default, editable per entry. Accepted.
- **4. Switchboard: accepted as a nudge.** If a hospital has no confirmed switchboard entry, one line of plain text says so, with an "Add switchboard" action. Never forced.
- **5. Photo (230d)** stays unscheduled until 208 merges. Accepted.
- **6. X3b stays parked** until the owner decides about a server.

## Planner notes and open questions

1. **Hospital entity (needs owner confirmation before 230a is assigned).** This plan makes Hospital a new top-level entity with an optional per-department `hospitalId`. The alternative — directory inside each `DepartmentRecord` — is smaller today but duplicates the directory per department with no sync path in a local-first app, and forces a second migration when X3a needs a hospital-scoped file. Recommend the new entity; the owner should confirm, because it is the first app-level entity besides departments.
2. **Schema number.** 6, *if* 215b (3), 216b (4) and 218 (5) merge first (`plans/README.md:117–118`; roadmap sequence). Otherwise the next free number in merge order; the planner states it per run and the drift check enforces it. Arguing for optional fields instead was considered and rejected (Contract §4): `migrate()` rebuilds `AppState` field-by-field (`persistence.ts:181–198`), so an optional top-level `hospitals` is silently dropped by older builds — silent directory loss.
3. **Synonym lists for import headers** (both languages) and the **default review interval** (draft: 12 months) are planner-settled at assignment with the owner's input; the Arabic synonyms should be checked by a native Arabic speaker before 230b ships (invented placeholders until then).
4. **Switchboard as a first-class entry.** The X2 design assumes exactly one `switchboard`-typed confirmed entry per hospital is findable. Recommend the UI nudges (not forces) one confirmed switchboard entry when a hospital is created. Owner preference welcome.
5. **Photo import timing.** 230d is deliberately unscheduled until 207/208 merge (`plans/README.md:110–111`). If the owner wants photos before then, the planner must write 230d's contract against 208's actual merged shape, not this draft's invariants alone.
6. **X3b remains an owner decision** (server, accounts, moderation; roadmap X3b row). Nothing in this plan may be read as a step towards it.

**Design-law re-check:** this plan adds a functional, data-dense directory screen using the app's existing primitives, tokens and type hierarchy. It defines no landing page, font/palette swap, new mark, icon-tile grid, glow/gradient/glass, decorative pills, reveal-hidden content or marketing skeleton; every empty state carries real actions; contrast, RTL digit isolation, wrapped bilingual rows, axe and reduced-motion are gates, not aspirations. The builder still performs the full point-by-point rendered review and reports it; this planning session claims no browser/UI test as passed.

## Owner answers (2026-10-14)

- **Hospital entity:** "no need, leave it for the end user." Planner decision 1 stands without further owner review. Hospitals are created, named and attached to departments by the end user, and are always optional. No built-in hospital list, no required hospital, and no app-side choice on the user's behalf.
- **Arabic import synonyms:** "skip it." The native-speaker review of the synonym list is no longer a gate for 230b. The builder ships the planner-settled list from decision 3 as it is, and users can still map any header by hand in the import review.
- **X3b: declined (owner, 2026-10-14).** The directory stays inside the app on each user's device. Users keep whatever extensions they want and can share a directory as a file if they choose. No server, accounts, moderation or cross-hospital sync is planned.
- **Schema order:** 230a phase 2 takes the next free number after 218b, 219b, 222b and 217b, one at a time.
