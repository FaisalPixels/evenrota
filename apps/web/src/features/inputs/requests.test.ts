import { describe, expect, it } from 'vitest';
import type { CandidateNote, EmptySlot, ValidationResult } from '@rota/engine';
import { approvedCount, canApprove, deadlinePassed, newlyUnfillableSlots } from './requests';
import { emptyMonth, newDepartmentRecord } from '../../state/factory';
import type { DayOffRequestRecord, DepartmentRecord } from '../../state/types';

function dept(): DepartmentRecord {
  const d = newDepartmentRecord('Request Test Dept', 'generic');
  d.department.doctors = [
    { id: 'dr-a', name: 'Doctor A', gradeId: 'senior' },
    { id: 'dr-b', name: 'Doctor B', gradeId: 'junior' },
  ];
  return d;
}

function request(doctorId: string, date: string, status: DayOffRequestRecord['status'] = 'pending'): DayOffRequestRecord {
  return { id: `r-${doctorId}-${date}-${status}`, doctorId, date, status, createdAt: '2026-03-01T10:00:00.000Z' };
}

describe('approvedCount', () => {
  it('counts approved requests for the doctor and month only', () => {
    const d = dept();
    d.dayOffRequests = [
      request('dr-a', '2026-04-02', 'approved'),
      request('dr-a', '2026-04-20', 'declined'),
      request('dr-a', '2026-04-25', 'pending'),
      request('dr-a', '2026-05-02', 'approved'),
      request('dr-b', '2026-04-03', 'approved'),
    ];
    expect(approvedCount(d, 'dr-a', '2026-04')).toBe(1);
    expect(approvedCount(d, 'dr-a', '2026-05')).toBe(1);
    expect(approvedCount(d, 'dr-b', '2026-04')).toBe(1);
  });
});

describe('canApprove', () => {
  it('never blocks when the cap is empty (no cap)', () => {
    const d = { ...dept(), requestCapPerMonth: null };
    d.dayOffRequests = [request('dr-a', '2026-04-02', 'approved'), request('dr-a', '2026-04-09', 'approved'), request('dr-a', '2026-04-12', 'approved')];
    expect(canApprove(d, request('dr-a', '2026-04-16'))).toEqual({ ok: true });
  });

  it('blocks the 3rd approval with the default cap of 2', () => {
    const d = dept();
    d.dayOffRequests = [request('dr-a', '2026-04-02', 'approved'), request('dr-a', '2026-04-09', 'approved')];
    expect(canApprove(d, request('dr-a', '2026-04-16'))).toEqual({ ok: false, reason: 'cap' });
    expect(canApprove(d, request('dr-b', '2026-04-16'))).toEqual({ ok: true });
  });

  it('treats cap 0 as zero approvals, even for the first request', () => {
    const d = dept();
    d.requestCapPerMonth = 0;
    expect(canApprove(d, request('dr-a', '2026-04-16'))).toEqual({ ok: false, reason: 'cap' });
  });
});

describe('deadlinePassed', () => {
  const monthRecord = { ...emptyMonth('2026-04'), requestDeadline: '2026-04-01' };

  it('is false on the deadline day itself (strictly after)', () => {
    expect(deadlinePassed(monthRecord, '2026-04-01')).toBe(false);
  });

  it('is true the next day', () => {
    expect(deadlinePassed(monthRecord, '2026-04-02')).toBe(true);
  });

  it('is false with no deadline set', () => {
    expect(deadlinePassed(undefined, '2026-04-02')).toBe(false);
    expect(deadlinePassed(emptyMonth('2026-04'), '2026-04-02')).toBe(false);
  });
});

// ── The slot-level unfillable check ─────────────────────────────────────────

function note(status: CandidateNote['status'], id: string): CandidateNote {
  return { doctorId: id, doctorName: id, status, reasons: status === 'blocked' ? [`on Leave (${id})`] : [] };
}

function emptyOn(date: string, slotId: string, candidates: CandidateNote[]): EmptySlot {
  return { date, slotId, message: `${slotId} on ${date} is empty`, candidates };
}

function result(empty: EmptySlot[]): ValidationResult {
  return { breaks: [], empty, fairness: [], strictCost: 0, softCost: 0 };
}

const APR_14 = '2026-04-14';
const APR_15 = '2026-04-15';

describe('newlyUnfillableSlots', () => {
  it('warns when the last free candidate on a Slot becomes blocked', () => {
    const baseline = result([emptyOn(APR_14, 'ward', [note('blocked', 'dr-1'), note('free', 'dr-2')])]);
    const proposed = result([emptyOn(APR_14, 'ward', [note('blocked', 'dr-1'), note('blocked', 'dr-2')])]);
    expect(newlyUnfillableSlots(baseline, proposed, APR_14)).toEqual([
      { slotId: 'ward', date: APR_14, message: `ward on ${APR_14} is empty`, reasons: ['on Leave (dr-1)', 'on Leave (dr-2)'] },
    ]);
  });

  it('does not warn when another candidate is still free after the approval', () => {
    const baseline = result([emptyOn(APR_14, 'ward', [note('free', 'dr-1'), note('free', 'dr-2')])]);
    const proposed = result([emptyOn(APR_14, 'ward', [note('blocked', 'dr-1'), note('free', 'dr-2')])]);
    expect(newlyUnfillableSlots(baseline, proposed, APR_14)).toEqual([]);
  });

  it('does not warn for a Slot that was already all-blocked in the baseline', () => {
    const baseline = result([emptyOn(APR_14, 'ward', [note('blocked', 'dr-1'), note('blocked', 'dr-2')])]);
    const proposed = result([emptyOn(APR_14, 'ward', [note('blocked', 'dr-1'), note('blocked', 'dr-2')])]);
    expect(newlyUnfillableSlots(baseline, proposed, APR_14)).toEqual([]);
  });

  it('treats busy and would-break candidates as cover (only all-Hard-blocked is unfillable)', () => {
    const baseline = result([emptyOn(APR_14, 'ward', [note('busy', 'dr-1')])]);
    const proposed = result([emptyOn(APR_14, 'ward', [note('would-break', 'dr-1')])]);
    expect(newlyUnfillableSlots(baseline, proposed, APR_14)).toEqual([]);
  });

  it('warns when a covered Slot is left with no candidates at all', () => {
    const baseline = result([emptyOn(APR_14, 'ward', [note('free', 'dr-1')])]);
    const proposed = result([emptyOn(APR_14, 'ward', [])]);
    expect(newlyUnfillableSlots(baseline, proposed, APR_14)).toHaveLength(1);
  });

  it('ignores Slots on other dates', () => {
    const baseline = result([emptyOn(APR_15, 'ward', [note('free', 'dr-1')])]);
    const proposed = result([emptyOn(APR_15, 'ward', [note('blocked', 'dr-1')])]);
    expect(newlyUnfillableSlots(baseline, proposed, APR_14)).toEqual([]);
  });

  it('needs a covered baseline: a Slot absent from the baseline is never warned', () => {
    const baseline = result([]);
    const proposed = result([emptyOn(APR_14, 'ward', [note('blocked', 'dr-1')])]);
    expect(newlyUnfillableSlots(baseline, proposed, APR_14)).toEqual([]);
  });
});
