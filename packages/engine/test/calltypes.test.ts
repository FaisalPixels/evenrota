import { describe, expect, it } from 'vitest';
import { MonthContext, isHome, slotPresence, slotTier } from '../src/context';
import { checkDepartment } from '../src/check';
import { validateRota } from '../src/validate';
import { generate } from '../src/generate';
import { createHighsSolver, type Solver } from '../src/solver';
import { writeLP } from '../src/lp';
import { MEASURES, measuresOf } from '../src/fairness';
import { callCosts, pairCosts } from '../src/evaluate';
import { windowCosts } from '../src/runs';
import type { Slot, GenerateInput } from '../src/types';
import { department, juniors, slot } from './helpers';

const month = '2026-04';
const make = () => department({ doctors: juniors(2).map((d, i) => ({ ...d, name: `Doctor ${String.fromCharCode(65 + i)}` })), slots: [slot('primary', ['junior']), slot('backup', ['junior'], { presence: 'home', tier: 'backup', primarySlotId: 'primary' })] });

describe('220a call-type identity and shape', () => {
  it('reads absent and unknown identity as in-house primary without patching JSON', () => {
    const s = slot('primary', ['junior']);
    const before = JSON.stringify(s);
    expect(slotPresence(s)).toBe('inHouse');
    expect(slotTier(s)).toBe('primary');
    expect(isHome(s)).toBe(false);
    expect(JSON.stringify(s)).toBe(before);
    expect(slotPresence({ ...s, presence: 'future' } as unknown as Slot)).toBe('inHouse');
    expect(slotTier({ ...s, tier: 'future' } as unknown as Slot)).toBe('primary');
    expect(isHome({ ...s, presence: 'home' })).toBe(true);
    expect(slotTier({ ...s, tier: 'escalation' })).toBe('escalation');
  });
  it('accepts several backups and identical Grade chains, with no covering dependency', () => {
    const d = make();
    d.slots.push({ ...d.slots[1]!, id: 'escalation', name: 'Escalation', tier: 'escalation' });
    expect(checkDepartment(d)).toEqual([]);
  });
  it.each([
    { presence: 'future' }, { tier: 'future' }, { primarySlotId: 'missing' },
    { primarySlotId: 'backup' }, { tier: 'primary', primarySlotId: 'primary' },
  ])('reports malformed identity/link %j', patch => {
    const d = make(); Object.assign(d.slots[1]!, patch);
    expect(checkDepartment(d).length).toBeGreaterThan(0);
  });
  it.each(['minRest', 'noQuickReturn', 'maxConsecutiveNights', 'maxConsecutiveLongShifts', 'maxConsecutiveDays', 'rollingHours', 'weeklyHours'] as const)('refuses malformed %s home factors even when Off', id => {
    for (const value of [-1, 1.01, NaN, Infinity, '0.5', null]) {
      const d = make(); Object.assign(d.rules[id], { homeFactor: value });
      expect(checkDepartment(d).join()).toContain('home');
    }
    for (const value of [undefined, 0, 0.5, 1]) {
      const d = make(); Object.assign(d.rules[id], { homeFactor: value });
      expect(checkDepartment(d)).toEqual([]);
    }
  });
  it('refuses malformed or over-shift call-back data; valid values persist unchanged', () => {
    const d = make();
    const c = { doctorId: 'j1', slotId: 'backup', date: '2026-04-01' };
    for (const value of [-1, NaN, Infinity, '2', null, 25]) {
      expect(() => validateRota({ department: d, month, calls: [{ ...c, callBackHours: value as number }] })).toThrow(/Call-back/);
    }
    for (const value of [undefined, 0, 12, 24]) {
      const calls = [{ ...c, callBackHours: value }];
      const before = JSON.stringify(calls);
      expect(() => validateRota({ department: d, month, calls })).not.toThrow();
      expect(JSON.stringify(calls)).toBe(before);
    }
    const ctx = new MonthContext({ department: d, month });
    expect(ctx.shift(d.slots[1]!, c.date).hours).toBe(24);
  });
});


it('220a independent backup cover requires distinct holders but permits an empty primary', async () => {
  const d = make();
  for (const r of Object.values(d.rules)) if ('strength' in r) r.strength = 'off';
  const input = { department: d, month, regenerateFrom: '2026-04-30' };
  const filled = await generate(input);
  expect(filled.status).toBe('optimal'); expect(filled.calls).toHaveLength(2);
  expect(new Set(filled.calls.map(c => c.doctorId)).size).toBe(2);
  d.doctors = [d.doctors[0]!]; d.slots[0]!.gradeIds = ['senior'];
  const backupOnly = await generate(input);
  expect(backupOnly.status).toBe('optimal');
  expect(backupOnly.calls.map(c => c.slotId)).toEqual(['backup']);
  expect(backupOnly.empty.filter(e => e.date === '2026-04-30').map(e => e.slotId)).toEqual(['primary']);
  expect(backupOnly.breaks.filter(b => b.strength === 'hard')).toEqual([]);
  expect(backupOnly.stages.find(s => s.stage === 'strict')!.objective).toBe(backupOnly.strictCost);
  expect(backupOnly.warnings.join()).not.toContain('Internal check failed');
});

it('220a backup Calls count once, bySlot separates them, and FTE one stays equivalent to absent', () => {
  const d = make();
  const calls = [{ doctorId: 'j1', slotId: 'primary', date: '2026-04-01' }, { doctorId: 'j1', slotId: 'backup', date: '2026-04-03' }];
  const ctx = new MonthContext({ department: d, month });
  expect(MEASURES).toHaveLength(7);
  expect(Object.keys(measuresOf(ctx, calls[1]!))).toHaveLength(MEASURES.length);
  expect(measuresOf(ctx, calls[1]!)).toEqual({ total: 1, weekend: 0, holiday: 0, night: 0, lateFinish: 0, home: 0, backup: 0 });
  const absent = validateRota({ department: d, month, calls });
  const row = absent.fairness.find(r => r.doctorId === 'j1')!;
  expect(row.total).toBe(2); expect(row.bySlot).toEqual({ primary: 1, backup: 1 });
  for (const doc of d.doctors) doc.contractedFraction = 1;
  expect(validateRota({ department: d, month, calls })).toEqual(absent);
});

it('220a call-back data changes no result, break, fairness or LP bytes', async () => {
  const d = make();
  for (const r of Object.values(d.rules)) if ('strength' in r) r.strength = 'off';
  for (const id of ['minRest','noQuickReturn','maxConsecutiveNights','rollingHours','weeklyHours'] as const) d.rules[id].homeFactor = 0.5;
  d.rules.weeklyHours = { strength: 'strict', weight: 200, windowDays: 7, maxAverage: 12, homeFactor: 0.5 };
  d.rules.rollingHours = { strength: 'strict', weight: 300, windowHours: 24, max: 6, homeFactor: 0.5 };
  const history = [{ doctorId: 'j1', slotId: 'backup', date: '2026-04-29' }];
  const pinned = [{ doctorId: 'j1', slotId: 'backup', date: '2026-04-30' }];
  const input: GenerateInput = { department: d, month, regenerateFrom: '2026-04-30', history, pinned };
  const recorded = { ...input, history: history.map(c => ({ ...c, callBackHours: 12 })), pinned: pinned.map(c => ({ ...c, callBackHours: 12 })) };
  const run = async (input: GenerateInput) => {
    const lp: string[] = []; const real = createHighsSolver();
    const solver: Solver = { async solve(model, objective, rows, opts) {
      lp.push(writeLP(model, objective, rows)); return { ...await real.solve(model, objective, rows, opts), seconds: 0 };
    } };
    const result = await generate(input, solver);
    expect(result.status).toBe('optimal'); expect(result.stages.find(s => s.stage === 'strict')!.objective).toBeCloseTo(result.strictCost, 6);
    expect(result.warnings.join()).not.toContain('Internal check failed');
    return { result, lp };
  };
  expect(await run(recorded)).toEqual(await run(input));
  const calls = [...history, ...pinned]; const withData = calls.map(c => ({ ...c, callBackHours: 12 }));
  expect(validateRota({ department: d, month, calls: withData })).toEqual(validateRota({ department: d, month, calls }));
  const ctx = new MonthContext(input);
  const costs = (cs: typeof calls) => windowCosts(ctx, cs).map(c => [c.ruleId, c.key, c.units, c.message]);
  expect(costs(withData)).toEqual(costs(calls));
  expect(pairCosts(ctx, withData[0]!, withData[1]!)).toEqual(pairCosts(ctx, calls[0]!, calls[1]!));
  expect(callCosts(ctx, d.doctors[0]!, calls[0]!.date, d.slots[1]!)).toEqual(callCosts(ctx, d.doctors[0]!, withData[0]!.date, d.slots[1]!));
});

it('220a home identity never relaxes run caps, occupancy or maximum shift length', () => {
  const d = make(); d.slots = [d.slots[1]!]; delete d.slots[0]!.primarySlotId;
  for (const r of Object.values(d.rules)) if ('strength' in r) r.strength = 'off';
  d.rules.maxConsecutiveNights = { strength: 'strict', weight: 300, max: 2, homeFactor: 0 };
  d.rules.dayOffPer7 = { strength: 'strict', weight: 300, mode: 'each-7' };
  d.rules.maxShiftLength.strength = 'strict'; d.rules.maxContinuousHours.hours = 12;
  const calls = Array.from({ length: 7 }, (_, i) => ({ doctorId: 'j1', slotId: 'backup', date: `2026-04-0${i+1}` }));
  const ids = validateRota({ department: d, month, calls }).breaks.map(b => b.ruleId);
  for (const id of ['maxConsecutiveNights','dayOffPer7','maxShiftLength']) expect(ids).toContain(id);
});

it('220a Arabic labels and both digit families survive fractional home rules and removal', () => {
  const d = make(); d.doctors[0]!.name = 'طبيب أ ١۱'; d.slots[1]!.name = 'مناوبة ٢۲';
  d.rules.minRest = { strength: 'strict', weight: 200, hours: 8, homeFactor: 0.5 };
  const calls = [{ doctorId: 'j1', slotId: 'backup', date: '2026-04-01' }, { doctorId: 'j1', slotId: 'primary', date: '2026-04-02' }];
  const r = validateRota({ department: d, month, calls });
  expect(r.breaks.find(b => b.ruleId === 'minRest')!.message).toContain('طبيب أ ١۱');
  expect(r.breaks.find(b => b.ruleId === 'minRest')!.message).toContain('مناوبة ٢۲');
  const restored = structuredClone(d);
  delete restored.rules.minRest.homeFactor; for (const s of restored.slots) { delete s.presence; delete s.tier; delete s.primarySlotId; }
  expect(slotPresence(restored.slots[1]!)).toBe('inHouse'); expect(slotTier(restored.slots[1]!)).toBe('primary');
  expect(validateRota({ department: department(), month, calls: [] }).strictCost).toBe(0);
});
