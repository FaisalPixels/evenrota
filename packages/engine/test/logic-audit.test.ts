import { describe, expect, it } from 'vitest';
import { generate } from '../src/generate';
import { defaultRuleSettings } from '../src/rules';
import type { Department, Doctor, GenerateInput, Grade, RuleSettings, Slot, Weekday } from '../src/types';
import { checkGeneratedRota } from './logic-audit-support';

const AUDIT_CASES = 100;
const MONTHS = ['2025-02', '2028-02', '2026-04', '2026-01', '2027-01'] as const;
const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;

interface AuditCase {
  input: GenerateInput;
  label: string;
  seed: number;
}

function randomFor(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

function integer(random: () => number, max: number): number {
  return Math.floor(random() * max);
}

function choose<T>(random: () => number, values: readonly T[]): T {
  return values[integer(random, values.length)]!;
}

function datesFor(month: string): string[] {
  const [year, monthNumber] = month.split('-').map(Number);
  const count = new Date(Date.UTC(year!, monthNumber!, 0)).getUTCDate();
  return Array.from({ length: count }, (_, index) => `${month}-${String(index + 1).padStart(2, '0')}`);
}

function weekdayOf(date: string): Weekday {
  return new Date(`${date}T00:00:00.000Z`).getUTCDay() as Weekday;
}

function turnOffRules(rules: RuleSettings): void {
  for (const rule of Object.values(rules)) {
    if (rule && typeof rule === 'object' && 'strength' in rule) {
      (rule as { strength: string }).strength = 'off';
    }
  }
}

function makeAuditCase(index: number): AuditCase {
  const seed = 271_828 + index * 103;
  const random = randomFor(seed);
  const boundary = index === 0;
  const month = boundary ? '2027-01' : MONTHS[(index - 1) % MONTHS.length]!;
  const dates = datesFor(month);
  const firstDay = dates[0]!;
  const [year, monthNumber] = month.split('-').map(Number);
  const previousDate = new Date(Date.UTC(year!, monthNumber! - 1, 0)).toISOString().slice(0, 10);
  const previousWeekday = weekdayOf(previousDate);
  const doctorCount = boundary ? 2 : (index - 1) % 11;
  const slotCount = boundary ? 1 : 1 + (Math.floor((index - 1) / 11) % 3);
  const grades: Grade[] = [
    { id: 'audit-grade-a', name: 'Audit Grade A', isResident: false },
    { id: 'audit-grade-b', name: 'Audit Grade B', isResident: true },
  ];
  const slotStarts = ['00:00', '06:00', '08:00', '16:00', '20:00', '22:00'] as const;
  const slotDurations = [6, 8, 10, 12, 14, 16] as const;

  const slots: Slot[] = Array.from({ length: slotCount }, (_, slotIndex) => {
    let weekdays = boundary
      ? [...WEEKDAYS]
      : WEEKDAYS.filter(() => random() < 0.72);
    if (weekdays.length === 0) weekdays = [choose(random, WEEKDAYS)];
    if (slotIndex === 0 && !weekdays.includes(previousWeekday)) weekdays.push(previousWeekday);

    const gradeIds = slotIndex === 0 || random() < 0.6
      ? ['audit-grade-a', 'audit-grade-b']
      : [choose(random, ['audit-grade-a', 'audit-grade-b'])];
    const nightFloat = !boundary && (index + slotIndex) % 9 === 0;
    const countsAsCall = !boundary && (index + slotIndex) % 13 === 0
      ? true
      : !boundary && (index + slotIndex) % 11 === 0
        ? false
        : undefined;
    const hours = boundary
      ? {
        weekday: { start: '20:00', hours: 12 },
        weekend: { start: '20:00', hours: 12 },
        holiday: { start: '20:00', hours: 12 },
      }
      : {
        weekday: { start: choose(random, slotStarts), hours: choose(random, slotDurations) },
        weekend: { start: choose(random, slotStarts), hours: choose(random, slotDurations) },
        holiday: { start: choose(random, slotStarts), hours: choose(random, slotDurations) },
      };

    return {
      id: `audit-slot-${slotIndex}`,
      name: `Audit Slot ${slotIndex}`,
      gradeIds,
      weekdays,
      count: boundary
        ? { weekday: 1, weekend: 2, holiday: 3 }
        : { weekday: 1 + integer(random, 3), weekend: 1 + integer(random, 3), holiday: 1 + integer(random, 3) },
      hours,
      ...(nightFloat ? { nightFloat: {} } : {}),
      ...(countsAsCall === undefined ? {} : { countsAsCall }),
    };
  });

  const doctors: Doctor[] = Array.from({ length: doctorCount }, (_, doctorIndex) => {
    const doctor: Doctor = {
      id: `audit-doctor-${doctorIndex}`,
      name: `Audit Doctor ${doctorIndex}`,
      gradeId: doctorIndex === 0 || random() < 0.5 ? 'audit-grade-a' : 'audit-grade-b',
    };
    if (!boundary && doctorIndex > 0 && random() < 0.55) {
      const startOffset = integer(random, dates.length);
      const endOffset = startOffset + integer(random, dates.length - startOffset);
      if (random() < 0.6) doctor.activeFrom = dates[startOffset]!;
      if (random() < 0.6) doctor.activeTo = dates[endOffset]!;
    }
    if (!boundary && doctorIndex > 0) {
      const excludedSlotIds = slots.filter(() => random() < 0.18).map(slot => slot.id);
      const blockedWeekdays = random() < 0.35 ? [choose(random, WEEKDAYS)] : [];
      if (excludedSlotIds.length > 0 || blockedWeekdays.length > 0) {
        doctor.exception = {
          ...(excludedSlotIds.length > 0 ? { excludedSlotIds } : {}),
          ...(blockedWeekdays.length > 0 ? { blockedWeekdays } : {}),
        };
      }
    }
    return doctor;
  });

  const rules = defaultRuleSettings();
  turnOffRules(rules);
  rules.fairness.strength = 'off';
  rules.minRest = {
    ...rules.minRest,
    strength: boundary ? 'hard' : choose(random, ['hard', 'strict', 'off'] as const),
    hours: boundary ? 12 : choose(random, [8, 10, 12, 16] as const),
  };
  rules.postCallOff = {
    ...rules.postCallOff,
    strength: boundary ? 'hard' : choose(random, ['hard', 'strict', 'off'] as const),
  };

  const holidays = boundary
    ? [{ name: 'Audit Holiday', from: '2027-01-01', to: '2027-01-02' }]
    : random() < 0.72
      ? (() => {
        const start = integer(random, dates.length);
        const end = Math.min(dates.length - 1, start + integer(random, 2));
        return [{ name: `Audit Holiday ${index}`, from: dates[start]!, to: dates[end]! }];
      })()
      : [];
  const leaves = !boundary
    ? doctors.flatMap(doctor => {
      if (random() >= 0.24) return [];
      const start = integer(random, dates.length);
      const end = Math.min(dates.length - 1, start + integer(random, 3));
      return [{ doctorId: doctor.id, from: dates[start]!, to: dates[end]!, type: 'invented audit Leave' }];
    })
    : [];
  const dayOffRequests: GenerateInput['dayOffRequests'] = [];
  if (!boundary && doctors.length > 0) {
    dayOffRequests.push({ doctorId: doctors[0]!.id, date: firstDay, status: 'pending' });
  }
  if (!boundary && doctors.length > 1) {
    dayOffRequests.push({ doctorId: doctors[1]!.id, date: dates[1]!, status: 'approved' });
  }
  if (!boundary && doctors.length > 2 && random() < 0.5) {
    dayOffRequests.push({
      doctorId: doctors[2]!.id,
      date: dates[integer(random, dates.length)]!,
      status: 'declined',
    });
  }

  const department: Department = {
    id: `audit-department-${index}`,
    name: 'Example General Hospital: General Surgery (invented)',
    weekendDays: [5, 6],
    trainingYearStartMonth: 10,
    grades,
    units: [],
    doctors,
    attachments: [],
    slots,
    holidays,
    rules,
  };
  const input: GenerateInput = {
    department,
    month,
    leaves,
    dayOffRequests,
    history: doctors.length > 0
      ? [{ date: previousDate, slotId: slots[0]!.id, doctorId: doctors[0]!.id }]
      : [],
    options: { seed, stageTimeLimitSeconds: 0.2, softGap: 0.25 },
  };

  return { input, label: boundary ? 'year-end hard-rest boundary' : `case-${index}`, seed };
}

function makeRestAuditInput(
  minRest: 'hard' | 'strict' | 'off',
  postCallOff: 'hard' | 'strict' | 'off',
  nightHours: number,
  dayStart: string,
): GenerateInput {
  const rules = defaultRuleSettings();
  turnOffRules(rules);
  rules.minRest = { ...rules.minRest, strength: minRest, hours: 8 };
  rules.postCallOff = { ...rules.postCallOff, strength: postCallOff };
  const shift = (start: string, hours: number) => ({
    weekday: { start, hours },
    weekend: { start, hours },
    holiday: { start, hours },
  });
  return {
    month: '2027-01',
    department: {
      id: 'audit-rest-department',
      name: 'Example General Hospital: General Surgery (invented)',
      weekendDays: [5, 6],
      trainingYearStartMonth: 10,
      grades: [{ id: 'audit-grade', name: 'Audit Grade', isResident: false }],
      units: [],
      doctors: [{ id: 'audit-doctor', name: 'Audit Doctor', gradeId: 'audit-grade' }],
      attachments: [],
      slots: [
        {
          id: 'audit-night',
          name: 'Audit Night',
          gradeIds: ['audit-grade'],
          weekdays: [...WEEKDAYS],
          hours: shift('20:00', nightHours),
        },
        {
          id: 'audit-day',
          name: 'Audit Day',
          gradeIds: ['audit-grade'],
          weekdays: [...WEEKDAYS],
          hours: shift(dayStart, 8),
        },
      ],
      holidays: [],
      rules,
    },
  };
}

function makeRestAuditResult(input: GenerateInput) {
  const calls = [
    { date: '2027-01-01', slotId: 'audit-night', doctorId: 'audit-doctor' },
    { date: '2027-01-02', slotId: 'audit-day', doctorId: 'audit-doctor' },
  ];
  const assigned = new Set(calls.map(call => JSON.stringify([call.date, call.slotId])));
  const empty = datesFor(input.month).flatMap(date => input.department.slots
    .filter(slot => !assigned.has(JSON.stringify([date, slot.id])))
    .map(slot => ({
      date,
      slotId: slot.id,
      missing: 1,
      message: 'The audit fixture leaves this Slot unfilled.',
    })));
  return {
    status: 'optimal',
    calls,
    empty,
    fairness: [{ doctorId: 'audit-doctor', total: 2, weekend: 1, holiday: 0, bySlot: { 'audit-night': 1, 'audit-day': 1 } }],
    warnings: [],
  };
}

describe('independent generated Rota logic audit', () => {
  it('checks 100 deterministic Departments and seeds with independent UTC accounting', async () => {
    const cases = Array.from({ length: AUDIT_CASES }, (_, index) => makeAuditCase(index));
    expect(new Set(cases.map(({ input }) => input.department.doctors.length)).size).toBe(11);
    expect([...new Set(cases.map(({ input }) => input.department.slots.length))].sort()).toEqual([1, 2, 3]);
    expect([...new Set(cases.map(({ input }) => datesFor(input.month).length))].sort((a, b) => a - b)).toEqual([28, 29, 30, 31]);
    expect(cases.some(({ input }) => input.month === '2027-01' && input.history?.some(call => call.date === '2026-12-31'))).toBe(true);
    expect(cases.some(({ input }) => (input.leaves?.length ?? 0) > 0)).toBe(true);
    expect(cases.some(({ input }) => input.department.doctors.some(doctor => doctor.activeFrom))).toBe(true);
    expect(cases.some(({ input }) => input.department.doctors.some(doctor => doctor.activeTo))).toBe(true);
    expect(cases.some(({ input }) => input.department.doctors.some(doctor => doctor.exception?.excludedSlotIds?.length))).toBe(true);
    expect(cases.some(({ input }) => input.department.doctors.some(doctor => doctor.exception?.blockedWeekdays?.length))).toBe(true);
    expect(cases.some(({ input }) => input.dayOffRequests?.some(request => request.status === 'pending'))).toBe(true);
    expect(cases.some(({ input }) => input.dayOffRequests?.some(request => request.status === 'approved'))).toBe(true);
    expect(cases.some(({ input }) => input.department.holidays.length > 0)).toBe(true);
    expect(cases.every(({ input }) => input.pinned === undefined && input.keep === undefined)).toBe(true);

    let sawDefaultNightFloatCall = false;
    let sawNonCountingCall = false;
    let countingWeekendCallCount = 0;
    let countingHolidayCallCount = 0;
    let successfulCount = 0;
    let generatedCallCount = 0;
    let reportedShortageCount = 0;
    for (const { input, label, seed } of cases) {
      const result = await generate(input);
      const issues = checkGeneratedRota(input, result);
      expect(issues, `${label}, seed ${seed}, status ${result.status}: ${result.warnings.join(' | ')}`).toEqual([]);
      if (result.status !== 'failed') successfulCount += 1;
      generatedCallCount += result.calls.length;
      reportedShortageCount += result.empty.length;
      for (const shortage of result.empty) {
        expect(shortage.message.trim(), `${label}, seed ${seed}, shortage ${shortage.date}/${shortage.slotId}`).not.toBe('');
      }
      for (const call of result.calls) {
        const slot = input.department.slots.find(item => item.id === call.slotId);
        if (slot?.nightFloat && slot.countsAsCall === undefined) sawDefaultNightFloatCall = true;
        if (slot?.countsAsCall === false) sawNonCountingCall = true;
        if (!slot || !(slot.countsAsCall ?? !slot.nightFloat)) continue;
        if (input.department.weekendDays.includes(weekdayOf(call.date))) countingWeekendCallCount++;
        if (input.department.holidays.some(holiday => holiday.from <= call.date && call.date <= holiday.to)) countingHolidayCallCount++;
      }
    }
    expect(successfulCount).toBeGreaterThan(0);
    expect(generatedCallCount).toBeGreaterThan(0);
    expect(reportedShortageCount).toBeGreaterThan(0);
    expect(sawDefaultNightFloatCall).toBe(true);
    expect(sawNonCountingCall).toBe(true);
    expect(countingWeekendCallCount).toBeGreaterThan(0);
    expect(countingHolidayCallCount).toBeGreaterThan(0);
    console.info(`Audited ${cases.length} deterministic Department/seed cases: ${successfulCount} successful, ${generatedCallCount} generated Calls, ${reportedShortageCount} reported shortages, ${countingWeekendCallCount} counting weekend Calls, ${countingHolidayCallCount} counting Holiday Calls.`);
  }, 180_000);

  it('accepts a reported shortage after failure but requires a warning and valid Calls', () => {
    const rules = defaultRuleSettings();
    turnOffRules(rules);
    const input: GenerateInput = {
      month: '2027-01',
      department: {
        id: 'audit-empty-department',
        name: 'Example General Hospital: General Surgery (invented)',
        weekendDays: [5, 6],
        trainingYearStartMonth: 10,
        grades: [{ id: 'audit-grade', name: 'Audit Grade', isResident: false }],
        units: [],
        doctors: [{ id: 'audit-doctor', name: 'Audit Doctor', gradeId: 'audit-grade' }],
        attachments: [],
        slots: [{
          id: 'audit-slot',
          name: 'Audit Slot',
          gradeIds: ['audit-grade'],
          weekdays: [...WEEKDAYS],
          hours: { weekday: { start: '07:00', hours: 8 } },
        }],
        holidays: [],
        rules,
      },
    };
    const failedResult = {
      status: 'failed',
      calls: [],
      empty: datesFor(input.month).map(date => ({
        date,
        slotId: 'audit-slot',
        missing: 1,
        message: 'No eligible Doctor could cover this Slot.',
      })),
      fairness: [{ doctorId: 'audit-doctor', total: 0, weekend: 0, holiday: 0, bySlot: {} }],
      warnings: ['The solver could not produce a Rota (error).'],
    };

    expect(checkGeneratedRota(input, failedResult)).toEqual([]);
    expect(checkGeneratedRota(input, {
      ...failedResult,
      empty: failedResult.empty.map(empty => ({ ...empty, message: '' })),
    })).toContain('reported shortage on 2027-01-01 for Slot audit-slot has no reason text');
    expect(checkGeneratedRota(input, { ...failedResult, warnings: [] })).toContain('failed generation has no clear warning');
    expect(checkGeneratedRota(input, {
      ...failedResult,
      calls: [{ date: '2027-01-01', slotId: 'audit-slot', doctorId: 'unknown-doctor' }],
    }).join('\n')).toContain('names an unknown Doctor');
  });

  it('checks UTC overlap and explicitly Hard rest while allowing Strict breakage', () => {
    const calls = makeRestAuditResult(makeRestAuditInput('off', 'off', 12, '10:00')).calls;

    const hardRestIssues = checkGeneratedRota(
      makeRestAuditInput('hard', 'off', 12, '10:00'),
      makeRestAuditResult(makeRestAuditInput('hard', 'off', 12, '10:00')),
    );
    expect(hardRestIssues.some(issue => issue.includes('Hard minimum'))).toBe(true);
    expect(hardRestIssues.some(issue => issue.includes('overlapping Calls'))).toBe(false);

    const hardPostCallIssues = checkGeneratedRota(
      makeRestAuditInput('off', 'hard', 12, '10:00'),
      makeRestAuditResult(makeRestAuditInput('off', 'hard', 12, '10:00')),
    );
    expect(hardPostCallIssues.some(issue => issue.includes('Hard Post-call Day'))).toBe(true);

    const overlapIssues = checkGeneratedRota(
      makeRestAuditInput('off', 'off', 12, '07:00'),
      { ...makeRestAuditResult(makeRestAuditInput('off', 'off', 12, '07:00')), calls },
    );
    expect(overlapIssues.some(issue => issue.includes('overlapping Calls'))).toBe(true);

    const strictIssues = checkGeneratedRota(
      makeRestAuditInput('strict', 'strict', 8, '10:00'),
      makeRestAuditResult(makeRestAuditInput('strict', 'strict', 8, '10:00')),
    );
    expect(strictIssues).toEqual([]);
  });
});
