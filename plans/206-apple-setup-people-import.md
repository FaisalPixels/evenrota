# Plan 206: Apple setup, part 1 (Department, people, residents, Attachments) and doctor import

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. The branch is `plan/206-apple-setup-1`, from `phase-2` after 206w has merged. **It runs on the owner's Mac** (§28). One simulator at a time, all shut down at the end.
>
> **Drift check:**
> ```
> test -f apps/web/src/features/setup/ops.ts && test -f apps/web/src/features/import-doctors/apply.ts && grep -q "sampleDepartmentRecord" apps/web/src/state/factory.ts && grep -q "actor DocumentStore" -r apple/Evenrota/Store && test -f apple/core/entry.ts && echo OK
> ```

## Why

Brief §3.4 item 4: the setup wizard, with doctor import from paste, CSV and Excel. Spec §2 setup steps 1–3. DECISIONS §44: every edit goes through the **shared pure operations** from plan 206w (`apps/web/src/features/setup/ops.ts`, `import-doctors/apply.ts`), called through the Apple core. Swift collects input and shows results; it never builds department JSON itself.

This plan covers steps 1–3 of the wizard (Department, Units and consultants, residents and Attachments) and doctor import. Plan 206b covers Slots and Call Hours, Rules, Opening Balance and the set-up checks.

## Steps

### Step 1: the core gains the setup operations and table reading

1. `apple/core/entry.ts` exposes these through the core protocol, each as a request kind with JSON in and JSON out:
   - every operation in `ops.ts` and `apply.ts` that steps 1–3 and the import use;
   - `newDepartmentRecord`, `sampleDepartmentRecord` and `readable()` (from 206w).

   Swift supplies the `newId` and `today` dependencies:
   - `newId` is `UUID().uuidString.lowercased()`, in the same format as `crypto.randomUUID()`;
   - `today` is the device's local calendar date, `yyyy-MM-dd`.
2. **Table reading:** expose `readTableFile` and `readPastedText` from `import/table.ts` through a thin wrapper that takes `{ name, bytes (base64) }` or a string. The wrapper builds a `File` inside the core.
   - **Smoke test first:** a tiny `.xlsx` built in code, plus a CSV, both read inside the core worker on a simulator. If ExcelJS cannot load in the core, STOP.
   - Bundle growth is expected (about 1 MB from ExcelJS and papaparse). Record the core size before and after, and keep `--splitting` off unless measured necessary.
3. **Parity tests (unit):** for a script of edits (create department; add grade, unit, consultant and resident with sessions and an Attachment; rename; remove a unit; delete a doctor; import doctors from a CSV and from an xlsx), run the same script:
   - through the core on Apple;
   - through the same operations in Node, via a committed `apple/scripts/make-setup-goldens.mts`.

   The resulting department JSON must be **byte-identical**, with ids made deterministic through an injected `newId` sequence. Keep goldens current with `--check`.

### Step 2: the setup screens, steps 1–3 (SwiftUI)

Mirror the web's wizard: a numbered stepper, "Step n of 6", and a progress indicator (plan 019). It is a sidebar list on iPad and Mac, and a pushed sequence on iPhone. Each step gets its own screen.

1. **Department:**
   - name;
   - Preset (read-only), with "Re-apply preset" behind a confirmation;
   - weekend days;
   - Training Year start month;
   - Grades: add, rename, resident flag, and remove only when unused, explaining why when blocked;
   - the Unit label (Unit, Team, Firm and the rest, from `labels.ts` through the core or the String Catalog).
2. **Units and consultants:**
   - Units: add, rename, remove (doctors in a removed Unit are cleared, through the operation);
   - consultant list and form: name, Grade, Unit, phone, OR Days (weekly pattern plus one-off dates and cancellations), and OPD Sessions (morning or afternoon, weekly plus one-off);
   - per-doctor Exceptions as the web has them;
   - delete with the web's confirmation wording.
3. **Residents:**
   - Grade, Training Level (R1–R5), phone;
   - Attachment to a consultant for "This month", "This quarter" or custom dates (`dates.ts`);
   - the inherited sessions summary (`inheritedSummary`);
   - extra sessions for one resident.

All text goes through the String Catalog, in the web's words (`en.ts`) and `CONTEXT.md` vocabulary. Every edit autosaves through plan 205's store. Phone numbers are shown as entered, normalised only for matching (gate b).

### Step 3: doctor import (paste, CSV, Excel)

The web's three stages:
1. **Source:** a paste area, plus file picking (`.csv`, `.txt`, `.xlsx`) through `fileImporter`. A sheet picker appears when there are several sheets. Errors appear inline ("{name} could not be read.").
2. **Columns:** `detectColumns` through the core; five pickers; a header-row toggle.
3. **Review:** `buildRows` through the core. Each row has include, Grade (choosing one sets high confidence), Level, phone and Unit (existing or new), plus the "Check" badge rules. Confirm is disabled when no row can be imported.

Confirm runs `applyDoctorImport` through the core. **Nothing is saved before Confirm** (spec §2).

### Step 4: tests and gates

- **Unit:**
  - core operations and table reading (step 1.2);
  - parity goldens (step 1.3);
  - **gate a:** remove every removable thing, set numbers to 0 where allowed, re-edit an existing doctor, then save, reload and compare exactly;
  - **gate b:** Arabic names, and phones in both Arabic digit families, through the forms and the import;
  - **gate c:** "This month" and "This quarter" Attachments and `today`, under New York and Riyadh. Inject the clock, or set the simulator's time zone.
- **UI:**
  - create a department and walk steps 1–3;
  - import doctors from a pasted table and from an `.xlsx` (an invented file in the test bundle);
  - the accessibility audit on every new screen, in light mode, dark mode and AX5;
  - RTL mirroring;
  - iPad landscape geometry, as in 205.
- **Gates g–l:** as in plans 204 and 205, on all four device and OS pairs.

## Done criteria

- The parity goldens are byte-identical, Apple against Node.
- ExcelJS and CSV reading work in the core.
- Steps 1–3 and import are complete, autosaving, and pass gates a–l.
- `test.sh` passes on all four pairs, with 0 warnings.
- Engine, web and design source are unchanged (206w already holds the shared operations).
- **Mutation:** break one operation's input mapping in Swift, for example drop `unitId`. The parity golden fails.

## STOP conditions

- An operation that steps 1–3 or the import need is missing from 206w's modules. Ask the planner; do not write it in Swift.
- ExcelJS cannot run in the core.
- Byte-identical parity cannot be reached.
