/**
 * Unit tests for the inputs operations (plan 209w): one per operation, with
 * deterministic ids, instants and dates. The byte-level shapes (key order,
 * omitted fields) are pinned with JSON.stringify, since the Apple core must
 * write identical records.
 */
import { describe, expect, it } from 'vitest';
import { newDepartmentRecord } from '../../state/factory';
import type { DepartmentRecord, LeaveRecord } from '../../state/types';
import type { InputsOpDeps } from './ops';
import {
  LEAVE_TYPES,
  applyLeaveFrom,
  balancesRows,
  emptyLeaveDraft,
  entitlementsFields,
  overlappingLeaves,
  previewLeaveBalances,
  removeLeave,
  setLeaveEntitlement,
  upsertLeave,
} from './ops';

/** Ids id-1, id-2…, a fixed instant and a fixed today, so every result is exact. */
function fakeDeps(now = '2026-04-15T12:00:00.000Z', today = '2026-04-15'): InputsOpDeps & { issued: string[] } {
  const issued: string[] = [];
  return {
    issued,
    newId: () => {
      const id = `id-${issued.length + 1}`;
      issued.push(id);
      return id;
    },
    now: () => now,
    today: () => today,
  };
}

function record(): DepartmentRecord {
  const base = newDepartmentRecord('Inputs Ops Test', 'saudi-scfhs');
  return {
    ...base,
    department: {
      ...base.department,
      id: 'dept-1',
      doctors: [
        { id: 'dr-1', name: 'Resident One', gradeId: 'junior' },
        { id: 'dr-2', name: 'Consultant One', gradeId: 'consultant' },
      ],
    },
  };
}

const LEAVE_1: LeaveRecord = { id: 'l1', doctorId: 'dr-1', from: '2026-04-01', to: '2026-04-03', type: 'annual' };
const LEAVE_2: LeaveRecord = { id: 'l2', doctorId: 'dr-2', from: '2026-05-10', to: '2026-05-12', type: 'conference' };

function withLeaves(extra: LeaveRecord[] = []): DepartmentRecord {
  return { ...record(), leaves: [LEAVE_1, LEAVE_2, ...extra] };
}

describe('LEAVE_TYPES', () => {
  it('lists the types in the screen’s order, ending with "other"', () => {
    expect(LEAVE_TYPES).toEqual(['annual', 'eid', 'conference', 'emergency', 'sick', 'maternity', 'other']);
  });
});

describe('overlappingLeaves', () => {
  it('lists the month’s Leaves with names and day counts, and invalid dates in every month', () => {
    const r = withLeaves([{ id: 'bad', doctorId: 'dr-1', from: '', to: '2026-04-20', type: 'annual' }]);
    const rows = overlappingLeaves(r, '2026-04');
    // The full April list (l2 is wholly in May with real dates, so it stays out).
    expect(rows).toEqual([
      { id: 'l1', doctorId: 'dr-1', doctorName: 'Resident One', type: 'annual', from: '2026-04-01', to: '2026-04-03', days: 3, invalid: false },
      { id: 'bad', doctorId: 'dr-1', doctorName: 'Resident One', type: 'annual', from: '', to: '2026-04-20', days: null, invalid: true },
    ]);
    // A Leave wholly in another month (l2, May, real dates) stays out of this month's list…
    expect(overlappingLeaves(r, '2026-04').map((l) => l.id)).toEqual(['l1', 'bad']);
    expect(overlappingLeaves(r, '2026-05').map((l) => l.id)).toEqual(['l2', 'bad']);
    // …but a Leave whose dates are not real dates is always listed, always deletable.
    expect(overlappingLeaves(r, '2026-06').map((l) => l.id)).toEqual(['bad']);
  });

  it('falls back to the doctor id for an unknown doctor', () => {
    const r = withLeaves([{ id: 'l3', doctorId: 'dr-x', from: '2026-04-10', to: '2026-04-11', type: 'sick' }]);
    expect(overlappingLeaves(r, '2026-04').find((l) => l.id === 'l3')!.doctorName).toBe('dr-x');
  });

  it('shows a stored type of undefined as "other"', () => {
    const r = withLeaves([{ id: 'l3', doctorId: 'dr-1', from: '2026-04-10', to: '2026-04-11' }]);
    expect(overlappingLeaves(r, '2026-04').find((l) => l.id === 'l3')!.type).toBe('other');
  });
});

describe('emptyLeaveDraft', () => {
  it('spans the whole month, as the add form does', () => {
    expect(emptyLeaveDraft('dr-1', '2026-04')).toEqual({ id: null, doctorId: 'dr-1', type: 'annual', from: '2026-04-01', to: '2026-04-30' });
  });
});

describe('applyLeaveFrom', () => {
  it('moves `to` along when `from` passes it', () => {
    const draft = { ...emptyLeaveDraft('dr-1', '2026-04'), to: '2026-04-10' };
    expect(applyLeaveFrom(draft, '2026-04-20')).toEqual({ ...draft, from: '2026-04-20', to: '2026-04-20' });
  });

  it('leaves `to` alone when `from` does not pass it, and when `from` is not a real date', () => {
    const draft = { ...emptyLeaveDraft('dr-1', '2026-04'), to: '2026-04-10' };
    expect(applyLeaveFrom(draft, '2026-04-05').to).toBe('2026-04-10');
    expect(applyLeaveFrom(draft, '').to).toBe('2026-04-10');
  });
});

describe('upsertLeave', () => {
  it('appends a new Leave with the record’s key order', () => {
    const deps = fakeDeps();
    const res = upsertLeave(withLeaves(), { draft: { id: null, doctorId: 'dr-1', type: 'annual', from: '2026-04-20', to: '2026-04-25' } }, deps);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(JSON.stringify(res.record.leaves.at(-1))).toBe('{"id":"id-1","doctorId":"dr-1","from":"2026-04-20","to":"2026-04-25","type":"annual"}');
    expect(res.record.leaves).toHaveLength(3);
  });

  it('replaces the edited Leave and keeps the others byte-identical', () => {
    const res = upsertLeave(withLeaves(), { draft: { id: 'l1', doctorId: 'dr-1', type: 'eid', from: '2026-04-01', to: '2026-04-06' } }, fakeDeps());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.record.leaves.find((l) => l.id === 'l1')).toEqual({ id: 'l1', doctorId: 'dr-1', from: '2026-04-01', to: '2026-04-06', type: 'eid' });
    expect(res.record.leaves.find((l) => l.id === 'l2')).toEqual(LEAVE_2);
  });

  it('refuses the same dates the screen refuses, and does not move the record', () => {
    const r = withLeaves();
    for (const draft of [
      { id: null, doctorId: 'dr-1', type: 'annual', from: '2026-04-10', to: '2026-04-08' }, // beforeFrom
      { id: null, doctorId: 'dr-1', type: 'annual', from: '', to: '2026-04-08' }, // invalid from
      { id: null, doctorId: '', type: 'annual', from: '2026-04-01', to: '2026-04-08' }, // no doctor: no message today
    ]) {
      const res = upsertLeave(r, { draft }, fakeDeps());
      expect(res.ok).toBe(false);
    }
    expect(upsertLeave(r, { draft: { id: null, doctorId: 'dr-1', type: 'annual', from: '2026-04-10', to: '2026-04-08' } }, fakeDeps())).toEqual({
      ok: false,
      errors: { to: 'beforeFrom' },
    });
  });
});

describe('removeLeave', () => {
  it('gate a: removes the Leave and keeps the others', () => {
    const res = removeLeave(withLeaves(), { id: 'l1' }, fakeDeps());
    expect(res.leaves).toEqual([LEAVE_2]);
  });
});

describe('previewLeaveBalances', () => {
  it('applies the draft and reports the over-entitlement warning the screen shows', () => {
    const r = withLeaves();
    const rows = previewLeaveBalances(r, { id: null, doctorId: 'dr-1', type: 'annual', from: '2026-04-05', to: '2026-04-30' });
    const annual = rows.find((row) => row.type === 'annual')!;
    // l1 already used 3 of the 28-day entitlement; the draft adds 26 → over.
    expect(annual).toMatchObject({ entitled: 28, used: 29, remaining: -1, over: true });
  });

  it('replaces the edited Leave rather than stacking on it', () => {
    const r = withLeaves();
    const rows = previewLeaveBalances(r, { id: 'l1', doctorId: 'dr-1', type: 'annual', from: '2026-04-01', to: '2026-04-02' });
    expect(rows.find((row) => row.type === 'annual')!.used).toBe(2);
  });

  it('is empty while the draft could not save', () => {
    const r = withLeaves();
    expect(previewLeaveBalances(r, { id: null, doctorId: '', type: 'annual', from: '2026-04-01', to: '2026-04-02' })).toEqual([]);
    expect(previewLeaveBalances(r, { id: null, doctorId: 'dr-1', type: 'annual', from: '2026-04-10', to: '2026-04-01' })).toEqual([]);
    expect(previewLeaveBalances(r, { id: null, doctorId: 'dr-1', type: 'annual', from: '', to: '2026-04-01' })).toEqual([]);
  });

  it('gives a consultant no rows at all', () => {
    expect(previewLeaveBalances(withLeaves(), { id: null, doctorId: 'dr-2', type: 'annual', from: '2026-04-01', to: '2026-04-02' })).toEqual([]);
  });
});

describe('balancesRows', () => {
  it('rows every resident with their name; consultants have no balances', () => {
    const rows = balancesRows(withLeaves(), '2026-04');
    expect(rows.every((row) => row.doctor === 'Resident One')).toBe(true);
    expect(rows.find((row) => row.type === 'annual')).toMatchObject({ doctor: 'Resident One', entitled: 28, used: 3, remaining: 25, over: false });
    expect(JSON.stringify(Object.keys(rows[0]!))).toBe('["doctor","type","entitled","used","remaining","source","over"]');
  });
});

describe('entitlementsFields', () => {
  it('fields for every type but "other", from the record', () => {
    const fields = entitlementsFields(record());
    expect(fields.map((f) => f.type)).toEqual(['annual', 'eid', 'conference', 'emergency', 'sick', 'maternity']);
    expect(fields.find((f) => f.type === 'annual')).toMatchObject({ days: 28 });
    expect(fields.find((f) => f.type === 'annual')!.source).toContain('SCFHS');
  });

  it('falls back to the Preset for a document saved before entitlements were stored', () => {
    const r = { ...record(), leaveEntitlements: undefined };
    expect(entitlementsFields(r).map((f) => f.days)).toEqual([28, 0, 7, 4, 0, 0]);
    // A type with no row at all is 0 with no citation.
    const partial = { ...record(), leaveEntitlements: [{ type: 'annual', days: 30, source: '' }] };
    expect(entitlementsFields(partial).find((f) => f.type === 'eid')).toEqual({ type: 'eid', days: 0, source: '' });
  });
});

describe('setLeaveEntitlement', () => {
  it('saves an edited value with an empty source, keeping the record’s other rows', () => {
    const res = setLeaveEntitlement(record(), { type: 'annual', raw: '40' }, fakeDeps());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.record.leaveEntitlements!.find((e) => e.type === 'annual')).toEqual({ type: 'annual', days: 40, source: '' });
    expect(res.record.leaveEntitlements!.find((e) => e.type === 'conference')!.days).toBe(7);
  });

  it('gate a: zero saves as 0 ("set by the hospital"), not as the Preset value', () => {
    const res = setLeaveEntitlement(record(), { type: 'conference', raw: '0' }, fakeDeps());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.record.leaveEntitlements!.find((e) => e.type === 'conference')).toEqual({ type: 'conference', days: 0, source: '' });
  });

  it('appends a row for a type with none, in the record’s key order', () => {
    const r = { ...record(), leaveEntitlements: [{ type: 'annual', days: 28, source: 'Preset' }] };
    const res = setLeaveEntitlement(r, { type: 'eid', raw: '6' }, fakeDeps());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(JSON.stringify(res.record.leaveEntitlements!.at(-1))).toBe('{"type":"eid","days":6,"source":""}');
  });

  it('gate b: reads both Arabic digit families', () => {
    for (const [raw, days] of [
      ['٤٠', 40], // Arabic-Indic
      ['۴۰', 40], // Eastern Arabic-Indic
    ] as const) {
      const res = setLeaveEntitlement(record(), { type: 'annual', raw }, fakeDeps());
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.record.leaveEntitlements!.find((e) => e.type === 'annual')!.days).toBe(days);
    }
  });

  it('keeps the current value for empty text, and for the same value, without moving the record', () => {
    const r = record();
    expect(setLeaveEntitlement(r, { type: 'annual', raw: '' }, fakeDeps())).toEqual({ ok: true, record: r });
    expect(setLeaveEntitlement(r, { type: 'annual', raw: ' 28 ' }, fakeDeps())).toEqual({ ok: true, record: r });
  });

  it('refuses unreadable and negative text; the record does not move', () => {
    for (const raw of ['plenty', '-5', '2.5']) {
      expect(setLeaveEntitlement(record(), { type: 'annual', raw }, fakeDeps())).toEqual({ ok: false, reason: 'unreadable' });
    }
  });
});
