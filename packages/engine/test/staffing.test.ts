import { expect, it } from 'vitest';
import { checkStaffingDefaultGolden } from './make-staffing-default-golden.mjs';
import { checkDepartment } from '../src/check';
import { department, juniors, slot } from './helpers';
import type { Slot } from '../src/types';
import { slotStaffingCount, callsForSlotDate, missingPlaces } from '../src/staffing';
import { generate } from '../src/generate';
import type { GenerateInput, Call } from '../src/types';
import { validateRota, slotCandidates } from '../src/validate';
import { whatWouldItTake } from '../src/generate';
import { MonthContext } from '../src/context';
import { addFairnessTerms, buildModel } from '../src/model';
import { createHighsSolver } from '../src/solver';
import { writeLP } from '../src/lp';

it('preserves BASE complete count-1 results, validation, canonical Apple references and every stage LP byte', async () => {
  await expect(checkStaffingDefaultGolden()).resolves.toBeUndefined();
}, 180_000);

it('refuses malformed staffing counts and warns about an insufficient distinct Grade pool', () => {
  for (const count of [null, {}, { weekday: 0 }, { weekday: -1 }, { weekday: 1.5 }, { weekday: NaN }, { weekday: Infinity }, { weekday: Number.MAX_SAFE_INTEGER + 1 }, { weekday: '2' }, { weekday: 2, weekend: 0 }]) {
    const s = { ...slot('jr', ['junior']), count } as unknown as Slot;
    expect(checkDepartment(department({ doctors: juniors(2), slots: [s] })).some(x => x.includes('staffing count'))).toBe(true);
  }
  const s = { ...slot('jr', ['junior']), count: { weekday: 3 } } as Slot;
  expect(checkDepartment(department({ doctors: juniors(2), slots: [s] })).some(x => x.includes('3 doctors'))).toBe(true);
});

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
    expect(r.breaks.filter(b => b.strength === 'hard')).toHaveLength(ids.length > 3 ? 1 : 0);
  }
});
it('counts each missing place, deduplicates identical Pins and preserves all earlier kept Calls', async () => {
  const r = await generate(teamInput(3, 1));
  expect(r.calls).toHaveLength(1);
  expect(r.stages[0]!.objective).toBe(2);
  expect(r.empty.filter(e => e.date >= '2026-04-30').reduce((n, e) => n + missingPlaces(e), 0)).toBe(r.stages[0]!.objective);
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

it('validates zero through four holders by capacity, distinct known identities and existing Hard rules', () => {
  const input = teamInput();
  for (let n = 0; n <= 4; n++) {
    const r = validateRota({ ...input, calls: juniors(n).map(d => teamCall(d.id)) });
    const hole = r.empty.find(e => e.date === '2026-04-30');
    if (n < 3) expect(hole).toMatchObject({ required: 3, assigned: n, missing: 3 - n });
    else expect(hole).toBeUndefined();
    expect(r.breaks.filter(b => b.ruleId === 'doubleBooked')).toHaveLength(n > 3 ? 1 : 0);
  }
  const r = validateRota({ ...input, calls: [teamCall('j1'), teamCall('j1'), teamCall('unknown')] });
  expect(r.empty.find(e => e.date === '2026-04-30')).toMatchObject({ assigned: 1, missing: 2 });
  expect(r.breaks.some(b => b.strength === 'hard')).toBe(true);
  input.department.doctors.push({ id: 'c1', name: 'Test Consultant', gradeId: 'consultant' });
  const invalid = validateRota({ ...input, leaves: [{ doctorId: 'j1', from: '2026-04-30', to: '2026-04-30' }], calls: [teamCall('c1'), teamCall('j1')] });
  expect(invalid.empty.find(e => e.date === '2026-04-30')).toMatchObject({ assigned: 2, missing: 1 });
  expect(invalid.breaks.map(b => b.ruleId)).toEqual(expect.arrayContaining(['grade', 'leave']));
});
it('excludes every current holder from individual candidates, including Arabic identities', () => {
  const input = teamInput();
  input.department.doctors[2]!.name = 'د. المُختبِر ٣ ۴';
  const calls = [teamCall('j1'), teamCall('j2')];
  const notes = slotCandidates({ ...input, calls }, '2026-04-30', 'jr');
  expect(notes.map(n => n.doctorId)).toEqual(expect.arrayContaining(['j3', 'j4']));
  expect(notes.map(n => n.doctorId)).not.toEqual(expect.arrayContaining(['j1']));
  expect(notes.map(n => n.doctorId)).not.toEqual(expect.arrayContaining(['j2']));
  expect(notes.find(n => n.doctorId === 'j3')!.doctorName).toBe('د. المُختبِر ٣ ۴');
});
it('prices fairness on filled places including a partially staffed pinned team', async () => {
  const input = { ...teamInput(3, 3), regenerateFrom: '2026-04-29' };
  const r = await generate({ ...input, pinned: [teamCall('j1')] });
  expect(r.calls).toHaveLength(6);
  expect(r.stages[0]!.objective).toBe(0);
  expect(r.stages[2]!.objective).toBe(0);
  expect(r.fairness.map(f => f.targetTotal)).toEqual([2, 2, 2]);
});

it('fully staffs a partial pinned target, refuses jointly impossible teams and returns full targets unchanged', async () => {
  const input = { ...teamInput(), pinned: [teamCall('j1')] };
  const r = await whatWouldItTake(input, input.pinned, '2026-04-30', 'jr');
  expect(r.possible).toBe(true);
  expect(callsForSlotDate(r.calls!, '2026-04-30', 'jr')).toHaveLength(3);
  expect(r.calls).toContainEqual(teamCall('j1'));
  const full = await whatWouldItTake(input, r.calls!, '2026-04-30', 'jr');
  expect(full.possible).toBe(true);
  expect(full.calls).toEqual(r.calls);
  expect(full.message).toContain('already fully staffed');
  const short = teamInput(3, 2);
  expect(slotCandidates({ ...short, calls: [] }, '2026-04-30', 'jr')).toHaveLength(2);
  const impossible = await whatWouldItTake(short, [], '2026-04-30', 'jr');
  expect(impossible.possible).toBe(false);
  expect(impossible.message).toContain('fully staffed with 3 distinct doctors');
  const occupied = { ...short, pinned: [teamCall('j1'), teamCall('j2')] };
  const exhausted = await whatWouldItTake(occupied, occupied.pinned, '2026-04-30', 'jr');
  expect(exhausted.possible).toBe(false);
  expect(exhausted.message).not.toContain('no doctor of an allowed Grade exists');
});
it('reports an increased shortage in an already partial competing cell', async () => {
  const input = teamInput(2, 3);
  input.department.slots.push(slot('other', ['junior'], { count: { weekday: 2 }, hours: { weekday: { start: '07:00', hours: 8 } } }));
  const current = [teamCall('j1'), { ...teamCall('j2'), slotId: 'other' }, { ...teamCall('j3'), slotId: 'other' }];
  // Keep one holder in the competing cell, forcing its shortfall to rise from 1 to 2.
  const before = [teamCall('j1'), teamCall('j2'), { ...teamCall('j3'), slotId: 'other' }];
  const r = await whatWouldItTake(input, before, '2026-04-30', 'other');
  expect(r.possible).toBe(true);
  expect(callsForSlotDate(r.calls!, '2026-04-30', 'other')).toHaveLength(2);
  expect(r.newlyEmpty).toContainEqual(expect.objectContaining({ slotId: 'jr', missing: 1, additionalMissing: 1 }));
  input.department.slots[0]!.count = { weekday: 3 };
  const shift = await whatWouldItTake(input, current, '2026-04-30', 'jr');
  expect(shift.possible).toBe(true);
  expect(shift.newlyEmpty).toContainEqual(expect.objectContaining({ slotId: 'other', missing: 2, additionalMissing: 2 }));
  const alreadyPartial = [teamCall('j1'), { ...teamCall('j2'), slotId: 'other' }];
  input.department.doctors = juniors(2);
  input.department.slots[0]!.count = { weekday: 2 };
  const increase = await whatWouldItTake(input, alreadyPartial, '2026-04-30', 'jr');
  expect(increase.possible).toBe(true);
  expect(increase.newlyEmpty).toContainEqual(expect.objectContaining({ slotId: 'other', missing: 2, additionalMissing: 1 }));
});
it('matches optimiser Strict costs for team rest, gaps, monthly limits, hours and history', async () => {
  const input = { ...teamInput(2, 2), regenerateFrom: '2026-04-28', history: [teamCall('j1', '2026-03-31'), teamCall('j2', '2026-03-31')] };
  input.department.rules.callGap.minDays = 3;
  input.department.rules.maxCallsPerMonth.default = 1;
  input.department.rules.minRest.hours = 20;
  input.department.rules.weeklyHours = { strength: 'strict', weight: 1, maxAverage: 8, windowDays: 7 };
  const r = await generate(input);
  expect(r.calls).toHaveLength(6);
  expect(r.stages[1]!.objective).toBeCloseTo(r.strictCost, 6);
  expect(r.strictCost).toBeGreaterThan(0);
  expect(r.warnings.filter(w => w.startsWith('Internal check'))).toEqual([]);
  expect(validateRota({ ...input, calls: r.calls }).strictCost).toBe(r.strictCost);
});
it('keeps constant Weekend and Night Float teams with membership equality, including partial holes', async () => {
  const input = { ...teamInput(2, 4), regenerateFrom: '2026-04-24' };
  input.department.slots[0]!.weekdays = [5, 6];
  input.department.slots[0]!.weekendBlock = true;
  input.department.rules.weekendBlock.strength = 'strict';
  const r = await generate(input);
  expect(r.calls).toHaveLength(4);
  expect(r.breaks.filter(b => b.ruleId === 'weekendBlock')).toEqual([]);
  const fri = callsForSlotDate(r.calls, '2026-04-24', 'jr').map(c => c.doctorId).sort();
  expect(callsForSlotDate(r.calls, '2026-04-25', 'jr').map(c => c.doctorId).sort()).toEqual(fri);
  const partial = validateRota({ ...input, calls: r.calls.filter((_c, i) => i !== 3) });
  expect(partial.breaks.find(b => b.ruleId === 'weekendBlock')!.message).toContain('understaffed on 25 Apr');
  input.department.slots[0]!.nightFloat = { restDaysAfter: 0 };
  input.department.slots[0]!.weekendBlock = false;
  input.department.slots[0]!.weekdays = [3, 4];
  const nf = await generate({ ...input, regenerateFrom: '2026-04-29' });
  expect(nf.calls).toHaveLength(4);
  expect(nf.breaks.filter(b => b.ruleId === 'nightFloatBlock')).toEqual([]);
  expect(nf.fairness.every(f => f.total === 0)).toBe(true);
});

it('uses max Weekend Block demand minus distinct continuing historical holders at a month boundary', () => {
  const input = teamInput(3, 3);
  input.month = '2026-08';
  input.department.slots[0]!.weekdays = [6];
  input.department.slots[0]!.weekendBlock = true;
  input.department.rules.fairness.total = 0;
  input.department.rules.fairness.holiday = 0;
  input.history = [teamCall('j1', '2026-07-31'), teamCall('j2', '2026-07-31'), teamCall('j2', '2026-07-30')];
  const ctx = new MonthContext(input);
  const model = buildModel(ctx, [], new Set(ctx.dates));
  const terms = addFairnessTerms(ctx, model, Array(model.lm.size).fill(0));
  // Five Saturday Blocks * three doctors, minus the two distinct July holders = 13.
  const p = terms[1]!.v;
  const n = terms[2]!.v;
  expect(model.lm.rows.find(r => r.op === '<=' && r.terms.some(t => t.v === p && t.c === -1))!.rhs).toBe(5);
  expect(model.lm.rows.find(r => r.op === '>=' && r.terms.some(t => t.v === n && t.c === 1))!.rhs).toBe(4);
  input.department.slots[0]!.weekendBlock = false;
  const ordinary = new MonthContext(input);
  const m = buildModel(ordinary, [], new Set(ordinary.dates));
  const t = addFairnessTerms(ordinary, m, Array(m.lm.size).fill(0));
  expect(m.lm.rows.find(r => r.op === '>=' && r.terms.some(x => x.v === t[2]!.v && x.c === 1))!.rhs).toBe(5);
});
it('counts every Holiday and by-Slot Call once and preserves equal-Call balance with unequal demand', async () => {
  const input = { ...teamInput(3, 6), regenerateFrom: '2026-04-27' };
  input.department.holidays = [{ name: 'Invented Holiday', from: '2026-04-30', to: '2026-04-30' }];
  input.department.rules.fairness.strength = 'off';
  input.department.slots[0]!.balanceGroup = 'team';
  input.department.slots.push(slot('other', ['junior'], { count: { weekday: 1 }, balanceGroup: 'team', hours: { weekday: { start: '15:00', hours: 8 } } }));
  const r = await generate(input);
  expect(r.calls).toHaveLength(16);
  expect(r.fairness.reduce((n, f) => n + f.total, 0)).toBe(16);
  expect(r.fairness.reduce((n, f) => n + f.holiday, 0)).toBe(4);
  expect(r.fairness.reduce((n, f) => n + (f.bySlot.jr ?? 0), 0)).toBe(12);
  const checked = validateRota({ ...input, calls: r.calls });
  expect(r.stages[1]!.objective).toBeCloseTo(checked.strictCost, 6);
  expect(r.stages[2]!.objective).toBeGreaterThan(0);
  const balanceCost = r.fairness.reduce((sum, f) => {
    const a = f.bySlot.jr ?? 0;
    const b = f.bySlot.other ?? 0;
    return sum + Math.max(0, Math.abs(a - b) / 2 - 0.5) * 2 * input.department.rules.balance.weight;
  }, 0);
  expect(r.stages[2]!.objective).toBeCloseTo(balanceCost, 6);
});
it('allows changing team sizes to incur membership changes or shortages under Hard consistency', async () => {
  const input = teamInput(2, 4);
  input.department.slots[0]!.weekdays = [5, 6];
  input.department.slots[0]!.count = { weekday: 2, weekend: 2, holiday: 3 };
  input.department.slots[0]!.weekendBlock = true;
  input.department.holidays = [{ name: 'Invented Holiday', from: '2026-04-25', to: '2026-04-25' }];
  input.regenerateFrom = '2026-04-24';
  input.department.rules.weekendBlock.strength = 'hard';
  const r = await generate(input);
  expect(r.stages[0]!.objective).toBe(1);
  expect(r.empty.find(e => e.date === '2026-04-25')).toMatchObject({ required: 3, assigned: 2, missing: 1 });
  expect(r.breaks.filter(b => b.strength === 'hard')).toEqual([]);
  input.department.rules.weekendBlock.strength = 'strict';
  const strict = await generate(input);
  expect(strict.stages[0]!.objective).toBe(0);
  expect(strict.breaks.find(b => b.ruleId === 'weekendBlock')!.cost).toBe(6);
  expect(strict.stages[1]!.objective).toBe(strict.strictCost);
});
it('preserves complete results and LP bytes for omitted versus explicit count one', async () => {
  const omitted = teamInput(1, 3);
  delete omitted.department.slots[0]!.count;
  const explicit = structuredClone(omitted);
  explicit.department.slots[0]!.count = { weekday: 1, weekend: 1, holiday: 1 };
  const capture = async (input: GenerateInput) => {
    const real = createHighsSolver();
    const lp: string[] = [];
    const r = await generate(input, { async solve(m, objective, rows, options) {
      lp.push(writeLP(m, objective, rows));
      return { ...await real.solve(m, objective, rows, options), seconds: 0 };
    } });
    return { result: JSON.stringify(r), lp };
  };
  expect(await capture(explicit)).toEqual(await capture(omitted));
});
it('checks every continuing historical team member for rest and Call Gap', async () => {
  const input = teamInput(2, 2);
  input.month = '2026-05';
  input.regenerateFrom = '2026-05-01';
  input.department.doctors = input.department.doctors.map(d => ({ ...d, activeTo: '2026-05-01' }));
  input.history = [teamCall('j1'), teamCall('j2')];
  input.department.rules.minRest.hours = 20;
  input.department.rules.callGap.minDays = 3;
  const r = await generate(input);
  expect(r.calls).toHaveLength(2);
  for (const id of ['j1', 'j2']) {
    expect(r.breaks.filter(b => b.doctorId === id).map(b => b.ruleId)).toEqual(expect.arrayContaining(['minRest', 'callGap']));
  }
  expect(r.stages[1]!.objective).toBe(r.strictCost);
});
it('handles empty pools, removed Pins, non-counting Slots and no Slots without coercing demand', async () => {
  const none = await generate(teamInput(3, 0));
  expect(none.calls).toEqual([]);
  expect(none.stages[0]!.objective).toBe(3);
  expect(none.empty.find(e => e.date === '2026-04-30')).toMatchObject({ missing: 3 });
  const input = teamInput();
  input.department.slots[0]!.countsAsCall = false;
  const unpinned = await generate({ ...input, pinned: [] });
  expect(unpinned.calls).toHaveLength(3);
  expect(unpinned.fairness.every(f => f.total === 0)).toBe(true);
  input.department.slots = [];
  const empty = await generate(input);
  expect(empty.calls).toEqual([]);
  expect(empty.empty).toEqual([]);
});

it('prices each fallback-Grade team Call separately and agrees with validation', async () => {
  const input = teamInput(3, 1);
  input.department.doctors.push({ id: 'c1', name: 'Invented C1', gradeId: 'consultant' }, { id: 'c2', name: 'Invented C2', gradeId: 'consultant' });
  input.department.slots[0]!.gradeIds.push('consultant');
  input.department.rules.fairness.strength = 'off';
  const r = await generate(input);
  expect(r.calls).toHaveLength(3);
  const checked = validateRota({ ...input, calls: r.calls });
  const fallback = checked.breaks.filter(b => b.ruleId === 'fallbackGrade');
  expect(fallback).toHaveLength(2);
  expect(fallback.reduce((n, b) => n + b.cost, 0)).toBe(40);
  expect(r.stages[2]!.objective).toBe(checked.softCost);
  expect(r.stages[1]!.objective).toBe(checked.strictCost);
});
