import { expect, it } from 'vitest';
import { checkStaffingDefaultGolden } from './make-staffing-default-golden.mjs';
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

import { slotStaffingCount, callsForSlotDate, missingPlaces } from '../src/staffing';
import { generate } from '../src/generate';
it('resolves counts independently of hours with Holiday fallback and non-running dates', () => {
  const s = slot('jr', ['junior'], { count: { weekday: 2, weekend: 3 } });
  expect(slotStaffingCount(s, '2026-04-01', [5, 6])).toBe(2);
  expect(slotStaffingCount(s, '2026-04-03', [5, 6])).toBe(3);
  expect(slotStaffingCount(s, '2026-04-01', [5, 6], true)).toBe(3);
  expect(slotStaffingCount({ ...s, count: { weekday: 2, weekend: 3, holiday: 1 } }, '2026-04-03', [5, 6], true)).toBe(1);
  expect(slotStaffingCount({ ...s, weekdays: [5] }, '2026-04-01', [5, 6], true)).toBe(0);
  expect(slotStaffingCount({ ...s, count: undefined }, '2026-04-01', [5, 6], true)).toBe(1);
  expect(slotStaffingCount({ ...s, count: { weekday: 1 } }, '2026-04-03', [5, 6], true)).toBe(1);
  expect(missingPlaces({})).toBe(1);
  expect(missingPlaces({ missing: 2 })).toBe(2);
  expect(callsForSlotDate([{ doctorId: 'j1', date: '2026-04-01', slotId: 'jr' }], '2026-04-01', 'jr')).toHaveLength(1);
});
it('refuses invalid count before calling the solver', async () => {
  let solves = 0;
  await expect(generate({ department: department({ slots: [slot('jr', ['junior'], { count: { weekday: 0 } })] }), month: '2026-04' }, { async solve() { solves++; throw Error('must not solve'); } })).rejects.toThrow('staffing count');
  expect(solves).toBe(0);
});
