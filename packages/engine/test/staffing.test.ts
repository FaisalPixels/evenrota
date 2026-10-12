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

import type { GenerateInput, Call } from '../src/types';
const teamInput = (n = 3, pool = 4): GenerateInput => ({
  month: '2026-04', regenerateFrom: '2026-04-30',
  department: department({ doctors: juniors(pool), slots: [slot('jr', ['junior'], { count: { weekday: n }, hours: { weekday: { start: '07:00', hours: 8 } } })], rules: { callGap: { strength: 'strict', weight: 200, minDays: 1 }, maxCallsPerMonth: { strength: 'strict', weight: 150, default: 31 } } }),
});
const teamCall = (doctorId: string, date = '2026-04-30'): Call => ({ doctorId, date, slotId: 'jr' });
it('fills three places and the residual of one Pin, retaining full and excess pinned teams', async () => {
  for (const ids of [[], ['j1'], ['j1', 'j2', 'j3'], ['j1', 'j2', 'j3', 'j4']]) {
    const r = await generate({ ...teamInput(), pinned: ids.map(id => teamCall(id)) });
    expect(r.status).toBe('optimal');
    expect(r.calls).toHaveLength(Math.max(3, ids.length));
    for (const id of ids) expect(r.calls).toContainEqual(teamCall(id));
    expect(r.stages[0]!.objective).toBe(0);
  }
});
it('counts each missing place, deduplicates identical Pins and preserves all earlier kept Calls', async () => {
  const r = await generate(teamInput(3, 1));
  expect(r.calls).toHaveLength(1);
  expect(r.stages[0]!.objective).toBe(2);
  const pinned = await generate({ ...teamInput(), pinned: [teamCall('j1'), teamCall('j1'), teamCall('j2')] });
  expect(pinned.calls).toHaveLength(3);
  expect(pinned.warnings.some(w => w.includes('given twice'))).toBe(true);
  const keep = [teamCall('j1', '2026-04-02'), teamCall('j2', '2026-04-02')];
  const partial = await generate({ ...teamInput(), keep });
  expect(partial.calls.filter(c => c.date < '2026-04-30')).toEqual(keep);
});
it('fills three eight-hour ER Slots with two distinct doctors each and one Call per person/date', async () => {
  const input = teamInput(2, 9);
  input.department.slots = ['day', 'evening', 'night'].map((id, i) => slot(id, ['junior'], { count: { weekday: 2 }, hours: { weekday: { start: ['07:00', '15:00', '23:00'][i]!, hours: 8 } } }));
  const r = await generate(input);
  expect(r.calls).toHaveLength(6);
  expect(new Set(r.calls.map(c => c.doctorId)).size).toBe(6);
  for (const s of input.department.slots) expect(callsForSlotDate(r.calls, '2026-04-30', s.id)).toHaveLength(2);
});
