import type { Call } from '@rota/engine';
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
