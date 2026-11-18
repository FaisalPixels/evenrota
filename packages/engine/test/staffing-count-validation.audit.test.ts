import { afterAll, expect, it } from 'vitest';
import { checkDepartment } from '../src/check';
import { generate } from '../src/generate';
import type { GenerateInput, ValidateInput } from '../src/types';
import { validateRota } from '../src/validate';
import { department, juniors, slot } from './helpers';

const DEPARTMENT_NAME = 'Example General Hospital: General Surgery (invented)';
const MONTH = '2026-04';
const SLOT_NAME = 'Count Probe Slot';

const malformedCounts: { label: string; count: unknown }[] = [
  { label: 'null count', count: null },
  { label: 'object missing weekday', count: {} },
  { label: 'zero weekday', count: { weekday: 0 } },
  { label: 'negative weekday', count: { weekday: -1 } },
  { label: 'fractional weekday', count: { weekday: 1.5 } },
  { label: 'NaN weekday', count: { weekday: NaN } },
  { label: 'infinite weekday', count: { weekday: Infinity } },
  { label: 'unsafe weekday integer', count: { weekday: Number.MAX_SAFE_INTEGER + 1 } },
  { label: 'string weekday', count: { weekday: '2' } },
  { label: 'zero weekend', count: { weekday: 2, weekend: 0 } },
  { label: 'fractional weekend', count: { weekday: 2, weekend: 1.5 } },
  { label: 'string weekend', count: { weekday: 2, weekend: '2' } },
];

function departmentWithCount(count?: unknown, includeCount = true) {
  const countSlot = slot('count-probe', ['junior'], { name: SLOT_NAME });
  if (includeCount) Object.assign(countSlot, { count });
  return department({
    name: DEPARTMENT_NAME,
    doctors: juniors(1),
    slots: [countSlot],
  });
}

function validateInput(dept: ReturnType<typeof department>): ValidateInput {
  return { department: dept, month: MONTH, calls: [] };
}

function generateInput(dept: ReturnType<typeof department>): GenerateInput {
  return { department: dept, month: MONTH };
}

function countRefusalMessage(error: unknown): string {
  expect(error).toBeInstanceOf(Error);
  expect(error).not.toBeInstanceOf(TypeError);
  const message = (error as Error).message;
  expect(message).toMatch(new RegExp(`^${SLOT_NAME}: .*staffing count`, 'i'));
  return message;
}

afterAll(() => {
  console.info(
    `Staffing-count validator probe: ${malformedCounts.length} malformed values checked through validateRota, generate, and checkDepartment; omitted count checked separately.`,
  );
});

it('accepts an omitted Slot count as the documented default-one case', () => {
  const dept = departmentWithCount(undefined, false);
  expect(Object.hasOwn(dept.slots[0]!, 'count')).toBe(false);
  expect(checkDepartment(dept).some((warning) => warning.includes('staffing count'))).toBe(false);
  expect(validateRota(validateInput(dept)).empty).toHaveLength(30);
});

it.each(malformedCounts)('refuses $label through validation and generation', async ({ count }) => {
  const dept = departmentWithCount(count);
  expect(checkDepartment(dept).some((warning) => warning.includes('staffing count'))).toBe(true);

  let validationError: unknown;
  try {
    validateRota(validateInput(dept));
  } catch (error) {
    validationError = error;
  }
  const validationMessage = countRefusalMessage(validationError);

  let solverCalls = 0;
  let generationError: unknown;
  try {
    await generate(generateInput(dept), {
      async solve() {
        solverCalls++;
        throw new Error('solver should not be reached for malformed staffing');
      },
    });
  } catch (error) {
    generationError = error;
  }
  expect(countRefusalMessage(generationError)).toBe(validationMessage);
  expect(solverCalls).toBe(0);
});
