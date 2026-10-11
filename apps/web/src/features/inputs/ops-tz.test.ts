// Gate c (plan 209w): the date-sensitive inputs operations must not depend
// on the host's time zone. Pin the zone before anything runs, as
// inputs-tz.test.ts does: the countdown is calendar maths on ISO strings,
// and `createdAt` comes from deps.now(), never from a clock the operation
// reads itself.
const originalTZ = process.env.TZ;
process.env.TZ = 'America/New_York';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newDepartmentRecord } from '../../state/factory';
import type { DayOffRequestRecord, DepartmentRecord } from '../../state/types';
import type { InputsOpDeps } from './ops';
import { addDayOffRequest, deadlineCountdown, monthRequests } from './ops';

afterAll(() => {
  // Don't leak the pinned zone into other test files in this worker.
  if (originalTZ === undefined) delete process.env.TZ;
  else process.env.TZ = originalTZ;
});

function record(): DepartmentRecord {
  return newDepartmentRecord('Inputs Ops TZ Test', 'saudi-scfhs');
}

function deps(): InputsOpDeps {
  return {
    newId: () => 'id-1',
    now: () => '2026-04-15T12:00:00.000Z',
    today: () => '2026-04-15',
  };
}

function request(id: string, date: string, createdAt: string): DayOffRequestRecord {
  return { id, doctorId: 'dr-1', date, status: 'pending', createdAt };
}

describe('date-sensitive inputs operations in America/New_York', () => {
  it('deadlineCountdown counts calendar days, with today on the deadline day and the day after', () => {
    expect(deadlineCountdown('2026-04-10', '2026-04-10')).toEqual({ days: 0, variant: 'strict' });
    expect(deadlineCountdown('2026-04-10', '2026-04-11')).toEqual({ days: -1, variant: 'hard' });
    expect(deadlineCountdown('2026-04-10', '2026-04-06')).toEqual({ days: 4, variant: 'muted' });
  });

  it('addDayOffRequest stores deps.now() verbatim: the operation never reads a clock itself', () => {
    const res = addDayOffRequest(record(), { doctorId: 'dr-1', date: '2026-04-20', note: '' }, deps());
    expect(res.dayOffRequests[0]!.createdAt).toBe('2026-04-15T12:00:00.000Z');
  });

  it('monthRequests sorts by date, then createdAt, identically whatever the zone', () => {
    const r = {
      ...record(),
      dayOffRequests: [
        request('late-same-day', '2026-04-07', '2026-04-07T23:30:00.000Z'),
        request('early-same-day', '2026-04-07', '2026-04-07T01:30:00.000Z'),
        request('later-date', '2026-04-08', '2026-04-01T00:00:00.000Z'),
      ],
    };
    expect(monthRequests(r, '2026-04').map((d) => d.id)).toEqual(['early-same-day', 'late-same-day', 'later-date']);
  });

  describe('and then in Asia/Riyadh', () => {
    beforeAll(() => {
      process.env.TZ = 'Asia/Riyadh';
    });

    it('keeps the countdown calendar maths stable', () => {
      expect(deadlineCountdown('2026-04-10', '2026-04-10')).toEqual({ days: 0, variant: 'strict' });
      expect(deadlineCountdown('2026-04-10', '2026-04-11')).toEqual({ days: -1, variant: 'hard' });
      expect(deadlineCountdown('2026-04-10', '2026-04-06')).toEqual({ days: 4, variant: 'muted' });
    });

    it('keeps createdAt exactly deps.now()', () => {
      const res = addDayOffRequest(record(), { doctorId: 'dr-1', date: '2026-04-20', note: '' }, deps());
      expect(res.dayOffRequests[0]!.createdAt).toBe('2026-04-15T12:00:00.000Z');
    });

    it('keeps the monthRequests sort stable', () => {
      const r = {
        ...record(),
        dayOffRequests: [
          request('late-same-day', '2026-04-07', '2026-04-07T23:30:00.000Z'),
          request('early-same-day', '2026-04-07', '2026-04-07T01:30:00.000Z'),
          request('later-date', '2026-04-08', '2026-04-01T00:00:00.000Z'),
        ],
      };
      expect(monthRequests(r, '2026-04').map((d) => d.id)).toEqual(['early-same-day', 'late-same-day', 'later-date']);
    });
  });
});
