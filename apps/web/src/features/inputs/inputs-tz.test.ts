// Gate c (plan 009): date-sensitive helpers must not depend on the host's
// time zone. Pin the zone before anything runs, as table-tz.test.ts does:
// west of UTC a local read of a UTC-midnight date lands on the previous day.
const originalTZ = process.env.TZ;
process.env.TZ = 'America/New_York';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hijriParts, saudiHolidays } from './holidays';
import { leaveBalances, leaveDays, trainingYearBounds } from './leaveBalance';
import { deadlinePassed } from './requests';
import { emptyMonth, newDepartmentRecord } from '../../state/factory';

afterAll(() => {
  // Don't leak the pinned zone into other test files in this worker.
  if (originalTZ === undefined) delete process.env.TZ;
  else process.env.TZ = originalTZ;
});

function saudiDept() {
  return newDepartmentRecord('TZ Test Dept', 'saudi-scfhs');
}

describe('date-sensitive helpers in America/New_York', () => {
  it('converts Hijri in UTC: 20 Mar 2026 is 1 Shawwal 1447', () => {
    expect(hijriParts('2026-03-20')).toEqual({ year: 1447, month: 10, day: 1 });
  });

  it('keeps the Eid oracles stable', () => {
    expect(saudiHolidays(2026).find((r) => r.holiday.name === 'Eid al-Fitr')?.holiday.from).toBe('2026-03-20');
    expect(saudiHolidays(2026).find((r) => r.holiday.name === 'Eid al-Adha')?.holiday.from).toBe('2026-05-26');
  });

  it('bounds the Training Year on ISO calendar strings', () => {
    expect(trainingYearBounds(saudiDept().department, '2026-04-15')).toEqual({
      from: '2025-10-01',
      to: '2026-09-30',
    });
  });

  it('counts leave days on ISO calendar strings', () => {
    const d = saudiDept();
    d.leaves = [{ id: 'l1', doctorId: 'dr-res', from: '2026-04-01', to: '2026-04-05', type: 'annual' }];
    d.department.doctors = [{ id: 'dr-res', name: 'Resident One', gradeId: 'junior' }];
    const annual = leaveBalances(d, 'dr-res', '2026-04-15').find((r) => r.type === 'annual')!;
    expect(annual.used).toBe(5);
    expect(leaveDays(d.leaves[0]!, '2025-10-01', '2026-09-30')).toBe(5);
  });

  it('passes the deadline day strictly, and only the next day is late', () => {
    const monthRecord = { ...emptyMonth('2026-04'), requestDeadline: '2026-04-01' };
    expect(deadlinePassed(monthRecord, '2026-04-01')).toBe(false);
    expect(deadlinePassed(monthRecord, '2026-04-02')).toBe(true);
  });

  describe('and then in Asia/Riyadh', () => {
    beforeAll(() => {
      process.env.TZ = 'Asia/Riyadh';
    });

    it('keeps the Hijri conversion and Eid oracles stable', () => {
      expect(hijriParts('2026-03-20')).toEqual({ year: 1447, month: 10, day: 1 });
      expect(saudiHolidays(2026).find((r) => r.holiday.name === 'Eid al-Adha')?.holiday.from).toBe('2026-05-26');
    });

    it('keeps Training Year bounds and leave counting stable', () => {
      expect(trainingYearBounds(saudiDept().department, '2026-04-15')).toEqual({
        from: '2025-10-01',
        to: '2026-09-30',
      });
      const d = saudiDept();
      d.leaves = [{ id: 'l1', doctorId: 'dr-res', from: '2026-04-01', to: '2026-04-05', type: 'annual' }];
      d.department.doctors = [{ id: 'dr-res', name: 'Resident One', gradeId: 'junior' }];
      expect(leaveBalances(d, 'dr-res', '2026-04-15').find((r) => r.type === 'annual')!.used).toBe(5);
    });

    it('keeps the deadline gate strict on ISO calendar strings', () => {
      const monthRecord = { ...emptyMonth('2026-04'), requestDeadline: '2026-04-01' };
      expect(deadlinePassed(monthRecord, '2026-04-01')).toBe(false);
      expect(deadlinePassed(monthRecord, '2026-04-02')).toBe(true);
    });
  });
});
