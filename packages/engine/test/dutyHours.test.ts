/**
 * Duty hours (plan 218a): department session lengths, the per-date session
 * hours they produce, and each doctor's contracted fraction (FTE). Sessions
 * accrue only on days the doctor actually works them: not on Leave, not on an
 * approved day off, and not on a Holiday (planner ruling G1).
 */
import { describe, expect, it } from 'vitest';
import { weekdayOf } from '../src/dates';
import { MonthContext, sessionHoursOf } from '../src/context';
import { checkDepartment } from '../src/check';
import { contractedFractionProblem, fteFactor, sessionHoursBetween, sessionHoursProblem } from '../src/dutyHours';
import { evaluateMonth, validateRota } from '../src/validate';
import { checkDutyDefaultGolden } from './make-staffing-default-golden.mjs';
import type { Department, Doctor, ValidateInput } from '../src/types';
import { department, doctor, juniors, slot } from './helpers';

const MON = '2026-04-06'; // Monday
const TUE = '2026-04-07';
const consultant = (id: string, extra: Partial<Doctor> = {}): Doctor =>
  doctor(id, 'consultant', { sessions: { orWeekdays: [weekdayOf(MON)], clinics: [{ weekday: weekdayOf(TUE), part: 'am' }] }, ...extra });

function dutyDept(parts: Partial<Department> = {}): Department {
  return department({
    doctors: [consultant('c1'), ...juniors(1)],
    attachments: [{ residentId: 'j1', consultantId: 'c1', from: '2026-04-01', to: '2026-04-30' }],
    academicDay: { weekday: weekdayOf(TUE), start: '12:00', end: '15:00' },
    slots: [slot('jr', ['junior', 'consultant'])],
    ...parts,
  });
}

function boundarySessionInput(
  ruleId: 'weeklyHours' | 'rollingHours',
  strength: 'hard' | 'strict' | 'soft',
  activity: Pick<Doctor, 'activeFrom' | 'activeTo'>,
  sessions: string[],
  calls: { doctorId: string; date: string; slotId: string }[] = [],
): ValidateInput {
  const dept = department({
    doctors: [doctor('j1', 'junior', { ...activity, sessions: { orDates: sessions } })],
    slots: [slot('jr', ['junior'], { hours: { weekday: { start: '08:00', hours: 8 } } })],
  });
  dept.sessionHours = { orDay: 12 };
  if (ruleId === 'weeklyHours') dept.rules.weeklyHours = { strength, weight: 1, maxAverage: 10, windowDays: 7 };
  else dept.rules.rollingHours = { strength, weight: 1, max: 10, windowHours: 48 };
  return { department: dept, month: '2026-05' as const, calls, allHardWindows: true, boundary: { unplanned: false } };
}

describe('sessionHoursOf', () => {
  it('is 0 for everyone while the department configures no session lengths', () => {
    const ctx = new MonthContext({ department: dutyDept(), month: '2026-04' });
    expect(sessionHoursOf(ctx, 'c1', MON)).toBe(0);
    expect(sessionHoursOf(ctx, 'c1', TUE)).toBe(0);
    expect(sessionHoursOf(ctx, 'j1', MON)).toBe(0);
    expect(sessionHoursOf(ctx, 'nobody', MON)).toBe(0);
  });

  it('sums the OR-day and OPD lengths the doctor has on that date', () => {
    const dept = dutyDept();
    dept.sessionHours = { orDay: 8, opdAm: 4, opdPm: 3, academicDay: 3 };
    const ctx = new MonthContext({ department: dept, month: '2026-04' });
    expect(sessionHoursOf(ctx, 'c1', MON)).toBe(8); // own OR day
    expect(sessionHoursOf(ctx, 'c1', TUE)).toBe(4); // own OPD am (Consultants are not released for the Academic Day)
    expect(sessionHoursOf(ctx, 'j1', MON)).toBe(8); // inherited attachment OR day
    expect(sessionHoursOf(ctx, 'j1', TUE)).toBe(4 + 3); // inherited OPD am + resident Academic Day
    expect(sessionHoursOf(ctx, 'c1', '2026-04-08')).toBe(0); // nothing configured that day
  });

  it('accrues 0 h for session kinds whose length is not configured', () => {
    const dept = dutyDept();
    dept.sessionHours = { orDay: 8 };
    const ctx = new MonthContext({ department: dept, month: '2026-04' });
    expect(sessionHoursOf(ctx, 'c1', MON)).toBe(8);
    expect(sessionHoursOf(ctx, 'c1', TUE)).toBe(0);
  });

  it('accrues nothing on Leave, an approved day off or a Holiday (ruling G1)', () => {
    const dept = dutyDept();
    dept.sessionHours = { orDay: 8, opdAm: 4, academicDay: 3 };
    dept.holidays = [{ name: 'Invented Eid', from: MON, to: MON }];
    const ctx = new MonthContext({
      department: dept,
      month: '2026-04',
      leaves: [{ doctorId: 'c1', from: TUE, to: TUE }],
      dayOffRequests: [
        { doctorId: 'j1', date: MON, status: 'approved' },
        { doctorId: 'j1', date: TUE, status: 'pending' },
      ],
    });
    expect(sessionHoursOf(ctx, 'c1', MON)).toBe(0); // Holiday: OR and OPD do not run
    expect(sessionHoursOf(ctx, 'c1', TUE)).toBe(0); // on Leave
    expect(sessionHoursOf(ctx, 'j1', MON)).toBe(0); // approved day off (attachment OR day)
    expect(sessionHoursOf(ctx, 'j1', TUE)).toBe(4 + 3); // a pending request does not bind
  });

  it('keeps an unattached resident free of the consultant’s sessions', () => {
    const dept = dutyDept();
    dept.sessionHours = { orDay: 8 };
    dept.attachments = [];
    const ctx = new MonthContext({ department: dept, month: '2026-04' });
    expect(sessionHoursOf(ctx, 'j1', MON)).toBe(0);
  });

  it('preserves the frozen duty-hours complete results, validation and every stage LP byte', async () => {
    await expect(checkDutyDefaultGolden()).resolves.toBeUndefined();
  }, 240_000);
});

describe('FTE', () => {
  it('treats an absent or explicit 1 fraction as full-time', () => {
    expect(fteFactor({})).toBe(1);
    expect(fteFactor({ contractedFraction: 1 })).toBe(1);
    expect(fteFactor({ contractedFraction: 0.6 })).toBe(0.6);
  });

  it('refuses out-of-range fractions and unsafe session lengths at setup', () => {
    expect(contractedFractionProblem(undefined)).toBeUndefined();
    expect(contractedFractionProblem(0.6)).toBeUndefined();
    expect(contractedFractionProblem(1)).toBeUndefined();
    for (const bad of [0, -0.5, 1.5, NaN, '0.6' as unknown as number, null as unknown as number]) {
      expect(contractedFractionProblem(bad)).toBeDefined();
    }
    expect(sessionHoursProblem(undefined)).toBeUndefined();
    expect(sessionHoursProblem(0)).toBeUndefined();
    expect(sessionHoursProblem(24)).toBeUndefined();
    expect(sessionHoursProblem(3.5)).toBeUndefined();
    for (const bad of [-1, 24.5, Infinity, NaN, '8' as unknown as number, null as unknown as number]) {
      expect(sessionHoursProblem(bad)).toBeDefined();
    }
  });

  it('reports invalid configured values as setup problems and stays silent otherwise', () => {
    const clean = dutyDept();
    clean.sessionHours = { orDay: 8, opdAm: 4, academicDay: 3 };
    clean.doctors[0]!.contractedFraction = 0.6;
    expect(checkDepartment(clean)).toEqual([]);

    const dirty = dutyDept();
    dirty.sessionHours = { orDay: -1, opdPm: 25 };
    dirty.doctors[0]!.contractedFraction = 0;
    const problems = checkDepartment(dirty);
    expect(problems.length).toBe(3);
    expect(problems.some((p) => p.includes('OR'))).toBe(true);
    expect(problems.some((p) => p.includes('24'))).toBe(true);
    expect(problems.some((p) => p.includes('fraction'))).toBe(true);

    expect(checkDepartment(dutyDept())).toEqual([]);
  });

  it('takes the identical numerical path for explicit 1 and omitted fractions', () => {
    const base = dutyDept();
    base.rules.weeklyHours.strength = 'soft';
    const calls = Array.from({ length: 8 }, (_, i) => ({ doctorId: i % 2 ? 'c1' : 'j1', date: `2026-04-${String(i + 2).padStart(2, '0')}`, slotId: 'jr' }));
    const withOne = structuredClone(base);
    withOne.doctors[0]!.contractedFraction = 1;
    const a = JSON.stringify(validateRota({ department: base, month: '2026-04', calls }));
    const b = JSON.stringify(validateRota({ department: withOne, month: '2026-04', calls }));
    expect(b).toBe(a);
  });
});

describe('weeklyHours counts Call plus session hours', () => {
  const MON2 = '2026-04-06';
  /** One junior with Monday OR days, a 12 h Slot and a 7-day, 13 h-a-week limit (91 h per window). */
  function weekly(parts: { sessions?: boolean; leave?: boolean } = {}) {
    const dept = department({
      doctors: [doctor('j1', 'junior', { sessions: { orWeekdays: [weekdayOf(MON2)] } })],
      slots: [slot('jr', ['junior'], { hours: { weekday: { start: '08:00', hours: 12 } } })],
    });
    dept.rules.weeklyHours = { strength: 'soft', weight: 5, maxAverage: 13, windowDays: 7 };
    if (parts.sessions) dept.sessionHours = { orDay: 8 };
    const calls = [{ doctorId: 'j1', date: MON2, slotId: 'jr' }];
    return validateRota({
      department: dept,
      month: '2026-04',
      calls,
      leaves: parts.leave ? [{ doctorId: 'j1', from: MON2, to: MON2 }] : [],
    });
  }

  it('breaks on Call plus session hours where the Call alone passed, with unchanged limit arithmetic', () => {
    const callOnly = weekly();
    expect(callOnly.breaks.filter((b) => b.ruleId === 'weeklyHours')).toEqual([]); // 12 h ≤ 13 h/7 days

    const withSessions = weekly({ sessions: true });
    const breaks = withSessions.breaks.filter((b) => b.ruleId === 'weeklyHours');
    expect(breaks).toHaveLength(1);
    // Windows ending 6–12 April each hold the 12 h Call and the 8 h OR day: 20 − 13 = 7 × 7 windows.
    expect(breaks[0]!.cost).toBe(5 * 49);
    expect(breaks[0]!.message).toContain('averages 20.0 h a week');
    expect(breaks[0]!.message).toContain('limit 13');
  });

  it('returns every overloaded Hard weekly window, including history, when requested', () => {
    const dept = department({
      doctors: [doctor('j1', 'junior')],
      slots: [slot('jr', ['junior'], { hours: { weekday: { start: '20:00', hours: 8 } } })],
    });
    dept.rules.weeklyHours = { strength: 'hard', weight: 1, maxAverage: 8, windowDays: 7 };
    const input = {
      department: dept,
      month: '2026-05' as const,
      history: [{ doctorId: 'j1', date: '2026-04-30', slotId: 'jr' }],
      calls: [
        { doctorId: 'j1', date: '2026-05-01', slotId: 'jr' },
        { doctorId: 'j1', date: '2026-05-20', slotId: 'jr' },
        { doctorId: 'j1', date: '2026-05-21', slotId: 'jr' },
        { doctorId: 'j1', date: '2026-05-22', slotId: 'jr' },
      ],
    };
    const ordinary = validateRota(input).breaks.filter((b) => b.ruleId === 'weeklyHours');
    const expanded = validateRota({ ...input, allHardWindows: true }).breaks.filter((b) => b.ruleId === 'weeklyHours');
    const direct = evaluateMonth(new MonthContext(input), input.calls, { allHardWindows: true }).breaks.filter((b) => b.ruleId === 'weeklyHours');

    expect(ordinary).toHaveLength(1);
    expect(ordinary[0]!.message).toContain('22 May');
    expect(expanded.length).toBeGreaterThan(ordinary.length);
    expect(expanded).toEqual(direct);
    expect(expanded.some((b) => b.dates.includes('2026-04-30'))).toBe(true);
    expect(expanded.every((b) => b.cost === 0)).toBe(true);
  });

  it.each(['strict', 'soft'] as const)('preserves %s weeklyHours aggregation when allHardWindows is requested', (strength) => {
    const dept = department({
      doctors: [doctor('j1', 'junior')],
      slots: [slot('jr', ['junior'], { hours: { weekday: { start: '20:00', hours: 8 } } })],
    });
    dept.rules.weeklyHours = { strength, weight: 5, maxAverage: 8, windowDays: 7 };
    const input = {
      department: dept,
      month: '2026-05' as const,
      calls: [
        { doctorId: 'j1', date: '2026-05-20', slotId: 'jr' },
        { doctorId: 'j1', date: '2026-05-21', slotId: 'jr' },
        { doctorId: 'j1', date: '2026-05-22', slotId: 'jr' },
      ],
    };
    const ordinary = validateRota(input).breaks.filter((b) => b.ruleId === 'weeklyHours');
    const expanded = validateRota({ ...input, allHardWindows: true }).breaks.filter((b) => b.ruleId === 'weeklyHours');

    expect(expanded).toEqual(ordinary);
  });

  it('accrues nothing for an OR day inside approved Leave (ruling G1)', () => {
    const onLeave = weekly({ sessions: true, leave: true });
    expect(onLeave.breaks.filter((b) => b.ruleId === 'weeklyHours')).toEqual([]);
  });

  it('charges session-only overload only to a doctor who holds a Call', () => {
    const dept = department({
      doctors: [doctor('j1', 'junior', { sessions: { orWeekdays: [0, 1, 2, 3, 4] } })],
      slots: [slot('jr', ['junior'], { hours: { weekday: { start: '08:00', hours: 12 } } })],
    });
    dept.rules.weeklyHours = { strength: 'soft', weight: 5, maxAverage: 2, windowDays: 7 };
    dept.sessionHours = { orDay: 8 };
    const withoutCall = validateRota({ department: dept, month: '2026-04', calls: [] });
    expect(withoutCall.breaks).toEqual([]);

    const withCall = validateRota({ department: dept, month: '2026-04', calls: [{ doctorId: 'j1', date: '2026-04-15', slotId: 'jr' }] });
    const breaks = withCall.breaks.filter((b) => b.ruleId === 'weeklyHours');
    expect(breaks).toHaveLength(1);
    // Every 7-day window has five 8 h OR days (40 h); the seven windows holding
    // the 12 h Call reach 52 h. 7 × 50 + 23 × 38 = 1224 units.
    expect(breaks[0]!.cost).toBe(5 * 1224);
  });

  it.each(['weeklyHours', 'rollingHours'] as const)('enumerates Session-only Hard %s windows only when requested', (ruleId) => {
    const dept = department({
      doctors: [doctor('j1', 'junior', { sessions: { orDates: ['2026-05-20', '2026-05-21'] } })],
      slots: [slot('jr', ['junior'], { hours: { weekday: { start: '20:00', hours: 8 } } })],
    });
    dept.sessionHours = { orDay: 12 };
    if (ruleId === 'weeklyHours') {
      dept.rules.weeklyHours = { strength: 'hard', weight: 1, maxAverage: 16, windowDays: 7 };
    } else {
      dept.rules.rollingHours = { strength: 'hard', weight: 1, max: 16, windowHours: 48 };
    }
    const input = { department: dept, month: '2026-05' as const, calls: [] };
    const ordinary = validateRota(input);
    const expanded = validateRota({ ...input, allHardWindows: true });
    const ordinaryBreaks = ordinary.breaks.filter((item) => item.ruleId === ruleId && item.strength === 'hard');
    const expandedBreaks = expanded.breaks.filter((item) => item.ruleId === ruleId && item.strength === 'hard');

    expect(ordinaryBreaks).toEqual([]);
    expect(expandedBreaks.length).toBeGreaterThan(0);
    expect(expandedBreaks.every((item) => item.doctorId === 'j1' && item.cost === 0)).toBe(true);
  });

  it.each(['weeklyHours', 'rollingHours'] as const)('preserves Session-only %s Strict and Soft results', (ruleId) => {
    for (const strength of ['strict', 'soft'] as const) {
      const dept = department({
        doctors: [doctor('j1', 'junior', { sessions: { orDates: ['2026-05-20', '2026-05-21'] } })],
        slots: [slot('jr', ['junior'], { hours: { weekday: { start: '20:00', hours: 8 } } })],
      });
      dept.sessionHours = { orDay: 12 };
      if (ruleId === 'weeklyHours') {
        dept.rules.weeklyHours = { strength, weight: 5, maxAverage: 16, windowDays: 7 };
      } else {
        dept.rules.rollingHours = { strength, weight: 5, max: 16, windowHours: 48 };
      }
      const input = { department: dept, month: '2026-05' as const, calls: [] };

      expect(validateRota({ ...input, allHardWindows: true })).toEqual(validateRota(input));
    }
  });

  it.each(['weeklyHours', 'rollingHours'] as const)('counts boundary Hard %s sessions only while the doctor is active', (ruleId) => {
    const hard = (input: ReturnType<typeof boundarySessionInput>) =>
      validateRota(input).breaks.filter(item => item.ruleId === ruleId && item.strength === 'hard');
    const dates = ['2026-05-30', '2026-05-31'];
    const departed = boundarySessionInput(ruleId, 'hard', { activeTo: '2026-05-29' }, dates);
    expect(hard(departed)).toEqual([]);
    const ordinary = { ...departed };
    delete ordinary.boundary;
    expect(hard(ordinary).length).toBeGreaterThan(0);

    const futureStarter = boundarySessionInput(ruleId, 'hard', { activeFrom: '2026-06-01' }, dates);
    expect(hard(futureStarter)).toEqual([]);

    const partial = boundarySessionInput(ruleId, 'hard', { activeFrom: '2026-05-31' }, dates);
    const messages = hard(partial).map(item => item.message);
    expect(messages.length).toBeGreaterThan(0);
    expect(messages.join('; ')).toContain(ruleId === 'weeklyHours' ? '12.0 h' : '12 h');
    expect(messages.join('; ')).not.toContain(ruleId === 'weeklyHours' ? '24.0 h' : '24 h');

    const ctx = new MonthContext(partial);
    expect(sessionHoursBetween(ctx, 'j1', '2026-05-30', '2026-05-31')).toBe(24);
    expect(sessionHoursBetween(ctx, 'j1', '2026-05-30', '2026-05-31', true)).toBe(12);

    for (const strength of ['strict', 'soft'] as const) {
      const nonHard = boundarySessionInput(ruleId, strength, { activeFrom: '2026-05-31' }, dates, [
        { doctorId: 'j1', date: '2026-05-31', slotId: 'jr' },
      ]);
      const ordinary = { ...nonHard };
      delete ordinary.boundary;
      expect(validateRota(nonHard)).toEqual(validateRota(ordinary));
    }
  });

  it('validates other Hard duty windows when rollingHours is absent', () => {
    const dept = department({
      doctors: [doctor('j1', 'junior')],
      slots: [slot('jr', ['junior'])],
    });
    dept.rules.maxConsecutiveDays = { strength: 'hard', weight: 1, max: 1 };
    delete (dept.rules as Partial<typeof dept.rules>).rollingHours;
    const breaks = validateRota({
      department: dept,
      month: '2026-05',
      calls: [
        { doctorId: 'j1', date: '2026-05-01', slotId: 'jr' },
        { doctorId: 'j1', date: '2026-05-02', slotId: 'jr' },
      ],
      allHardWindows: true,
    }).breaks;

    expect(breaks.some((item) => item.ruleId === 'maxConsecutiveDays' && item.strength === 'hard')).toBe(true);
  });
});

describe('rollingHours counts Call plus session hours', () => {
  it('breaks a 7-day window on Call plus sessions and states the combined duty figure', () => {
    const dept = department({
      doctors: [doctor('j1', 'junior', { sessions: { orWeekdays: [weekdayOf('2026-04-06')] } })],
      slots: [slot('jr', ['junior'], { hours: { weekday: { start: '08:00', hours: 12 } } })],
    });
    dept.rules.rollingHours = { strength: 'strict', weight: 300, max: 18, windowHours: 168 };
    dept.sessionHours = { orDay: 8 };
    const r = validateRota({
      department: dept,
      month: '2026-04',
      calls: [{ doctorId: 'j1', date: '2026-04-06', slotId: 'jr' }, { doctorId: 'j1', date: '2026-04-07', slotId: 'jr' }],
    });
    const breaks = r.breaks.filter((b) => b.ruleId === 'rollingHours');
    expect(breaks.length).toBeGreaterThan(0);
    // First violating window (31 March – 6 April): one 12 h Call and the 8 h OR day.
    expect(breaks[0]!.message).toContain('20 h of duty');
    expect(breaks[0]!.message).toContain('maximum 18 h');
    expect(breaks.some((b) => b.message.includes('32 h of duty'))).toBe(true); // 1–7 April holds both Calls
    expect(new Set(breaks.map((b) => b.doctorId))).toEqual(new Set(['j1']));
  });
});