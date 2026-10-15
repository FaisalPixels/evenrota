/**
 * Unit tests for the inputs operations (plan 209w): one per operation, with
 * deterministic ids, instants and dates. The byte-level shapes (key order,
 * omitted fields) are pinned with JSON.stringify, since the Apple core must
 * write identical records.
 */
import { describe, expect, it } from 'vitest';
import type { CandidateNote, EmptySlot, ValidateInput, ValidationResult } from '@rota/engine';
import { newDepartmentRecord } from '../../state/factory';
import type { DayOffRequestRecord, DepartmentRecord, LeaveRecord } from '../../state/types';
import type { InputsOpDeps } from './ops';
import {
  LEAVE_TYPES,
  addDayOffRequest,
  applyLeaveFrom,
  balancesRows,
  buildDayOffValidateInputs,
  dayOffUnfillable,
  deadlineCountdown,
  setDeadline,
  setRequestCap,
  addHoliday,
  emptyLeaveDraft,
  entitlementsFields,
  editHolidayAt,
  holidayRows,
  monthRequests,
  overlappingLeaves,
  previewLeaveBalances,
  preferenceRows,
  removeDayOffRequest,
  removeLeave,
  removeHolidayAt,
  removePreference,
  setLeaveEntitlement,
  setRequestStatus,
  upsertLeave,
  upsertPreference,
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

// ── Day-off Requests ──────────────────────────────────────────────────────

function request(doctorId: string, date: string, createdAt: string, status: DayOffRequestRecord['status'] = 'pending', id = `r-${date}-${createdAt}`): DayOffRequestRecord {
  return { id, doctorId, date, status, createdAt };
}

function withRequests(...requests: DayOffRequestRecord[]): DepartmentRecord {
  return { ...record(), dayOffRequests: requests };
}

describe('monthRequests', () => {
  it('keeps the month’s requests, sorted by date then createdAt', () => {
    const r = withRequests(
      request('dr-1', '2026-04-14', '2026-03-02T09:00:00.000Z'),
      request('dr-1', '2026-04-07', '2026-03-05T09:00:00.000Z'),
      request('dr-2', '2026-04-07', '2026-03-01T09:00:00.000Z'),
      request('dr-1', '2026-05-02', '2026-03-01T09:00:00.000Z'),
    );
    expect(monthRequests(r, '2026-04').map((d) => d.id)).toEqual(['r-2026-04-07-2026-03-01T09:00:00.000Z', 'r-2026-04-07-2026-03-05T09:00:00.000Z', 'r-2026-04-14-2026-03-02T09:00:00.000Z']);
    expect(monthRequests(r, '2026-05').map((d) => d.id)).toEqual(['r-2026-05-02-2026-03-01T09:00:00.000Z']);
    // The stored list keeps its own order.
    expect(r.dayOffRequests[0]!.date).toBe('2026-04-14');
  });
});

describe('addDayOffRequest', () => {
  it('adds a pending request: id and createdAt from deps, the note trimmed', () => {
    const deps = fakeDeps('2026-04-15T12:00:00.000Z');
    const res = addDayOffRequest(withRequests(), { doctorId: 'dr-1', date: '2026-04-20', note: '  wedding  ' }, deps);
    expect(res.dayOffRequests).toHaveLength(1);
    expect(JSON.stringify(res.dayOffRequests[0])).toBe(
      '{"id":"id-1","doctorId":"dr-1","date":"2026-04-20","status":"pending","note":"wedding","createdAt":"2026-04-15T12:00:00.000Z"}',
    );
  });

  it('omits an empty note from the JSON entirely', () => {
    const res = addDayOffRequest(withRequests(), { doctorId: 'dr-1', date: '2026-04-20', note: '   ' }, fakeDeps());
    expect(JSON.stringify(res.dayOffRequests[0])).toBe('{"id":"id-1","doctorId":"dr-1","date":"2026-04-20","status":"pending","createdAt":"2026-04-15T12:00:00.000Z"}');
  });

  it('adds nothing without a doctor or a date (the screen keeps the form)', () => {
    const r = withRequests();
    expect(addDayOffRequest(r, { doctorId: '', date: '2026-04-20', note: '' }, fakeDeps())).toBe(r);
    expect(addDayOffRequest(r, { doctorId: 'dr-1', date: '', note: '' }, fakeDeps())).toBe(r);
  });
});

describe('setRequestStatus', () => {
  it('sets the status by id, keeping the request’s other fields', () => {
    const r = withRequests(request('dr-1', '2026-04-05', '2026-03-01T09:00:00.000Z', 'pending', 'r1'));
    const res = setRequestStatus(r, { id: 'r1', status: 'declined' }, fakeDeps());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.record.dayOffRequests[0]).toEqual({ id: 'r1', doctorId: 'dr-1', date: '2026-04-05', status: 'declined', createdAt: '2026-03-01T09:00:00.000Z' });
  });

  it('with a snapshot, applies the approval only when the request is still exactly that one (plan 206y step 14)', () => {
    const snapshot = request('dr-1', '2026-04-05', '2026-03-01T09:00:00.000Z', 'pending', 'r1');
    // Unchanged: applied.
    expect(setRequestStatus(withRequests(snapshot), { id: 'r1', status: 'approved', snapshot }, fakeDeps()).ok).toBe(true);
    // Deleted meanwhile: gone, record does not move.
    expect(setRequestStatus(withRequests(), { id: 'r1', status: 'approved', snapshot }, fakeDeps())).toEqual({ ok: false, reason: 'gone' });
    // Status changed meanwhile: changed.
    const declined = { ...snapshot, status: 'declined' as const };
    expect(setRequestStatus(withRequests(declined), { id: 'r1', status: 'approved', snapshot }, fakeDeps())).toEqual({ ok: false, reason: 'changed' });
    // Dates changed meanwhile: changed.
    const moved = { ...snapshot, date: '2026-04-20' };
    expect(setRequestStatus(withRequests(moved), { id: 'r1', status: 'approved', snapshot }, fakeDeps())).toEqual({ ok: false, reason: 'changed' });
  });

  it('re-checks the cap at the final approval update, against the record it is writing (plan 209w edge case)', () => {
    // Cap 1; a second approval for the same doctor landed while the check ran.
    const snapshot = request('dr-1', '2026-04-05', '2026-03-01T09:00:00.000Z', 'pending', 'r1');
    const r = {
      ...withRequests(snapshot, request('dr-1', '2026-04-08', '2026-03-01T09:00:00.000Z', 'approved', 'r2')),
      requestCapPerMonth: 1,
    };
    expect(setRequestStatus(r, { id: 'r1', status: 'approved', snapshot }, fakeDeps())).toEqual({ ok: false, reason: 'cap' });
    // Declining and resetting never meet the cap, and an approval still under it passes.
    expect(setRequestStatus(r, { id: 'r1', status: 'declined', snapshot }, fakeDeps()).ok).toBe(true);
    const under = { ...r, requestCapPerMonth: 2 };
    expect(setRequestStatus(under, { id: 'r1', status: 'approved', snapshot }, fakeDeps()).ok).toBe(true);
  });
});

describe('removeDayOffRequest', () => {
  it('gate a: removes the request; the others stay', () => {
    const r1 = request('dr-1', '2026-04-05', '2026-03-01T09:00:00.000Z', 'pending', 'r1');
    const r2 = request('dr-2', '2026-04-06', '2026-03-01T09:00:00.000Z', 'pending', 'r2');
    expect(removeDayOffRequest(withRequests(r1, r2), { id: 'r1' }, fakeDeps()).dayOffRequests).toEqual([r2]);
  });
});

describe('buildDayOffValidateInputs', () => {
  it('builds the two calls-free inputs: as stored, and with the matching requests approved', () => {
    const r = withRequests(
      request('dr-1', '2026-04-05', '2026-03-01T09:00:00.000Z', 'pending', 'r1'),
      request('dr-1', '2026-04-05', '2026-03-02T09:00:00.000Z', 'declined', 'r2'),
      request('dr-2', '2026-04-05', '2026-03-03T09:00:00.000Z', 'pending', 'r3'),
    );
    const { baseline, proposed } = buildDayOffValidateInputs(r, '2026-04', r.dayOffRequests[0]!);
    expect(baseline.calls).toEqual([]);
    expect(proposed.calls).toEqual([]);
    expect(baseline.dayOffRequests?.map((d) => d.status)).toEqual(['pending', 'declined', 'pending']);
    // Every doctor-and-date match is approved, whatever its status today —
    // the same rule the screen’s check has always used; everyone else stays.
    expect(proposed.dayOffRequests?.map((d) => d.status)).toEqual(['approved', 'approved', 'pending']);
    // The rest of the month input is carried through untouched.
    expect(proposed.department).toBe(baseline.department);
    expect(proposed.month).toBe('2026-04');
  });
});

describe('dayOffUnfillable', () => {
  function note(status: CandidateNote['status'], id: string): CandidateNote {
    return { doctorId: id, doctorName: id, status, reasons: status === 'blocked' ? [`on Leave (${id})`] : [] };
  }

  function emptyOn(date: string, slotId: string, candidates: CandidateNote[]): EmptySlot {
    return { date, slotId, message: `${slotId} on ${date} is empty`, candidates };
  }

  function result(empty: EmptySlot[]): ValidationResult {
    return { breaks: [], empty, fairness: [], strictCost: 0, softCost: 0 };
  }

  it('returns the Slot the approval makes unfillable, with the blocked candidates’ reasons', async () => {
    const r = withRequests(request('dr-1', '2026-04-14', '2026-03-01T09:00:00.000Z', 'pending', 'r1'));
    const validate = (input: ValidateInput) =>
      Promise.resolve(result(input.dayOffRequests?.some((d) => d.status === 'approved')
        ? [emptyOn('2026-04-14', 'ward', [note('blocked', 'dr-2'), note('blocked', 'dr-1')])]
        : [emptyOn('2026-04-14', 'ward', [note('blocked', 'dr-2'), note('free', 'dr-1')])]));
    const unfillable = await dayOffUnfillable(r, '2026-04', r.dayOffRequests[0]!, validate);
    expect(unfillable).toEqual([
      { slotId: 'ward', date: '2026-04-14', message: 'ward on 2026-04-14 is empty', reasons: ['on Leave (dr-2)', 'on Leave (dr-1)'] },
    ]);
  });

  it('returns [] when another doctor still covers the Slot', async () => {
    const r = withRequests(request('dr-1', '2026-04-14', '2026-03-01T09:00:00.000Z', 'pending', 'r1'));
    // The requester becomes blocked, but dr-2 still covers: no warning.
    const validate = (input: ValidateInput) =>
      Promise.resolve(result([emptyOn('2026-04-14', 'ward', input.dayOffRequests?.some((d) => d.status === 'approved') ? [note('blocked', 'dr-1'), note('free', 'dr-2')] : [note('free', 'dr-1'), note('free', 'dr-2')])]));
    expect(await dayOffUnfillable(r, '2026-04', r.dayOffRequests[0]!, validate)).toEqual([]);
  });

  it('never looks at Slots on other dates', async () => {
    const r = withRequests(request('dr-1', '2026-04-14', '2026-03-01T09:00:00.000Z', 'pending', 'r1'));
    const validate = (input: ValidateInput) =>
      Promise.resolve(result(input.dayOffRequests?.some((d) => d.status === 'approved') ? [emptyOn('2026-04-15', 'ward', [note('blocked', 'dr-2')])] : []));
    expect(await dayOffUnfillable(r, '2026-04', r.dayOffRequests[0]!, validate)).toEqual([]);
  });
});

// ── Preferences ───────────────────────────────────────────────────────────

import type { PreferenceRecord } from '../../state/types';

function withPreferences(...preferences: PreferenceRecord[]): DepartmentRecord {
  return { ...record(), preferences };
}

describe('upsertPreference', () => {
  it('gate b: saves an Arabic doctor’s want-date with the record’s key order and shape', () => {
    const r = { ...record() };
    r.department.doctors = [...r.department.doctors, { id: 'dr-9', name: 'أحمد التميمي', gradeId: 'junior' }];
    const res = upsertPreference(r, { draft: { id: null, doctorId: 'dr-9', kind: 'want-date', date: '2026-04-09', weekday: 0, weight: 3 } }, fakeDeps());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(JSON.stringify(res.record.preferences[0])).toBe('{"id":"id-1","doctorId":"dr-9","weight":3,"kind":"want-date","date":"2026-04-09"}');
  });

  it('the kind decides the shape: avoid-date carries a date, avoid-weekday a weekday, never both', () => {
    const avoidDate = upsertPreference(record(), { draft: { id: null, doctorId: 'dr-1', kind: 'avoid-date', date: '2026-04-20', weekday: 5, weight: 1 } }, fakeDeps());
    expect(avoidDate.ok && JSON.stringify(avoidDate.record.preferences[0])).toBe('{"id":"id-1","doctorId":"dr-1","weight":1,"kind":"avoid-date","date":"2026-04-20"}');
    const avoidWeekday = upsertPreference(record(), { draft: { id: null, doctorId: 'dr-1', kind: 'avoid-weekday', date: '', weekday: 5, weight: 2 } }, fakeDeps());
    expect(avoidWeekday.ok && JSON.stringify(avoidWeekday.record.preferences[0])).toBe('{"id":"id-1","doctorId":"dr-1","weight":2,"kind":"avoid-weekday","weekday":5}');
  });

  it('replaces the edited Preference and keeps the others', () => {
    const p1: PreferenceRecord = { id: 'p1', doctorId: 'dr-1', kind: 'avoid-date', date: '2026-04-20', weight: 2 };
    const p2: PreferenceRecord = { id: 'p2', doctorId: 'dr-2', kind: 'want-date', date: '2026-04-02', weight: 1 };
    const res = upsertPreference(withPreferences(p1, p2), { draft: { id: 'p1', doctorId: 'dr-1', kind: 'avoid-date', date: '2026-04-21', weekday: 0, weight: 2 } }, fakeDeps());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.record.preferences.find((p) => p.id === 'p1')).toEqual({ id: 'p1', doctorId: 'dr-1', kind: 'avoid-date', date: '2026-04-21', weight: 2 });
    expect(res.record.preferences.find((p) => p.id === 'p2')).toEqual(p2);
  });

  it('refuses a date kind whose date is not a real calendar date, and a draft with no doctor', () => {
    const r = withPreferences({ id: 'p1', doctorId: 'dr-1', kind: 'avoid-date', date: '2026-04-20', weight: 2 });
    expect(upsertPreference(r, { draft: { id: null, doctorId: 'dr-1', kind: 'avoid-date', date: '', weekday: 0, weight: 2 } }, fakeDeps())).toEqual({
      ok: false,
      errors: { date: 'invalid' },
    });
    expect(upsertPreference(r, { draft: { id: null, doctorId: '', kind: 'avoid-date', date: '2026-04-20', weekday: 0, weight: 2 } }, fakeDeps())).toEqual({ ok: false, errors: {} });
    expect(r.preferences).toHaveLength(1);
  });
});

describe('removePreference', () => {
  it('gate a: removes the Preference; the others stay', () => {
    const p1: PreferenceRecord = { id: 'p1', doctorId: 'dr-1', kind: 'avoid-date', date: '2026-04-20', weight: 2 };
    const p2: PreferenceRecord = { id: 'p2', doctorId: 'dr-2', kind: 'want-date', date: '2026-04-02', weight: 1 };
    expect(removePreference(withPreferences(p1, p2), { id: 'p1' }, fakeDeps()).preferences).toEqual([p2]);
  });
});

describe('preferenceRows', () => {
  it('structures every row: doctor name, kind, the kind’s value, weight, invalid flag', () => {
    const r = withPreferences(
      { id: 'p1', doctorId: 'dr-1', kind: 'avoid-date', date: '2026-04-20', weight: 2 },
      { id: 'p2', doctorId: 'dr-2', kind: 'want-date', date: '2026-04-02', weight: 3 },
      { id: 'p3', doctorId: 'dr-1', kind: 'avoid-weekday', weekday: 5 },
      { id: 'p4', doctorId: 'dr-1', kind: 'want-date', date: '' },
    );
    expect(preferenceRows(r)).toEqual([
      { id: 'p1', doctorId: 'dr-1', doctorName: 'Resident One', kind: 'avoid-date', date: '2026-04-20', weekday: null, weight: 2, invalid: false },
      { id: 'p2', doctorId: 'dr-2', doctorName: 'Consultant One', kind: 'want-date', date: '2026-04-02', weekday: null, weight: 3, invalid: false },
      { id: 'p3', doctorId: 'dr-1', doctorName: 'Resident One', kind: 'avoid-weekday', date: null, weekday: 5, weight: 2, invalid: false },
      { id: 'p4', doctorId: 'dr-1', doctorName: 'Resident One', kind: 'want-date', date: '', weekday: null, weight: 2, invalid: true },
    ]);
  });

  it('marks an out-of-range weekday invalid, and falls back to the doctor id', () => {
    const r = withPreferences(
      { id: 'p1', doctorId: 'dr-x', kind: 'avoid-weekday', weekday: 9 as never, weight: 1 },
    );
    const rows = preferenceRows(r);
    expect(rows[0]).toMatchObject({ doctorName: 'dr-x', weekday: 9, invalid: true });
  });
});

// ── Holidays ──────────────────────────────────────────────────────────────

import type { Holiday } from '@rota/engine';
import { addSaudiHolidays } from './holidays';

function withHolidays(...holidays: Holiday[]): DepartmentRecord {
  return { ...record(), department: { ...record().department, holidays } };
}

const FITR: Holiday = { name: 'Eid al-Fitr', from: '2026-03-20', to: '2026-03-22' };

/** A department whose two Eids both carry estimate keys, as addSaudiHolidays leaves it. */
function saudiHolidaysRecord(): DepartmentRecord {
  const r = addSaudiHolidays(withHolidays(), 2026);
  return r;
}

describe('addHoliday', () => {
  it('appends a Holiday with the trimmed name, after the stored ones', () => {
    const res = addHoliday(withHolidays(FITR), { name: '  Department Day  ', from: '2026-07-01', to: '2026-07-02' }, fakeDeps());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.record.department.holidays).toEqual([FITR, { name: 'Department Day', from: '2026-07-01', to: '2026-07-02' }]);
  });

  it('gate b: appends an Arabic-named Holiday verbatim — names are data, compared across years', () => {
    const res = addHoliday(withHolidays(FITR), { name: '  مهرجان القسم  ', from: '2026-07-01', to: '2026-07-02' }, fakeDeps());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.record.department.holidays.at(-1)).toEqual({ name: 'مهرجان القسم', from: '2026-07-01', to: '2026-07-02' });
  });

  it('refuses a blank name or date, and a from past its to; the record does not move', () => {
    for (const [name, from, to] of [
      ['', '2026-07-01', '2026-07-02'],
      ['Department Day', '', '2026-07-02'],
      ['Department Day', '2026-07-01', ''],
      ['Department Day', '2026-07-02', '2026-07-01'],
    ] as const) {
      expect(addHoliday(withHolidays(FITR), { name, from, to }, fakeDeps())).toEqual({ ok: false });
    }
  });
});

describe('editHolidayAt', () => {
  it('edits the second of two identical Holidays by its index (plan 206y step 17)', () => {
    const twin: Holiday = { name: 'Twin Day', from: '2026-07-01', to: '2026-07-01' };
    const r = withHolidays(FITR, { ...twin }, { ...twin });
    const res = editHolidayAt(r, { original: twin, index: 2, prefix: [FITR, twin], name: 'Twin Day', from: '2026-07-01', to: '2026-07-02' }, fakeDeps());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.record.department.holidays).toEqual([FITR, twin, { name: 'Twin Day', from: '2026-07-01', to: '2026-07-02' }]);
  });

  it('does not edit an identical twin when the edited row was deleted while its form was open (plan 209w edge case)', () => {
    // Same name and start, different end: the edited row's own Delete removes it.
    const edited: Holiday = { name: 'Twin Day', from: '2026-07-01', to: '2026-07-03' };
    const twin: Holiday = { name: 'Twin Day', from: '2026-07-01', to: '2026-07-05' };
    const deleted = withHolidays(FITR, edited, twin); // the edited row was at index 1
    const afterDeletion = { ...deleted, department: { ...deleted.department, holidays: [FITR, twin] } };
    const res = editHolidayAt(afterDeletion, { original: edited, index: 1, prefix: [FITR], name: 'Twin Day', from: edited.from, to: '2026-07-04' }, fakeDeps());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // The twin keeps its own end date: nothing was edited in the deleted row's place.
    expect(res.record.department.holidays.filter((h) => h.name === 'Twin Day')).toEqual([twin]);
    expect(res.record).toBe(afterDeletion);
  });

  it('falls back to the identity when earlier rows were deleted meanwhile (plan 018c finding 15)', () => {
    // The form opened on National Day at index 1; Founding Day (index 0) was deleted since.
    const r = saudiHolidaysRecord();
    const founding = r.department.holidays[0]!;
    const original = r.department.holidays[1]!; // National Day, at index 1 when Edit was pressed
    const shifted = { ...r, department: { ...r.department, holidays: r.department.holidays.filter((h) => h !== founding) } };
    const res = editHolidayAt(shifted, { original, index: 1, prefix: [founding], name: 'National Day', from: original.from, to: '2026-09-24' }, fakeDeps());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.record.department.holidays.find((h) => h.name === 'National Day')).toEqual({ name: 'National Day', from: '2026-09-23', to: '2026-09-24' });
  });

  it('a Holiday deleted while its form was open stays deleted (no identical twin)', () => {
    const r = saudiHolidaysRecord();
    const original = r.department.holidays[2]!; // Eid al-Fitr
    const deleted = { ...r, department: { ...r.department, holidays: r.department.holidays.filter((h) => h.name !== 'Eid al-Fitr') } };
    const res = editHolidayAt(deleted, { original, index: 2, prefix: r.department.holidays.slice(0, 2), name: 'Eid al-Fitr', from: original.from, to: '2026-03-25' }, fakeDeps());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.record).toBe(deleted);
    expect(res.record.department.holidays.some((h) => h.name === 'Eid al-Fitr')).toBe(false);
  });

  it('maintains the estimate keys: moving an estimated Eid drops its key; only `to` keeps it', () => {
    const r = saudiHolidaysRecord();
    const fitr = r.department.holidays[2]!;
    const prefix = r.department.holidays.slice(0, 2);
    const moved = editHolidayAt(r, { original: fitr, index: 2, prefix, name: 'Eid al-Fitr', from: '2026-03-21', to: '2026-03-23' }, fakeDeps());
    expect(moved.ok && moved.record.estimatedHolidays['Eid al-Fitr|2026-03-20']).toBeUndefined();
    expect(moved.ok && moved.record.estimatedHolidays['Eid al-Fitr|2026-03-21']).toBeUndefined();
    const extended = editHolidayAt(r, { original: fitr, index: 2, prefix, name: 'Eid al-Fitr', from: fitr.from, to: '2026-03-23' }, fakeDeps());
    expect(extended.ok && extended.record.estimatedHolidays['Eid al-Fitr|2026-03-20']).toBe(true);
    expect(extended.ok && extended.record.estimatedHolidays['Eid al-Adha|2026-05-26']).toBe(true);
  });
});

describe('removeHolidayAt', () => {
  it('gate a: removes an estimated Holiday and exactly its estimate key; the other keys survive', () => {
    const r = saudiHolidaysRecord();
    const res = removeHolidayAt(r, { name: 'Eid al-Adha', from: '2026-05-26' }, fakeDeps());
    expect(res.department.holidays.map((h) => h.name)).toEqual(['Founding Day', 'National Day', 'Eid al-Fitr']);
    expect(res.estimatedHolidays['Eid al-Adha|2026-05-26']).toBeUndefined();
    expect(res.estimatedHolidays['Eid al-Fitr|2026-03-20']).toBe(true);
  });

  it('resolves the first Holiday with the name and start date, as the screen’s delete always has', () => {
    const twin: Holiday = { name: 'Twin Day', from: '2026-07-01', to: '2026-07-01' };
    const other: Holiday = { name: 'Twin Day', from: '2026-07-01', to: '2026-07-05' };
    const res = removeHolidayAt(withHolidays(FITR, twin, other), { name: 'Twin Day', from: '2026-07-01' }, fakeDeps());
    expect(res.department.holidays).toEqual([FITR, other]);
  });

  it('is a no-op for a Holiday that is not there', () => {
    const r = saudiHolidaysRecord();
    expect(removeHolidayAt(r, { name: 'No Such Day', from: '2026-07-01' }, fakeDeps())).toBe(r);
  });
});

describe('holidayRows', () => {
  it('sorts by start date and carries each row’s stored index and estimated flag', () => {
    const rows = holidayRows(saudiHolidaysRecord());
    expect(rows.map((row) => row.holiday.name)).toEqual(['Founding Day', 'Eid al-Fitr', 'Eid al-Adha', 'National Day']);
    expect(rows.map((row) => row.index)).toEqual([0, 2, 3, 1]);
    expect(rows.map((row) => row.estimated)).toEqual([false, true, true, false]);
  });
});

// ── Deadlines ─────────────────────────────────────────────────────────────

describe('setDeadline', () => {
  it('sets each deadline, creating the month record on first save', () => {
    const r = record();
    const withRequest = setDeadline(r, { month: '2026-04', field: 'requestDeadline', value: '2026-04-01' }, fakeDeps());
    expect(withRequest.months['2026-04']!.requestDeadline).toBe('2026-04-01');
    const withDue = setDeadline(withRequest, { month: '2026-04', field: 'dueDate', value: '2026-04-25' }, fakeDeps());
    expect(withDue.months['2026-04']!.dueDate).toBe('2026-04-25');
    expect(withDue.months['2026-04']!.requestDeadline).toBe('2026-04-01');
  });

  it('gate a: clearing removes the field itself, never an empty string; the month record survives', () => {
    let r = setDeadline(record(), { month: '2026-04', field: 'requestDeadline', value: '2026-04-01' }, fakeDeps());
    r = setDeadline(r, { month: '2026-04', field: 'dueDate', value: '2026-04-25' }, fakeDeps());
    for (const field of ['requestDeadline', 'dueDate'] as const) {
      r = setDeadline(r, { month: '2026-04', field, value: undefined }, fakeDeps());
      expect(r.months['2026-04']![field]).toBeUndefined();
      expect(Object.hasOwn(r.months['2026-04']!, field)).toBe(false);
    }
    expect(r.months['2026-04']!.month).toBe('2026-04');
  });
});

describe('setRequestCap', () => {
  it('gate a: empty text means no cap (null), never 0', () => {
    const r = { ...record(), requestCapPerMonth: 2 };
    const res = setRequestCap(r, { raw: '' }, fakeDeps());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.record.requestCapPerMonth).toBeNull();
  });

  it('gate a: zero stays a real 0, which blocks every approval', () => {
    const res = setRequestCap({ ...record(), requestCapPerMonth: 2 }, { raw: '0' }, fakeDeps());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.record.requestCapPerMonth).toBe(0);
  });

  it('gate b: saves whole numbers from both Arabic digit families', () => {
    for (const [raw, cap] of [
      ['4', 4],
      ['٤', 4], // Arabic-Indic
      ['۴', 4], // Eastern Arabic-Indic
      ['١٢', 12],
    ] as const) {
      const res = setRequestCap(record(), { raw }, fakeDeps());
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.record.requestCapPerMonth).toBe(cap);
    }
  });

  it('refuses unreadable, negative and fractional text; the record does not move', () => {
    for (const raw of ['twelve', '-1', '2.5', '٤.٥']) {
      expect(setRequestCap(record(), { raw }, fakeDeps())).toEqual({ ok: false });
    }
  });
});

describe('deadlineCountdown', () => {
  it('counts calendar days, with today on the deadline day and the day after', () => {
    expect(deadlineCountdown('2026-04-10', '2026-04-10')).toEqual({ days: 0, variant: 'strict' });
    expect(deadlineCountdown('2026-04-10', '2026-04-11')).toEqual({ days: -1, variant: 'hard' });
    expect(deadlineCountdown('2026-04-10', '2026-04-07')).toEqual({ days: 3, variant: 'strict' });
    expect(deadlineCountdown('2026-04-10', '2026-04-06')).toEqual({ days: 4, variant: 'muted' });
  });
});

describe('217b per-Slot Preference forms', () => {
  it('saves, describes, edits and removes month-wide requests without date keys', () => {
    const r = record();
    r.department.slots = [{id:'day',name:'Day',gradeIds:['junior'],hours:{weekday:{start:'08:00',hours:8}}}];
    const slotId = r.department.slots[0]!.id;
    const saved = upsertPreference(r, {draft:{id:null,doctorId:'dr-1',kind:'want-slot',slotId,date:'',weekday:0,weight:3}}, fakeDeps());
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error('save');
    expect(saved.record.preferences[0]).toEqual({id:'id-1',doctorId:'dr-1',weight:3,kind:'want-slot',slotId});
    expect(preferenceRows(saved.record)[0]).toMatchObject({kind:'want-slot',slotId,slotName:r.department.slots[0]!.name,date:null,weekday:null,invalid:false});
    const edited = upsertPreference(saved.record,{draft:{id:'id-1',doctorId:'dr-1',kind:'avoid-slot',slotId,date:'',weekday:0,weight:1}},fakeDeps());
    if (!edited.ok) throw new Error('edit');
    expect(edited.record.preferences).toHaveLength(1);
    expect(edited.record.preferences[0]!.kind).toBe('avoid-slot');
    expect(removePreference(edited.record,{id:'id-1'},fakeDeps()).preferences).toEqual([]);
    expect(upsertPreference(r,{draft:{id:null,doctorId:'dr-1',kind:'want-slot',slotId:'missing',date:'',weekday:0,weight:3}},fakeDeps())).toEqual({ok:false,errors:{slot:'invalid'}});
  });
});
