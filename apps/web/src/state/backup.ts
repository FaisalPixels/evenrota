/**
 * Backup files: the manual "download backup" button and the automatic
 * backup taken on every publish (plan 011). A backup is the whole AppState
 * document as JSON, so restoring one replaces everything on this computer.
 */
import { t } from '../i18n';
import { migrate } from './persistence';
import { useAppStore } from './store';
import { SCHEMA_VERSION } from './types';
import type { AppState } from './types';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** `rota-backup-YYYY-MM-DD-HHmm.json`, in local time. */
export function backupFileName(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = pad2(now.getMonth() + 1);
  const day = pad2(now.getDate());
  const hours = pad2(now.getHours());
  const minutes = pad2(now.getMinutes());
  return `rota-backup-${year}-${month}-${day}-${hours}${minutes}.json`;
}

/** The backup file's contents: the whole AppState document plus a little metadata. */
export function serialiseBackup(state: AppState): string {
  return JSON.stringify({ app: 'rota', schemaVersion: SCHEMA_VERSION, exportedAt: new Date().toISOString(), state: { ...state, schemaVersion: SCHEMA_VERSION } }, null, 2);
}

/**
 * Parses a backup file's contents back into an AppState, filling any gaps
 * left by an older schema. A backup from a newer schema is refused (plan
 * 205w): migrating it down would stamp it as this version and silently drop
 * every field this build does not understand. Both the envelope's
 * `schemaVersion` and the state's own are checked; either one, when
 * present, must be a whole number.
 */
export function parseBackup(text: string): AppState {
  const parsed = JSON.parse(text) as { app?: unknown; schemaVersion?: unknown; state?: unknown };
  if (parsed.app !== 'rota') throw new Error(t('backup.invalid'));
  const inner = typeof parsed.state === 'object' && parsed.state !== null ? (parsed.state as { schemaVersion?: unknown }) : {};
  const versions = [parsed, inner].filter((v) => 'schemaVersion' in v).map((v) => v.schemaVersion);
  if (versions.some((v) => !Number.isSafeInteger(v) || (v as number) < 1)) throw new Error(t('backup.invalid'));
  const stored = Math.max(...(versions as number[]));
  if (stored > SCHEMA_VERSION) throw new Error(t('backup.versionTooNew', { stored, current: SCHEMA_VERSION }));
  return migrate(parsed.state);
}

/**
 * Downloads the current state as a backup file, then records the time so
 * the header can show when the last backup was taken. `reason`
 * distinguishes a Scheduler's manual download from the automatic backup
 * plan 011 takes on every publish; both are saved the same way.
 *
 * The download is guarded: before the store has finished hydrating from
 * IndexedDB (or when the state does not contain the department a publish
 * names), serialising would produce an empty-shell backup — real Safari
 * wrote exactly that (plan 011 gate e). The guard refuses instead:
 * nothing is downloaded, the store is left untouched, and `false` tells
 * the caller to surface the message. `opts.expectDepartmentId` is not
 * needed for a manual download of a deliberately empty department, so it
 * applies only when given.
 */
export function downloadBackup(_reason: 'manual' | 'publish', opts: { expectDepartmentId?: string } = {}): boolean {
  const { state, status } = useAppStore.getState();
  if (status !== 'ready') return false;
  if (opts.expectDepartmentId && !state.departments.some((d) => d.department.id === opts.expectDepartmentId)) return false;
  const blob = new Blob([serialiseBackup(state)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = backupFileName();
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revoking in the same tick can cancel the download in Safari; a longer
  // window also covers a slow first-download pipeline there.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  useAppStore.getState().markBackup(new Date().toISOString());
  return true;
}
