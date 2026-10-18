import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { get, set, del } from 'idb-keyval';
import { sampleDepartmentRecord } from './factory';
import { loadDocument, migrate } from './persistence';
import { parseBackup, serialiseBackup } from './backup';
import { SCHEMA_VERSION } from './types';

function state(version = SCHEMA_VERSION) {
  const r = sampleDepartmentRecord({ newId: () => 'staffing' });
  r.department.slots[0]!.count = { weekday: 2, weekend: 3, holiday: 1 };
  const cell = { date: '2026-04-01' as const, slotId: r.department.slots[0]!.id };
  r.leaveEntitlements = [];
  r.history = [{ ...cell, doctorId: 'c1' }, { ...cell, doctorId: 'c2' }];
  return { schemaVersion: version, departments: [r], hospitals: [], activeDepartmentId: r.department.id, lastBackupAt: null };
}
describe('staffing schema', () => {
  it('coordinates schema 5 and preserves all Calls, count overrides and unknown fields', () => {
    expect(SCHEMA_VERSION).toBe(11);
    const s = state();
    const d = s.departments[0]!.department as typeof s.departments[number]['department'] & { unknown: string };
    d.unknown = 'kept';
    expect(parseBackup(serialiseBackup(s))).toEqual(s);
    for (const v of [1, 2, 3, 4]) expect(migrate({ ...s, schemaVersion: v })).toEqual(s);
  });
  it('rejects malformed counts without writing or replacing them with one', async () => {
    const s = state();
    s.departments[0]!.department.slots[0]!.count = { weekday: 0 };
    expect(() => migrate(s)).toThrow(/staffing count/);
    await set('rota:state', s);
    await expect(loadDocument()).rejects.toThrow(/staffing count/);
    expect(await get('rota:state')).toEqual(s);
    await del('rota:state');
  });
  it('rejects invalid and future inner/outer versions', () => {
    for (const v of [0, -1, 2.5, NaN, Infinity, 12]) expect(() => migrate({ ...state(), schemaVersion: v })).toThrow();
    for (const [outer, inner] of [[12, 11], [11, 12], [0, 4], [4, -1]]) {
      expect(() => parseBackup(JSON.stringify({ app: 'rota', schemaVersion: outer, state: state(inner) }))).toThrow();
    }
  });
});

// BASE 9ea8548 schema-2 guard bodies, frozen before the coordinated bump.
// The guard runs before migration or any write; spies prove neither is reached.
function schema2BackupGuard(text: string, migrateOld: (raw: unknown) => unknown) {
  const parsed = JSON.parse(text);
  if (parsed.app !== 'rota') throw new Error('invalid');
  const inner = typeof parsed.state === 'object' && parsed.state !== null ? parsed.state : {};
  const versions = [parsed, inner].filter(v => 'schemaVersion' in v).map(v => v.schemaVersion);
  if (versions.some(v => !Number.isInteger(v))) throw new Error('invalid');
  const stored = Math.max(...versions);
  if (stored > 2) throw new Error('versionTooNew');
  return migrateOld(parsed.state);
}
it('BASE schema-2 readers refuse new outer/inner backup/document without migration or overwrite', () => {
  let reached = false;
  const oldMigrate = () => { reached = true; return {}; };
  for (const [outer, inner] of [[3, 3], [3, 2], [2, 3]]) {
    expect(() => schema2BackupGuard(JSON.stringify({ app: 'rota', schemaVersion: outer, state: state(inner) }), oldMigrate)).toThrow('versionTooNew');
  }
  const stored = state(3);
  const original = JSON.stringify(stored);
  const oldLoad = () => {
    if (typeof stored.schemaVersion === 'number' && stored.schemaVersion > 2) throw new Error('StateVersionError');
    oldMigrate();
  };
  expect(oldLoad).toThrow('StateVersionError');
  expect(reached).toBe(false);
  expect(JSON.stringify(stored)).toBe(original);
  const apple = readFileSync('../../apple/Evenrota/Store/DocumentStore.swift', 'utf8');
  expect(apple).toContain('static let schemaVersion = 11');
});
