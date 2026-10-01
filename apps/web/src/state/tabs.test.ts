import { del, get } from 'idb-keyval';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppState } from './types';

/**
 * Two open tabs (review finding 3): each tab is its own copy of the store
 * module over the same IndexedDB. vi.resetModules() gives every import a
 * fresh module, exactly like a second tab loading the app.
 */
type StoreHook = (typeof import('./store'))['useAppStore'];

async function openTab(): Promise<StoreHook> {
  vi.resetModules();
  const { useAppStore } = await import('./store');
  await useAppStore.getState().load();
  return useAppStore;
}

/** Waits until a tab's last change is either written or refused. */
async function settled(tab: StoreHook): Promise<void> {
  await vi.waitFor(() => expect(tab.getState().pendingSave === false || (tab.getState() as { conflict?: boolean }).conflict === true).toBe(true), { timeout: 3000 });
}

async function storedNames(): Promise<string[]> {
  const stored = (await get('rota:state')) as AppState | undefined;
  return stored?.departments.map((r) => r.department.name) ?? [];
}

describe('two tabs over the same IndexedDB (review finding 3)', () => {
  beforeEach(async () => {
    await del('rota:state');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('a tab holding an older version refuses to save and blocks; the newest tab keeps working', async () => {
    const older = await openTab();
    const newest = await openTab();

    newest.getState().createDepartment('Alpha Surgery', 'generic');
    await settled(newest);
    expect(await storedNames()).toEqual(['Alpha Surgery']);

    // The other tab still holds the version it loaded, and changes something.
    older.getState().createDepartment('Beta Medicine', 'generic');
    await settled(older);
    // No silent overwrite: storage still holds the newest tab's work.
    expect(await storedNames()).toEqual(['Alpha Surgery']);
    expect((older.getState() as { conflict?: boolean }).conflict).toBe(true);

    // The newest tab keeps working.
    newest.getState().createDepartment('Gamma Orthopaedics', 'generic');
    await settled(newest);
    expect(await storedNames()).toEqual(['Alpha Surgery', 'Gamma Orthopaedics']);
    expect((newest.getState() as { conflict?: boolean }).conflict).toBe(false);
  });

  it('without BroadcastChannel, the storage-version check before every save still refuses the stale tab', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    const older = await openTab();
    const newest = await openTab();

    newest.getState().createDepartment('Alpha Surgery', 'generic');
    await settled(newest);
    older.getState().createDepartment('Beta Medicine', 'generic');
    await settled(older);

    expect(await storedNames()).toEqual(['Alpha Surgery']);
    expect((older.getState() as { conflict?: boolean }).conflict).toBe(true);
  });

  it('a tab that is only open (no change of its own) learns of a newer save from the other tab and blocks', async () => {
    const idle = await openTab();
    const active = await openTab();

    active.getState().createDepartment('Delta Paediatrics', 'generic');
    await settled(active);
    await vi.waitFor(() => expect((idle.getState() as { conflict?: boolean }).conflict).toBe(true), { timeout: 3000 });
  });

  it('opening a tab does not by itself write, so it never blocks the tabs already open', async () => {
    const first = await openTab();
    first.getState().createDepartment('Epsilon Urology', 'generic');
    await settled(first);

    await openTab(); // a second tab opens and only reads
    await new Promise((resolve) => setTimeout(resolve, 600));
    first.getState().createDepartment('Zeta Neurology', 'generic');
    await settled(first);
    expect((first.getState() as { conflict?: boolean }).conflict).toBe(false);
    expect(await storedNames()).toContain('Zeta Neurology');
  });
});
