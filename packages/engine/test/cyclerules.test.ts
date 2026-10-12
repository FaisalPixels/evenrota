/** Invented departments only: cycle enforcement and optimiser/validator parity. */
import { describe, expect, it } from 'vitest';
import { generate } from '../src/generate';
import { validateRota, slotCandidates } from '../src/validate';
import { MonthContext } from '../src/context';
import { buildModel } from '../src/model';
import { addDays, datesBetween } from '../src/dates';
import type { Call, GenerateResult, Strength } from '../src/types';
import { department, doctor, slot } from './helpers';

export function cycleDepartment(onDays = 7, offDays = 7, n = 2) {
  const d = department({
    doctors: Array.from({ length: n }, (_, i) => doctor(`d${i}`, 'junior', { name: `Doctor ${String.fromCharCode(65 + i)}` })),
    slots: [slot('day', ['junior'], { name: 'Day Hospitalist', hours: { weekday: { start: '08:00', hours: 12 } }, cycle: { anchorDate: '2026-03-29', onDays, offDays } })],
  });
  for (const id of ['callGap', 'orDay', 'maxCallsPerMonth', 'maxWeekendsPerMonth'] as const) d.rules[id].strength = 'off';
  d.rules.fairness.strength = 'off';
  return d;
}
const call = (date: string, doctorId = 'd0', slotId = 'day'): Call => ({ date, doctorId, slotId });
function parity(r: GenerateResult) {
  expect(r.status).toBe('optimal');
  expect(r.stages.every(s => s.status === 'optimal')).toBe(true);
  expect(r.warnings.some(w => w.includes('Internal check failed'))).toBe(false);
  expect(r.strictCost).toBeCloseTo(r.stages.find(s => s.stage === 'strict')!.objective, 6);
}

describe('cycle model and validator', () => {
  it('keeps each 7-day segment and alternates with the same-line return', async () => {
    const d = cycleDepartment();
    const r = await generate({ department: d, month: '2026-04' }); parity(r);
    expect(r.empty).toEqual([]); expect(r.breaks).toEqual([]);
    const ctx = new MonthContext({ department: d, month: '2026-04' });
    for (const s of ctx.cycleSegments(d.slots[0]!).filter(s => s.dates.some(date => ctx.inMonth(date)))) {
      expect(new Set(r.calls.filter(c => s.dates.includes(c.date)).map(c => c.doctorId)).size).toBe(1);
    }
    expect(r.calls.find(c => c.date === '2026-04-01')!.doctorId).toBe(r.calls.find(c => c.date === '2026-04-15')!.doctorId);
    expect(r.calls.find(c => c.date === '2026-04-01')!.doctorId).not.toBe(r.calls.find(c => c.date === '2026-04-08')!.doctorId);
  });
  it.each(['off', 'soft', 'strict', 'hard'] as Strength[])('prices rhythm at %s with Strict parity', async strength => {
    const d = cycleDepartment(1, 3, 4); d.rules.cycleRhythm.strength = strength;
    const r = await generate({ department: d, month: '2026-04', pinned: [call('2026-04-01'), call('2026-04-05', 'd1')] }); parity(r);
    const breaks = r.breaks.filter(b => b.ruleId === 'cycleRhythm');
    if (strength === 'off') expect(breaks).toEqual([]);
    else expect(breaks.length).toBeGreaterThan(0);
    if (strength !== 'off') expect(breaks.some(b => b.message.includes('2026-04-01') && b.message.includes('2026-04-05'))).toBe(true);
  });
  it('honours Q4 hard pins and leaves unphased doctors available on every line', async () => {
    const d = cycleDepartment(1, 3, 4); d.slots[0]!.cycle!.phases = d.doctors.map((p, line) => ({ doctorId: p.id, line }));
    d.rules.cycleRhythm.strength = 'hard'; d.rules.callGap.strength = 'hard'; d.slots[0]!.callGapMinDays = 1;
    const r = await generate({ department: d, month: '2026-04' }); parity(r); expect(r.empty).toEqual([]); expect(r.breaks).toEqual([]);
    for (const c of r.calls) expect(c.doctorId).toBe(`d${((Date.parse(c.date) - Date.parse('2026-03-29')) / 86400000) % 4}`);
    d.slots[0]!.cycle!.phases = [{ doctorId: 'd0', line: 0 }];
    const ctx = new MonthContext({ department: d, month: '2026-04' }); const m = buildModel(ctx, [], new Set(ctx.dates));
    expect(m.xs.some(x => x.doctorId === 'd0' && x.date === '2026-04-01')).toBe(false);
    expect(m.xs.filter(x => x.doctorId === 'd1').length).toBe(30);
    expect(slotCandidates({ department: d, month: '2026-04', calls: [] }, '2026-04-01', 'day').find(p => p.doctorId === 'd0')).toMatchObject({ status: 'blocked' });
  });
  it('reports a leave-day split naming both holders and keeps cover before Strict continuity', async () => {
    const d = cycleDepartment();
    const r = await generate({ department: d, month: '2026-04', pinned: [call('2026-04-05')], leaves: [{ doctorId: 'd0', from: '2026-04-08', to: '2026-04-08' }] }); parity(r);
    expect(r.empty).toEqual([]);
    const b = r.breaks.find(b => b.ruleId === 'cycleBlock'); expect(b).toBeDefined();
    expect(b!.message).toContain('Doctor A'); expect(b!.message).toContain('Doctor B');
  });
  it('reads last-month rest across every Slot and returns to the same line', async () => {
    const d = cycleDepartment(7, 7, 3); d.slots[0]!.cycle!.anchorDate = '2026-04-27';
    d.slots.push(slot('other', ['junior'], { name: 'Other Call', hours: { weekday: { start: '08:00', hours: 12 } } }));
    const history = datesBetween('2026-04-27', '2026-04-30').map(date => call(date));
    const r = await generate({ department: d, month: '2026-05', history }); parity(r);
    expect(r.calls.filter(c => c.slotId === 'day' && c.date <= '2026-05-03').every(c => c.doctorId === 'd0')).toBe(true);
    expect(r.calls.filter(c => c.doctorId === 'd0' && c.date >= '2026-05-04' && c.date <= '2026-05-10')).toEqual([]);
    expect(r.calls.find(c => c.slotId === 'day' && c.date === '2026-05-11')!.doctorId).toBe('d0');
  });
  it('reads a partial old segment for 56-day rhythm and rest continuity', async () => {
    const d = cycleDepartment(7, 49, 8); d.slots[0]!.cycle!.anchorDate = '2026-03-01'; d.rules.cycleRhythm.strength = 'hard';
    const history = [call('2026-03-07')];
    const r = await generate({ department: d, month: '2026-05', history }); parity(r);
    expect(r.calls.filter(c => c.date <= '2026-05-02').every(c => c.doctorId === 'd0')).toBe(true);
    expect(r.calls.filter(c => c.date >= '2026-05-03' && c.doctorId === 'd0')).toEqual([]);
  });
  it('never restarts Q6 across April, May and June', async () => {
    const d = cycleDepartment(1, 5, 6); d.rules.cycleRhythm.strength = 'hard';
    let history: Call[] = [call('2026-03-29')];
    for (const month of ['2026-04', '2026-05', '2026-06']) {
      const r = await generate({ department: d, month, history }); parity(r); expect(r.empty).toEqual([]);
      const own = [...history, ...r.calls].filter(c => c.doctorId === 'd0');
      for (let i = 1; i < own.length; i++) expect(own[i]!.date).toBe(addDays(own[i - 1]!.date, 6));
      history = [...history, ...r.calls];
    }
  });
  it('checks a manually edited rest break even when the holder missed the last running date', () => {
    const d = cycleDepartment(); d.slots[0]!.weekdays = [1, 2, 3, 4, 5];
    const r = validateRota({ department: d, month: '2026-04', calls: [call('2026-04-01'), call('2026-04-06')] });
    expect(r.breaks.some(b => b.ruleId === 'cycleRest')).toBe(true);
  });
  it('keeps staffing-count teams throughout each on-segment', async () => {
    const d = cycleDepartment(7, 7, 4); d.slots[0]!.count = { weekday: 2 }; d.slots[0]!.cycle!.phases = d.doctors.map((p, i) => ({ doctorId: p.id, line: Math.floor(i / 2) }));
    const r = await generate({ department: d, month: '2026-04' }); parity(r); expect(r.calls).toHaveLength(60); expect(r.breaks).toEqual([]);
  });
});
