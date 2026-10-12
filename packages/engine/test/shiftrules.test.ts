/** Invented acceptance rotas, complete legacy bytes, and real-solver Strict parity. */
import { describe, expect, it } from 'vitest';
import { generate, whatWouldItTake } from '../src/generate';
import { validateRota } from '../src/validate';
import { checkStaffingDefaultGolden } from './make-staffing-default-golden.mjs';
import { department, juniors, slot } from './helpers';
import type { Call, Department, GenerateResult } from '../src/types';

const month='2026-03';
const c=(day:number,slotId='night',doctorId='j1'):Call=>({date:`2026-03-${String(day).padStart(2,'0')}`,slotId,doctorId});
function base():Department {
  const d=department({doctors:juniors(1,{activeTo:'2026-03-04'}),slots:[slot('night',['junior'],{hours:{weekday:{start:'20:00',hours:12}}}),slot('day',['junior'],{hours:{weekday:{start:'12:00',hours:8}}})]});
  for(const rule of Object.values(d.rules)) if('strength' in rule) rule.strength='off';
  return d;
}
function parity(r:GenerateResult){expect(r.status).toBe('optimal');expect(r.stages.every(s=>s.status==='optimal')).toBe(true);expect(r.stages.find(s=>s.stage==='strict')!.objective).toBeCloseTo(r.strictCost);expect(r.warnings.join()).not.toContain('Internal check failed');}

describe('216a acceptance scenarios',()=>{
  it('H: missing all eight rule keys reproduces the entire frozen default result/validation/LP golden',async()=>{
    await checkStaffingDefaultGolden(true);
  },60_000);
  it('directional quick return prices night to day at 28 h but not day to night',async()=>{
    const d=base();d.rules.noQuickReturn={strength:'strict',weight:300,hours:30};d.rules.minRest={strength:'strict',weight:300,hours:8};
    const r=await generate({department:d,month,pinned:[c(1),c(3,'day')],regenerateFrom:'2026-03-31'});parity(r);
    expect(r.breaks.filter(b=>b.ruleId==='noQuickReturn')).toHaveLength(1);expect(r.strictCost).toBe(300);
    expect(validateRota({department:d,month,calls:[c(1,'day'),c(3)]}).breaks.filter(b=>b.ruleId==='noQuickReturn')).toEqual([]);
  });
  it('post-call off and minimum rest are independent and each contributes its own unit',async()=>{
    const d=base();d.slots[1]!.hours.weekday.start='16:00';d.rules.postCallOff.strength='strict';d.rules.minRest={strength:'strict',weight:300,hours:8};
    const r=await generate({department:d,month,pinned:[c(1),c(2,'day')],regenerateFrom:'2026-03-31'});parity(r);expect(r.strictCost).toBe(300);expect(r.breaks.filter(b=>b.ruleId==='minRest')).toEqual([]);
    d.slots[1]!.hours.weekday.start='12:00';const both=await generate({department:d,month,pinned:[c(1),c(2,'day')],regenerateFrom:'2026-03-31'});parity(both);expect(both.strictCost).toBe(600);expect(both.breaks.filter(b=>['minRest','postCallOff'].includes(b.ruleId))).toHaveLength(2);
  });
  it('Q-call gap 3 coexists with daily day shifts and the looser pair wins',async()=>{
    const d=base();d.rules.callGap={strength:'strict',weight:200,minDays:1};d.slots[0]!.callGapMinDays=3;
    const r=await generate({department:d,month,pinned:[c(1),c(3)],regenerateFrom:'2026-03-31'});parity(r);expect(r.breaks.find(b=>b.ruleId==='callGap')!.message).toContain('Night');
    const mixed=await generate({department:d,month,pinned:[c(1),c(2,'day'),c(3,'day'),c(4)],regenerateFrom:'2026-03-31'});parity(mixed);expect(mixed.breaks.filter(b=>b.ruleId==='callGap')).toEqual([]);
  });
  it('rolling hours and maximum shift length use absolute hours with exact Strict pricing',async()=>{
    const d=base();d.rules.rollingHours={strength:'strict',weight:300,max:24,windowHours:72};d.rules.maxShiftLength.strength='strict';d.rules.maxContinuousHours.hours=10;
    const r=await generate({department:d,month,pinned:[c(1),c(2),c(3)],regenerateFrom:'2026-03-31'});parity(r);
    expect(r.breaks.filter(b=>b.ruleId==='maxShiftLength')).toHaveLength(3);expect(r.breaks.filter(b=>b.ruleId==='rollingHours')).toHaveLength(1);expect(r.strictCost).toBe(3*300+12*300);
  });
  it('Arabic-named shift department with caps and recovery generates without losing names or parity',async()=>{
    const d=base();d.doctors=juniors(3,{activeTo:'2026-03-07'});d.doctors[0]!.name='طبيب تجريبي ١';d.doctors[1]!.name='طبيب تجريبي ۲';d.slots=[d.slots[0]!];d.slots[0]!.name='ليل تجريبي';d.rules.maxConsecutiveNights={strength:'strict',weight:300,max:2,restHoursAfter:46};d.rules.dayOffPer7.strength='strict';
    const r=await generate({department:d,month});parity(r);expect(r.calls).toHaveLength(7);expect(r.strictCost).toBe(0);expect(r.fairness.map(f=>f.doctorName).join()).toContain('طبيب');
  });
  it('whatWouldItTake explains a displaced Hard-cap night and the extra Strict run cost',async()=>{
    const d=base();d.slots=[d.slots[0]!];d.doctors=juniors(1,{activeTo:'2026-03-05'});d.rules.maxConsecutiveNights={strength:'hard',weight:300,max:4};
    const current=[1,2,3,4].map(n=>c(n));
    const impossible=await whatWouldItTake({department:d,month,pinned:current},current,c(5).date,'night');expect(impossible.possible).toBe(false);expect(impossible.message).toContain('Hard rule');
    const swap=await whatWouldItTake({department:d,month},current,c(5).date,'night');expect(swap.possible).toBe(true);expect(swap.newlyEmpty.some(e=>e.slotId==='night'&&e.date<='2026-03-04')).toBe(true);
    d.rules.maxConsecutiveNights.strength='strict';const strict=await whatWouldItTake({department:d,month,pinned:current},current,c(5).date,'night');expect(strict.possible).toBe(true);expect(strict.addedBreaks.some(b=>b.ruleId==='maxConsecutiveNights')).toBe(true);expect(strict.message).toContain('nights');
  });
});
