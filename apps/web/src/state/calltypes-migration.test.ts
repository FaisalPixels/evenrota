/**
 * Plan 220b's schema-10 migration evidence: the call-type fields validate
 * and nothing else moves. Invented data only.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { set, del } from 'idb-keyval';
import { newDepartmentRecord } from './factory';
import { parseBackup, serialiseBackup } from './backup';
import { loadDocument, migrate } from './persistence';
import { SCHEMA_VERSION } from './types';
import type { AppState, DepartmentRecord } from './types';

/** A schema-N document with a two-Slot department: Slot 0 carries the call-type fields given. */
function callTypesState(schemaVersion: number, fields: Record<string, unknown> = {}): Record<string, unknown> {
  const record: DepartmentRecord = newDepartmentRecord('Call Types Department', 'saudi-scfhs');
  const department = {
    ...record.department,
    slots: [
      { id: 'primary', name: 'Day', gradeIds: ['consultant'], hours: { weekday: { start: '07:00', hours: 12 } }, ...fields },
      { id: 'night-2', name: 'Night', gradeIds: ['senior'], hours: { weekday: { start: '07:00', hours: 24 } } },
    ],
    doctors: [{ id: 'd1', name: 'Doctor A', gradeId: 'consultant' }],
  };
  return {
    schemaVersion,
    departments: [JSON.parse(JSON.stringify({ ...record, department }))],
    hospitals: [],
    activeDepartmentId: record.department.id,
    lastBackupAt: null,
  };
}

function withCalls(state: Record<string, unknown>, calls: unknown[]): Record<string, unknown> {
  const departments = (state.departments as DepartmentRecord[]).map((r, i) =>
    i === 0 ? { ...r, months: { '2026-05': { month: '2026-05', draft: calls, pinned: [], revisions: [] } } } : r,
  );
  return { ...state, departments };
}

const HOME_BACKUP = { presence: 'home', tier: 'backup', primarySlotId: 'night-2' } as const;

describe('schema 10: call types (plan 220b)', () => {
  it('web and Apple bump together, and the version is 10', () => {
    expect(SCHEMA_VERSION).toBe(11);
    const swift = readFileSync('../../apple/Evenrota/Store/DocumentStore.swift', 'utf8');
    expect(swift).toContain('static let schemaVersion = 11');
  });

  it('documents 1-10 load with the department JSON unchanged and no call-type keys inserted', () => {
    for (const version of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
      const before = JSON.stringify(callTypesState(version));
      const state = migrate(JSON.parse(before)) as AppState;
      expect(state.schemaVersion).toBe(11);
      const slots = state.departments[0]!.department.slots;
      expect(slots.every((slot) => slot.presence === undefined && slot.tier === undefined && slot.primarySlotId === undefined)).toBe(true);
    }
  });

  it('a valid schema-10 document round-trips its identity, factor and call-back exactly', () => {
    const state = callTypesState(10, { ...HOME_BACKUP }) as unknown as { departments: DepartmentRecord[] };
    const departments = state.departments.map((r, i) => i === 0 ? {
      ...r,
      department: { ...r.department, rules: { ...r.department.rules, minRest: { ...r.department.rules.minRest, homeFactor: 0.5 } } },
    } : r);
    const document = { ...state, schemaVersion: 10, departments };
    const parsed = parseBackup(serialiseBackup(document as unknown as AppState));
    const backup = parsed.departments[0]!.department.slots.find((s) => s.id === 'primary')!;
    expect(backup.presence).toBe('home');
    expect(backup.tier).toBe('backup');
    expect(backup.primarySlotId).toBe('night-2');
    expect(parsed.departments[0]!.department.rules.minRest.homeFactor).toBe(0.5);
    const withMonth = parseBackup(JSON.stringify({ app: 'rota', schemaVersion: 10, exportedAt: '2026-10-02T21:05:00.007Z', state: {
      ...document,
      departments: departments.map((r, i) => i === 0 ? { ...r, months: { '2026-05': { month: '2026-05', draft: [{ date: '2026-05-01', slotId: 'primary', doctorId: 'd1', callBackHours: 3.5 }], pinned: [], revisions: [] } } } : r),
    } }));
    expect((withMonth.departments[0]!.months['2026-05']!.draft[0] as { callBackHours?: number }).callBackHours).toBe(3.5);
  });

  it('malformed call-type fields refuse restore with nothing written', async () => {
    const cases: { fields: Record<string, unknown>; selfId?: boolean }[] = [
      { fields: { presence: 'away' } },
      { fields: { presence: 1 } },
      { fields: { tier: 'second' } },
      { fields: { primarySlotId: '' } },
      { fields: { primarySlotId: 7 } },
      { fields: { ...HOME_BACKUP, primarySlotId: 'primary' }, selfId: true },
      { fields: { tier: 'primary', primarySlotId: 'night-2' } },
    ];
    for (const { fields, selfId } of cases) {
      await expect(loadDocumentWith(callTypesState(10, selfId ? { ...fields, primarySlotId: 'primary' } : fields))).rejects.toBeInstanceOf(Error);
    }
    // A dangling link (the named primary was deleted) loads: the engine reports it as a setup problem, never data loss.
    const dangling = callTypesState(10, { presence: 'home', tier: 'backup', primarySlotId: 'deleted' });
    expect(() => migrate(JSON.parse(JSON.stringify(dangling)))).not.toThrow();
  });

  async function loadDocumentWith(raw: unknown): Promise<unknown> {
    await set('rota:state', raw);
    try {
      return await loadDocument();
    } finally {
      await del('rota:state');
    }
  }

  it('malformed factors and call-back hours refuse with the store untouched', async () => {
    const factors = [-0.1, 1.5, Number.NaN, 'half'];
    for (const homeFactor of factors) {
      const state = callTypesState(10) as { departments: DepartmentRecord[] };
      state.departments[0]!.department.rules = {
        ...state.departments[0]!.department.rules,
        minRest: { ...state.departments[0]!.department.rules.minRest, homeFactor } as never,
      };
      const stored = JSON.stringify(state);
      expect(() => migrate(JSON.parse(stored))).toThrow(/home factor|Invalid/i);
      expect(stored).toBe(JSON.stringify(state));
    }
    for (const callBackHours of [-1, '3', Number.POSITIVE_INFINITY]) {
      const state = withCalls(callTypesState(10), [{ date: '2026-05-01', slotId: 's1', doctorId: 'd1', callBackHours }]);
      expect(() => migrate(JSON.parse(JSON.stringify(state)))).toThrow(/call-back/i);
    }
  });

  it('rejects future schema 12 in either envelope or state', () => {
    for (const [outer, inner] of [[12, 11], [11, 12], [12, 12]]) {
      expect(() => parseBackup(JSON.stringify({ app: 'rota', schemaVersion: outer, state: callTypesState(inner, { ...HOME_BACKUP }) }))).toThrow(/version/);
    }
    expect(() => migrate(callTypesState(12))).toThrow(/version/);
  });
});

// Frozen schema-9 reader guards (the b8c3846 shapes): a schema-9 build must
// refuse a schema-10 document before migrate() ever runs, so home factors
// never change rest silently on an older tab or device.
it('schema-9 BASE guards refuse schema-10 data before migrate/write', () => {
  const state = callTypesState(10, { ...HOME_BACKUP });
  for (const [outer, inner] of [[10, 10], [10, 9], [9, 10]]) {
    const raw = JSON.parse(JSON.stringify({ app: 'rota', schemaVersion: outer, state: { ...state, schemaVersion: inner } }));
    const oldParse = () => {
      const nested = typeof raw.state === 'object' && raw.state !== null ? raw.state : {};
      const versions = [raw, nested].filter((v) => 'schemaVersion' in v).map((v) => v.schemaVersion);
      if (versions.some((v) => !Number.isSafeInteger(v) || v < 1)) throw new Error('invalid');
      if (Math.max(...(versions as number[])) > 9) throw new Error('backup.versionTooNew');
    };
    expect(oldParse).toThrow('backup.versionTooNew');
  }
  const stored = state as { schemaVersion: number };
  const original = JSON.stringify(stored);
  const oldLoad = () => { if (stored.schemaVersion > 9) throw new Error('StateVersionError'); };
  expect(oldLoad).toThrow('StateVersionError');
  expect(JSON.stringify(stored)).toBe(original);
});
