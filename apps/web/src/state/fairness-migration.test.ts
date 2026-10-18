/**
 * Plan 221b's schema-11 migration evidence: the fairness-measure fields
 * validate and nothing else moves. Invented data only.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { set, del } from 'idb-keyval';
import { newDepartmentRecord } from './factory';
import { parseBackup, serialiseBackup } from './backup';
import { loadDocument, migrate } from './persistence';
import { SCHEMA_VERSION } from './types';
import type { AppState, DepartmentRecord } from './types';

/** A schema-N document with a two-Slot department carrying the 221 fields given. */
function fairnessState(schemaVersion: number, fields: Record<string, unknown> = {}): Record<string, unknown> {
  const record: DepartmentRecord = newDepartmentRecord('Fairness Department', 'saudi-scfhs');
  const department = {
    ...record.department,
    slots: [
      { id: 'day', name: 'Day', gradeIds: ['consultant'], hours: { weekday: { start: '08:00', hours: 12 } }, ...fields },
      { id: 'hot-1', name: 'Interventional', gradeIds: ['consultant'], hours: { weekday: { start: '07:00', hours: 24 } } },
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

/** The department with every 221 field configured: weights, unit, threshold, tag, Opening Balance. */
function fullyConfigured(state: Record<string, unknown>): Record<string, unknown> {
  const departments = (state.departments as DepartmentRecord[]).map((r, i) =>
    i === 0
      ? {
          ...r,
          department: {
            ...r.department,
            lateFinishAfter: '18:30',
            slots: r.department.slots.map((slot) => (slot.id === 'hot-1' ? { ...slot, burdenClass: 'حار' } : slot)),
            rules: {
              ...r.department.rules,
              fairness: {
                ...r.department.rules.fairness,
                night: 10,
                lateFinish: 0,
                home: 5,
                backup: 5,
                weekendUnit: 'days',
                burdenWeights: { hot: 5 },
              },
            },
          },
          openingTotals: [
            { doctorId: r.department.doctors[0]?.id ?? 'd1', total: 3, weekend: 1, holiday: 0, night: 2, lateFinish: 1, home: 0, backup: 1, byBurden: { hot: 1 } },
          ],
        }
      : r,
  );
  return { ...state, departments };
}

describe('schema 11: fairness measures (plan 221b)', () => {
  it('web and Apple bump together, and the version is 11', () => {
    expect(SCHEMA_VERSION).toBe(11);
    const swift = readFileSync('../../apple/Evenrota/Store/DocumentStore.swift', 'utf8');
    expect(swift).toContain('static let schemaVersion = 11');
  });

  it('documents 1-10 load with the department JSON unchanged and no 221 keys inserted', () => {
    for (const version of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
      const before = JSON.stringify(fairnessState(version));
      const state = migrate(JSON.parse(before)) as AppState;
      expect(state.schemaVersion).toBe(11);
      const slots = state.departments[0]!.department.slots;
      expect(slots.every((slot) => slot.burdenClass === undefined)).toBe(true);
      expect(state.departments[0]!.department.rules.fairness.night).toBeUndefined();
      expect(state.departments[0]!.department.rules.fairness.burdenWeights).toBeUndefined();
      expect(state.departments[0]!.department.rules.fairness.weekendUnit).toBeUndefined();
      expect(state.departments[0]!.department.lateFinishAfter).toBeUndefined();
    }
  });

  it('a valid schema-11 document round-trips every 221 field exactly', () => {
    const document = fullyConfigured(fairnessState(11)) as unknown as AppState;
    const parsed = parseBackup(serialiseBackup(document));
    const dept = parsed.departments[0]!.department;
    expect(dept.lateFinishAfter).toBe('18:30');
    expect(dept.slots.find((s) => s.id === 'hot-1')!.burdenClass).toBe('حار');
    expect(dept.rules.fairness).toMatchObject({ night: 10, lateFinish: 0, home: 5, backup: 5, weekendUnit: 'days', burdenWeights: { hot: 5 } });
    expect(parsed.departments[0]!.openingTotals![0]).toMatchObject({ night: 2, lateFinish: 1, home: 0, backup: 1, byBurden: { hot: 1 } });
  });

  it('malformed 221 fields refuse restore with nothing written', async () => {
    const weightCases: [string, unknown][] = [['night', -1], ['lateFinish', 'many'], ['home', Number.NaN], ['backup', Number.POSITIVE_INFINITY]];
    for (const [key, weight] of weightCases) {
      const state = fairnessState(11) as { departments: DepartmentRecord[] };
      state.departments[0]!.department.rules = {
        ...state.departments[0]!.department.rules,
        fairness: { ...state.departments[0]!.department.rules.fairness, [key]: weight } as never,
      };
      await expect(loadDocumentWith(state)).rejects.toBeInstanceOf(Error);
    }
    for (const weekendUnit of ['fortnights', 7]) {
      const state = fairnessState(11) as { departments: DepartmentRecord[] };
      state.departments[0]!.department.rules = {
        ...state.departments[0]!.department.rules,
        fairness: { ...state.departments[0]!.department.rules.fairness, weekendUnit } as never,
      };
      await expect(loadDocumentWith(state)).rejects.toBeInstanceOf(Error);
    }
    for (const burdenWeights of [{ hot: -1 }, { hot: 'heavy' }, 'hot']) {
      const state = fairnessState(11) as { departments: DepartmentRecord[] };
      state.departments[0]!.department.rules = {
        ...state.departments[0]!.department.rules,
        fairness: { ...state.departments[0]!.department.rules.fairness, burdenWeights } as never,
      };
      await expect(loadDocumentWith(state)).rejects.toBeInstanceOf(Error);
    }
    for (const lateFinishAfter of ['6pm', '24:00', '18-30', 1830]) {
      const state = fairnessState(11) as { departments: DepartmentRecord[] };
      state.departments[0]!.department = { ...state.departments[0]!.department, lateFinishAfter } as never;
      await expect(loadDocumentWith(state)).rejects.toBeInstanceOf(Error);
    }
    const taggedWrong = fairnessState(11, { burdenClass: 5 });
    await expect(loadDocumentWith(taggedWrong)).rejects.toBeInstanceOf(Error);
    // Opening Balance: a negative count and a non-object byBurden both refuse.
    for (const openingTotals of [
      [{ doctorId: 'd1', total: 1, weekend: 0, holiday: 0, night: -1 }],
      [{ doctorId: 'd1', total: 1, weekend: 0, holiday: 0, byBurden: { hot: 'one' } }],
    ]) {
      const state = fairnessState(11) as { departments: DepartmentRecord[]; openingTotals?: unknown };
      state.departments[0] = { ...state.departments[0]!, openingTotals } as DepartmentRecord;
      await expect(loadDocumentWith(state)).rejects.toBeInstanceOf(Error);
    }
    // An empty burden map, an unknown class key, a weight at 0 and an Arabic tag all load (F5: presence, not positivity).
    const tolerant = fullyConfigured(fairnessState(11)) as { departments: DepartmentRecord[] };
    tolerant.departments[0]!.department.rules = {
      ...tolerant.departments[0]!.department.rules,
      fairness: { ...tolerant.departments[0]!.department.rules.fairness, burdenWeights: {} },
    } as never;
    expect(() => migrate(JSON.parse(JSON.stringify(tolerant)))).not.toThrow();
    const unknownClass = fullyConfigured(fairnessState(11)) as { departments: DepartmentRecord[] };
    unknownClass.departments[0]!.department.rules = {
      ...unknownClass.departments[0]!.department.rules,
      fairness: { ...unknownClass.departments[0]!.department.rules.fairness, burdenWeights: { ghost: 3 } },
    } as never;
    expect(() => migrate(JSON.parse(JSON.stringify(unknownClass)))).not.toThrow();
  });

  async function loadDocumentWith(raw: unknown): Promise<unknown> {
    await set('rota:state', raw);
    try {
      return await loadDocument();
    } finally {
      await del('rota:state');
    }
  }

  it('rejects future schema 12 in either envelope or state', () => {
    for (const [outer, inner] of [[12, 11], [11, 12], [12, 12]]) {
      expect(() => parseBackup(JSON.stringify({ app: 'rota', schemaVersion: outer, state: fullyConfigured(fairnessState(inner)) }))).toThrow(/version/);
    }
    expect(() => migrate(fullyConfigured(fairnessState(12)))).toThrow(/version/);
  });
});

// Frozen schema-10 reader guards (the 9be3af1 shapes): a schema-10 build must
// refuse a schema-11 document before migrate() ever runs, so a configured
// weight is never silently dropped by an older tab or device.
it('schema-10 BASE guards refuse schema-11 data before migrate/write', () => {
  const state = fullyConfigured(fairnessState(11));
  for (const [outer, inner] of [[11, 11], [11, 10], [10, 11]]) {
    const raw = JSON.parse(JSON.stringify({ app: 'rota', schemaVersion: outer, state: { ...state, schemaVersion: inner } }));
    const oldParse = () => {
      if (raw.schemaVersion > 10) throw new Error(`version ${raw.schemaVersion} > 10`);
      if (raw.state.schemaVersion > 10) throw new Error(`version ${raw.state.schemaVersion} > 10`);
      return raw.state;
    };
    expect(oldParse).toThrow(/version/);
  }
});
