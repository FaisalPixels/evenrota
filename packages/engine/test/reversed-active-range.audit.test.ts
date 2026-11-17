import { afterAll, expect, it } from 'vitest';
import { checkDepartment } from '../src/check';
import { generate } from '../src/generate';
import { validateRota } from '../src/validate';
import { department, doctor, slot } from './helpers';

const DEPARTMENT_NAME = 'Example General Hospital: General Surgery (invented)';
const MONTH = '2026-04';
const DOCTOR_ID = 'audit-doctor';
const SLOT_ID = 'audit-slot';
const INACTIVE_REASON = 'not in the department on that date';

function reversedRangeDepartment() {
  const dept = department({
    name: DEPARTMENT_NAME,
    doctors: [doctor(DOCTOR_ID, 'junior', {
      name: 'Audit Doctor',
      activeFrom: '2026-04-02',
      activeTo: '2026-04-01',
    })],
    slots: [slot(SLOT_ID, ['junior'], { name: 'Audit Junior Slot' })],
  });
  for (const rule of Object.values(dept.rules)) if ('strength' in rule) rule.strength = 'off';
  return dept;
}

function expectInactiveCandidate(entry: { candidates: { doctorId: string; status: string; reasons: string[] }[] }) {
  expect(entry.candidates).toHaveLength(1);
  expect(entry.candidates[0]?.doctorId).toBe(DOCTOR_ID);
  expect(entry.candidates[0]?.status).toBe('blocked');
  expect(entry.candidates[0]?.reasons).toContain(INACTIVE_REASON);
}

afterAll(() => {
  console.info('Reversed active-date engine probe covered setup checks, validation, generation, and a forced inactive Call.');
});

it('records current behavior for a syntactically valid reversed active range', async () => {
  const departmentRecord = reversedRangeDepartment();
  const setupWarnings = checkDepartment(departmentRecord).filter((warning) => /active|start date|end date|date range/i.test(warning));
  const validationInput = { department: departmentRecord, month: MONTH, calls: [] };
  const validation = validateRota(validationInput);
  const forcedValidation = validateRota({
    ...validationInput,
    calls: [{ doctorId: DOCTOR_ID, date: '2026-04-01', slotId: SLOT_ID }],
  });
  const inactiveBreak = forcedValidation.breaks.find((item) => item.ruleId === 'inactive');

  const generated = await generate({
    department: departmentRecord,
    month: MONTH,
    options: { stageTimeLimitSeconds: 2, seed: 24603 },
  });
  const generatedReason = generated.empty[0]?.candidates[0]?.reasons.join('; ');
  const validationReason = validation.empty[0]?.candidates[0]?.reasons.join('; ');

  console.info('Reversed active-date engine result:', JSON.stringify({
    setupDateWarnings: setupWarnings.length,
    validationEmpty: validation.empty.length,
    validationCandidateReason: validationReason,
    forcedCallInactiveBreak: inactiveBreak?.message,
    generationStatus: generated.status,
    generationCalls: generated.calls.length,
    generationEmpty: generated.empty.length,
    generationCandidateReason: generatedReason,
    stages: generated.stages.map(({ stage, status, seconds }) => ({ stage, status, seconds })),
  }));

  expect(setupWarnings).toEqual([]);
  expect(validation.empty).toHaveLength(30);
  for (const entry of validation.empty) expectInactiveCandidate(entry);
  expect(inactiveBreak?.strength).toBe('hard');
  expect(inactiveBreak?.message).toContain(INACTIVE_REASON);
  expect(generated.status).not.toBe('failed');
  expect(generated.calls).toEqual([]);
  expect(generated.empty).toHaveLength(30);
  for (const entry of generated.empty) expectInactiveCandidate(entry);
  expect(generated.warnings.some((warning) => warning.startsWith('Internal check failed'))).toBe(false);
}, 15_000);
