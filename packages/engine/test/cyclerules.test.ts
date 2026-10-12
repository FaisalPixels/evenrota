/** Invented departments only: cycle enforcement and optimiser/validator parity. */
import { describe, expect, it } from 'vitest';
import { generate } from '../src/generate';
import { validateRota, slotCandidates } from '../src/validate';
import { RULES } from '../src/rules';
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

describe('cycle block fairness', () => {
  it('collapses totals and history only, retaining Call counts by Slot and weekend/holiday units', async () => {
    const { fairnessPlan, fairnessRows } = await import('../src/fairness');
    const d = cycleDepartment(); d.rules.fairness.carryOver = true; d.slots[0]!.cycle!.fairnessUnit = 'blocks';
    d.slots.push(slot('other', ['junior'], { hours: { weekday: { start: '08:00', hours: 12 } } }));
    d.holidays = [{ name: 'Invented holiday', from: '2026-04-02', to: '2026-04-02' }];
    const history = datesBetween('2026-03-29', '2026-03-31').map(date => call(date));
    const calls = [...datesBetween('2026-04-01', '2026-04-04').map(date => call(date)), ...datesBetween('2026-04-12', '2026-04-18').map(date => call(date)), call('2026-04-22', 'd0', 'other'), ...datesBetween('2026-04-05', '2026-04-11').map(date => call(date, 'd1')), ...datesBetween('2026-04-19', '2026-04-25').map(date => call(date, 'd1'))];
    const ctx = new MonthContext({ department: d, month: '2026-04', history });
    const rows = fairnessRows(ctx, fairnessPlan(ctx), calls);
    expect(rows[0]).toMatchObject({ total: 2, priorTotal: 1, holiday: 1, bySlot: { day: 11, other: 1 } });
    expect(rows[1]).toMatchObject({ total: 2, priorTotal: 0, bySlot: { day: 14 } });
  });
  it('composes expected block totals with 218a FTE and matches the fairness band objective', async () => {
    const d = cycleDepartment(7, 7, 3); d.slots[0]!.cycle!.fairnessUnit = 'blocks';
    d.doctors[0]!.contractedFraction = 0.5;
    d.rules.fairness = { ...d.rules.fairness, strength: 'soft', total: 10, weekend: 0, holiday: 0, carryOver: false };
    d.rules.cycleRest.strength = 'off'; d.rules.cycleRhythm.strength = 'off';
    const r = await generate({ department: d, month: '2026-04' }); parity(r);
    expect(r.fairness.reduce((n, row) => n + row.total, 0)).toBe(5);
    expect(r.fairness[0]!.targetTotal).toBe(1);
    expect(r.fairness[1]!.targetTotal).toBe(2); expect(r.fairness[2]!.targetTotal).toBe(2);
    const errors = r.fairness.map(row => Math.max(0, row.total - Math.ceil(row.targetTotal), Math.floor(row.targetTotal) - row.total));
    expect(r.stages.find(s => s.stage === 'soft')!.objective).toBeCloseTo(10 * (errors.reduce((a, b) => a + b, 0) + Math.max(...errors)), 6);
  });
  it('makes omitted calls-unit and explicit calls-unit generate identical schedules and LPs', async () => {
    const { createHighsSolver } = await import('../src/solver'); const { writeLP } = await import('../src/lp');
    const d = cycleDepartment();
    async function snapshot() {
      const lp: string[] = []; const real = createHighsSolver();
      const r = await generate({ department: d, month: '2026-04' }, { async solve(model, objective, rows, options) { lp.push(writeLP(model, objective, rows)); return { ...await real.solve(model, objective, rows, options), seconds: 0 }; } });
      parity(r); return { r, lp };
    }
    const before = await snapshot(); d.slots[0]!.cycle!.fairnessUnit = 'calls'; expect(await snapshot()).toEqual(before);
  });
});

describe('cycle setup conflicts and duty-rule interaction', () => {
  it.each(['maxConsecutiveDays', 'maxConsecutiveNights', 'maxConsecutiveLongShifts', 'rollingHours'] as const)('surfaces %s only when enforced', async id => {
    const { checkDepartment } = await import('../src/check');
    const d = cycleDepartment(); d.slots[0]!.hours.weekday = { start: '21:00', hours: 12 };
    d.rules[id].strength = 'strict';
    if (id === 'maxConsecutiveDays') d.rules[id].max = 6;
    expect(checkDepartment(d).some(p => p.includes('cycle') && p.includes(RULES[id].title))).toBe(true);
    d.rules[id].strength = 'hard'; expect(checkDepartment(d).some(p => p.includes(RULES[id].title))).toBe(true);
    d.rules[id].strength = 'soft'; expect(checkDepartment(d)).toEqual([]);
    d.rules[id].strength = 'off'; expect(checkDepartment(d)).toEqual([]);
    if (id === 'maxConsecutiveDays') { d.rules[id].strength = 'strict'; d.rules[id].max = 7; expect(checkDepartment(d)).toEqual([]); }
    delete d.slots[0]!.cycle; d.rules[id].strength = 'strict'; expect(checkDepartment(d)).toEqual([]);
  });
  it('never exempts a cycle from night caps or recovery after its last night', async () => {
    const d = cycleDepartment(); d.slots[0]!.hours.weekday = { start: '21:00', hours: 10 };
    d.rules.maxConsecutiveNights = { strength: 'strict', weight: 300, max: 4, restHoursAfter: 46 };
    d.rules.cycleRest.strength = 'off'; d.rules.cycleRhythm.strength = 'off';
    const r = await generate({ department: d, month: '2026-04', pinned: datesBetween('2026-04-05', '2026-04-11').map(date => call(date)) }); parity(r);
    expect(r.breaks.some(b => b.ruleId === 'maxConsecutiveNights')).toBe(true);
    const edited = validateRota({ department: d, month: '2026-04', calls: [...datesBetween('2026-04-05', '2026-04-11').map(date => call(date)), call('2026-04-13')] });
    expect(edited.breaks.some(b => b.ruleId === 'maxConsecutiveNights' && b.message.includes('last night of a run') && b.message.includes('minimum 46 h'))).toBe(true);
  });
  it('keeps Arabic names and digit families intact in cycle break messages', () => {
    const d = cycleDepartment(); d.doctors[0]!.name = 'طبيب أ ١۲'; d.slots[0]!.name = 'وردية ٣۴';
    const r = validateRota({ department: d, month: '2026-04', calls: [call('2026-04-01'), call('2026-04-06')] });
    expect(r.breaks.find(b => b.ruleId === 'cycleRest')!.message).toContain('طبيب أ ١۲');
    expect(r.breaks.find(b => b.ruleId === 'cycleRest')!.message).toContain('وردية ٣۴');
  });
});

describe('each cycle-rule row independently', () => {
  it.each(['off', 'soft', 'strict', 'hard'] as Strength[])('keeps cycleRest objective parity at %s on an unavoidable pinned conflict', async strength => {
    const d = cycleDepartment(7, 7, 3); d.rules.cycleRest.strength = strength; d.rules.cycleBlock.strength = 'off'; d.rules.cycleRhythm.strength = 'off';
    const r = await generate({ department: d, month: '2026-04', pinned: [call('2026-04-01'), call('2026-04-06')] }); parity(r);
    const breaks = r.breaks.filter(b => b.ruleId === 'cycleRest');
    if (strength === 'off') expect(breaks).toEqual([]); else expect(breaks.length).toBeGreaterThan(0);
    if (strength === 'soft') expect(r.stages.find(s => s.stage === 'soft')!.objective).toBeCloseTo(r.softCost, 6);
  });
  it.each(['off', 'soft', 'strict', 'hard'] as Strength[])('keeps cycleBlock objective parity at %s on a pinned split', async strength => {
    const d = cycleDepartment(7, 7, 3); d.rules.cycleBlock.strength = strength; d.rules.cycleRest.strength = 'off'; d.rules.cycleRhythm.strength = 'off';
    const r = await generate({ department: d, month: '2026-04', pinned: [call('2026-04-01'), call('2026-04-02', 'd1')] }); parity(r);
    const breaks = r.breaks.filter(b => b.ruleId === 'cycleBlock');
    if (strength === 'off') expect(breaks).toEqual([]); else expect(breaks.length).toBeGreaterThan(0);
    if (strength === 'soft') expect(r.stages.find(s => s.stage === 'soft')!.objective).toBeCloseTo(r.softCost, 6);
  });
  it('names the cycle line and rest rule for a blocked empty-date candidate', () => {
    const d = cycleDepartment(); d.rules.cycleRest.strength = 'hard';
    const notes = slotCandidates({ department: d, month: '2026-04', calls: [call('2026-04-01')] }, '2026-04-06', 'day');
    expect(notes.find(p => p.doctorId === 'd0')).toMatchObject({ status: 'blocked' });
    expect(notes.find(p => p.doctorId === 'd0')!.reasons.join()).toContain('Cycle rest');
    expect(notes.find(p => p.doctorId === 'd0')!.reasons.join()).toContain('line 1');
  });
});

describe('cycle empty-date explanations', () => {
  it.each(['cycleBlock', 'cycleRhythm'] as const)('names %s and the line for a Hard membership conflict', id => {
    const d = cycleDepartment(); d.rules.cycleBlock.strength = 'off'; d.rules.cycleRest.strength = 'off'; d.rules.cycleRhythm.strength = 'off'; d.rules[id].strength = 'hard';
    const date = id === 'cycleBlock' ? '2026-04-02' : '2026-04-15';
    const notes = slotCandidates({ department: d, month: '2026-04', calls: [call('2026-04-01')] }, date, 'day');
    const note = notes.find(n => n.doctorId === 'd1')!;
    expect(note.status).toBe('blocked'); expect(note.reasons.join()).toContain('line 1');
    expect(note.reasons.join()).toContain(id === 'cycleBlock' ? 'Cycle Block' : 'Cycle rhythm');
  });
});

describe('partial cross-month block membership', () => {
  it('connects the last known historical holder even if boundary history dates are missing', async () => {
    const d = cycleDepartment(7, 7, 3); d.rules.cycleRest.strength = 'off'; d.rules.cycleRhythm.strength = 'off';
    const r = await generate({ department: d, month: '2026-04', history: [call('2026-03-29')], pinned: [call('2026-04-01', 'd1')] }); parity(r);
    expect(r.breaks.find(b => b.ruleId === 'cycleBlock')).toMatchObject({ cost: 600 });
    expect(r.strictCost).toBe(600);
  });
});
