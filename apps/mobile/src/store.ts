import AsyncStorage from '@react-native-async-storage/async-storage';
import { createRotaStore, type PersistedRota } from '@rota/store';
import type { PersistStorage, StorageValue } from 'zustand/middleware';
import { writePublishedBackup } from './lib/backup';

/**
 * AsyncStorage is asynchronous, so the store's synchronous read is bridged by
 * keeping the parsed value in memory and writing through in the background.
 * Reads always hit the in-memory copy, so the UI never waits on device storage.
 */
let cache: Record<string, StorageValue<PersistedRota>> = {};

const asyncStorageAdapter: PersistStorage<PersistedRota> = {
  getItem: (name) => cache[name] ?? null,
  setItem: (name, value) => {
    cache[name] = value;
    void AsyncStorage.setItem(name, JSON.stringify(value));
  },
  removeItem: (name) => {
    delete cache[name];
    void AsyncStorage.removeItem(name);
  },
};

export const useRotaStore = createRotaStore({
  name: 'rota-ios-v1',
  storage: asyncStorageAdapter,
  onPublish: (backupJson, month) => {
    // Fire-and-forget: a slow disk must not hold the publish, and a failed
    // write is reported through lastBackupAt rather than blocking the UI.
    void writePublishedBackup(useRotaStore.getState().state, backupJson, month);
  },
});

/**
 * Loads what was saved on a previous launch before the first render. Without
 * this the app would flash an empty rota and then repopulate, which on a phone
 * reads as data loss.
 */
export async function hydrateStore(): Promise<void> {
  const keys = await AsyncStorage.getAllKeys();
  const entries = await AsyncStorage.multiGet(keys);
  for (const [key, raw] of entries) {
    if (!raw) continue;
    try {
      cache[key] = JSON.parse(raw) as StorageValue<PersistedRota>;
    } catch {
      // A corrupt entry should not stop the app from opening; the department
      // can be restored from a backup, and the rest of the data is untouched.
    }
  }
  await useRotaStore.persist.rehydrate();
}

export type { GenerateSummary, RotaStore } from '@rota/store';
