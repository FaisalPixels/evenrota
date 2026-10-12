import { describe, expect, it } from 'vitest';
import { MonthContext } from '../src/context';
import { fairnessPlan, fairnessRows, measuresOf } from '../src/fairness';
import { department, juniors, slot } from './helpers';
import type { Call, Department } from '../src/types';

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
