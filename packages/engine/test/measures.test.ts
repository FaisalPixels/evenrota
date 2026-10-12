import { describe, expect, it } from 'vitest';
import { generate } from '../src/generate';
import { validateRota } from '../src/validate';
import { datesBetween, weekdayOf } from '../src/dates';
import { createHighsSolver, type Solver } from '../src/solver';
import { writeLP } from '../src/lp';
import { MonthContext } from '../src/context';
import { fairnessPlan, fairnessRows, measuresOf } from '../src/fairness';
import { department, juniors, slot } from './helpers';
import type { Call, Department, GenerateInput } from '../src/types';

const call = (doctorId: string, date: string, slotId = 'night'): Call => ({ doctorId, date, slotId });
const setup = (): Department => department({
  doctors: juniors(3).map((d, i) => ({ ...d, name: `Doctor ${String.fromCharCode(65 + i)}` })),
  slots: [slot('night', ['junior'], { hours: { weekday: { start: '20:00', hours: 12 } }, presence: 'home', tier: 'backup', burdenClass: 'hot' }),
    slot('day', ['junior'], { hours: { weekday: { start: '08:00', hours: 10 } }, burdenClass: 'take' })],
});
const rows = (d: Department, calls: Call[], month = '2026-04', history: Call[] = []) => {
  const ctx = new MonthContext({ department: d, month, history });
  return fairnessRows(ctx, fairnessPlan(ctx), calls);
};

describe('221a counting and shares', () => {
  it('counts an overnight home backup Call once in each qualifying new measure', () => {
    const d = setup(); d.lateFinishAfter = '18:00';
    const ctx = new MonthContext({ department: d, month: '2026-04' });
    expect(measuresOf(ctx, call('j1', '2026-04-01'))).toEqual({ total: 1, weekend: 0, holiday: 0, night: 1, lateFinish: 0, home: 1, backup: 1, 'burden:hot': 1 });
    expect(measuresOf(ctx, call('j1', '2026-04-02', 'day'))).toMatchObject({ night: 0, lateFinish: 1, home: 0, backup: 0, 'burden:take': 1 });
    d.slots[0]!.countsAsCall = false;
    expect(Object.values(measuresOf(new MonthContext({ department: d, month: '2026-04' }), call('j1', '2026-04-01'))).every(n => n === 0)).toBe(true);
    const result = rows(d, [call('j1', '2026-04-01'), call('j1', '2026-04-02', 'day')])[0]!;
    expect(result).toMatchObject({ night: 0, lateFinish: 1, byBurden: { take: 1 }, bySlot: { night: 1, day: 1 } });
  });

  it('composes eligible exposure with FTE and limits to give 4/4/2 night shares', () => {
    const d = setup(); d.doctors[2]!.contractedFraction = 0.5;
    const ctx = new MonthContext({ department: d, month: '2026-04' });
    expect(d.doctors.map(doc => fairnessPlan(ctx).share.get(doc.id)!.night * 10)).toEqual([4, 4, 2]);
    d.doctors[1]!.exception = { maxCallsPerMonth: 3 };
    d.rules.maxCallsPerMonth = { strength: 'strict', weight: 100, default: 6 };
    const limited = new MonthContext({ department: d, month: '2026-04', leaves: [{ doctorId: 'j1', from: '2026-04-01', to: '2026-04-15' }] });
    expect(d.doctors.map(doc => fairnessPlan(limited).share.get(doc.id)!.night)).toEqual([1 / 3, 1 / 3, 1 / 3]);
    d.doctors[0]!.exception = { excludedSlotIds: ['night'] };
    expect(fairnessPlan(new MonthContext({ department: d, month: '2026-04' })).share.get('j1')!.night).toBe(0);
  });

  it('keeps old denominators even when only a non-counting Slot is fillable', () => {
    const d = setup(); d.slots[0]!.countsAsCall = false; d.slots[1]!.countsAsCall = false;
    const ctx = new MonthContext({ department: d, month: '2026-04' });
    expect(fairnessPlan(ctx).share.get('j1')).toMatchObject({ total: 1 / 3, weekend: 1 / 3, holiday: 0, night: 0 });
    expect(fairnessPlan(ctx).available.get('j1')).toBe(30);
  });

  it('counts weekend episodes, distinct dates and actual shift hours across a boundary', () => {
    const d = setup();
    const history = [call('j1', '2026-07-31')];
    const calls = [call('j1', '2026-08-01'), call('j1', '2026-08-07'), call('j1', '2026-08-08', 'day')];
    expect(rows(d, calls, '2026-08', history)[0]!.weekend).toBe(1);
    d.rules.fairness.weekendUnit = 'days';
    expect(rows(d, calls, '2026-08', history)[0]!.weekend).toBe(3);
    d.rules.fairness.weekendUnit = 'hours';
    expect(rows(d, calls, '2026-08', history)[0]!.weekend).toBe(34);
    delete d.rules.fairness.weekendUnit;
    expect(rows(d, calls, '2026-08', history)[0]!.weekend).toBe(1);
  });
});


describe('F5 row compatibility', () => {
  const legacy = () => {
    const d = setup();
    for (const s of d.slots) delete s.burdenClass;
    return d;
  };
  it('keeps the exact legacy row shape with only 220 home/backup identities', () => {
    const row = rows(legacy(), [call('j1', '2026-04-01')])[0]!;
    expect(Object.keys(row)).toEqual(['doctorId', 'doctorName', 'gradeId', 'total', 'weekend', 'holiday', 'priorTotal', 'priorWeekend', 'priorHoliday', 'targetTotal', 'bySlot', 'availableDays']);
    expect(row.total).toBe(1);
    expect(row.bySlot).toEqual({ night: 1 });
  });
  it('uses presence for threshold and class keys, including an empty class tag', () => {
    const d = legacy();
    for (const s of d.slots) { delete s.presence; delete s.tier; }
    d.slots[0]!.burdenClass = '';
    expect(rows(d, [])[0]).toHaveProperty('byBurden');
    delete d.slots[0]!.burdenClass;
    d.lateFinishAfter = '18:00';
    expect(rows(d, [])[0]).toHaveProperty('lateFinish', 0);
    delete d.lateFinishAfter;
    expect(rows(d, [])[0]).not.toHaveProperty('night');
  });
  it.each(['night', 'lateFinish', 'home', 'backup', 'burdenWeights', 'weekendUnit'] as const)('emits extended rows when the %s key is present, even off', key => {
    const d = legacy();
    for (const s of d.slots) { delete s.presence; delete s.tier; }
    Object.assign(d.rules.fairness, { [key]: key === 'burdenWeights' ? {} : key === 'weekendUnit' ? 'episodes' : 0 });
    expect(rows(d, [call('j1', '2026-04-01')])[0]).toMatchObject({ night: 1, home: 0, backup: 0, byBurden: {} });
  });
  it.each(['night', 'lateFinish', 'home', 'backup', 'byBurden'] as const)('emits extended rows for the Opening Balance %s key at zero', key => {
    const d = legacy();
    for (const s of d.slots) { delete s.presence; delete s.tier; }
    const ctx = new MonthContext({ department: d, month: '2026-04', openingTotals: [{ doctorId: 'j1', total: 0, weekend: 0, holiday: 0, [key]: key === 'byBurden' ? {} : 0 }] });
    expect(fairnessRows(ctx, fairnessPlan(ctx), [call('j1', '2026-04-01')])[0]).toHaveProperty('night', 1);
  });
});


// Freeze clock-free result/LP evidence locally without changing any engine solver settings.
async function solved(input: GenerateInput) {
  const real = createHighsSolver();
  const lps: string[] = [];
  const solver: Solver = { async solve(model, objective, extra, options) {
    lps.push(writeLP(model, objective, extra));
    return real.solve(model, objective, extra, options);
  } };
  const result = await generate(input, solver);
  expect(result.status).toBe('optimal');
  expect(result.stages.every(s => s.status === 'optimal')).toBe(true);
  expect(result.warnings.filter(w => w.startsWith('Internal check failed'))).toEqual([]);
  expect(result.strictCost).toBeCloseTo(result.stages.find(s => s.stage === 'strict')!.objective, 6);
  const validated = validateRota({ ...input, calls: result.calls });
  expect(validated.strictCost).toBeCloseTo(result.stages.find(s => s.stage === 'strict')!.objective, 6);
  return { result, lps };
}

function weekendDepartment() {
  const d = department({ doctors: setup().doctors.slice(0, 2), slots: [slot('night', ['junior'], { weekdays: [5, 6], weekendBlock: true, hours: { weekday: { start: '20:00', hours: 12 } } })] });
  d.rules.fairness = { strength: 'soft', carryOver: false, total: 0, weekend: 7, holiday: 0 };
  d.rules.minRest.strength = 'off'; d.rules.callGap.strength = 'off';
  d.rules.maxCallsPerMonth = { strength: 'strict', weight: 13, default: 1 };
  d.rules.maxWeekendsPerMonth.strength = 'off'; d.rules.weekendBlock.strength = 'off';
  return d;
}

describe('221a weekend Soft units', () => {
  it.each([['episodes', 21, [3, 1]], ['days', 42, [6, 2]], ['hours', 504, [72, 24]]] as const)('prices %s counts and demand with Strict parity', async (unit, objective, counts) => {
    const d = weekendDepartment(); d.rules.fairness.weekendUnit = unit;
    const dates = datesBetween('2026-04-01', '2026-04-30').filter(date => [5, 6].includes(weekdayOf(date)));
    const pinned = dates.map((date, i) => call(i < 6 ? 'j1' : 'j2', date));
    const { result } = await solved({ department: d, month: '2026-04', pinned });
    expect(result.empty).toEqual([]);
    expect(result.strictCost).toBe(6 * 13);
    expect(result.fairness.map(row => row.weekend)).toEqual(counts);
    expect(result.stages.find(s => s.stage === 'soft')!.objective).toBeCloseTo(objective, 6);
  });
});


it.each([['days', 42], ['hours', 630]] as const)('221a %s demand excludes an unfillable weekend date', async (unit, cost) => {
  const d = weekendDepartment(); d.rules.fairness.weekendUnit = unit;
  const dates = datesBetween('2026-04-01', '2026-04-30').filter(date => [5, 6].includes(weekdayOf(date)));
  const pinned = dates.slice(0, -1).map((date, i) => call(i < 6 ? 'j1' : 'j2', date));
  const missing = dates.at(-1)!;
  const { result } = await solved({ department: d, month: '2026-04', pinned, leaves: d.doctors.map(doc => ({ doctorId: doc.id, from: missing, to: missing })) });
  expect(result.calls).toHaveLength(7);
  expect(result.empty).toHaveLength(1);
  expect(result.stages.find(s => s.stage === 'soft')!.objective).toBeCloseTo(cost, 6);
});

it.each(['days', 'hours'] as const)('221a %s counts a continued weekend date in this month', async unit => {
  const d = weekendDepartment(); d.rules.fairness.weekendUnit = unit;
  const dates = datesBetween('2026-08-01', '2026-08-31').filter(date => [5, 6].includes(weekdayOf(date)));
  const pinned = dates.map((date, i) => call(i < 5 ? 'j1' : 'j2', date));
  const { result } = await solved({ department: d, month: '2026-08', pinned, history: [call('j1', '2026-07-31')] });
  expect(result.fairness.map(row => row.weekend)).toEqual(unit === 'days' ? [5, 4] : [60, 48]);
  expect(result.stages.find(s => s.stage === 'soft')!.objective).toBeCloseTo(unit === 'days' ? 0 : 126, 6);
});


function bandDepartment() {
  const d = setup(); d.slots = [d.slots[0]!]; delete d.slots[0]!.burdenClass;
  d.doctors[2]!.contractedFraction = 0.5;
  d.rules.fairness = { strength: 'soft', carryOver: false, total: 0, weekend: 0, holiday: 0 };
  d.rules.minRest.strength = 'off'; d.rules.callGap.strength = 'off'; d.rules.maxWeekendsPerMonth.strength = 'off';
  d.rules.maxCallsPerMonth = { strength: 'strict', weight: 13, default: 1 };
  return d;
}
function tenCalls(ids = ['j1', 'j1', 'j1', 'j1', 'j1', 'j1', 'j2', 'j2', 'j3', 'j3']) {
  return ids.map((id, i) => call(id, `2026-04-${String(i + 1).padStart(2, '0')}`));
}

describe('221a priced bands', () => {
  it.each(['night', 'lateFinish', 'home', 'backup'] as const)('prices %s independently with 4/4/2 shares and nonzero Strict parity', async measure => {
    const d = bandDepartment(); d.rules.fairness[measure] = 7;
    if (measure === 'lateFinish') { d.lateFinishAfter = '18:00'; d.slots[0]!.hours.weekday = { start: '08:00', hours: 12 }; }
    const { result } = await solved({ department: d, month: '2026-04', pinned: tenCalls(), regenerateFrom: '2026-05-01' });
    expect(result.fairness.map(row => row[measure])).toEqual([6, 2, 2]);
    expect(result.strictCost).toBe(91);
    expect(result.stages.find(s => s.stage === 'soft')!.objective).toBeCloseTo(42, 6);
  });
  it('prices two burden classes independently and leaves the unpriced class as accounting only', async () => {
    const d = bandDepartment(); d.slots[0]!.burdenClass = 'hot';
    d.slots.push(slot('other', ['junior'], { burdenClass: 'take' }));
    d.rules.fairness.burdenWeights = { hot: 7, take: 11, unknown: 1000 };
    const pinned = [...tenCalls(), ...tenCalls(['j2', 'j2', 'j2', 'j2', 'j2', 'j2', 'j3', 'j3', 'j3', 'j3']).map((c, i) => ({ ...c, date: `2026-04-${i + 11}`, slotId: 'other' }))];
    const input = { department: d, month: '2026-04', pinned, regenerateFrom: '2026-05-01' };
    const { result } = await solved(input);
    expect(result.fairness.map(row => row.byBurden)).toEqual([{ hot: 6 }, { hot: 2, take: 6 }, { hot: 2, take: 4 }]);
    expect(result.stages.find(s => s.stage === 'soft')!.objective).toBeCloseTo(174, 6);
    expect(result.warnings.some(w => w.includes('unknown'))).toBe(true);
    d.rules.fairness.burdenWeights.take = 0;
    expect((await solved(input)).result.stages.find(s => s.stage === 'soft')!.objective).toBeCloseTo(42, 6);
  });
  it.each([['inside', ['j1','j1','j1','j1','j2','j2','j2','j3','j3'], 0], ['outside', ['j1','j1','j1','j1','j1','j1','j1','j2','j3'], 56]] as const)('uses floor/ceil burden bands: %s', async (_label, ids, cost) => {
    const d = bandDepartment(); d.slots[0]!.burdenClass = 'hot'; d.rules.fairness.burdenWeights = { hot: 7 };
    const { result } = await solved({ department: d, month: '2026-04', pinned: tenCalls([...ids]), regenerateFrom: '2026-05-01' });
    expect(result.stages.find(s => s.stage === 'soft')!.objective).toBeCloseTo(cost, 6);
  });
  it('prices invented Arabic Doctor/Slot/class names and preserves both Arabic digit families', async () => {
    const d = bandDepartment();
    d.doctors.forEach((doc, i) => doc.name = ['الطبيب أ', 'الطبيب ب', 'الطبيب ج'][i]!);
    d.slots[0]!.name = 'ليلي١'; d.slots[0]!.burdenClass = 'حار۲';
    d.rules.fairness.burdenWeights = { 'حار۲': 7 }; d.rules.fairness.night = 7;
    const { result } = await solved({ department: d, month: '2026-04', pinned: tenCalls(), regenerateFrom: '2026-05-01' });
    expect(result.stages.find(s => s.stage === 'soft')!.objective).toBeCloseTo(84, 6);
    expect(result.fairness[0]).toMatchObject({ doctorName: 'الطبيب أ', byBurden: { 'حار۲': 6 } });
    expect(result.breaks.some(b => b.message.includes('الطبيب أ'))).toBe(true);
  });
  it('zero prices add no LP terms, and removing all configuration restores result and every stage LP', async () => {
    const d = bandDepartment(); const input = { department: d, month: '2026-04', pinned: tenCalls(), regenerateFrom: '2026-05-01' };
    const baseline = await solved(input);
    Object.assign(d.rules.fairness, { night: 0, lateFinish: 0, home: 0, backup: 0, burdenWeights: { hot: 0 }, weekendUnit: 'episodes' });
    d.lateFinishAfter = '18:00'; d.slots[0]!.burdenClass = 'hot';
    const zero = await solved(input);
    expect(zero.lps).toEqual(baseline.lps);
    expect(zero.result.calls).toEqual(baseline.result.calls);
    expect(zero.result.stages.map(s => s.objective)).toEqual(baseline.result.stages.map(s => s.objective));
    for (const key of ['night', 'lateFinish', 'home', 'backup', 'burdenWeights', 'weekendUnit'] as const) delete d.rules.fairness[key];
    delete d.lateFinishAfter; delete d.slots[0]!.burdenClass;
    const removed = await solved(input);
    expect(removed.lps).toEqual(baseline.lps);
    const stable = (r: typeof removed.result) => ({ ...r, stages: r.stages.map(({ seconds: _seconds, ...stage }) => stage) });
    expect(stable(removed.result)).toEqual(stable(baseline.result));
  });
});


it('221a freely generates a 4/4/2 night/home/backup/burden Rota with Strict parity', async () => {
  const d = bandDepartment(); d.doctors.forEach(doc => doc.activeTo = '2026-04-10');
  d.slots[0]!.burdenClass = 'hot';
  Object.assign(d.rules.fairness, { night: 7, home: 7, backup: 7, burdenWeights: { hot: 7 } });
  const { result } = await solved({ department: d, month: '2026-04' });
  expect(result.calls).toHaveLength(10);
  expect(result.fairness.map(row => row.night)).toEqual([4, 4, 2]);
  expect(result.fairness.map(row => row.byBurden)).toEqual([{ hot: 4 }, { hot: 4 }, { hot: 2 }]);
  expect(result.stages.find(s => s.stage === 'soft')!.objective).toBeCloseTo(0, 6);
});

it('221a block fairness collapses total alone while a priced night counts every Call', async () => {
  const d = bandDepartment(); d.rules.fairness.night = 7;
  d.slots[0]!.cycle = { anchorDate: '2026-04-01', onDays: 10, offDays: 20, fairnessUnit: 'blocks' };
  d.rules.cycleBlock.strength = 'off'; d.rules.cycleRest.strength = 'off'; d.rules.cycleRhythm.strength = 'off';
  const { result } = await solved({ department: d, month: '2026-04', pinned: tenCalls(), regenerateFrom: '2026-05-01' });
  expect(result.fairness.map(row => row.total)).toEqual([1, 1, 1]);
  expect(result.fairness.map(row => row.night)).toEqual([6, 2, 2]);
  expect(result.stages.find(s => s.stage === 'soft')!.objective).toBeCloseTo(42, 6);
});
