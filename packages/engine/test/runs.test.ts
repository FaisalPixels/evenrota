import { describe, expect, it } from 'vitest';
import { MonthContext } from '../src/context';
import { windowCosts } from '../src/runs';
import { validateRota, slotCandidates } from '../src/validate';
import { generate } from '../src/generate';
import { applyRulePackSettings, rulePack } from '../src/packs';
import { buildModel } from '../src/model';
import { createHighsSolver } from '../src/solver';
import { addDays, datesBetween } from '../src/dates';
import { dutyWindows } from '../src/runs';
import type { Call, Department, RuleSettings } from '../src/types';
import { department, juniors, slot } from './helpers';

const month = '2026-03';
const date = (n: number) => `2026-03-${String(n).padStart(2, '0')}`;
const c = (n: number, slotId = 'night'): Call => ({ doctorId: 'j1', date: date(n), slotId });
function dept(): Department {
  const d = department({ doctors: juniors(2), slots: [slot('night', ['junior'], { hours: { weekday: { start: '20:00', hours: 12 } } }), slot('day', ['junior'], { hours: { weekday: { start: '08:00', hours: 10 } } })] });
  for (const rule of Object.values(d.rules)) if ('strength' in rule) rule.strength = 'off';
  return d;
}
const breaks = (d: Department, calls: Call[], ruleId: string, history: Call[] = []) => validateRota({ department: d, month, calls, history }).breaks.filter(b => b.ruleId === ruleId);
const parity = (r: Awaited<ReturnType<typeof generate>>) => { expect(r.status).toBe('optimal'); expect(r.stages.find(s => s.stage === 'strict')!.objective).toBeCloseTo(r.strictCost); expect(r.warnings.join()).not.toContain('Internal check failed'); };

describe('216a runs and windows', () => {
  it('caps cross-Slot consecutive nights, with a narrower cap only inside one Slot', () => {
    const d = dept();
    d.slots.push({ ...d.slots[0]!, id: 'night2', name: 'Night 2', maxConsecutiveNights: 2 });
    d.rules.maxConsecutiveNights = { strength: 'strict', weight: 300, max: 4 };
    expect(breaks(d, [1,2,3,4,5].map(n => c(n, n % 2 ? 'night' : 'night2')), 'maxConsecutiveNights')).toHaveLength(1);
    expect(breaks(d, [1,2,3].map(n => c(n, 'night2')), 'maxConsecutiveNights')).toHaveLength(1);
    expect(breaks(d, [1,2,3,4].map(n => c(n, n % 2 ? 'night' : 'night2')), 'maxConsecutiveNights')).toEqual([]);
    delete d.slots[2]!.maxConsecutiveNights;
    expect(breaks(d, [1,2,3].map(n => c(n, 'night2')), 'maxConsecutiveNights')).toEqual([]);
  });
  it('counts only strictly longer-than-10-hour duties and all worked start dates', () => {
    const d = dept();
    d.rules.maxConsecutiveLongShifts = { strength: 'strict', weight: 300, max: 2, longShiftHours: 10 };
    expect(breaks(d, [c(1),c(2,'day'),c(3)], 'maxConsecutiveLongShifts')).toEqual([]);
    expect(breaks(d, [c(1),c(2),c(3)], 'maxConsecutiveLongShifts')).toHaveLength(1);
    d.rules.maxConsecutiveDays = { strength: 'strict', weight: 300, max: 2 };
    d.slots[1]!.countsAsCall = false;
    expect(breaks(d, [c(1),c(2,'day'),c(3)], 'maxConsecutiveDays')).toHaveLength(1);
    expect(breaks(d, [c(1),c(3),c(4,'day')], 'maxConsecutiveDays')).toEqual([]);
  });
  it('carries history runs across month start and a weekdays gap interrupts runs naturally', async () => {
    const d = dept(); d.slots = [d.slots[0]!]; d.doctors = juniors(1, { activeTo: date(3) });
    d.rules.maxConsecutiveNights = { strength: 'hard', weight: 300, max: 4 };
    const history: Call[] = ['2026-02-27','2026-02-28'].map(date => ({ doctorId:'j1',slotId:'night',date }));
    expect(breaks(d,[c(1),c(2),c(3)],'maxConsecutiveNights',history)).toHaveLength(1);
    const r = await generate({ department:d, month, history }); parity(r); expect(r.calls).toHaveLength(2);
    d.slots[0]!.weekdays=[1,2,3,4,5,6]; d.doctors=juniors(1,{activeTo:date(14)}); d.rules.maxConsecutiveNights.max=6;
    const g = await generate({department:d,month}); parity(g); expect(g.breaks.filter(b=>b.ruleId==='maxConsecutiveNights')).toEqual([]); expect(g.calls.every(x=>x.date!==date(1)&&x.date!==date(8))).toBe(true);
  });
  it('E recovery suppresses interior nights 1-4, but charges both run ends in [1,3]', async () => {
    const d=dept(); d.rules.maxConsecutiveNights={strength:'strict',weight:300,max:4,restHoursAfter:46};
    expect(breaks(d,[1,2,3,4].map(n=>c(n)),'maxConsecutiveNights')).toEqual([]);
    const split=breaks(d,[c(1),c(3)],'maxConsecutiveNights'); expect(split).toHaveLength(1); expect(split[0]!.message).toContain('last night');
    d.doctors=juniors(1,{activeTo:date(4)}); d.slots=[d.slots[0]!];
    const r=await generate({department:d,month,pinned:[1,2,3,4].map(n=>c(n))}); parity(r); expect(r.strictCost).toBe(0);
    const h=await generate({department:d,month,history:[{...c(1),date:'2026-02-28'}],pinned:[c(1),c(2)],regenerateFrom:date(3)}); parity(h);
  });
  it('F uses the occupied-date union, with continuous variables and exact optimum parity', async () => {
    const d=dept(); d.rules.dayOffPer7={strength:'strict',weight:300,mode:'each-7'};
    expect(breaks(d,[1,2,3,4].map(n=>c(n)),'dayOffPer7')).toEqual([]); // occupied 1-5
    expect(breaks(d,[1,3,5].map(n=>c(n)),'dayOffPer7')).toEqual([]); // date 7 is free
    expect(breaks(d,[1,3,5,7].map(n=>c(n)),'dayOffPer7')).toHaveLength(2); // windows 1-7 and 2-8
    d.doctors=juniors(1,{activeTo:date(4)});d.slots=[d.slots[0]!];
    const ctx=new MonthContext({department:d,month});const model=buildModel(ctx,[1,2,3,4].map(n=>c(n)),new Set());
    expect(model.lm.kind.filter(k=>k==='continuous').length).toBeGreaterThan(0);
    const solution=await createHighsSolver().solve(model.lm,model.strict,[],{timeLimitSeconds:20});expect(solution.status).toBe('optimal');expect(model.lm.evaluate(model.strict,solution.values!)).toBe(0);
    const r=await generate({department:d,month,pinned:[1,2,3,4].map(n=>c(n))});parity(r);expect(r.strictCost).toBe(0);
  });
  it('uses sliding rather than aligned weeks, including Post-call dates from history', () => {
    const d=dept();d.rules.dayOffPer7={strength:'strict',weight:300,mode:'each-7'};
    expect(breaks(d,[4,5,6,7,8,9,10].map(n=>c(n,'day')),'dayOffPer7')).toHaveLength(1);
    expect(breaks(d,[1,2,3,4,5,6].map(n=>c(n,'day')),'dayOffPer7',[{...c(1),date:'2026-02-28'}])).toHaveLength(1);
  });
  it('distinguishes a seven-day run within 24 occupied-in-28 from the averaged mode', () => {
    const d=dept();const calls=Array.from({length:28},(_,i)=>i+1).filter(n=>![8,14,21,28].includes(n)).map(n=>c(n,'day'));
    d.rules.dayOffPer7={strength:'strict',weight:300,mode:'each-7'};expect(breaks(d,calls,'dayOffPer7').length).toBeGreaterThan(0);
    d.rules.dayOffPer7.mode='average-28';expect(breaks(d,calls,'dayOffPer7')).toEqual([]);
  });
  it('each-7 implies average-28 by four disjoint sliding seven-date windows', () => {
    const d = dept();
    d.rules.dayOffPer7 = { strength: 'strict', weight: 300, mode: 'each-7' };
    const ctx = new MonthContext({ department: d, month });
    const each7 = dutyWindows(ctx).filter(w => w.ruleId === 'dayOffPer7');
    d.rules.dayOffPer7.mode = 'average-28';
    // Complete 28-date intervals in this month let all four constituent
    // seven-date constraints be inspected together, at every sliding offset.
    const averaged = dutyWindows(ctx).filter(w => w.ruleId === 'dayOffPer7' && w.start >= ctx.firstDate);
    expect(averaged).toHaveLength(4);
    for (const window of averaged) {
      const parts = Array.from({ length: 4 }, (_, i) => {
        const start = addDays(window.start, i * 7);
        const end = addDays(start, 6);
        const part = each7.find(w => w.start === start && w.end === end);
        expect(part).toBeDefined();
        expect(part!.kind).toBe('occupied');
        expect(part!.cap).toBe(6);
        expect(datesBetween(part!.start, part!.end)).toHaveLength(7);
        return part!;
      });
      const covered = parts.flatMap(w => datesBetween(w.start, w.end));
      expect(covered).toEqual(datesBetween(window.start, window.end));
      expect(new Set(covered).size).toBe(28);
      expect(window.kind).toBe('occupied');
      expect(window.cap).toBe(24);
      // For ANY Call-or-recovery occupied-date union, add the four bounds:
      // sum over these 28 distinct dates <= 4 * 6 = 24. Thus at least four
      // dates are free. No assignment enumeration or reverse example is needed.
      expect(parts.reduce((sum, w) => sum + w.cap, 0)).toBe(window.cap);
    }
  });
  it('rolling hours sums absolute hours in sliding whole-day windows', () => {
    const d=dept();d.rules.rollingHours={strength:'strict',weight:300,max:72,windowHours:168};
    expect(breaks(d,[1,2,3,4,5,6].map(n=>c(n)),'rollingHours')).toEqual([]);
    expect(breaks(d,[1,2,3,4,5,6,7].map(n=>c(n)),'rollingHours')).toHaveLength(1);
    expect(breaks(d,[1,2,3,4,5,6,8].map(n=>c(n)),'rollingHours')).toEqual([]);
  });
  it.each(['maxConsecutiveNights','maxConsecutiveLongShifts','maxConsecutiveDays','dayOffPer7','rollingHours'] as const)('prices %s in the Strict stage with validator parity',async id=>{
    const d=dept();d.slots=[d.slots[0]!];d.doctors=juniors(1,{activeTo:date(8)});
    const r=d.rules[id] as RuleSettings[typeof id];r.strength='strict';
    const out=await generate({department:d,month});parity(out);expect(out.strictCost).toBeGreaterThan(0);expect(out.empty.filter(e=>e.date<=date(8))).toEqual([]);
  });
  it('off rules are inert even with invalid parameters',()=>{
    const d=dept(); const calls=[1,2,3,4,5,6,7,8].map(n=>c(n));
    const before=validateRota({department:d,month,calls});
    d.rules.maxConsecutiveNights.max=0;d.rules.maxConsecutiveDays.max=0;d.rules.rollingHours.windowHours=0;
    expect(validateRota({department:d,month,calls})).toEqual(before);
  });
});

it('enabled long windows retain older supplied history beyond the default 42-day reach',async()=>{
  const d=dept();d.slots=[d.slots[0]!];d.doctors=juniors(1,{activeTo:'2026-02-28'});
  d.rules.rollingHours={strength:'strict',weight:300,max:10,windowHours:1440};
  const history=[{doctorId:'j1',slotId:'night',date:'2026-01-05'}];
  const ctx=new MonthContext({department:d,month,history});expect(ctx.recentHistory).toEqual(history);
  const r=await generate({department:d,month,history,regenerateFrom:'2026-03-31'});parity(r);expect(r.strictCost).toBe(3000);
});

it('220a rolling hours scales home Calls only; session hours stay full and window twins agree', () => {
  const d = dept(); d.slots = [d.slots[0]!];
  d.slots[0]!.presence = 'home';
  d.rules.rollingHours = { strength: 'strict', weight: 300, max: 72, windowHours: 168, homeFactor: 0 };
  const calls = [1,2,3,4,5,6,7].map(n => c(n));
  expect(breaks(d, calls, 'rollingHours')).toEqual([]);
  delete d.slots[0]!.presence;
  expect(breaks(d, calls, 'rollingHours')).toHaveLength(1);
  d.slots[0]!.presence = 'home'; d.rules.rollingHours.homeFactor = 0.5;
  expect(breaks(d, calls, 'rollingHours')).toEqual([]);
  d.sessionHours = { orDay: 8 };
  d.doctors[0]!.name = 'Doctor A'; d.doctors[0]!.sessions = { orDates: calls.map(x => x.date) };
  d.rules.rollingHours = { strength: 'strict', weight: 300, max: 50, windowHours: 168, homeFactor: 0 };
  const ctx = new MonthContext({ department: d, month });
  const costs = windowCosts(ctx, calls);
  const seventh = costs.find(x => x.key === 'rollingHours|2026-03-07|')!;
  expect(seventh.units).toBe(6); // 56 h sessions, zero counted Call hours
  expect(breaks(d, calls, 'rollingHours').map(x => x.cost)).toEqual(costs.map(x => x.units * 300));
});

it.each(['weeklyHours', 'rollingHours'] as const)('220a %s composes fractional home Calls and sessions with Strict parity', async id => {
  for (const factor of [0, 0.25, 0.5, 1]) {
    const d = dept(); d.slots = [d.slots[0]!]; d.slots[0]!.presence = 'home';
    d.doctors = juniors(1, { name: 'Doctor A', activeFrom: date(30), activeTo: date(31), sessions: { orDates: [date(30), date(31)] } });
    d.sessionHours = { orDay: 4 };
    if (id === 'weeklyHours') d.rules.weeklyHours = { strength: 'strict', weight: 200, maxAverage: 4, windowDays: 7, homeFactor: factor };
    else d.rules.rollingHours = { strength: 'strict', weight: 200, max: 3, windowHours: 24, homeFactor: factor };
    const out = await generate({ department: d, month }); parity(out);
    expect(out.calls).toHaveLength(2);
    expect(out.strictCost).toBeCloseTo((id === 'weeklyHours' ? 4 + 36 * factor : 2 + 24 * factor) * 200, 6);
    expect(validateRota({ department: d, month, calls: out.calls }).strictCost).toBeCloseTo(out.stages.find(s => s.stage === 'strict')!.objective!, 6);
  }
});

// R4: recovery follows a run reaching max, across Slots and supplied history.
describe('222a long-shift and working-day recovery', () => {
  function recoveryDept(id: 'maxConsecutiveLongShifts' | 'maxConsecutiveDays', strength: 'strict' | 'soft' | 'hard' | 'off' = 'strict') {
    const d = dept();
    d.doctors = juniors(2, { name: 'Doctor A' });
    d.slots = [slot('long', ['junior'], { hours: { weekday: { start: '07:00', hours: 11 } } }), slot('short', ['junior'], { hours: { weekday: { start: '17:00', hours: 10 } } })];
    Object.assign(d.rules[id], { strength, restHoursAfter: 48 });
    return d;
  }
  it.each(['maxConsecutiveLongShifts', 'maxConsecutiveDays'] as const)('R4 %s: isolated Monday and Wednesday Calls owe no recovery', async id => {
    const d = recoveryDept(id);
    const calls = [c(2, 'long'), c(4, 'long')]; // 07:00–18:00 Monday, then Wednesday: 37 h rest.
    expect(breaks(d, calls, id)).toEqual([]);
    const r = await generate({ department: d, month, pinned: calls, regenerateFrom: date(31) });
    parity(r); expect(r.strictCost).toBe(0);
  });
  it.each(['maxConsecutiveLongShifts', 'maxConsecutiveDays'] as const)('R4 %s: unselected preceding candidates do not complete a run', async id => {
    const d = recoveryDept(id);
    d.rules[id].max = 4;
    const model = buildModel(new MonthContext({ department: d, month }), [c(4, 'long'), c(6, 'short')], new Set([date(1), date(2), date(3)]));
    const result = await createHighsSolver().solve(model.lm, model.strict, [], { timeLimitSeconds: 20 });
    expect(result.status).toBe('optimal');
    expect(model.lm.evaluate(model.strict, result.values!)).toBe(0);
  });
  it.each(['maxConsecutiveLongShifts', 'maxConsecutiveDays'] as const)('R4 %s: edited max controls 5-long/8-day recovery', async id => {
    const d = recoveryDept(id);
    const max = id === 'maxConsecutiveLongShifts' ? 5 : 8;
    d.rules[id].max = max;
    for (const length of [max - 1, max]) {
      const calls = Array.from({ length }, (_, i) => c(i + 1, 'long')).concat(c(length + 2, 'short'));
      expect(breaks(d, calls, id)).toHaveLength(length === max ? 1 : 0);
      const r = await generate({ department: d, month, pinned: calls, regenerateFrom: date(31) });
      parity(r); expect(r.strictCost).toBe(length === max ? 300 : 0);
    }
  });
  it.each(['maxConsecutiveLongShifts', 'maxConsecutiveDays'] as const)('R4 %s: two possible Calls on a date count as one date', async id => {
    const d = recoveryDept(id);
    d.rules[id].max = 4;
    d.slots.push({ ...d.slots[0]!, id: 'long2', name: 'Alternative long' });
    const fixed = [c(3, 'long'), c(4, 'long'), c(6, 'short')];
    // Date 2 has two potential class-member variables; date 1 is missing.
    const ctx = new MonthContext({ department: d, month });
    const model = buildModel(ctx, fixed, new Set([date(2)]));
    const choices = model.xs.filter(x => x.doctorId === 'j1' && x.date === date(2) && x.slotId.startsWith('long'));
    expect(choices).toHaveLength(2);
    expect(model.lm.rows.some(row => row.op === '<=' && row.rhs === 1 && row.terms.length === 3 && choices.every(x => row.terms.some(t => t.v === x.v && t.c === 1)))).toBe(true);
    const solver = createHighsSolver();
    const result = await solver.solve(model.lm, model.strict, [], { timeLimitSeconds: 20 });
    expect(result.status).toBe('optimal');
    expect(model.lm.evaluate(model.strict, result.values!)).toBe(0);
    const selected = model.xs.filter(x => (model.lm.fixed[x.v] ?? result.values![x.v] ?? 0) > 0.5).map(({ doctorId, date, slotId }) => ({ doctorId, date, slotId }));
    expect(breaks(d, selected, id)).toEqual([]);
    // With date 1 present, the same alternatives complete a four-date run.
    const full = buildModel(ctx, [c(1, 'long'), ...fixed], new Set([date(2)]));
    const doctorAChoices = full.xs.filter(x => x.doctorId === 'j1' && x.date === date(2) && x.slotId.startsWith('long'));
    full.lm.addRow(doctorAChoices.map(x => ({ v: x.v, c: 1 })), '=', 1);
    const hit = await solver.solve(full.lm, full.strict, [], { timeLimitSeconds: 20 });
    expect(hit.status).toBe('optimal'); expect(full.lm.evaluate(full.strict, hit.values!)).toBe(300);
  });
  it.each(['maxConsecutiveLongShifts', 'maxConsecutiveDays'] as const)('%s charges 47 h but passes 48 h and 49 h after the last shift', async id => {
    const d = recoveryDept(id);
    const length = id === 'maxConsecutiveLongShifts' ? 4 : 7;
    const run = Array.from({ length }, (_, i) => c(i + 1, 'long'));
    const after = c(length + 2, 'short');
    const bad = breaks(d, [...run, after], id);
    expect(bad).toHaveLength(1);
    expect(bad[0]!.message).toContain(id === 'maxConsecutiveDays' ? 'last working day' : 'last long shift');
    expect(bad[0]!.message).toContain('47 h');
    const pinned = await generate({ department: d, month, pinned: [...run, after], regenerateFrom: date(31) });
    parity(pinned); expect(pinned.strictCost).toBe(300);
    for (const hour of ['18:00', '19:00']) {
      d.slots[1]!.hours.weekday.start = hour;
      expect(breaks(d, [...run, after], id)).toEqual([]);
      const r = await generate({ department: d, month, pinned: [...run, after], regenerateFrom: date(31) });
      parity(r); expect(r.strictCost).toBe(0);
    }
  });
  it('a next-date 11 h shift continues a long run; exactly 10 h does not', async () => {
    const d = recoveryDept('maxConsecutiveLongShifts');
    d.slots[1]!.hours.weekday.start = '07:00';
    const continuing = [1,2,3,4].map(n => c(n, 'long'));
    expect(breaks(d, continuing, 'maxConsecutiveLongShifts')).toEqual([]);
    const short = [1,2,3,4].map(n => c(n, 'long')).concat(c(5, 'short'), c(6, 'long'));
    expect(breaks(d, short, 'maxConsecutiveLongShifts')).toHaveLength(2);
    const r = await generate({ department: d, month, pinned: short, regenerateFrom: date(31) });
    parity(r); expect(r.strictCost).toBe(600);
  });
  it('working days continue across two Slots, but a weekdays gap starts recovery', async () => {
    const d = recoveryDept('maxConsecutiveDays');
    d.rules.maxConsecutiveDays.max = 6;
    d.slots[0]!.weekdays = [0, 1, 2, 3, 4, 5]; // Saturday 7 March interrupts the run.
    const run = [1,2,3,4,5,6].map(n => c(n, n % 2 ? 'long' : 'short'));
    expect(breaks(d, run, 'maxConsecutiveDays')).toEqual([]);
    const after = c(8, 'long');
    expect(breaks(d, [...run, after], 'maxConsecutiveDays')).toHaveLength(1);
    const r = await generate({ department: d, month, pinned: [...run, after], regenerateFrom: date(31) });
    parity(r); expect(r.strictCost).toBe(300);
  });
  it.each(['maxConsecutiveLongShifts', 'maxConsecutiveDays'] as const)('%s folds history continuation and run ends into fixed constants', async id => {
    const d = recoveryDept(id);
    const length = d.rules[id].max;
    const history = Array.from({ length }, (_, i) => ({ date: `2026-02-${29 - length + i}`, slotId: 'long', doctorId: 'j1' }));
    const ongoing = await generate({ department: d, month, history: history.slice(1), pinned: [c(1, 'long')], regenerateFrom: date(31) });
    parity(ongoing); expect(ongoing.strictCost).toBe(0);
    const ended = await generate({ department: d, month, history, pinned: [c(2, 'short')], regenerateFrom: date(31) });
    parity(ended); expect(ended.strictCost).toBe(300);
    expect(ended.breaks.find(b => b.ruleId === id)!.dates).toContain('2026-02-28');
  });
  it.each((['maxConsecutiveLongShifts', 'maxConsecutiveDays'] as const).flatMap(id => (['strict', 'soft', 'hard'] as const).map(strength => ({ id, strength }))))('prices $id recovery as $strength with model/validator parity, including pinned hard breaks', async ({ id, strength }) => {
    const d = recoveryDept(id, strength);
    const max = d.rules[id].max;
    const r = await generate({ department: d, month, pinned: Array.from({ length: max }, (_, i) => c(i + 1, 'long')).concat(c(max + 2, 'short')), regenerateFrom: date(31) });
    parity(r);
    expect(r.breaks.filter(b => b.ruleId === id)).toHaveLength(1);
    expect(r.breaks.find(b => b.ruleId === id)!.strength).toBe(strength);
    expect(r.strictCost).toBe(strength === 'strict' ? 300 : 0);
  });
});


describe('222a pack-applied Arabic recovery', () => {
  it('preserves Arabic labels and both digit families with England recovery enabled', async () => {
    const d = department({ doctors: juniors(1, { name: 'الطبيب أ ١۱', activeTo: date(6) }), slots: [slot('long', ['junior'], { name: 'المناوبة ٢۲', hours: { weekday: { start: '07:00', hours: 11 } } })] });
    d.rules = applyRulePackSettings(d.rules, rulePack('eng-tcs'));
    const pinned = [1, 2, 3, 4, 6].map(n => c(n, 'long'));
    const r = await generate({ department: d, month, pinned, regenerateFrom: date(31) });
    parity(r);
    const recovery = r.breaks.filter(b => b.ruleId === 'maxConsecutiveLongShifts');
    expect(recovery).toHaveLength(1);
    expect(recovery[0]!.message).toContain('الطبيب أ ١۱');
    expect(recovery[0]!.message).toContain('المناوبة ٢۲');
    expect(recovery[0]!.message).toContain('last long shift');
    expect(recovery[0]!.message).toContain('37 h');
    expect(r.calls).toEqual(pinned);
  });
});


describe('220a Round 2 N5 home run recovery', () => {
  const ids = ['maxConsecutiveLongShifts', 'maxConsecutiveDays'] as const;
  const cases = ids.flatMap(id => ['earlier', 'later', 'both'].map(home => ({ id, home })));
  function homeRun(id: typeof ids[number], home: string) {
    const d = dept();
    d.doctors = juniors(1, { name: 'Doctor A' });
    d.slots = [
      slot('long', ['junior'], { presence: home === 'earlier' || home === 'both' ? 'home' : 'inHouse', hours: { weekday: { start: '07:00', hours: 11 } } }),
      slot('after', ['junior'], { presence: home === 'later' || home === 'both' ? 'home' : 'inHouse', hours: { weekday: { start: '17:00', hours: 8 } } }),
    ];
    // 96 h becomes 48 h whenever either Call is home. R4 still needs the full run.
    Object.assign(d.rules[id], { strength: 'strict', weight: 300, restHoursAfter: 96, homeFactor: 0.5 });
    const max = d.rules[id].max;
    d.doctors[0]!.activeTo = date(max + 2);
    const run = Array.from({ length: max }, (_, i) => c(i + 1, 'long'));
    return { d, run, after: c(max + 2, 'after') };
  }
  it.each(cases)('$id scales required recovery with $home home presence at 47/48/49 h', ({ id, home }) => {
    const { d, run, after } = homeRun(id, home);
    for (const [start, rest, count] of [['17:00', 47, 1], ['18:00', 48, 0], ['19:00', 49, 0]] as const) {
      d.slots[1]!.hours.weekday.start = start;
      const costs = breaks(d, [...run, after], id);
      expect(costs).toHaveLength(count);
      const [candidate] = slotCandidates({ department: d, month, calls: run }, after.date, after.slotId);
      expect(candidate!.status).toBe(count ? 'would-break' : 'free');
      expect(candidate!.reasons).toHaveLength(count);
      if (count) {
        expect(costs[0]!.cost).toBe(300);
        expect(costs[0]!.message).toContain(`${rest} h rest`);
        expect(costs[0]!.message).toContain('minimum 48 h;');
        expect(costs[0]!.message).toContain('home');
        expect(candidate!.reasons[0]).toContain('minimum 48 h;');
      }
    }
    // Home scaling does not exempt in-house pairs, short runs, or continuing runs.
    for (const s of d.slots) s.presence = 'inHouse';
    expect(breaks(d, [...run, after], id)).toHaveLength(1);
    expect(breaks(d, [...run.slice(1), after], id)).toEqual([]);
    expect(breaks(d, [...run, c(run.length + 1, 'long')], id).filter(b => b.message.includes('last '))).toEqual([]);
  });
  it.each(cases)('$id optimiser parity preserves one-unit costs with $home home presence', async ({ id, home }) => {
    const { d, run, after } = homeRun(id, home);
    // Outside the scaled threshold but inside the unscaled threshold: an optimiser-only
    // factor removal must disagree with independent validation and fail this test.
    for (const [start, cost] of [['19:00', 0], ['17:00', 300]] as const) {
      d.slots[1]!.hours.weekday.start = start;
      const pinned = [...run, after];
      const out = await generate({ department: d, month, pinned, regenerateFrom: date(31) });
      parity(out);
      expect(out.calls).toEqual(pinned);
      expect(out.strictCost).toBe(cost);
      expect(validateRota({ department: d, month, calls: out.calls }).strictCost).toBe(out.stages.find(s => s.stage === 'strict')!.objective);
    }
    d.rules[id].homeFactor = 0;
    expect(breaks(d, [...run, after], id)).toEqual([]);
    const out = await generate({ department: d, month, pinned: [...run, after], regenerateFrom: date(31) });
    parity(out); expect(out.strictCost).toBe(0);
  });
  it('night home recovery stays after any run and keeps its existing message and parity', async () => {
    const d = dept(); d.doctors = juniors(1, { name: 'Doctor A', activeTo: date(3) });
    d.slots[0]!.presence = 'home';
    d.rules.maxConsecutiveNights = { strength: 'strict', weight: 300, max: 4, restHoursAfter: 48, homeFactor: 0.5 };
    const night = c(1); const after = c(3, 'day');
    for (const [start, count] of [['07:00', 1], ['08:00', 0], ['09:00', 0]] as const) {
      d.slots[1]!.hours.weekday.start = start;
      const costs = breaks(d, [night, after], 'maxConsecutiveNights');
      expect(costs).toHaveLength(count);
      if (count) expect(costs[0]!.message).toBe('Doctor A has 23 h rest between the last night of a run (Night on Sun 1 Mar) and Day on Tue 3 Mar (minimum 24 h; Night: home)');
      const out = await generate({ department: d, month, pinned: [night, after], regenerateFrom: date(31) });
      parity(out); expect(out.strictCost).toBe(count * 300);
    }
  });
});
