import { describe, expect, it } from 'vitest';
import { MonthContext } from '../src/context';
import { validateRota } from '../src/validate';
import { generate } from '../src/generate';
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
