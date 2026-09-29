import { describe, expect, it } from 'vitest';
import type { Call } from '@rota/engine';
import { lastDaysBefore, openingBalanceResolved, openingBalanceState, setHistoryForDates } from './openingBalance';
import { newDepartmentRecord } from '../../state/factory';
import type { DepartmentRecord } from '../../state/types';

/** A generic-preset record with a first month, for the resolution tests. */
function record(): DepartmentRecord {
  const r = newDepartmentRecord('Test Department', 'generic');
  return { ...r, firstMonth: '2026-05' };
}

describe('lastDaysBefore', () => {
  it('gives the last three dates of the previous month, oldest first', () => {
    expect(lastDaysBefore('2026-05')).toEqual(['2026-04-28', '2026-04-29', '2026-04-30']);
  });

  it('handles February in a non-leap year', () => {
    expect(lastDaysBefore('2026-03')).toEqual(['2026-02-26', '2026-02-27', '2026-02-28']);
  });
});

describe('setHistoryForDates', () => {
  it('replaces Calls on the given dates and keeps the rest', () => {
    const history: Call[] = [
      { date: '2026-04-28', slotId: 's1', doctorId: 'dr-a' },
      { date: '2026-04-20', slotId: 's1', doctorId: 'dr-b' },
    ];
    const next = setHistoryForDates(history, ['2026-04-28'], [{ date: '2026-04-28', slotId: 's1', doctorId: 'dr-c' }]);
    expect(next).toEqual([
      { date: '2026-04-20', slotId: 's1', doctorId: 'dr-b' },
      { date: '2026-04-28', slotId: 's1', doctorId: 'dr-c' },
    ]);
  });
});

describe('openingBalanceResolved', () => {
  it('is false for a fresh record', () => {
    expect(openingBalanceResolved(record())).toBe(false);
  });

  it('is true after one Call on a required date', () => {
    const r = record();
    r.history = [{ date: '2026-04-30', slotId: 's1', doctorId: 'dr-a' }];
    expect(openingBalanceResolved(r)).toBe(true);
  });

  it('is true after skipping', () => {
    const r = record();
    r.openingBalanceSkipped = true;
    expect(openingBalanceResolved(r)).toBe(true);
  });

  it('counts a previous month stored as a MonthRecord with a Draft Call', () => {
    const r = record();
    r.months['2026-04'] = { month: '2026-04', draft: [{ date: '2026-04-30', slotId: 's1', doctorId: 'dr-a' }], pinned: [], revisions: [] };
    expect(openingBalanceResolved(r)).toBe(true);
  });
});

describe('openingBalanceState', () => {
  it('reports skipped, ok and missing', () => {
    const r = record();
    expect(openingBalanceState(r)).toBe('missing');
    r.openingBalanceSkipped = true;
    expect(openingBalanceState(r)).toBe('skipped');
    r.openingBalanceSkipped = false;
    r.history = [{ date: '2026-04-30', slotId: 's1', doctorId: 'dr-a' }];
    expect(openingBalanceState(r)).toBe('ok');
  });
});
