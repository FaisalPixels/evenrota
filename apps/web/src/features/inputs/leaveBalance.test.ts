import { describe, expect, it } from 'vitest';
import { leaveBalances, leaveDays, trainingYearBounds } from './leaveBalance';
import { newDepartmentRecord } from '../../state/factory';
import type { DepartmentRecord, LeaveRecord } from '../../state/types';

/** A Saudi-Preset department with one junior resident and one consultant. */
function dept(): DepartmentRecord {
  const d = newDepartmentRecord('Balance Test Dept', 'saudi-scfhs');
  d.department.doctors = [
    { id: 'dr-res', name: 'Resident One', gradeId: 'junior' },
    { id: 'dr-con', name: 'Consultant One', gradeId: 'consultant' },
  ];
  return d;
}

function leave(doctorId: string, from: string, to: string, type = 'annual'): LeaveRecord {
  return { id: `l-${from}-${to}-${type}`, doctorId, from, to, type };
}

describe('trainingYearBounds', () => {
  it('runs from the 1st of the start month (October for the Saudi Preset)', () => {
    expect(trainingYearBounds(dept().department, '2026-04-15')).toEqual({ from: '2025-10-01', to: '2026-09-30' });
  });

  it('starts a new Training Year on the 1st of the start month', () => {
    expect(trainingYearBounds(dept().department, '2026-10-01')).toEqual({ from: '2026-10-01', to: '2027-09-30' });
  });

  it('handles a January date and leap years', () => {
    expect(trainingYearBounds(dept().department, '2028-02-29')).toEqual({ from: '2027-10-01', to: '2028-09-30' });
  });
});

describe('leaveDays', () => {
  it('counts calendar days, inclusive', () => {
    expect(leaveDays(leave('dr-res', '2026-04-01', '2026-04-10'), '2025-10-01', '2026-09-30')).toBe(10);
  });

  it('clips a leave that crosses the Training Year start to the inside part', () => {
    // Training Year 2026-10-01..2027-09-30: only 1–3 October are inside.
    expect(leaveDays(leave('dr-res', '2026-09-25', '2026-10-03'), '2026-10-01', '2027-09-30')).toBe(3);
  });

  it('counts 0 for a leave outside the window', () => {
    expect(leaveDays(leave('dr-res', '2026-09-25', '2026-09-30'), '2026-10-01', '2027-09-30')).toBe(0);
  });
});

describe('leaveBalances', () => {
  it('reads the department\'s own, editable entitlements rather than the Preset by id (plan 018c finding 13)', () => {
    const d = dept();
    d.leaves = [leave('dr-res', '2026-03-01', '2026-03-30')];
    d.leaveEntitlements = [
      { type: 'annual', days: 30, source: '' },
      { type: 'conference', days: 0, source: '' },
      { type: 'sick', days: 5, source: '' },
    ];
    const rows = leaveBalances(d, 'dr-res', '2026-04-15');
    expect(rows.map((r) => r.type)).toEqual(['annual', 'sick']);
    expect(rows[0]).toMatchObject({ entitled: 30, used: 30, remaining: 0, over: false });
  });

  it('sums a resident\'s annual leave: 10 days used, 18 of 28 remaining', () => {
    const d = dept();
    d.leaves = [leave('dr-res', '2026-03-01', '2026-03-10')];
    const rows = leaveBalances(d, 'dr-res', '2026-04-15');
    const annual = rows.find((r) => r.type === 'annual')!;
    expect(annual).toMatchObject({ entitled: 28, used: 10, remaining: 18, over: false });
    expect(annual.source).toContain('SCFHS');
  });

  it('warns (over) but only warns: an overrun leaves the row with over: true', () => {
    const d = dept();
    d.leaves = [leave('dr-res', '2026-03-01', '2026-04-15')]; // 46 days of annual
    const annual = leaveBalances(d, 'dr-res', '2026-04-15').find((r) => r.type === 'annual')!;
    expect(annual.used).toBe(46);
    expect(annual.over).toBe(true);
    expect(annual.remaining).toBe(28 - 46);
  });

  it('counts only the days inside the Training Year', () => {
    const d = dept();
    d.leaves = [leave('dr-res', '2026-09-25', '2026-10-03')];
    // Evaluated in the new Training Year: 3 days; in the old one: 6 days.
    expect(leaveBalances(d, 'dr-res', '2026-10-05').find((r) => r.type === 'annual')!.used).toBe(3);
    expect(leaveBalances(d, 'dr-res', '2026-09-24').find((r) => r.type === 'annual')!.used).toBe(6);
  });

  it('gives a consultant no balances at all', () => {
    const d = dept();
    d.leaves = [leave('dr-con', '2026-03-01', '2026-03-10')];
    expect(leaveBalances(d, 'dr-con', '2026-04-15')).toEqual([]);
  });

  it('gives the Generic Preset no balance rows, even for a resident Grade', () => {
    const d = newDepartmentRecord('Generic Balance Dept', 'generic');
    d.department.doctors = [{ id: 'dr-res', name: 'Senior One', gradeId: 'senior' }];
    d.leaves = [leave('dr-res', '2026-03-01', '2026-03-10')];
    expect(leaveBalances(d, 'dr-res', '2026-04-15')).toEqual([]);
  });

  it('never lists a zero-day entitlement such as eid', () => {
    const d = dept();
    d.leaves = [leave('dr-res', '2026-03-01', '2026-03-10', 'eid')];
    const rows = leaveBalances(d, 'dr-res', '2026-04-15');
    expect(rows.find((r) => r.type === 'eid')).toBeUndefined();
    expect(rows.every((r) => r.entitled > 0)).toBe(true);
  });

  it('does not count another type of leave toward annual', () => {
    const d = dept();
    d.leaves = [leave('dr-res', '2026-03-01', '2026-03-10', 'emergency')];
    expect(leaveBalances(d, 'dr-res', '2026-04-15').find((r) => r.type === 'annual')!.used).toBe(0);
    expect(leaveBalances(d, 'dr-res', '2026-04-15').find((r) => r.type === 'emergency')!.used).toBe(10);
  });
});
