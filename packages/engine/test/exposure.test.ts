import { describe, expect, it } from 'vitest';
import { MonthContext } from '../src/context';
import { eligibleDays, qualifiesFor, burdenClassOf } from '../src/exposure';
import { checkDepartment } from '../src/check';
import { department, juniors, slot } from './helpers';

describe('221a eligibility and clock attribution', () => {
  const setup = () => department({ doctors: juniors(1).map(d => ({ ...d, name: 'Doctor A' })), slots: [slot('day', ['junior'], { hours: { weekday: { start: '08:00', hours: 10 } } }), slot('night', ['junior'], { hours: { weekday: { start: '20:00', hours: 12 } }, burdenClass: 'hot', presence: 'home', tier: 'backup' })] });
  it('uses end clock time, inclusive threshold, overnight derivation and 220 helpers', () => {
    const d = setup(); d.lateFinishAfter = '18:00';
    const ctx = new MonthContext({ department: d, month: '2026-04' });
    expect(qualifiesFor(ctx, d.slots[0]!, '2026-04-01', 'lateFinish')).toBe(true);
    expect(qualifiesFor(ctx, d.slots[1]!, '2026-04-01', 'lateFinish')).toBe(false);
    for (const m of ['night', 'home', 'backup', 'burden:hot'] as const) expect(qualifiesFor(ctx, d.slots[1]!, '2026-04-01', m)).toBe(true);
    expect(qualifiesFor(ctx, d.slots[0]!, '2026-04-01', 'night')).toBe(false);
    delete d.lateFinishAfter;
    expect(qualifiesFor(new MonthContext({ department: d, month: '2026-04' }), d.slots[0]!, '2026-04-01', 'lateFinish')).toBe(false);
  });
  it('excludes Leave, approved Day-off and Holidays from new exposure', () => {
    const d = setup(); d.holidays = [{ name: 'Invented day', from: '2026-04-03', to: '2026-04-03' }];
    const ctx = new MonthContext({ department: d, month: '2026-04', leaves: [{ doctorId: 'j1', from: '2026-04-01', to: '2026-04-01' }], dayOffRequests: [{ doctorId: 'j1', date: '2026-04-02', status: 'approved' }, { doctorId: 'j1', date: '2026-04-04', status: 'pending' }] });
    expect(eligibleDays(ctx, d.doctors[0]!, 'night')).toBe(27);
    d.doctors[0]!.exception = { excludedSlotIds: ['night'] };
    expect(eligibleDays(ctx, d.doctors[0]!, 'night')).toBe(0);
    expect(ctx.availableDays(d.doctors[0]!, ctx.dates)).toBe(28);
  });
  it('requires a running counting eligible Slot, including cycle phase and blocked weekdays', () => {
    const d = setup(); d.slots[1]!.countsAsCall = false;
    const ctx = new MonthContext({ department: d, month: '2026-04' });
    expect(eligibleDays(ctx, d.doctors[0]!, 'night')).toBe(0);
    expect(burdenClassOf({ ...d.slots[1]!, burdenClass: '  ' })).toBeUndefined();
    expect(burdenClassOf({ ...d.slots[1]!, burdenClass: ' IR ' })).toBe(' IR ');
  });
  it('reports malformed shapes and inert unknown class/threshold hints', () => {
    const d = setup(); d.lateFinishAfter = '25:00';
    d.rules.fairness.lateFinish = 2; d.rules.fairness.burdenWeights = { missing: 2, hot: -1 };
    expect(checkDepartment(d).join(' ')).toMatch(/late.*finish.*HH:MM/i);
    expect(checkDepartment(d).join(' ')).toMatch(/burden.*non-negative/i);
    d.lateFinishAfter = undefined; d.rules.fairness.burdenWeights = { missing: 2 };
    expect(checkDepartment(d).join(' ')).toMatch(/threshold/);
    expect(checkDepartment(d).join(' ')).toMatch(/missing/);
  });
});
