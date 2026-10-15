import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { get, set, del } from 'idb-keyval';
import { newDepartmentRecord } from './factory';
import { loadDocument, migrate, saveState } from './persistence';
import { parseBackup, serialiseBackup } from './backup';
import { SCHEMA_VERSION } from './types';

function state(version = SCHEMA_VERSION) {
  const r = newDepartmentRecord('Shift department', 'emergency-3x8h');
  r.department.rules.maxConsecutiveNights.strength = 'strict';
  r.department.slots[2]!.maxConsecutiveNights = 2;
  return { schemaVersion: version, departments: [r], hospitals: [], activeDepartmentId: r.department.id, lastBackupAt: null };
}

describe('216b schema 4', () => {
  it('coordinates web/Apple and incrementally validates 3→4 without inserting defaults', () => {
    expect(SCHEMA_VERSION).toBe(10);
    expect(readFileSync('../../apple/Evenrota/Store/DocumentStore.swift', 'utf8')).toContain('static let schemaVersion = 10');
    const s = state();
    expect(parseBackup(serialiseBackup(s))).toEqual(s);
    for (const version of [1, 2, 3, 4]) expect(migrate({ ...s, schemaVersion: version })).toEqual(s);
    const old = state(3);
    delete (old.departments[0]!.department.rules as unknown as Record<string, unknown>).maxConsecutiveNights;
    delete old.departments[0]!.department.slots[2]!.maxConsecutiveNights;
    const migrated = migrate(old);
    expect(migrated).toEqual({ ...old, schemaVersion: SCHEMA_VERSION });
    expect(migrated.departments[0]!.department.rules).not.toHaveProperty('maxConsecutiveNights');
  });
  it('preserves omitted legacy rule containers through migration, reopen and backup', () => {
    for (const version of [1, 2, 3, 4]) {
      const old = state(version);
      delete (old.departments[0]!.department as unknown as Record<string, unknown>).rules;
      const migrated = migrate(old);
      expect(migrated).toEqual({ ...old, schemaVersion: SCHEMA_VERSION });
      expect(migrated.departments[0]!.department).not.toHaveProperty('rules');
      expect(migrate(migrated)).toEqual(migrated);
      expect(parseBackup(serialiseBackup(migrated))).toEqual(migrated);
    }
  });
  it('round-trips an absent rules container through storage and backup without gaining keys', async () => {
    for (const version of [1, 2, 3, 4]) {
      const old = state(version);
      delete (old.departments[0]!.department as unknown as Record<string, unknown>).rules;
      await set('rota:state', { ...old, saveVersion: 8 });
      const loaded = await loadDocument();
      expect(loaded.saveVersion).toBe(8);
      expect(loaded.state!.departments[0]!.department).not.toHaveProperty('rules');
      const restored = parseBackup(serialiseBackup(loaded.state!));
      expect(restored).toEqual({ ...old, schemaVersion: SCHEMA_VERSION });
      expect(await saveState(restored, loaded.saveVersion)).toBe(9);
      const reopened = await loadDocument();
      expect(reopened).toEqual({ state: restored, saveVersion: 9 });
      expect(reopened.state!.departments[0]!.department).not.toHaveProperty('rules');
      expect(await get('rota:state')).toEqual({ ...restored, saveVersion: 9 });
    }
    await del('rota:state');
  });
  it('refuses malformed present rules containers without changing storage', async () => {
    for (const version of [1, 2, 3, 4]) for (const rules of [null, undefined, [], '', 0, false]) {
      const raw = state(version);
      Object.assign(raw.departments[0]!.department, { rules });
      await set('rota:state', raw);
      expect(() => migrate(raw)).toThrow(/department rules/);
      await expect(loadDocument()).rejects.toThrow(/department rules/);
      expect(await get('rota:state')).toEqual(raw);
    }
    await del('rota:state');
  });
  it('rejects every malformed new optional field on old and current documents without a write', async () => {
    for (const version of [3, 4]) {
      for (const [key, value] of [
        ['maxConsecutiveNights', { strength: 'strict', weight: 300, max: 0 }],
        ['maxConsecutiveLongShifts', { strength: 'off', weight: 300, max: 4, longShiftHours: -1 }],
        ['maxConsecutiveDays', { strength: 'strict', weight: 300, max: 1.5 }],
        ['noQuickReturn', { strength: 'strict', weight: 300, hours: '16' }],
        ['postCallOff', { strength: 'unknown', weight: 300 }],
        ['rollingHours', { strength: 'strict', weight: 300, max: 72, windowHours: 25 }],
        ['dayOffPer7', { strength: 'strict', weight: 300, mode: 'weekly' }],
        ['maxShiftLength', { strength: 'off', weight: -1 }],
      ] as const) {
        const s = state(version);
        Object.assign(s.departments[0]!.department.rules, { [key]: value });
        await set('rota:state', s);
        expect(() => migrate(s)).toThrow(/shift rule/);
        await expect(loadDocument()).rejects.toThrow(/shift rule/);
        expect(await get('rota:state')).toEqual(s);
      }
      for (const key of ['callGapMinDays', 'maxConsecutiveNights'] as const) for (const value of [null, 0, -1, 1.5, '2', NaN, Infinity]) {
        const s = state(version);
        Object.assign(s.departments[0]!.department.slots[0]!, { [key]: value });
        expect(() => migrate(s)).toThrow(/Slot override/);
      }
    }
    await del('rota:state');
  });
  it.each([3, 4].flatMap(version => [
    'maxConsecutiveNights', 'maxConsecutiveLongShifts', 'maxConsecutiveDays',
    'noQuickReturn', 'postCallOff', 'rollingHours', 'dayOffPer7', 'maxShiftLength',
  ].map(key => ({ version, key }))))('refuses array-valued shift-rule strengths: schema $version / $key', async ({ version, key }) => {
    const raw = state(version);
    const rules = raw.departments[0]!.department.rules as unknown as Record<string, Record<string, unknown>>;
    rules[key]!.strength = ['off'];
    await set('rota:state', raw);
    try {
      expect(() => migrate(raw)).toThrow(/shift rule/);
      expect(() => parseBackup(JSON.stringify({ app: 'rota', schemaVersion: version, state: raw }))).toThrow(/shift rule/);
      await expect(loadDocument()).rejects.toThrow(/shift rule/);
      expect(await get('rota:state')).toEqual(raw);
    } finally {
      await del('rota:state');
    }
  });
  it('rejects future schema 11 in either envelope or state', () => {
    for (const [outer, inner] of [[11, 10], [10, 11], [11, 11]]) expect(() => parseBackup(JSON.stringify({ app: 'rota', schemaVersion: outer, state: state(inner) }))).toThrow(/version/);
    expect(() => migrate(state(11))).toThrow(/version/);
  });
});

// Frozen BASE 09720ef guard bodies. They precede migration in schema-3 web/Apple readers.
it('216b BASE schema-3 guards refuse schema-4 data before migrate/write', () => {
  let reached = false;
  for (const [outer, inner] of [[4, 4], [4, 3], [3, 4]]) {
    const raw = JSON.parse(JSON.stringify({ app: 'rota', schemaVersion: outer, state: state(inner) }));
    const oldReader = () => {
      const nested = typeof raw.state === 'object' && raw.state !== null ? raw.state : {};
      const versions = [raw, nested].filter(v => 'schemaVersion' in v).map(v => v.schemaVersion);
      if (versions.some(v => !Number.isSafeInteger(v) || v < 1)) throw new Error('invalid');
      if (Math.max(...versions) > 3) throw new Error('versionTooNew');
      reached = true;
    };
    expect(oldReader).toThrow('versionTooNew');
  }
  const stored = state(4); const original = JSON.stringify(stored);
  const appleLoadGuard = () => { if (stored.schemaVersion > 3) throw new Error('versionTooNew'); reached = true; };
  expect(appleLoadGuard).toThrow('versionTooNew');
  expect(reached).toBe(false); expect(JSON.stringify(stored)).toBe(original);
});
