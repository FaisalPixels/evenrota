import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import {
  buildRotaCsv,
  buildRotaIcs,
  buildRotaPrintHtml,
  type AppState,
  type ISODate,
  type MonthKey,
  type PersonId,
} from '@rota/core';

const CACHE = FileSystem.cacheDirectory;

/**
 * Writes a text file to the cache and hands it to the iOS share sheet.
 *
 * The share sheet is the only way data leaves a local-only app, so this is the
 * single exit point for every export: PDF, CSV, iCal and the JSON backup all
 * go through here and behave identically.
 */
async function shareText(filename: string, contents: string, mimeType: string): Promise<void> {
  const uri = `${CACHE}${filename}`;
  await FileSystem.writeAsStringAsync(uri, contents, {
    encoding: FileSystem.EncodingType.UTF8,
  });
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Sharing is not available on this device.');
  }
  await Sharing.shareAsync(uri, { mimeType, dialogTitle: filename, UTI: mimeType });
}

export function sharePdf(state: AppState, month: MonthKey, departmentName: string): Promise<void> {
  return Print.printToFileAsync({ html: buildRotaPrintHtml(state, month, departmentName) }).then(
    async ({ uri }) => {
      if (!(await Sharing.isAvailableAsync())) {
        throw new Error('Sharing is not available on this device.');
      }
      await Sharing.shareAsync(uri, {
        mimeType: 'application/pdf',
        dialogTitle: `${departmentName} rota ${month}`,
        UTI: 'com.adobe.pdf',
      });
    },
  );
}

export function shareCsv(state: AppState, month: MonthKey): Promise<void> {
  return shareText(`rota-${month}.csv`, buildRotaCsv(state, month), 'text/csv');
}

/**
 * A personal calendar file the doctor subscribes to from their phone. The
 * department-wide file has no reminders — a reminder per person is only
 * meaningful when you are that person.
 */
export function shareIcal(
  state: AppState,
  month: MonthKey,
  personId?: PersonId,
  name?: string,
): Promise<void> {
  const ics = buildRotaIcs(state, month, {
    ...(personId ? { personId, withReminders: true } : {}),
    ...(name ? { name } : {}),
  });
  const suffix = personId ? `-${slug(name)}` : '';
  return shareText(`rota-${month}${suffix}.ics`, ics, 'text/calendar');
}

export function shareBackup(json: string): Promise<void> {
  return shareText('rota-backup.json', json, 'application/json');
}

/** Opens the Files app so a backup saved elsewhere can be loaded back in. */
export async function pickBackupFile(): Promise<string | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'public.json', '*/*'],
    copyToCacheDirectory: true,
  });
  if (result.canceled) return null;
  const asset = result.assets?.[0];
  if (!asset) return null;
  return FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.UTF8 });
}

function slug(value?: string): string {
  return (value ?? 'person')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function icsShareName(name: string, month: MonthKey, date?: ISODate): string {
  return date ? `${name} — on call ${date} (${month})` : `${name} — on-call rota ${month}`;
}
