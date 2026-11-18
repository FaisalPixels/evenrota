import { afterAll, expect, it } from 'vitest';
import { checkDepartment } from '../src/check';
import { generate } from '../src/generate';
import { defaultRuleSettings } from '../src/rules';
import type { Department, GenerateInput, Doctor, Slot } from '../src/types';
import { checkGeneratedRota } from './logic-audit-support';
import { department, doctor, slot } from './helpers';

const DEPARTMENT_NAME = 'Example General Hospital: General Surgery (invented)';
const MONTH = '2026-04';
const SLOTS = 30;
const SEEDS = {
  zeroSlots: 246_401,
  zeroDoctors: 246_402,
  oneDoctorDemandTwo: 246_403,
  allDoctorsOnLeave: 246_404,
} as const;

function rulesWithoutConstraints() {
  const rules = defaultRuleSettings();
  for (const rule of Object.values(rules)) {
    if (rule && typeof rule === 'object' && 'strength' in rule) {
      (rule as { strength: string }).strength = 'off';
    }
  }
  rules.fairness.strength = 'off';
  return rules;
}

function inputFor(
  seed: number,
  doctors: Doctor[],
  slots: Slot[],
  leaves?: GenerateInput['leaves'],
): GenerateInput {
  const departmentRecord: Department = department({
    name: DEPARTMENT_NAME,
    doctors,
    slots,
    rules: rulesWithoutConstraints(),
  });
  return {
    department: departmentRecord,
    month: MONTH,
    leaves,
    options: { seed, stageTimeLimitSeconds: 2 },
  };
}

async function generateAndCheck(input: GenerateInput, label: string) {
  const inputBefore = JSON.stringify(input);
  const result = await generate(input);
  expect(JSON.stringify(input), `${label}: input was not mutated`).toBe(inputBefore);
  expect(result.status, `${label}: generation status`).not.toBe('failed');
  expect(checkGeneratedRota(input, result), `${label}: independent output checks`).toEqual([]);
  expect(result.breaks.filter((item) => item.strength === 'hard'), `${label}: Hard breaks`).toEqual([]);
  return result;
}

afterAll(() => {
  console.info('Degenerate generation audit used four real-solver scenarios with 2-second stage limits and independent output checks.');
});

it('returns a clean empty rota and the explicit no-Slots setup warning', async () => {
  const input = inputFor(SEEDS.zeroSlots, [doctor('audit-doctor', 'junior')], []);
  const result = await generateAndCheck(input, 'zero Slots');
  const warnings = checkDepartment(input.department);
  console.info('Zero-Slot scenario:', JSON.stringify({
    seed: SEEDS.zeroSlots,
    status: result.status,
    calls: result.calls.length,
    empty: result.empty.length,
    setupWarnings: warnings,
  }));

  expect(result.calls).toEqual([]);
  expect(result.empty).toEqual([]);
  expect(warnings.some((warning) => warning.includes('department has no Slots'))).toBe(true);
}, 15_000);

it('reports every demand-one cell empty when there are no Doctors', async () => {
  const input = inputFor(SEEDS.zeroDoctors, [], [slot('audit-slot', ['junior'], { name: 'Audit Junior Slot' })]);
  const result = await generateAndCheck(input, 'zero Doctors');
  console.info('Zero-Doctor scenario:', JSON.stringify({
    seed: SEEDS.zeroDoctors,
    status: result.status,
    calls: result.calls.length,
    empty: result.empty.length,
    firstMessage: result.empty[0]?.message,
  }));

  expect(result.calls).toEqual([]);
  expect(result.empty).toHaveLength(SLOTS);
  expect(result.empty.every((entry) => entry.message.includes('no doctor of an allowed Grade exists'))).toBe(true);
}, 15_000);

it('reconciles one Doctor against two required places per date', async () => {
  const input = inputFor(SEEDS.oneDoctorDemandTwo, [doctor('audit-doctor', 'junior', { name: 'Audit Doctor' })], [
    slot('audit-slot', ['junior'], {
      name: 'Audit Junior Slot',
      count: { weekday: 2, weekend: 2, holiday: 2 },
      hours: {
        weekday: { start: '08:00', hours: 8 },
        weekend: { start: '08:00', hours: 8 },
        holiday: { start: '08:00', hours: 8 },
      },
    }),
  ]);
  const result = await generateAndCheck(input, 'one Doctor against demand two');
  const totals = result.empty.reduce((sum, entry) => ({
    required: sum.required + (entry.required ?? 0),
    assigned: sum.assigned + (entry.assigned ?? 0),
    missing: sum.missing + (entry.missing ?? 0),
  }), { required: 0, assigned: 0, missing: 0 });
  console.info('One-Doctor demand-two scenario:', JSON.stringify({
    seed: SEEDS.oneDoctorDemandTwo,
    status: result.status,
    calls: result.calls.length,
    empty: result.empty.length,
    totals,
    firstMessage: result.empty[0]?.message,
  }));

  expect(result.calls).toHaveLength(SLOTS);
  expect(result.empty).toHaveLength(SLOTS);
  expect(result.empty.every((entry) => entry.required === 2 && entry.assigned === 1 && entry.missing === 1)).toBe(true);
  expect(result.empty.every((entry) => entry.message.includes('1 of 2 doctors; 1 more is required'))).toBe(true);
  expect(totals).toEqual({ required: 60, assigned: 30, missing: 30 });
}, 15_000);

it('reports both Leave-blocked candidates and two missing places on every date', async () => {
  const doctors = [
    doctor('audit-doctor-a', 'junior', { name: 'Audit Doctor A' }),
    doctor('audit-doctor-b', 'junior', { name: 'Audit Doctor B' }),
  ];
  const input = inputFor(SEEDS.allDoctorsOnLeave, doctors, [
    slot('audit-slot', ['junior'], {
      name: 'Audit Junior Slot',
      count: { weekday: 2, weekend: 2, holiday: 2 },
    }),
  ], doctors.map(({ id }) => ({
    doctorId: id,
    from: '2026-04-01',
    to: '2026-04-30',
    type: 'annual',
  })));
  const result = await generateAndCheck(input, 'all Doctors on Leave');
  const totals = result.empty.reduce((sum, entry) => ({
    required: sum.required + (entry.required ?? 0),
    assigned: sum.assigned + (entry.assigned ?? 0),
    missing: sum.missing + (entry.missing ?? 0),
  }), { required: 0, assigned: 0, missing: 0 });
  console.info('All-Doctors-on-Leave scenario:', JSON.stringify({
    seed: SEEDS.allDoctorsOnLeave,
    status: result.status,
    calls: result.calls.length,
    empty: result.empty.length,
    totals,
    firstMessage: result.empty[0]?.message,
  }));

  expect(result.calls).toEqual([]);
  expect(result.empty).toHaveLength(SLOTS);
  expect(result.empty.every((entry) => entry.required === 2 && entry.assigned === 0 && entry.missing === 2)).toBe(true);
  expect(result.empty.every((entry) => entry.message.includes('on annual leave'))).toBe(true);
  expect(result.empty.every((entry) => entry.message.includes('Audit Doctor A') && entry.message.includes('Audit Doctor B'))).toBe(true);
  expect(totals).toEqual({ required: 60, assigned: 0, missing: 60 });
}, 15_000);
