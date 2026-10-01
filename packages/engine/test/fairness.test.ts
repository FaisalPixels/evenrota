/**
 * Year-to-date fairness bookkeeping (plan 018c findings 6, 7 and 10): what
 * carry-over counts for a doctor who changed Grade, a Weekend Block that
 * crosses a month boundary, and the Opening Balance totals next to the
 * Calls entered for the last days before the first month.
 */
import { describe, expect, it } from 'vitest';
import { addDays, datesBetween, weekdayOf } from '../src/dates';
import { generate } from '../src/generate';
import { validateRota } from '../src/validate';
import type { Call, FairnessRow } from '../src/types';
import { department, doctor, juniors, seniors, slot } from './helpers';

const call = (doctorId: string, date: string, slotId: string): Call => ({ doctorId, date, slotId });
const row = (rows: FairnessRow[], id: string): FairnessRow => {
  const found = rows.find((r) => r.doctorId === id);
  if (!found) throw new Error(`no fairness row for ${id}`);
  return found;
};
/** Every `step`-th date of the range, starting with `from`. */
const every = (from: string, to: string, step: number): string[] => datesBetween(from, to).filter((_, i) => i % step === 0);

describe('a doctor who changed Grade (finding 6)', () => {
  // p1 was a Junior until the end of February and has been a Senior since
  // March: the Junior Calls belong to the Junior Grade's year, not to the
  // Senior Grade's shares.
  function promoted() {
    const dept = department({
      doctors: [...seniors(2), doctor('p1', 'senior'), ...juniors(3)],
      slots: [slot('senior', ['senior']), slot('jr', ['junior'])],
    });
    dept.rules.fairness.carryOver = true;
    const history: Call[] = [
      ...every('2025-10-01', '2026-02-28', 2).map((d) => call('p1', d, 'jr')),
      ...every('2025-10-01', '2026-03-31', 3).map((d) => call('s1', d, 'senior')),
      ...every('2025-10-02', '2026-03-31', 3).map((d) => call('s2', d, 'senior')),
      ...every('2026-03-03', '2026-03-31', 3).map((d) => call('p1', d, 'senior')),
    ];
    const april = datesBetween('2026-04-01', '2026-04-30').map((d, i) => call(['s1', 's2', 'p1'][i % 3]!, d, 'senior'));
    return { dept, history, april };
  }

  it('counts only the Calls taken in the current Grade, so a promoted doctor’s target is not negative', () => {
    const { dept, history, april } = promoted();
    const r = validateRota({ department: dept, month: '2026-04', history, calls: april });
    const p1 = row(r.fairness, 'p1');
    const seniorCallsInMarch = every('2026-03-03', '2026-03-31', 3).length;
    expect(p1.priorTotal).toBe(seniorCallsInMarch);
    expect(p1.targetTotal).toBeGreaterThanOrEqual(0);
    // The other Seniors carry their whole year, and none of p1's Junior Calls.
    expect(row(r.fairness, 's1').priorTotal).toBe(every('2025-10-01', '2026-03-31', 3).length);
  });

  it('gives the promoted doctor a share for their time in the Grade only', () => {
    const { dept, history, april } = promoted();
    const r = validateRota({ department: dept, month: '2026-04', history, calls: april });
    const p1 = row(r.fairness, 'p1');
    const s1 = row(r.fairness, 's1');
    // Fair share of the Seniors' whole-year total minus what was already
    // done: p1 (one month as a Senior) owes clearly less than a full-year Senior.
    expect(p1.targetTotal + p1.priorTotal).toBeLessThan(s1.targetTotal + s1.priorTotal);
  });

  it('changes nothing for a doctor who never held another Grade', () => {
    const dept = department({ doctors: juniors(3), slots: [slot('jr', ['junior'])] });
    dept.rules.fairness.carryOver = true;
    const history = every('2026-03-01', '2026-03-31', 2).map((d, i) => call(`j${(i % 3) + 1}`, d, 'jr'));
    const r = validateRota({ department: dept, month: '2026-04', history, calls: [] });
    expect(r.fairness.reduce((sum, f) => sum + f.priorTotal, 0)).toBe(history.length);
  });
});

describe('a Weekend Block crossing a month boundary (finding 7)', () => {
  // Friday 31 July and Saturday 1 August 2026 are one Friday–Saturday weekend.
  function setup(carryOver: boolean) {
    expect(weekdayOf('2026-07-31')).toBe(5);
    expect(weekdayOf('2026-08-01')).toBe(6);
    const dept = department({
      doctors: [doctor('c1', 'consultant'), doctor('c2', 'consultant')],
      slots: [slot('cons', ['consultant'], { weekendBlock: true })],
    });
    dept.rules.fairness.carryOver = carryOver;
    const july = [call('c2', '2026-07-24', 'cons'), call('c1', '2026-07-31', 'cons')];
    const august = [call('c1', '2026-08-01', 'cons'), call('c2', '2026-08-07', 'cons')];
    const julyRows = validateRota({ department: dept, month: '2026-07', calls: july }).fairness;
    const augustRows = validateRota({ department: dept, month: '2026-08', history: july, calls: august }).fairness;
    return { julyRows, augustRows };
  }

  it('is one weekend year-to-date with carry-over on', () => {
    const { augustRows } = setup(true);
    const c1 = row(augustRows, 'c1');
    expect(c1.priorWeekend + c1.weekend).toBe(1);
    // A weekend that is wholly in August still counts in August.
    const c2 = row(augustRows, 'c2');
    expect(c2.priorWeekend + c2.weekend).toBe(2);
  });

  it('is one weekend across the months with carry-over off', () => {
    const { julyRows, augustRows } = setup(false);
    expect(row(julyRows, 'c1').weekend + row(augustRows, 'c1').weekend).toBe(1);
    expect(row(julyRows, 'c2').weekend + row(augustRows, 'c2').weekend).toBe(2);
  });

  it('the optimiser keeps the crossing Block with its holder and agrees with the validator', async () => {
    const dept = department({
      doctors: [doctor('c1', 'consultant'), doctor('c2', 'consultant'), doctor('c3', 'consultant'), doctor('c4', 'consultant')],
      slots: [slot('cons', ['consultant'], { weekendBlock: true })],
    });
    dept.rules.fairness.carryOver = true;
    const history = [call('c2', '2026-07-28', 'cons'), call('c1', '2026-07-31', 'cons')];
    const r = await generate({ department: dept, month: '2026-08', history });
    expect(r.calls.find((c) => c.date === '2026-08-01')?.doctorId).toBe('c1');
    const again = validateRota({ department: dept, month: '2026-08', history, calls: r.calls });
    expect(again.strictCost).toBeCloseTo(r.strictCost, 6);
    expect(again.fairness).toEqual(r.fairness);
    // Year-to-date weekends equal the distinct Friday–Saturday weekends c1 worked across both months.
    const c1Weekends = new Set(
      [...history, ...r.calls]
        .filter((c) => c.doctorId === 'c1' && weekdayOf(c.date) >= 5)
        .map((c) => (weekdayOf(c.date) === 6 ? addDays(c.date, -1) : c.date)),
    );
    expect(row(r.fairness, 'c1').priorWeekend + row(r.fairness, 'c1').weekend).toBe(c1Weekends.size);
  }, 60_000);

  it('still counts the weekend in August for whoever only worked its August days', () => {
    const dept = department({
      doctors: [doctor('c1', 'consultant'), doctor('c2', 'consultant')],
      slots: [slot('cons', ['consultant'], { weekendBlock: true })],
    });
    const july = [call('c2', '2026-07-31', 'cons')];
    const r = validateRota({ department: dept, month: '2026-08', history: july, calls: [call('c1', '2026-08-01', 'cons')] });
    expect(row(r.fairness, 'c1').weekend).toBe(1);
  });
});

describe('the Opening Balance totals and the last days before the first month (finding 10)', () => {
  // The Opening Balance: Calls on the last days of March (entered cell by
  // cell) and each doctor's totals so far this Training Year, which include
  // those days. Every Call counts once.
  function opening() {
    const dept = department({ doctors: juniors(3), slots: [slot('jr', ['junior'])] });
    dept.rules.fairness.carryOver = true;
    expect(weekdayOf('2026-03-27')).toBe(5);
    const history = [call('j1', '2026-03-27', 'jr'), call('j2', '2026-03-28', 'jr'), call('j1', '2026-03-30', 'jr')];
    const openingTotals = [
      { doctorId: 'j1', total: 10, weekend: 3, holiday: 0 },
      { doctorId: 'j2', total: 9, weekend: 2, holiday: 0 },
    ];
    return { dept, history, openingTotals, openingTotalsThrough: '2026-03-31' };
  }

  it('does not count the last-days Calls twice', () => {
    const { dept, history, openingTotals, openingTotalsThrough } = opening();
    const r = validateRota({ department: dept, month: '2026-04', history, openingTotals, openingTotalsThrough, calls: [] });
    expect(row(r.fairness, 'j1')).toMatchObject({ priorTotal: 10, priorWeekend: 3 });
    expect(row(r.fairness, 'j2')).toMatchObject({ priorTotal: 9, priorWeekend: 2 });
    // No totals entered: the Calls themselves are the year so far.
    expect(row(r.fairness, 'j3').priorTotal).toBe(0);
  });

  it('adds the months scheduled after the Opening Balance on top of the totals', () => {
    const { dept, history, openingTotals, openingTotalsThrough } = opening();
    const april = [call('j1', '2026-04-02', 'jr'), call('j1', '2026-04-06', 'jr'), call('j3', '2026-04-04', 'jr')];
    const r = validateRota({ department: dept, month: '2026-05', history: [...history, ...april], openingTotals, openingTotalsThrough, calls: [] });
    expect(row(r.fairness, 'j1').priorTotal).toBe(12);
    expect(row(r.fairness, 'j3').priorTotal).toBe(1);
  });

  it('never lets the totals count fewer Calls than the entered days show', () => {
    const { dept, history, openingTotalsThrough } = opening();
    const r = validateRota({
      department: dept,
      month: '2026-04',
      history,
      openingTotals: [{ doctorId: 'j1', total: 1, weekend: 0, holiday: 0 }],
      openingTotalsThrough,
      calls: [],
    });
    expect(row(r.fairness, 'j1')).toMatchObject({ priorTotal: 2, priorWeekend: 1 });
  });

  it('leaves the totals behind in the next Training Year', () => {
    const { dept, history, openingTotals, openingTotalsThrough } = opening();
    const r = validateRota({ department: dept, month: '2026-10', history, openingTotals, openingTotalsThrough, calls: [] });
    expect(row(r.fairness, 'j1').priorTotal).toBe(0);
  });
});
