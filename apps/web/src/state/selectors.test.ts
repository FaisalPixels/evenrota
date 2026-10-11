import type { Call, Department } from '@rota/engine';
import { validateRota } from '@rota/engine';
import { describe, expect, it } from 'vitest';
import { emptyMonth, newDepartmentRecord } from './factory';
import { isPublished, latestCalls, monthInput, revisionLabel } from './selectors';
import type { DepartmentRecord, MonthRecord } from './types';

const call = (date: string, doctorId = 'd1', slotId = 's1'): Call => ({ date, slotId, doctorId });

function published(month: string, ...revisions: Call[][]): MonthRecord {
  return {
    ...emptyMonth(month),
    draft: revisions.at(-1) ?? [],
    revisions: revisions.map((calls, number) => ({ number, publishedAt: '2026-01-01T00:00:00.000Z', calls, changes: [] })),
  };
}

describe('revisionLabel', () => {
  it.each([
    [0, 'Published'],
    [1, '1st revise'],
    [2, '2nd revise'],
    [3, '3rd revise'],
    [4, '4th revise'],
    [11, '11th revise'],
    [12, '12th revise'],
    [13, '13th revise'],
    [21, '21st revise'],
    [22, '22nd revise'],
  ])('%i → %s', (n, label) => {
    expect(revisionLabel(n)).toBe(label);
  });
});

describe('latestCalls and isPublished', () => {
  it('prefer the last Revision over the Draft', () => {
    const m = published('2026-04', [call('2026-04-01', 'a')], [call('2026-04-01', 'b')]);
    expect(latestCalls({ ...m, draft: [call('2026-04-01', 'working-copy')] })).toEqual([call('2026-04-01', 'b')]);
    expect(isPublished(m)).toBe(true);
  });

  it('fall back to the Draft before publishing', () => {
    const m = { ...emptyMonth('2026-04'), draft: [call('2026-04-02')] };
    expect(latestCalls(m)).toEqual([call('2026-04-02')]);
    expect(isPublished(m)).toBe(false);
    expect(latestCalls(undefined)).toEqual([]);
  });
});

describe('monthInput', () => {
  function record(): DepartmentRecord {
    const r = newDepartmentRecord('Surgery', 'generic');
    return {
      ...r,
      history: [call('2026-03-30', 'march')],
      leaves: [{ id: 'l1', doctorId: 'd1', from: '2026-06-01', to: '2026-06-03', type: 'annual' }],
      dayOffRequests: [{ id: 'r1', doctorId: 'd2', date: '2026-06-10', status: 'approved', note: 'wedding', createdAt: '2026-05-01T00:00:00Z' }],
      preferences: [{ id: 'p1', doctorId: 'd3', kind: 'avoid-weekday', weekday: 5 }],
      months: {
        '2026-04': published('2026-04', [call('2026-04-29', 'april-first')], [call('2026-04-30', 'april-last')]),
        '2026-05': { ...emptyMonth('2026-05'), draft: [call('2026-05-31', 'may-draft')] },
        '2026-06': { ...emptyMonth('2026-06'), draft: [call('2026-06-01', 'june')] },
        '2026-07': { ...emptyMonth('2026-07'), draft: [call('2026-07-01', 'july')] },
      },
    };
  }

  it('uses history, then each earlier month’s latest Calls, and nothing from this month on', () => {
    const input = monthInput(record(), '2026-06');
    expect(input.month).toBe('2026-06');
    expect(input.history?.map((c) => c.doctorId)).toEqual(['march', 'april-last', 'may-draft']);
  });

  it('drops app-only fields when mapping records to engine inputs', () => {
    const input = monthInput(record(), '2026-06');
    expect(input.leaves).toEqual([{ doctorId: 'd1', from: '2026-06-01', to: '2026-06-03', type: 'annual' }]);
    expect(input.dayOffRequests).toEqual([{ doctorId: 'd2', date: '2026-06-10', status: 'approved' }]);
    expect(input.preferences).toEqual([{ doctorId: 'd3', kind: 'avoid-weekday', weekday: 5 }]);
  });

  it('never passes an invalid date to the engine (plan 018c finding 2)', () => {
    const r = record();
    const input = monthInput(
      {
        ...r,
        department: { ...r.department, holidays: [{ name: 'Blank', from: '', to: '2026-06-02' }, { name: 'Good', from: '2026-06-05', to: '2026-06-05' }] },
        history: [...r.history, call('', 'blank-history')],
        leaves: [...r.leaves, { id: 'l2', doctorId: 'c1', from: '', to: '2026-06-30', type: 'annual' }],
        dayOffRequests: [...r.dayOffRequests, { id: 'r2', doctorId: 'd2', date: '', status: 'approved', createdAt: '2026-05-01T00:00:00Z' }],
        preferences: [...r.preferences, { id: 'p2', doctorId: 'd3', kind: 'want-date', date: '' }],
      },
      '2026-06',
    );
    expect(input.leaves).toEqual([{ doctorId: 'd1', from: '2026-06-01', to: '2026-06-03', type: 'annual' }]);
    expect(input.dayOffRequests).toEqual([{ doctorId: 'd2', date: '2026-06-10', status: 'approved' }]);
    expect(input.preferences).toEqual([{ doctorId: 'd3', kind: 'avoid-weekday', weekday: 5 }]);
    expect(input.history?.map((c) => c.doctorId)).toEqual(['march', 'april-last', 'may-draft']);
    expect(input.department.holidays).toEqual([{ name: 'Good', from: '2026-06-05', to: '2026-06-05' }]);
  });

  it('says which dates the Opening Balance totals cover: up to the day before the first month (plan 018c finding 10)', () => {
    expect(monthInput({ ...record(), firstMonth: '2026-04' }, '2026-06').openingTotalsThrough).toBe('2026-03-31');
    expect(monthInput({ ...record(), firstMonth: null }, '2026-06').openingTotalsThrough).toBeUndefined();
  });
});

describe('readers tolerate Calls whose Slot no longer exists (plan 206y step 4)', () => {
  /** A small department with real doctors and one Slot, so the engine can judge it. */
  function deptWithRemovedSlot(): DepartmentRecord {
    const r = newDepartmentRecord('Tolerance', 'generic');
    const department: Department = {
      ...r.department,
      doctors: [
        { id: 'dr-a', name: 'Doctor A', gradeId: 'junior' },
        { id: 'dr-b', name: 'Doctor B', gradeId: 'junior' },
      ],
      slots: [{ id: 's-live', name: 'Live Slot', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } } }],
    };
    return {
      ...r,
      department,
      firstMonth: '2026-04',
      // Opening-Balance history is never rewritten: it still names the removed Slot.
      history: [
        { date: '2026-03-30', slotId: 's-gone', doctorId: 'dr-a' },
        { date: '2026-03-31', slotId: 's-live', doctorId: 'dr-b' },
      ],
      months: {
        '2026-04': {
          month: '2026-04',
          draft: [],
          pinned: [],
          // A published Revision keeps the removed Slot's Calls: they are the record.
          revisions: [
            {
              number: 0,
              publishedAt: '2026-03-31T10:00:00.000Z',
              calls: [
                { date: '2026-04-01', slotId: 's-gone', doctorId: 'dr-a' },
                { date: '2026-04-01', slotId: 's-live', doctorId: 'dr-b' },
              ],
              changes: [],
            },
          ],
        },
      },
    };
  }

  it('monthInput still carries the dangling Calls in history, and the engine ignores them there', () => {
    const r = deptWithRemovedSlot();
    const input = monthInput(r, '2026-05');
    expect(input.history?.map((c) => `${c.date}|${c.slotId}`)).toEqual(['2026-03-30|s-gone', '2026-03-31|s-live', '2026-04-01|s-gone', '2026-04-01|s-live']);
    // Validating the same month with and without the dangling history Calls
    // gives exactly the same result: ignored, not crashed on, not counted.
    const without = validateRota({ ...input, history: input.history!.filter((c) => c.slotId === 's-live'), calls: [] });
    const withDangling = validateRota({ ...input, calls: [] });
    expect(withDangling).toEqual(without);
  });

  it('the engine reports a dangling Call among the month\'s Calls as inactive, and its fairness totals ignore it', () => {
    const r = deptWithRemovedSlot();
    const input = monthInput(r, '2026-04');
    // The published Calls, as the Fairness and Compare pages read them.
    const calls = latestCalls(r.months['2026-04']);
    const result = validateRota({ ...input, calls });
    // Tolerated, honestly labelled: one inactive Hard break naming the removed Slot.
    expect(result.breaks.filter((b) => b.ruleId === 'inactive')).toHaveLength(1);
    expect(result.breaks.filter((b) => b.ruleId === 'inactive')[0]!.slotIds).toEqual(['s-gone']);
    // Fairness totals count only the live Slot's Calls. (bySlot may still
    // carry the removed id, but every reader keys by the department's live
    // Slots, so it is invisible.)
    expect(result.fairness.find((f) => f.doctorId === 'dr-a')!.total).toBe(0);
    expect(result.fairness.find((f) => f.doctorId === 'dr-b')!.total).toBe(1);
    for (const row of result.fairness) expect(row.total).toBe(row.bySlot['s-live'] ?? 0);
  });
});
