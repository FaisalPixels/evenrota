import { describe, expect, it } from 'vitest';
import { parseBackup } from '@rota/core';
import { createRotaStore, backupFilename } from '../src';

describe('rota store', () => {
  it('publishing calls the backup hook with the serialized state', () => {
    const saved: string[] = [];
    const store = createRotaStore({
      name: 'test-rota',
      onPublish: (json) => saved.push(json),
    });
    store.getState().loadSample('2026-09');
    store.getState().generate('2026-09', { seed: 21 });
    expect(store.getState().state.months['2026-09']).toBeDefined();

    store.getState().publish('2026-09');
    expect(saved).toHaveLength(1);
    const parsed = parseBackup(saved[0]!);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.months['2026-09']?.publishedAt).toBeTruthy();
    }
    expect(store.getState().lastBackupAt).toBeTruthy();
  });

  it('a failing backup sink does not roll back the publish', () => {
    const store = createRotaStore({
      name: 'test-rota',
      onPublish: () => {
        throw new Error('disk full');
      },
    });
    store.getState().loadSample('2026-09');
    store.getState().generate('2026-09', { seed: 21 });
    store.getState().publish('2026-09');
    expect(store.getState().state.months['2026-09']?.publishedAt).toBeTruthy();
    expect(store.getState().lastBackupAt).toBeNull();
  });

  it('publishing a month with no rota does nothing, not even a backup', () => {
    const saved: string[] = [];
    const store = createRotaStore({ name: 'test-rota', onPublish: (json) => saved.push(json) });
    store.getState().publish('2026-09');
    expect(saved).toHaveLength(0);
    expect(store.getState().lastBackupAt).toBeNull();
  });

  it('staffing actions create slots through the plan', () => {
    const store = createRotaStore({ name: 'test-rota' });
    store.getState().setStaffingPlan({ teams: 2, juniorResidents: 3, seniorResidents: 1, consultants: 4 });
    store.getState().applyStaffingSlots();
    const state = store.getState().state;
    expect(state.teams).toHaveLength(2);
    expect(state.residents.filter((r) => r.grade === 'junior')).toHaveLength(3);
    expect(state.residents.filter((r) => r.grade === 'senior')).toHaveLength(1);
    expect(state.consultants).toHaveLength(4);
  });
});

describe('backupFilename', () => {
  it('is dated to the minute so repeated backups never overwrite', () => {
    expect(backupFilename(new Date(2026, 8, 28, 9, 5))).toBe('rota-backup-2026-09-28-0905.json');
  });
});
