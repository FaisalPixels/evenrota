import { describe, expect, it } from 'vitest';
import { generate } from '../src/generate';
import { defaultRuleSettings } from '../src/rules';
import type { Department, GenerateInput, GenerateResult, Slot, Weekday } from '../src/types';
import { checkGeneratedRota } from './logic-audit-support';

const CASE_COUNT = 20;
const REPLAY_COUNT = 3;
const MONTHS = ['2025-02', '2028-02', '2026-04', '2026-05'] as const;
const WEEKDAYS: Weekday[] = [0, 1, 2, 3, 4, 5, 6];
const PERMUTATION_CASE = 3;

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

function demandsFor(index: number): number[] {
  switch (index % 4) {
    case 0: return [1];
    case 1: return [1, 1];
    case 2: return [2, 1];
    default: return [1, 2, 1];
  }
}

function makeCase(index: number): GenerateInput {
  const demands = demandsFor(index);
  const totalDemand = demands.reduce((total, demand) => total + demand, 0);
  const slots: Slot[] = demands.map((demand, slotIndex) => ({
    id: `audit-determinism-slot-${slotIndex}`,
    name: `Audit Determinism Slot ${slotIndex}`,
    gradeIds: ['audit-determinism-grade'],
    weekdays: [...WEEKDAYS],
    count: { weekday: demand, weekend: demand, holiday: demand },
    hours: {
      weekday: { start: '08:00', hours: 8 },
      weekend: { start: '08:00', hours: 8 },
      holiday: { start: '08:00', hours: 8 },
    },
  }));
  const department: Department = {
    id: `audit-determinism-department-${index}`,
    name: 'Example General Hospital: General Surgery (invented)',
    weekendDays: [5, 6],
    trainingYearStartMonth: 1,
    grades: [{ id: 'audit-determinism-grade', name: 'Audit Grade', isResident: false }],
    units: [],
    doctors: Array.from({ length: totalDemand + 2 }, (_, doctorIndex) => ({
      id: `audit-determinism-doctor-${doctorIndex}`,
      name: `Audit Doctor ${doctorIndex}`,
      gradeId: 'audit-determinism-grade',
    })),
    attachments: [],
    slots,
    holidays: [],
    rules: rulesWithoutConstraints(),
  };
  return {
    department,
    month: MONTHS[index % MONTHS.length]!,
    options: { seed: 24_300 + index * 97, stageTimeLimitSeconds: 5 },
  };
}

function canonicalCalls(result: GenerateResult): string[] {
  return result.calls.map(call => JSON.stringify([call.date, call.slotId, call.doctorId])).sort();
}

function assertCompleteValidResult(input: GenerateInput, result: GenerateResult, label: string): void {
  expect(result.status, `${label}: generation status`).toBe('optimal');
  expect(result.stages.map(stage => stage.status), `${label}: stage statuses`).toEqual(['optimal', 'optimal', 'optimal']);
  expect(result.calls.length, `${label}: generated Calls`).toBeGreaterThan(0);
  expect(result.empty, `${label}: unfilled cells`).toEqual([]);
  expect(result.warnings, `${label}: warnings`).toEqual([]);
  expect(checkGeneratedRota(input, result), `${label}: independent output checks`).toEqual([]);
}

describe('independent fixed-seed determinism audit', () => {
  it('replays 20 feasible Departments three times and probes Doctor/Slot order', async () => {
    let replayCallCount = 0;
    const inputs: GenerateInput[] = [];
    const baselineResults: GenerateResult[] = [];

    for (let index = 0; index < CASE_COUNT; index++) {
      const input = makeCase(index);
      const inputBytes = JSON.stringify(input);
      inputs.push(input);
      let firstCalls: string | undefined;
      let firstResult: GenerateResult | undefined;

      for (let replay = 0; replay < REPLAY_COUNT; replay++) {
        expect(JSON.stringify(input), `case-${index}: input changed before replay ${replay + 1}`).toBe(inputBytes);
        const result = await generate(structuredClone(input));
        assertCompleteValidResult(input, result, `case-${index}, seed ${input.options?.seed}, replay ${replay + 1}`);
        const callsBytes = JSON.stringify(result.calls);
        if (firstCalls === undefined) {
          firstCalls = callsBytes;
          firstResult = result;
        } else {
          expect(callsBytes, `case-${index}, seed ${input.options?.seed}, replay ${replay + 1}`).toBe(firstCalls);
        }
        expect(JSON.stringify(input), `case-${index}: input changed after replay ${replay + 1}`).toBe(inputBytes);
        replayCallCount += result.calls.length;
      }

      baselineResults.push(firstResult!);
    }

    const probeInput = inputs[PERMUTATION_CASE]!;
    const baseline = baselineResults[PERMUTATION_CASE]!;
    const doctorsReversed = structuredClone(probeInput);
    doctorsReversed.department.doctors.reverse();
    const doctorPermutationResult = await generate(doctorsReversed);
    assertCompleteValidResult(doctorsReversed, doctorPermutationResult, 'reversed Doctor order probe');

    const slotsReversed = structuredClone(probeInput);
    slotsReversed.department.slots.reverse();
    const slotPermutationResult = await generate(slotsReversed);
    assertCompleteValidResult(slotsReversed, slotPermutationResult, 'reversed Slot order probe');

    const doctorOrderSame = JSON.stringify(canonicalCalls(baseline)) === JSON.stringify(canonicalCalls(doctorPermutationResult));
    const slotOrderSame = JSON.stringify(canonicalCalls(baseline)) === JSON.stringify(canonicalCalls(slotPermutationResult));

    console.info(
      `Fixed-seed determinism audit: ${CASE_COUNT} Department/seed cases, ${CASE_COUNT * REPLAY_COUNT} replay generations, ${replayCallCount} Calls across replay outputs; all repeated Call arrays were byte-identical. ` +
      `Permutation probe case ${PERMUTATION_CASE} (seed ${probeInput.options?.seed}): reversed Doctors canonical identities ${doctorOrderSame ? 'same' : 'different'}, reversed Slots canonical identities ${slotOrderSame ? 'same' : 'different'}.`,
    );
  }, 180_000);
});
