import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import * as checkModule from '../src/check';
import { MonthContext } from '../src/context';
import { weekendKey } from '../src/fairness';
import { defaultRuleSettings } from '../src/rules';
import type { ValidateInput, Weekday } from '../src/types';

const WEEKEND_PROBLEM = 'Weekend days must leave at least one non-weekend day.';

function weekendDaysProblem(days: readonly number[]): string | undefined {
  const helper = (checkModule as unknown as {
    weekendDaysProblem?: (weekendDays: readonly number[]) => string | undefined;
  }).weekendDaysProblem;
  expect(helper).toBeTypeOf('function');
  return helper?.(days);
}

function inputFor(weekendDays: Weekday[]): ValidateInput {
  return {
    month: '2027-01',
    department: {
      id: 'audit-hospital',
      name: 'Example General Hospital: General Surgery (invented)',
      weekendDays,
      trainingYearStartMonth: 1,
      grades: [{ id: 'audit-grade', name: 'Audit Grade', isResident: false }],
      units: [],
      doctors: [{ id: 'audit-doctor', name: 'Audit Doctor', gradeId: 'audit-grade' }],
      attachments: [],
      slots: [{ id: 'audit-slot', name: 'Audit Slot', gradeIds: ['audit-grade'], hours: { weekday: { start: '08:00', hours: 8 } } }],
      holidays: [],
      rules: defaultRuleSettings(),
    },
    calls: [{ date: '2027-01-01', slotId: 'audit-slot', doctorId: 'audit-doctor' }],
  } as unknown as ValidateInput;
}

describe('bounded all-seven weekend regression', () => {
  it('detects all seven distinct valid weekdays and reports the setup problem', () => {
    expect(weekendDaysProblem([0, 1, 2, 3, 4, 5, 6])).toBe(WEEKEND_PROBLEM);
    expect(weekendDaysProblem([0, 1, 2, 3, 4, 5, 6, 7])).toBe(WEEKEND_PROBLEM);
    expect(weekendDaysProblem([0, 1, 2, 3, 4, 5, 7])).toBeUndefined();
    expect(checkModule.checkDepartment(inputFor([0, 1, 2, 3, 4, 5, 6]).department)).toContain(WEEKEND_PROBLEM);
  });

  it('refuses all-seven in every public validation and generation entry before scanning', () => {
    const source = `
import { MonthContext } from './src/context.ts';
import { weekendKey } from './src/fairness.ts';
import { generate, whatWouldItTake } from './src/generate.ts';
import { evaluateMonth, slotCandidates, validateRota } from './src/validate.ts';
import { defaultRuleSettings } from './src/rules.ts';
const input = {
  month: '2027-01',
  department: {
    id: 'audit-hospital',
    name: 'Example General Hospital: General Surgery (invented)',
    weekendDays: [0, 1, 2, 3, 4, 5, 6],
    trainingYearStartMonth: 1,
    grades: [{ id: 'audit-grade', name: 'Audit Grade', isResident: false }],
    units: [], doctors: [{ id: 'audit-doctor', name: 'Audit Doctor', gradeId: 'audit-grade' }],
    attachments: [],
    slots: [{ id: 'audit-slot', name: 'Audit Slot', gradeIds: ['audit-grade'], hours: { weekday: { start: '08:00', hours: 8 } } }],
    holidays: [], rules: defaultRuleSettings(),
  },
  calls: [{ date: '2027-01-01', slotId: 'audit-slot', doctorId: 'audit-doctor' }],
};
const ctx = new MonthContext(input);
const capture = (run) => { try { run(); return 'returned'; } catch (error) { return error.message; } };
const captureAsync = async (run) => { try { await run(); return 'returned'; } catch (error) { return error.message; } };
const result = {
  weekendKeyUndefined: capture(() => {
    if (weekendKey(ctx, '2027-01-01') !== undefined) throw new Error('weekendKey returned an episode');
  }),
  validateRota: capture(() => validateRota(input)),
  generate: await captureAsync(() => generate(input)),
  whatWouldItTake: await captureAsync(() => whatWouldItTake(input, [], '2027-01-01', 'audit-slot')),
  slotCandidates: capture(() => slotCandidates(input, '2027-01-01', 'audit-slot')),
  evaluateMonth: capture(() => evaluateMonth(ctx, input.calls)),
};
process.stdout.write(JSON.stringify(result));
`;
    const child = spawnSync(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '-e', source],
      { cwd: process.cwd(), timeout: 5_000, encoding: 'utf8' },
    );
    const output = `${child.stdout ?? ''}${child.stderr ?? ''}`;
    expect(child.error, output).toBeUndefined();
    expect(child.status, output).toBe(0);
    expect(JSON.parse(child.stdout ?? '')).toEqual({
      weekendKeyUndefined: 'returned',
      validateRota: WEEKEND_PROBLEM,
      generate: WEEKEND_PROBLEM,
      whatWouldItTake: WEEKEND_PROBLEM,
      slotCandidates: WEEKEND_PROBLEM,
      evaluateMonth: WEEKEND_PROBLEM,
    });
  });

  it('keeps empty and duplicate weekday membership semantics unchanged', () => {
    const empty = inputFor([]);
    const duplicates = inputFor([5, 6, 6]);
    const emptyContext = new MonthContext(empty);
    const duplicateContext = new MonthContext(duplicates);
    expect(weekendDaysProblem(empty.department.weekendDays)).toBeUndefined();
    expect(weekendDaysProblem(duplicates.department.weekendDays)).toBeUndefined();
    expect(weekendDaysProblem([0, 1, 2, 3, 4, 5, 6])).toBe(WEEKEND_PROBLEM);
    expect(emptyContext.isWeekend('2027-01-01')).toBe(false);
    expect(duplicateContext.isWeekend('2027-01-01')).toBe(true);
    expect(weekendKey(duplicateContext, '2027-01-01')).toBe('2027-01-01');
    expect(checkModule.checkDepartment(empty.department)).not.toContain(WEEKEND_PROBLEM);
    expect(checkModule.checkDepartment(duplicates.department)).not.toContain(WEEKEND_PROBLEM);
    expect(duplicates.department.weekendDays).toEqual([5, 6, 6]);
  });
});
