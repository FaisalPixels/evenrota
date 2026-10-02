# Plan 205: Apple storage and backups (web-compatible both ways)

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. The branch is `plan/205-apple-storage`, from `phase-2`. **It runs on the owner's Mac** (§28): Xcode and simulators. One simulator at a time, all shut down at the end.
>
> **Drift check:**
> ```
> test -f apple/Evenrota.xcodeproj/project.pbxproj && grep -q "actor EngineHost" -r apple/Evenrota && grep -q "func migrate" -r apple/Evenrota && grep -q "export function migrate" apps/web/src/state/persistence.ts && grep -q "export function serialiseBackup" apps/web/src/state/backup.ts && echo OK
> ```

## Why

Brief §3.1: "Backups are compatible both ways with the web app. It is the same JSON schema; the web app's `migrate()` is the reference. A department moves between the web and the Apple app by backup file." Spec §7 adds autosave, an automatic backup on every publish, manual export and import, and "the header shows when the last backup was taken".

ADR 0002: documents stay raw JSON and go through the core's `migrate()`, with **no `Codable`-only model** (a typical one kept 15 of 145 key paths). Owner decision §25: the store lives in the app container and is included in the user's own device backup.

## Step 0 (carried from plan 204, DECISIONS §42): prove iPad landscape

Before any storage work, in `EvenrotaUITests`:
1. In landscape on iPad, assert `app.windows.firstMatch.frame.width > height`.
2. For every section, assert that the main card's frame lies fully inside the window.
3. Capture screenshots with `XCUIScreen.main.screenshot()`.

If an assertion fails, it is a real layout bug: fix it in the shell, with this test failing first. If they pass, record that 204's screenshots were a capture artefact, with both kinds of screenshot in the report (outside the repo).

## Current state (verified 2026-10-02)

**The web's document** (`apps/web/src/state/persistence.ts`, `types.ts`):
- the shape is `AppState` = `{ schemaVersion (2), departments[], activeDepartmentId, lastBackupAt }`;
- the stored form adds `saveVersion`, which grows by one per save. `saveState(state, expectedVersion)` writes only if storage still holds `expectedVersion`, otherwise it throws `SaveConflictError`. This is plan 018a finding 3: two tabs never silently overwrite each other;
- `loadDocument` throws `StateVersionError` when the stored schema is newer than the app understands;
- `migrate(raw)` fills defaults, repairs dates and moves v1 to v2.

**Backups** (`backup.ts`):
- `serialiseBackup` writes `{ app: 'rota', schemaVersion, exportedAt, state }`, indented by 2;
- the file name is `rota-backup-YYYY-MM-DD-HHmm.json`, in local time;
- `parseBackup` checks `app === 'rota'`, then calls `migrate(state)`.

**Defect found while planning (web):** `parseBackup` does **not** reject a backup whose `schemaVersion` (outer or inner) is newer than the app's. A backup from a newer version would be migrated down and stamped as v2, silently dropping unknown fields. The Apple app must refuse it (this plan). The web fix is plan 205w, a small cloud plan that runs after this one.

**The Apple core (plan 204):** `EngineHost.migrate(_ state: Data)` runs the web's own `migrate()`. Golden fixtures exist in the test target: `golden-backup.json` and `golden-migrated.json`, invented data.

**Never-change identifiers (§22):** `app: 'rota'` and `rota-backup-*`.

## Scope

**In scope:**
- `apple/Evenrota/**`:
  - a new `Store/` module: document store, autosave, conflict handling, backup import and export;
  - Settings: backup and restore UI, and "last backup" in the shell header or sidebar;
- `apple/EvenrotaTests/**`, `apple/EvenrotaUITests/**`;
- `apple/core/entry.ts`, only if a pure web function needs exposing, for example `serialiseBackup`'s shape: prefer reimplementing the 4-key wrapper in Swift and testing it against the web's output;
- `plans/reports/205.md`.

**Out of scope:**
- web source (205w);
- engine source;
- product screens beyond Settings and the header indicator;
- iCloud sync (online, later).

## Steps

### Step 1: `DocumentStore` (actor), on disk

1. **Location:** `Application Support/Evenrota/state.json`, inside the app container. Not excluded from backup (§25). Prove it in a test: the resource value `isExcludedFromBackup` is false.
2. **Format:** exactly the web's stored document. It is the `AppState` raw JSON plus `saveVersion`, so a web backup's `state` and the Apple file are the same thing.
3. **Load:** read, then `EngineHost.migrate()`. A stored `schemaVersion` above 2 gives a `StateVersionError`-equivalent: the app shows the web's message (`state.versionTooNew`, with the product name, in the String Catalog) and **never overwrites** the file.
4. **Save:** compare-and-swap on `saveVersion`, exactly as the web does:
   - read the current version;
   - if it differs from the version this copy was based on, raise a conflict and write nothing;
   - otherwise write `saveVersion + 1`, **atomically** (a temp file, then `replaceItemAt` or an atomic write).

   One writer at a time (actor).
5. **Two copies:** iPad and Mac can open two windows (scenes). Each scene holds its own copy and version. A save conflict blocks the stale scene with the web's message (`state.otherTab`, reworded for windows) and offers "Save this window's copy as a backup" (the 018a addition).

   Test it with two in-process store clients (unit), and with a two-scene UI test on iPad, if the simulator supports it; otherwise justify.
6. **Crash mid-save:** a test kills the write between the temp file and the replace (inject a failure). The previous `state.json` is intact and loads. A leftover temp file is cleaned on the next launch.

### Step 2: autosave

1. The store exposes `update(_ transform: (Data) -> Data)` on raw JSON, with a debounce matching the web (about 0.4 s).
2. "Saving…" and "All changes saved" status, with the same words as the web.
3. A failed save shows a banner and never blocks the app (the web's `saveError`).

### Step 3: backups, export and import

1. **Export:**
   - builds `{ app: 'rota', schemaVersion: 2, exportedAt: ISO-8601 UTC, state }`;
   - the file is `rota-backup-YYYY-MM-DD-HHmm.json` in local time;
   - JSON indented by 2, matching `serialiseBackup` byte-for-byte for the same state and `exportedAt`. Prove it with a golden produced by the web code in Node;
   - shared through the share sheet or `fileExporter` (Files);
   - records `lastBackupAt` through the store;
   - **refuses** when the store has no data, or (for a publish backup) lacks the named department. This mirrors the web's pre-hydration guard (011 / 018a): never an empty shell.
2. **Import** (`fileImporter`, `.json`):
   - checks `app === 'rota'`;
   - **rejects** an outer or inner `schemaVersion` above 2, with a clear message;
   - runs `migrate()` through the core;
   - shows a confirmation that names the departments and the counts it will replace ("replaces everything on this device", the web's semantics);
   - only then writes, through the store's compare-and-swap.
3. **"Last backup"** appears in the shell (sidebar footer on iPad and Mac, Settings on iPhone), with the web's wording. "Stored on this device only" stays.

### Step 4: compatibility both ways (the core of this plan)

Golden files, produced by the **web code** in Node through a committed script `apple/scripts/make-backup-goldens.mts`, invented data only:
- a v1 document;
- a v2 sample department with a published month, a Revision, Pins, Leave, Arabic names and both Arabic digit families;
- a backup with unknown extra fields (a "newer web build" field inside a department);
- a v3 (future) backup.

Each must round-trip **web → Apple import → Apple export → web `parseBackup`** and come back deep-equal to the web's own `parseBackup` of the original, unknown fields included. The v3 one must be rejected.

Also **Apple → web:** a document created on Apple (the sample, via the core's factory or a fixture) is exported and parsed by the web in Node with no loss.

`make-backup-goldens.mts --check` keeps the goldens current, as `make-reference` does.

### Step 5: tests and gates

- **Unit:**
  - store: load, save, conflict, atomic write, crash injection, the backup flag;
  - backup: export byte-for-byte, import rejecting `app ≠ 'rota'`, v3, and corrupt JSON;
  - round trips (step 4);
  - **removal and zero (gate a):** deleting the only department, `lastBackupAt` null, an empty `departments` array; each is saved and reloaded exactly.
- **UI:**
  - export through the share sheet / `fileExporter`, as far as XCUITest allows; otherwise test the document produced;
  - import a golden through the file importer, as plan 203's B UI test did;
  - the "last backup" label updates;
  - accessibility audit and AX5 on Settings.
- **Gates:**
  - **b:** Arabic text and digits survive the round trip;
  - **c:** `exportedAt` and the file name under `TZ=America/New_York` and `Asia/Riyadh` (set the simulator's time zone or inject a clock);
  - **g–l:** as in plan 204, on all four device and OS pairs.

## Done criteria

- Step 0 resolved, with geometric evidence.
- The store passes conflict and crash tests.
- Every golden round-trips both ways deep-equal; v3 is refused.
- Export is byte-identical to `serialiseBackup` for a fixed clock.
- `isExcludedFromBackup` is false.
- Gates a–l pass, each with its evidence.
- `test.sh` passes on all four device and OS pairs.
- 0 warnings.
- No real data used.

## STOP conditions

- The web's `migrate()` can't be reached through the core for some document. Do not reimplement it in Swift.
- Byte-for-byte export can't be matched, for example over JSON key order. Report exactly why; do not loosen to "equivalent".
- Two-scene testing is impossible on the simulator and no alternative exists.
- Any web or engine source change is needed (that is 205w).

## Then: plan 205w (web, cloud, small)

`parseBackup` rejects outer or inner `schemaVersion > SCHEMA_VERSION`, with a clear message (`t()`), and nothing is written. Add a test that fails first, and an e2e restore of a v3 file showing the message. The Apple goldens from step 4 are reused.
