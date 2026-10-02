# Plan 205w: the web app refuses backups from a newer schema

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. The branch is `plan/205w-web-newer-backups`, from `phase-2`. It runs in the cloud. Its scope (web backup import only) is disjoint from plan 205 (`apple/` only), so the two may run at the same time. The planner merges them one after the other.
>
> **Drift check:**
> ```
> grep -q "export function parseBackup" apps/web/src/state/backup.ts && grep -q "'state.versionTooNew'" apps/web/src/i18n/en.ts && ! grep -q "schemaVersion > SCHEMA_VERSION\|SCHEMA_VERSION <" apps/web/src/state/backup.ts && echo OK
> ```

## Why

Found while planning 205 (see `plans/205-apple-storage-backups.md`, "Current state"). `parseBackup` checks `app === 'rota'` and then runs `migrate(parsed.state)`. It never compares `schemaVersion`.

So a backup written by a **newer** build is migrated down, stamped as the current version and saved. Every field this build does not understand is silently dropped, which is a data-loss path. `loadDocument` already refuses a newer stored schema (`StateVersionError`), so the import path is the gap. The Apple app refuses newer backups (plan 205); the web must do the same.

## Steps

1. **`parseBackup(text)`** throws a clear, translated error, and the caller writes nothing, when:
   - the outer `schemaVersion`, or the inner `state.schemaVersion`, is a number greater than `SCHEMA_VERSION`;
   - or either one is present but is not a finite whole number.

   **Wording:** reuse the meaning of `state.versionTooNew` (it names the product through `PRODUCT_NAME`), adapted for a file: "This backup was made by a newer version of Evenrota (version {stored}; this app understands up to version {current}). Update the app first." Add the key to `en.ts`.
2. **Wherever the UI restores a backup** (find every `parseBackup` caller), the error appears as the existing restore-error message does, and the stored state is untouched.
3. **Tests that fail first:**
   - a unit test for outer v3, inner v3, a fractional version and a string version;
   - one asserting that v1 and v2 still restore;
   - an e2e test (Chromium in the cloud; WebKit is planner-local) restoring a v3 file in Settings. It shows the message, and after a reload the sample department is unchanged.
   - Reuse the shapes of plan 205's goldens if they exist on `phase-2`; otherwise make invented ones inline.

## Gates

- **a:** the existing restore of a v2 backup with an emptied department still works.
- **b:** the message renders with an Arabic department name present.
- **c, e:** not applicable.
- **d:** the build has no new warnings.
- **f:** planner-local.

## STOP conditions

- Any caller depends on newer backups being accepted.
