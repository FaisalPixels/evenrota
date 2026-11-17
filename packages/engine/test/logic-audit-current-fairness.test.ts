import { describe, expect, it } from 'vitest';
import { defaultRuleSettings } from '../src/rules';
import { validateRota } from '../src/validate';
import type { Call, Department, Slot, ValidateInput, Weekday } from '../src/types';
import { checkGeneratedRota } from './logic-audit-support';

const WEEKEND_DAYS: Weekday[] = [5, 6];
const FRIDAY_AND_SATURDAY: Weekday[] = [5, 6];
const SATURDAY: Weekday[] = [6];
const MONDAY: Weekday[] = [1];
const UNITS = ['episodes', 'days', 'hours'] as const;

interface AuditView {
  status: string;
  calls: Call[];
  empty: ReturnType<typeof validateRota>['empty'];
  fairness: ReturnType<typeof validateRota>['fairness'];
  warnings: string[];
}

function rulesFor(carryOver: boolean, weekendUnit: typeof UNITS[number]) {
  const rules = defaultRuleSettings();
  for (const rule of Object.values(rules)) {
    if (rule && typeof rule === 'object' && 'strength' in rule) {
      (rule as { strength: string }).strength = 'off';
    }
  }
  rules.fairness.carryOver = carryOver;
  rules.fairness.weekendUnit = weekendUnit;
  return rules;
}

function currentBoundaryInput(
  month: '2026-08' | '2022-01',
  trainingYearStartMonth: 1 | 10,
  carryOver: boolean,
  weekendUnit: typeof UNITS[number],
): ValidateInput {
  const currentDate = month === '2026-08' ? '2026-08-01' : '2022-01-01';
  const previousFriday = month === '2026-08' ? '2026-07-31' : '2021-12-31';
  const nextSaturday = month === '2026-08' ? '2026-08-08' : '2022-01-08';
  const priorGradeDate = month === '2026-08' ? '2026-07-20' : '2021-10-04';
  const slots: Slot[] = [
    {
      id: 'audit-fallback-weekend', name: 'Audit Weekend Fallback', gradeIds: ['audit-current-grade'],
      weekdays: FRIDAY_AND_SATURDAY,
      hours: { weekday: { start: '08:00', hours: 5 }, weekend: { start: '08:00', hours: 8 } },
    },
    {
      id: 'audit-fallback-weekday', name: 'Audit Weekday Fallback', gradeIds: ['audit-current-grade'],
      weekdays: SATURDAY,
      hours: { weekday: { start: '16:00', hours: 5 } },
    },
    {
      id: 'audit-holiday-priority', name: 'Audit Holiday Priority', gradeIds: ['audit-current-grade'],
      weekdays: SATURDAY,
      hours: {
        weekday: { start: '21:00', hours: 4 },
        weekend: { start: '21:00', hours: 8 },
        holiday: { start: '21:00', hours: 2 },
      },
    },
    {
      id: 'audit-night-float-default', name: 'Audit Night Float Default', gradeIds: ['audit-current-grade'],
      weekdays: SATURDAY,
      hours: { weekday: { start: '00:00', hours: 6 }, weekend: { start: '00:00', hours: 6 }, holiday: { start: '00:00', hours: 6 } },
      nightFloat: {},
    },
    {
      id: 'audit-night-float-counted', name: 'Audit Night Float Counted', gradeIds: ['audit-current-grade'],
      weekdays: SATURDAY,
      hours: { weekday: { start: '02:00', hours: 6 }, weekend: { start: '02:00', hours: 6 }, holiday: { start: '02:00', hours: 4 } },
      nightFloat: {},
      countsAsCall: true,
    },
    {
      id: 'audit-explicit-noncounting', name: 'Audit Explicit Non-counting', gradeIds: ['audit-current-grade'],
      weekdays: SATURDAY,
      hours: { weekday: { start: '04:00', hours: 3 }, weekend: { start: '04:00', hours: 3 }, holiday: { start: '04:00', hours: 3 } },
      countsAsCall: false,
    },
    {
      id: 'audit-prior-grade-only', name: 'Audit Prior Grade Only', gradeIds: ['audit-prior-grade'],
      weekdays: MONDAY,
      hours: { weekday: { start: '06:00', hours: 2 } },
    },
    {
      id: 'audit-prior-grade-weekend', name: 'Audit Prior Grade Weekend', gradeIds: ['audit-prior-grade'],
      weekdays: FRIDAY_AND_SATURDAY,
      hours: { weekday: { start: '08:00', hours: 4 }, weekend: { start: '08:00', hours: 4 } },
    },
  ];
  const doctors = Array.from({ length: 6 }, (_, index) => ({
    id: `audit-current-doctor-${index}`,
    name: `Audit Current Doctor ${index}`,
    gradeId: 'audit-current-grade',
  }));
  const department: Department = {
    id: 'audit-current-fairness-department',
    name: 'Example General Hospital: General Surgery (invented)',
    weekendDays: [...WEEKEND_DAYS],
    trainingYearStartMonth,
    grades: [
      { id: 'audit-current-grade', name: 'Audit Current Grade', isResident: false },
      { id: 'audit-prior-grade', name: 'Audit Prior Grade', isResident: false },
    ],
    units: [],
    doctors,
    attachments: [],
    slots,
    holidays: [{ name: 'Audit Weekend Holiday', from: currentDate, to: currentDate }],
    rules: rulesFor(carryOver, weekendUnit),
  };
  const calls: Call[] = slots.slice(0, 6).map((slot, index) => ({
    doctorId: doctors[index]!.id,
    date: currentDate,
    slotId: slot.id,
  }));
  calls.push({ doctorId: doctors[2]!.id, date: nextSaturday, slotId: 'audit-holiday-priority' });
  const history: Call[] = [
    { doctorId: doctors[0]!.id, date: priorGradeDate, slotId: 'audit-prior-grade-only' },
    { doctorId: doctors[0]!.id, date: previousFriday, slotId: 'audit-fallback-weekend' },
    { doctorId: doctors[1]!.id, date: previousFriday, slotId: 'audit-prior-grade-weekend' },
  ];
  return { department, month, history, calls };
}

function validateView(input: ValidateInput): AuditView {
  const checked = validateRota(input);
  return {
    status: 'optimal',
    calls: input.calls,
    empty: checked.empty,
    fairness: checked.fairness,
    warnings: [],
  };
}

function fairnessIssues(input: ValidateInput, view: AuditView): string[] {
  return checkGeneratedRota(input, view);
}

describe('independent current weekend and Holiday fairness audit', () => {
  it('checks 24 combinations of weekend unit, carry-over and Training Year boundary', () => {
    let scenarioCount = 0;
    for (const month of ['2026-08', '2022-01'] as const) {
      for (const trainingYearStartMonth of [1, 10] as const) {
        for (const carryOver of [false, true]) {
          for (const weekendUnit of UNITS) {
            const input = currentBoundaryInput(month, trainingYearStartMonth, carryOver, weekendUnit);
            const view = validateView(input);
            expect(fairnessIssues(input, view), `${month}, Training Year ${trainingYearStartMonth}, carry-over ${carryOver}, ${weekendUnit}`).toEqual([]);
            scenarioCount++;
          }
        }
      }
    }
    expect(scenarioCount).toBe(24);
    console.info(`Current weekend/Holiday audit: ${scenarioCount} boundary scenarios checked across episodes/days/hours, carry-over on/off, and January/October Training Years.`);
  });

  it('rejects altered weekend and Holiday fields in an otherwise valid result', () => {
    const input = currentBoundaryInput('2026-08', 10, true, 'days');
    const valid = validateView(input);
    expect(fairnessIssues(input, valid)).toEqual([]);
    const doctorId = 'audit-current-doctor-1';
    const wrongWeekend: AuditView = {
      ...valid,
      fairness: valid.fairness.map(row => row.doctorId === doctorId ? { ...row, weekend: row.weekend + 1 } : row),
    };
    const wrongHoliday: AuditView = {
      ...valid,
      fairness: valid.fairness.map(row => row.doctorId === doctorId ? { ...row, holiday: row.holiday + 1 } : row),
    };
    expect(fairnessIssues(input, wrongWeekend).some(issue => issue.includes('fairness weekend'))).toBe(true);
    expect(fairnessIssues(input, wrongHoliday).some(issue => issue.includes('fairness holiday'))).toBe(true);
  });
});
