import * as FileSystem from 'expo-file-system';
import type { AppState, MonthKey } from '@rota/core';

const BACKUP_DIR = `${FileSystem.documentDirectory}backups`;
/** How many published snapshots to keep before pruning the oldest. */
const KEEP = 12;

/**
 * Writes a backup of the published rota into the app's Documents folder, which
 * with UIFileSharingEnabled is visible in the iOS Files app under
 * "On My iPhone → On-call rota → backups".
 *
 * This runs automatically on every publish, so the rota is never only in
 * AsyncStorage: the device can be lost, restored, or reset without losing the
 * official copy of the month.
 */
export async function writePublishedBackup(
  state: AppState,
  backupJson: string,
  month: MonthKey,
): Promise<string> {
  const info = await FileSystem.getInfoAsync(BACKUP_DIR);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(BACKUP_DIR, { intermediates: true });
  }

  const filename = `rota-backup-${month}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '')}.json`;
  const uri = `${BACKUP_DIR}${filename}`;
  await FileSystem.writeAsStringAsync(uri, backupJson, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  await pruneOldBackups();
  void state;
  return filename;
}

async function pruneOldBackups(): Promise<void> {
  const names = await FileSystem.readDirectoryAsync(BACKUP_DIR);
  const oldest = names.sort().reverse().slice(KEEP);
  for (const name of oldest) {
    await FileSystem.deleteAsync(`${BACKUP_DIR}${name}`, { idempotent: true });
  }
}
