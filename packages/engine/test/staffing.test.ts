import { expect, it } from 'vitest';
import { checkStaffingDefaultGolden } from './make-staffing-default-golden.mts';
it('preserves BASE complete count-1 results, validation, canonical Apple references and every stage LP byte', async () => {
  await expect(checkStaffingDefaultGolden()).resolves.toBeUndefined();
}, 180_000);

import { checkDepartment } from '../src/check';
import { department, juniors, slot } from './helpers';
import type { Slot } from '../src/types';
it('refuses malformed staffing counts and warns about an insufficient distinct Grade pool', () => {
  for (const count of [null, {}, { weekday: 0 }, { weekday: -1 }, { weekday: 1.5 }, { weekday: NaN }, { weekday: Infinity }, { weekday: Number.MAX_SAFE_INTEGER + 1 }, { weekday: '2' }, { weekday: 2, weekend: 0 }]) {
    const s = { ...slot('jr', ['junior']), count } as unknown as Slot;
    expect(checkDepartment(department({ doctors: juniors(2), slots: [s] })).some(x => x.includes('staffing count'))).toBe(true);
  }
  const s = { ...slot('jr', ['junior']), count: { weekday: 3 } } as Slot;
  expect(checkDepartment(department({ doctors: juniors(2), slots: [s] })).some(x => x.includes('3 doctors'))).toBe(true);
});
