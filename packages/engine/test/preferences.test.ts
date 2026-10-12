import { describe, expect, it } from 'vitest';
import { checkDepartment } from '../src/check';
import { department, juniors, slot } from './helpers';
import { dmcGeneralSurgery } from './fixtures/dmc-gs';
import type { Slot } from '../src/types';

const withCode = (code: string): Slot => slot('day', ['junior'], { code } as Partial<Slot>);
describe('217a Slot codes', () => {
  it('rejects empty, untrimmed, long and non-letter/digit codes', () => {
    for (const code of ['', ' ', ' D', 'DAYXX', 'D/N', 'D!']) {
      expect(checkDepartment(department({ slots: [withCode(code)] })).join()).toMatch(/code/i);
    }
  });
  it('rejects duplicates after case and both Arabic digit folds', () => {
    for (const [a,b] of [['N1','n1'], ['و١','و۱'], ['و1','و١']]) {
      expect(checkDepartment(department({ slots: [withCode(a!), slot('other', ['junior'], { code: b } as Partial<Slot>)] })).join()).toMatch(/code/i);
    }
  });
  it('accepts Arabic and short codes and leaves legacy departments unchanged', () => {
    const d = department({ doctors: juniors(2), slots: [slot('day', ['junior'])] });
    expect(checkDepartment(d)).toEqual([]);
    expect(JSON.stringify(d)).not.toContain('"code"');
    for (const code of ['D', 'N1', 'و', 'و١', 'و۱']) expect(checkDepartment({ ...d, slots: [withCode(code)] })).toEqual([]);
    const encoded = JSON.stringify({ ...d, slots: [withCode('و۱')] });
    expect(JSON.parse(encoded).slots[0].code).toBe('و۱');
  });
});

import { MonthContext } from '../src/context';
import { callCosts } from '../src/evaluate';
import { generate } from '../src/generate';
import { validateRota, slotCandidates } from '../src/validate';
import { buildModel } from '../src/model';
import { writeLP } from '../src/lp';
import type { Call, Preference, Strength } from '../src/types';
const month = '2026-04';
const call = (day: number, slotId = 'night', doctorId = 'j1'): Call => ({ date: `2026-04-${String(day).padStart(2,'0')}`, slotId, doctorId });
const pref = (kind: 'want-slot' | 'avoid-slot', slotId = 'night', weight = 1): Preference => ({ kind, doctorId: 'j1', slotId, weight } as Preference);
function base(strength: Strength = 'soft') {
  const d = department({ doctors: juniors(2, { activeTo: '2026-04-03' }), slots: [slot('day',['junior'],{ hours:{weekday:{start:'07:00',hours:8}} }),slot('night',['junior'],{code:'ن',hours:{weekday:{start:'20:00',hours:8}}} as Partial<Slot>)] });
  for (const r of Object.values(d.rules)) if ('strength' in r) r.strength = 'off';
  d.rules.preferences = { strength, weight: 8 };
  return d;
}
describe('217a per-Slot preferences', () => {
  it('prices each matching avoid-slot Call with its weight, no other Slot', () => {
    const d = base(); const preferences = [pref('avoid-slot','night',3)];
    const ctx = new MonthContext({ department:d, month, preferences });
    expect(callCosts(ctx,d.doctors[0]!,call(1).date,d.slots[1]!)).toEqual([{ruleId:'preferences',units:3,message:expect.stringContaining('Night (ن)')}]);
    expect(callCosts(ctx,d.doctors[0]!,call(1).date,d.slots[0]!)).toEqual([]);
    expect(validateRota({department:d,month,preferences,calls:[call(1),call(2),call(3,'day')]}).softCost).toBe(48);
  });
  it('wants one Call all month, not one per day; history or another Slot does not satisfy it', () => {
    const d=base();const preferences=[pref('want-slot','night',2)];
    for (const calls of [[],[call(1,'day')]]) {
      const r=validateRota({department:d,month,preferences,calls,history:[{...call(1),date:'2026-03-31'}]});
      expect(r.softCost).toBe(16);expect(r.breaks.filter(b=>b.ruleId==='preferences')).toHaveLength(1);
      expect(r.breaks.find(b=>b.ruleId==='preferences')!.slotIds).toEqual(['night']);
      expect(r.breaks.find(b=>b.ruleId==='preferences')!.message).toContain('Night (ن)');
    }
    for(const calls of [[call(1)],[call(1),call(2)]]) expect(validateRota({department:d,month,preferences,calls}).softCost).toBe(0);
  });
  it.each(['off','soft','strict'] as const)('keeps model/validator parity at %s for absent, fixed, history, and impossible wants',async strength=>{
    for(const pinned of [[],[call(1)],[call(1,'day')]]) for(const preferences of [[pref('want-slot')],[pref('avoid-slot','night',3)],[pref('want-slot'),pref('avoid-slot','night',3)]]) {
      const d=base(strength);
      const r=await generate({department:d,month,preferences,pinned,regenerateFrom:'2026-04-30',history:[{...call(1),date:'2026-03-31'}]});
      expect(r.status).toBe('optimal');expect(r.stages.every(s=>s.status==='optimal')).toBe(true);
      expect(r.stages.find(s=>s.stage==='strict')!.objective).toBeCloseTo(r.strictCost);
      expect(r.stages.find(s=>s.stage==='soft')!.objective).toBeCloseTo(r.softCost);
      expect(r.warnings.join()).not.toContain('Internal check failed');
    }
  });
  it('optimises live Strict wants and avoids without buying them with Soft rewards', async () => {
    const d=base('strict');d.rules.weekendBlock={strength:'soft',weight:1_000_000};
    const preferences=[pref('want-slot'),pref('avoid-slot','day',3)];
    const r=await generate({department:d,month,preferences});
    expect(r.strictCost).toBe(0);expect(r.calls.some(c=>c.doctorId==='j1'&&c.slotId==='night')).toBe(true);
    expect(r.calls.some(c=>c.doctorId==='j1'&&c.slotId==='day')).toBe(false);
    expect(r.stages.find(s=>s.stage==='strict')!.objective).toBe(r.strictCost);
  });
  it('removal and Off restore exact model bytes; code plus avoid differs only by the priced preference', () => {
    const d=base();d.slots[1]!.code=undefined;
    const build=(preferences?:Preference[])=>buildModel(new MonthContext({department:d,month,preferences}),[],new Set([call(1).date]));
    const before=build();d.slots[1]!.code='ن';const after=build([pref('avoid-slot','night',2)]);
    expect(after.lm).toEqual(before.lm);expect(after.xs).toEqual(before.xs);expect(after.strict).toEqual(before.strict);
    expect(after.soft).toEqual([{v:after.xs.find(x=>x.slotId==='night'&&x.doctorId==='j1')!.v,c:16}]);
    expect(build()).toEqual(before);
    // The literal frozen-golden department: code-only is inert; avoid adds only its price.
    const golden = dmcGeneralSurgery();
    const goldenModel = (preferences?: Preference[]) => {
      const ctx = new MonthContext({ department: golden, month, preferences });
      return buildModel(ctx, [], new Set(ctx.dates), { seed: 1 });
    };
    const frozen = goldenModel();
    const codedSlot = golden.slots[0]!;
    const doctorId = golden.doctors[0]!.id;
    codedSlot.code = 'D';
    const priced = goldenModel([{ kind: 'avoid-slot', doctorId, slotId: codedSlot.id }]);
    expect(priced.lm).toEqual(frozen.lm);
    expect(priced.xs).toEqual(frozen.xs);
    expect(priced.cover).toEqual(frozen.cover);
    expect(priced.strict).toEqual(frozen.strict);
    const coefficients = (terms: typeof frozen.soft) => {
      const out = new Map<number, number>();
      for (const term of terms) out.set(term.v, (out.get(term.v) ?? 0) + term.c);
      return out;
    };
    const expected = coefficients(frozen.soft);
    const matches = priced.xs.filter(x => x.doctorId === doctorId && x.slotId === codedSlot.id);
    expect(matches).not.toHaveLength(0);
    for (const x of matches) expected.set(x.v, (expected.get(x.v) ?? 0) + golden.rules.preferences.weight);
    expect(coefficients(priced.soft)).toEqual(expected);
    const codeOnly = goldenModel();
    for (const objective of ['cover','strict','soft'] as const) expect(writeLP(codeOnly.lm,codeOnly[objective])).toBe(writeLP(frozen.lm,frozen[objective]));
    d.rules.preferences.strength='off';const off=build([pref('want-slot'),pref('avoid-slot')]);
    for(const objective of ['cover','strict','soft'] as const) expect(writeLP(off.lm,off[objective])).toBe(writeLP(before.lm,before[objective]));
  });
  it('candidate reasons name the avoided Slot and requested Slot without calling a wish a break', () => {
    const d=base('strict');
    const avoid=slotCandidates({department:d,month,calls:[],preferences:[pref('avoid-slot')]},call(1).date,'night').find(n=>n.doctorId==='j1')!;
    expect(avoid.reasons.join()).toContain('Night (ن)');expect(avoid.status).toBe('would-break');
    const want=slotCandidates({department:d,month,calls:[],preferences:[pref('want-slot')]},call(1).date,'night').find(n=>n.doctorId==='j1')!;
    expect(want.reasons.join()).toContain('Night (ن)');expect(want.status).toBe('free');
  });
});
