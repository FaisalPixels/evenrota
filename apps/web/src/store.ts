import { backupFilename, createRotaStore, type PersistedRota } from '@rota/store';
import { downloadText } from './lib/download';
import type { PersistStorage, StorageValue } from 'zustand/middleware';

/**
 * Web persistence is localStorage, which is synchronous and string-only, so it
 * is adapted to the shape `persist` expects.
 */
const storage: PersistStorage<PersistedRota> = {
  getItem: (name) => {
    const raw = localStorage.getItem(name);
    return raw === null ? null : (JSON.parse(raw) as StorageValue<PersistedRota>);
  },
  setItem: (name, value) => localStorage.setItem(name, JSON.stringify(value)),
  removeItem: (name) => localStorage.removeItem(name),
};

/**
 * Publishing is also when the browser saves a backup, because publish is the
 * moment the rota becomes official and the moment losing it would hurt. The
 * download is the web equivalent of the iOS app writing to the Files app.
 */
export const useRotaStore = createRotaStore({
  name: 'rota-web-v1',
  storage,
  onPublish: (backupJson) => {
    downloadText(backupFilename(), backupJson, 'application/json');
  },
});

export type { GenerateSummary, RotaStore } from '@rota/store';
