import { describe, expect, it } from 'vitest';
import { defaultRuleSettings } from '../src/rules';
import { validateRota } from '../src/validate';
import type { Call, Department, FairnessRow, ISODate, MonthKey, OpeningTotals, Weekday } from '../src/types';

const GRADE_ID = 'audit-ledger-grade';
const SLOT_ID = 'audit-ledger-ordinary';
const DOCTOR_IDS = ['audit-doctor-a', 'audit-doctor-b', 'audit-doctor-c'] as const;
const WEEKEND_DAYS: Weekday[] = [5, 6];
const DEFAULT_CALL_LIMIT = 6;
const REDUCED_CALL_LIMIT = 3;
const OPENING_THROUGH = '2025-10-18' as ISODate;

interface Scenario {
  label: string;
  month: MonthKey;
  trainingYearStartMonth: number;
  carryOver: boolean;
  contractedFraction?: number;
  history: Call[];
  openingTotals: OpeningTotals[];
  openingTotalsThrough: ISODate;
  calls: Call[];
  department: Department;
}

interface ExpectedRow {
  priorTotal: number;
  priorWeekend: number;
  priorHoliday: number;
  total: number;
  availableDays: number;
  targetTotal: number;
}

function dateUtc(date: ISODate): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

function dateStringUtc(date: Date): ISODate {
  return date.toISOString().slice(0, 10) as ISODate;
}

function addUtcDays(date: ISODate, days: number): ISODate {
  const moved = dateUtc(date);
  moved.setUTCDate(moved.getUTCDate() + days);
  return dateStringUtc(moved);
}

function datesUtc(from: ISODate, to: ISODate): ISODate[] {
  const dates: ISODate[] = [];
  for (let date = from; date <= to; date = addUtcDays(date, 1)) dates.push(date);
  return dates;
}

function monthFirst(month: MonthKey): ISODate {
  return `${month}-01` as ISODate;
}

function monthLast(month: MonthKey): ISODate {
  const [year, monthNumber] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year!, monthNumber!, 0)).getUTCDate();
  return `${month}-${String(lastDay).padStart(2, '0')}` as ISODate;
}

function trainingYearFirst(month: MonthKey, startMonth: number): ISODate {
  const [year, monthNumber] = month.split('-').map(Number);
  const startYear = monthNumber! >= startMonth ? year! : year! - 1;
  return `${startYear}-${String(startMonth).padStart(2, '0')}-01` as ISODate;
}

function weekendEpisode(date: ISODate): ISODate | undefined {
  const weekday = dateUtc(date).getUTCDay();
  if (!WEEKEND_DAYS.includes(weekday as Weekday)) return undefined;
  let first = date;
  for (let scanned = 0; scanned < 7; scanned++) {
    const previous = addUtcDays(first, -1);
    if (!WEEKEND_DAYS.includes(dateUtc(previous).getUTCDay() as Weekday)) break;
    first = previous;
  }
  return first;
}

function countedWeekends(calls: Call[]): number {
  return new Set(calls.map(call => weekendEpisode(call.date)).filter((key): key is ISODate => key !== undefined)).size;
}

function isHoliday(date: ISODate, department: Department): boolean {
  return department.holidays.some(holiday => holiday.from <= date && date <= holiday.to);
}

function call(doctorId: string, date: string): Call {
  return { doctorId, date: date as ISODate, slotId: SLOT_ID };
}

function historyCalls(): Call[] {
  return [
    call(DOCTOR_IDS[2], '2025-09-30'),
    call(DOCTOR_IDS[2], '2025-10-03'),
    call(DOCTOR_IDS[2], '2025-10-18'),
    call(DOCTOR_IDS[2], '2025-10-24'),
    call(DOCTOR_IDS[2], '2025-12-31'),
  ];
}

function currentCalls(month: MonthKey): Call[] {
  return [
    call(DOCTOR_IDS[0], `${month}-02`),
    call(DOCTOR_IDS[2], `${month}-10`),
    call(DOCTOR_IDS[0], `${month}-12`),
    call(DOCTOR_IDS[1], `${month}-18`),
  ];
}

function makeScenario(options: {
  label: string;
  month: MonthKey;
  trainingYearStartMonth: number;
  carryOver: boolean;
  contractedFraction?: number;
  history?: Call[];
  openingTotals?: OpeningTotals[];
  openingTotalsThrough?: ISODate;
  calls?: Call[];
}): Scenario {
  const rules = defaultRuleSettings();
  rules.maxCallsPerMonth = { ...rules.maxCallsPerMonth, default: DEFAULT_CALL_LIMIT };
  rules.fairness = { ...rules.fairness, carryOver: options.carryOver };
  const activeFrom = `${options.month}-16` as ISODate;
  const activeTo = `${options.month}-20` as ISODate;
  const department: Department = {
    id: 'audit-ledger-department',
    name: 'Example General Hospital: General Surgery (invented)',
    weekendDays: [...WEEKEND_DAYS],
    trainingYearStartMonth: options.trainingYearStartMonth,
    grades: [{ id: GRADE_ID, name: 'Audit Grade', isResident: false }],
    units: [],
    doctors: [
      { id: DOCTOR_IDS[0], name: 'Audit Doctor A', gradeId: GRADE_ID },
      { id: DOCTOR_IDS[1], name: 'Audit Doctor B', gradeId: GRADE_ID, activeFrom, activeTo },
      {
        id: DOCTOR_IDS[2], name: 'Audit Doctor C', gradeId: GRADE_ID,
        ...(options.contractedFraction === undefined ? {} : { contractedFraction: options.contractedFraction }),
        exception: { maxCallsPerMonth: REDUCED_CALL_LIMIT },
      },
    ],
    attachments: [],
    slots: [{
      id: SLOT_ID,
      name: 'Ordinary Call',
      gradeIds: [GRADE_ID],
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      hours: { weekday: { start: '08:00', hours: 8 } },
    }],
    holidays: [
      { name: 'Historical Audit Holiday', from: '2025-10-18' as ISODate, to: '2025-10-18' as ISODate },
      { name: 'Current Audit Holiday', from: '2026-10-10' as ISODate, to: '2026-10-10' as ISODate },
    ],
    rules,
  };
  return {
    label: options.label,
    month: options.month,
    trainingYearStartMonth: options.trainingYearStartMonth,
    carryOver: options.carryOver,
    ...(options.contractedFraction === undefined ? {} : { contractedFraction: options.contractedFraction }),
    history: options.history ?? historyCalls(),
    openingTotals: options.openingTotals ?? [{ doctorId: DOCTOR_IDS[2], total: 5, weekend: 4, holiday: 3 }],
    openingTotalsThrough: options.openingTotalsThrough ?? OPENING_THROUGH,
    calls: options.calls ?? currentCalls(options.month),
    department,
  };
}

function expectedRows(scenario: Scenario): Record<string, ExpectedRow> {
  const first = monthFirst(scenario.month);
  const last = monthLast(scenario.month);
  const currentDates = datesUtc(first, last);
  const yearFirst = trainingYearFirst(scenario.month, scenario.trainingYearStartMonth);
  const yearHistory = scenario.carryOver
    ? scenario.history.filter(entry => entry.date >= yearFirst && entry.date < first)
    : [];
  const throughHistory = yearHistory.filter(entry => entry.date <= scenario.openingTotalsThrough);
  const openingApplies = scenario.carryOver && scenario.openingTotalsThrough >= yearFirst;
  const openingByDoctor = new Map(scenario.openingTotals.map(entry => [entry.doctorId, entry]));
  const prior = new Map<string, Omit<ExpectedRow, 'total' | 'availableDays' | 'targetTotal'>>();

  for (const doctorId of DOCTOR_IDS) {
    const history = yearHistory.filter(entry => entry.doctorId === doctorId);
    const seen = throughHistory.filter(entry => entry.doctorId === doctorId);
    const opening = openingByDoctor.get(doctorId);
    const openingSeen = (field: 'total' | 'weekend' | 'holiday', observed: number): number =>
      Math.max(0, (opening?.[field] ?? 0) - observed);
    const priorTotal = scenario.carryOver ? history.length + (openingApplies ? openingSeen('total', seen.length) : 0) : 0;
    const priorWeekend = scenario.carryOver
      ? countedWeekends(history) + (openingApplies ? openingSeen('weekend', countedWeekends(seen)) : 0)
      : 0;
    const priorHoliday = scenario.carryOver
      ? history.filter(entry => isHoliday(entry.date, scenario.department)).length +
        (openingApplies ? openingSeen('holiday', seen.filter(entry => isHoliday(entry.date, scenario.department)).length) : 0)
      : 0;
    prior.set(doctorId, { priorTotal, priorWeekend, priorHoliday });
  }

  const currentTotal = new Map(DOCTOR_IDS.map(id => [id, scenario.calls.filter(entry => entry.doctorId === id && entry.date >= first && entry.date <= last).length]));
  const groupTotal = DOCTOR_IDS.reduce((sum, id) => sum + prior.get(id)!.priorTotal + currentTotal.get(id)!, 0);
  const availabilityStart = scenario.carryOver ? yearFirst : first;
  const availabilityDates = datesUtc(availabilityStart, last);
  const monthAvailability = new Map<string, number>();
  const targetAvailability = new Map<string, number>();
  for (const doctor of scenario.department.doctors) {
    const activeOn = (date: ISODate): boolean => (!doctor.activeFrom || date >= doctor.activeFrom) && (!doctor.activeTo || date <= doctor.activeTo);
    monthAvailability.set(doctor.id, currentDates.filter(activeOn).length);
    targetAvailability.set(doctor.id, availabilityDates.filter(activeOn).length);
  }

  const weights = new Map<string, number>();
  for (const doctor of scenario.department.doctors) {
    const fraction = doctor.contractedFraction ?? 1;
    const limit = doctor.exception?.maxCallsPerMonth;
    const ordinaryLimit = scenario.department.rules.maxCallsPerMonth.default;
    const reducedLimitFactor = limit === undefined || ordinaryLimit === undefined || ordinaryLimit <= 0
      ? 1
      : Math.min(1, limit / ordinaryLimit);
    weights.set(doctor.id, targetAvailability.get(doctor.id)! * fraction * reducedLimitFactor);
  }
  const totalWeight = [...weights.values()].reduce((sum, weight) => sum + weight, 0);
  const roundOneDecimal = (value: number): number => Math.round(value * 10) / 10;

  return Object.fromEntries(DOCTOR_IDS.map(doctorId => {
    const earlier = prior.get(doctorId)!;
    const targetTotal = roundOneDecimal((weights.get(doctorId)! / totalWeight) * groupTotal - earlier.priorTotal);
    return [doctorId, {
      ...earlier,
      total: currentTotal.get(doctorId)!,
      availableDays: monthAvailability.get(doctorId)!,
      targetTotal,
    }];
  }));
}

function fairnessRow(rows: FairnessRow[], doctorId: string): ExpectedRow {
  const row = rows.find(candidate => candidate.doctorId === doctorId);
  if (!row) throw new Error(`Missing fairness row for ${doctorId}`);
  return {
    priorTotal: row.priorTotal,
    priorWeekend: row.priorWeekend,
    priorHoliday: row.priorHoliday,
    total: row.total,
    availableDays: row.availableDays,
    targetTotal: row.targetTotal,
  };
}

function validateScenario(scenario: Scenario): FairnessRow[] {
  const result = validateRota({
    department: scenario.department,
    month: scenario.month,
    history: scenario.history,
    openingTotals: scenario.openingTotals,
    openingTotalsThrough: scenario.openingTotalsThrough,
    calls: scenario.calls,
  });
  const expected = expectedRows(scenario);
  for (const doctorId of DOCTOR_IDS) {
    const actual = fairnessRow(result.fairness, doctorId);
    const label = `${scenario.label}, ${doctorId}`;
    expect(actual, label).toEqual(expected[doctorId]);
    for (const value of Object.values(actual)) expect(Number.isFinite(value), `${label}: finite result`).toBe(true);
    for (const [key, value] of Object.entries(actual)) {
      if (key !== 'targetTotal') expect(value, `${label}: nonnegative ${key}`).toBeGreaterThanOrEqual(0);
    }
  }
  return result.fairness;
}

describe('independent Opening Balance, history and FTE fairness audit', () => {
  it('checks 24 Training Year/carry-over/FTE combinations and four ledger boundaries', () => {
    const fteParity = new Map<string, ExpectedRow[]>();
    let scenarioCount = 0;

    for (const trainingYearStartMonth of [1, 10]) {
      for (const month of ['2026-01', '2026-10'] as const) {
        for (const carryOver of [false, true]) {
          const parityKey = `${trainingYearStartMonth}|${month}|${carryOver}`;
          for (const contractedFraction of [undefined, 1, 0.5]) {
            const scenario = makeScenario({
              label: `Training Year ${trainingYearStartMonth}, month ${month}, carry-over ${carryOver}, FTE ${contractedFraction ?? 'absent'}`,
              month,
              trainingYearStartMonth,
              carryOver,
              contractedFraction,
            });
            const rows = validateScenario(scenario);
            const projected = DOCTOR_IDS.map(id => fairnessRow(rows, id));
            if (contractedFraction === undefined) fteParity.set(parityKey, projected);
            if (contractedFraction === 1) expect(projected, `${parityKey}: absent versus explicit FTE 1`).toEqual(fteParity.get(parityKey));
            scenarioCount++;
          }
        }
      }
    }

    const openingVariants = [
      { label: 'less than seen history', totals: { total: 1, weekend: 1, holiday: 0 }, expected: { priorTotal: 4, priorWeekend: 3, priorHoliday: 1 } },
      { label: 'equal to seen history', totals: { total: 2, weekend: 2, holiday: 1 }, expected: { priorTotal: 4, priorWeekend: 3, priorHoliday: 1 } },
      { label: 'greater than seen history', totals: { total: 5, weekend: 4, holiday: 3 }, expected: { priorTotal: 7, priorWeekend: 5, priorHoliday: 3 } },
    ] as const;
    for (const variant of openingVariants) {
      const scenario = makeScenario({
        label: `Opening Balance ${variant.label}`,
        month: '2026-01',
        trainingYearStartMonth: 10,
        carryOver: true,
        openingTotals: [{ doctorId: DOCTOR_IDS[2], ...variant.totals }],
      });
      const rows = validateScenario(scenario);
      expect(fairnessRow(rows, DOCTOR_IDS[2])).toMatchObject(variant.expected);
      scenarioCount++;
    }

    const negativeTarget = makeScenario({
      label: 'legacy negative target is retained',
      month: '2026-03',
      trainingYearStartMonth: 1,
      carryOver: true,
      history: [],
      openingTotals: [{ doctorId: DOCTOR_IDS[0], total: 10, weekend: 0, holiday: 0 }],
      openingTotalsThrough: '2026-02-28' as ISODate,
      calls: [],
    });
    const negativeRows = validateScenario(negativeTarget);
    expect(fairnessRow(negativeRows, DOCTOR_IDS[0]).targetTotal).toBeLessThan(0);
    scenarioCount++;

    expect(scenarioCount).toBe(28);
    console.info(`Fairness ledger audit: ${scenarioCount} scenarios checked, including 24 Training Year/carry-over/FTE combinations, three Opening Balance comparisons, and one negative legacy target case.`);
  }, 60_000);
});
