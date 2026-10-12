/** Invented cycle setup and pure anchored-grid proofs (219a). */
import { describe, expect, it } from 'vitest';
import { checkDepartment } from '../src/check';
import { defaultRuleSettings, RULES } from '../src/rules';
import { department, juniors, slot } from './helpers';
import type { CycleSettings } from '../src/types';

const cycle: CycleSettings = { anchorDate: '2026-03-29', onDays: 7, offDays: 7 };
const setup = (value: unknown = cycle, extra = {}) => department({
  doctors: juniors(2).map((d, i) => ({ ...d, name: `Doctor ${String.fromCharCode(65 + i)}` })),
  slots: [slot('day', ['junior'], { ...extra, cycle: value as CycleSettings, hours: { weekday: { start: '08:00', hours: 12 } } })],
});

describe('219a cycle setup', () => {
  it('adds the three inert-by-presence defaults and non-structural catalogue entries', () => {
    const rules = defaultRuleSettings();
    expect(rules.cycleBlock).toEqual({ strength: 'strict', weight: 300 });
    expect(rules.cycleRest).toEqual({ strength: 'strict', weight: 300 });
    expect(rules.cycleRhythm).toEqual({ strength: 'soft', weight: 60 });
    for (const id of ['cycleBlock', 'cycleRest', 'cycleRhythm'] as const) expect(RULES[id].structural).toBe(false);
    expect(checkDepartment(setup())).toEqual([]);
  });
  it.each([0, -1, 1.5, Infinity, NaN, '7'])('refuses invalid onDays %s', (onDays) => {
    expect(checkDepartment(setup({ ...cycle, onDays })).join()).toContain('onDays');
  });
  it.each([0, -1, 1.5, Infinity, NaN, '7'])('refuses invalid offDays %s', (offDays) => {
    expect(checkDepartment(setup({ ...cycle, offDays })).join()).toContain('offDays');
  });
  it('refuses non-dates and non-tiling patterns instead of supporting a partial line', () => {
    expect(checkDepartment(setup({ ...cycle, anchorDate: '2026-02-30' })).join()).toContain('anchor');
    expect(checkDepartment(setup({ ...cycle, onDays: 4, offDays: 3 })).join()).toContain('whole lines');
  });
  it.each([
    [{ doctorId: 'unknown', line: 0 }],
    [{ doctorId: 'j1', line: -1 }],
    [{ doctorId: 'j1', line: 2 }],
    [{ doctorId: 'j1', line: 0.5 }],
    [{ doctorId: 'j1', line: 0 }, { doctorId: 'j1', line: 1 }],
  ])('refuses invalid phases %j', (...phases) => {
    expect(checkDepartment(setup({ ...cycle, phases })).join()).toContain('phase');
  });
  it('refuses malformed cycles and unsupported fairness units', () => {
    for (const bad of [null, [], 'cycle', {}, { ...cycle, phases: {} }, { ...cycle, fairnessUnit: 'hours' }]) {
      expect(checkDepartment(setup(bad)).join()).toContain('cycle');
    }
  });
  it('refuses Night Float plus cycle and restores the old path when cycle is removed', () => {
    expect(checkDepartment(setup(cycle, { nightFloat: {} })).join()).toContain('Night Float');
    const d = setup(); delete d.slots[0]!.cycle;
    expect(checkDepartment(d)).toEqual([]);
  });
});

describe('219a pure cycle grid', () => {
  it('keeps the anchor across a month boundary, including negative repetition indices', async () => {
    const { cycleSegmentAt } = await import('../src/cycles');
    expect(cycleSegmentAt(cycle, '2026-04-01')).toMatchObject({ start: '2026-03-29', end: '2026-04-04', line: 0, repetition: 0 });
    expect(cycleSegmentAt(cycle, '2026-03-28')).toMatchObject({ start: '2026-03-22', end: '2026-03-28', line: 1, repetition: -1 });
    expect(cycleSegmentAt(cycle, '2026-04-12')).toMatchObject({ start: '2026-04-12', line: 0, repetition: 1 });
  });
  it('enumerates whole calendar segments instead of restarting at either span edge', async () => {
    const { cycleGrid } = await import('../src/cycles');
    const grid = cycleGrid(cycle, '2026-04-01', '2026-04-12');
    expect(grid.map(s => s.start)).toEqual(['2026-03-29', '2026-04-05', '2026-04-12']);
    expect(grid.every(s => s.dates.length === 7)).toBe(true);
    expect(cycleGrid(cycle, '2026-04-02', '2026-04-01')).toEqual([]);
  });
  it('allows only the phased line, leaves unphased doctors eligible, and clears to all lines', async () => {
    const { cyclePhaseAllows } = await import('../src/cycles');
    const s = setup({ ...cycle, phases: [{ doctorId: 'j1', line: 0 }] }).slots[0]!;
    expect(cyclePhaseAllows(s, 'j1', '2026-04-01')).toBe(true);
    expect(cyclePhaseAllows(s, 'j1', '2026-04-05')).toBe(false);
    expect(cyclePhaseAllows(s, 'j2', '2026-04-05')).toBe(true);
    s.cycle!.phases = [];
    expect(cyclePhaseAllows(s, 'j1', '2026-04-05')).toBe(true);
    delete s.cycle;
    expect(cyclePhaseAllows(s, 'j1', '2026-04-05')).toBe(true);
  });
  it('counts each held segment once, while ordinary Calls and default calls units stay individual', async () => {
    const { cycleTotalUnits } = await import('../src/cycles');
    const s = setup({ ...cycle, fairnessUnit: 'blocks' }).slots[0]!;
    const other = slot('other', ['junior']);
    const calls = ['2026-04-01', '2026-04-02', '2026-04-12'].map(date => ({ date, slotId: s.id, doctorId: 'j1' }));
    calls.push({ date: '2026-04-20', slotId: other.id, doctorId: 'j1' });
    expect(cycleTotalUnits([s, other], calls)).toBe(3);
    s.cycle!.fairnessUnit = 'calls';
    expect(cycleTotalUnits([s, other], calls)).toBe(4);
  });
});

describe('219a context continuity', () => {
  it('keeps 56-day history only with a configured cycle', async () => {
    const { MonthContext } = await import('../src/context');
    const d = setup({ anchorDate: '2026-03-01', onDays: 7, offDays: 49 });
    const input = { department: d, month: '2026-05', history: [{ doctorId: 'j1', slotId: 'day', date: '2026-03-07' }] };
    expect(new MonthContext(input).recentHistory).toEqual(input.history);
    delete d.slots[0]!.cycle;
    expect(new MonthContext(input).recentHistory).toEqual([]);
  });
  it('keeps whole anchor segments and filters only the running dates', async () => {
    const { MonthContext } = await import('../src/context');
    const d = setup(); d.slots[0]!.weekdays = [1, 2, 3, 4, 5];
    const ctx = new MonthContext({ department: d, month: '2026-04' });
    const segments = ctx.cycleSegments(d.slots[0]!);
    expect(segments.find(s => s.start === '2026-03-29')).toMatchObject({ end: '2026-04-04', line: 0, dates: ['2026-03-30', '2026-03-31', '2026-04-01', '2026-04-02', '2026-04-03'] });
    expect(segments.some(s => s.start === '2026-03-15')).toBe(true);
    delete d.slots[0]!.cycle;
    expect(ctx.cycleSegments(d.slots[0]!)).toEqual([]);
  });
});
