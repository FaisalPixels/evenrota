/**
 * Year-to-date fairness bookkeeping (plan 018c findings 6, 7 and 10): what
 * carry-over counts for a doctor who changed Grade, a Weekend Block that
 * crosses a month boundary, and the Opening Balance totals next to the
 * Calls entered for the last days before the first month.
 */
import { describe, expect, it } from 'vitest';
import { MonthContext } from '../src/context';
import { fairnessPlan } from '../src/fairness';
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

describe('FTE-aware fair shares (218a)', () => {
  const thursdays = ['2026-04-02', '2026-04-09', '2026-04-16', '2026-04-23', '2026-04-30'];
  /** Three juniors, two Thursday Slots: ten first-choice places, all comparable. */
  function fteDept(parts: { fte?: Record<string, number>; weekend?: boolean } = {}) {
    const dept = department({
      doctors: [doctor('f1', 'junior'), doctor('f2', 'junior'), doctor('f3', 'junior', { contractedFraction: parts.fte?.f3 })],
      slots: [
        slot('na', ['junior'], { weekdays: [4] }),
        slot('nb', ['junior'], { weekdays: parts.weekend ? [5] : [4] }),
      ],
    });
    for (const [id, fte] of Object.entries(parts.fte ?? {})) dept.doctors.find((d) => d.id === id)!.contractedFraction = fte;
    return dept;
  }
  const tenCalls = (): Call[] => {
    const out: Call[] = [];
    for (const d of thursdays) {
      out.push(call('f1', d, 'na'), call('f2', d, 'nb'));
    }
    return out;
  };

  it('gives 1.0/1.0/0.5 weights 4/4/2 of ten comparable nights', () => {
    const dept = fteDept({ fte: { f3: 0.5, f1: 1 } });
    const r = validateRota({ department: dept, month: '2026-04', calls: tenCalls() });
    expect(row(r.fairness, 'f1').targetTotal).toBe(4);
    expect(row(r.fairness, 'f2').targetTotal).toBe(4);
    expect(row(r.fairness, 'f3').targetTotal).toBe(2);
    // Explicit 1 takes the identical path: shares and every count are unchanged.
    const unset = structuredClone(dept);
    unset.doctors.find((d) => d.id === 'f1')!.contractedFraction = undefined;
    expect(JSON.stringify(validateRota({ department: unset, month: '2026-04', calls: tenCalls() }).fairness)).toBe(
      JSON.stringify(r.fairness),
    );
  });

  it('scales weekend and holiday shares the same way, and composes with a halved limit', () => {
    const dept = fteDept({ fte: { f3: 0.5 }, weekend: true });
    dept.holidays = [{ name: 'Invented day', from: '2026-04-10', to: '2026-04-10' }]; // a Friday the weekend Slot runs
    const ctx = new MonthContext({ department: dept, month: '2026-04' });
    const plan = fairnessPlan(ctx);
    expect(plan.share.get('f1')!.total).toBeCloseTo(0.4, 9);
    expect(plan.share.get('f3')!.total).toBeCloseTo(0.2, 9);
    expect(plan.share.get('f1')!.weekend).toBeCloseTo(0.4, 9);
    expect(plan.share.get('f3')!.weekend).toBeCloseTo(0.2, 9);
    expect(plan.share.get('f1')!.holiday).toBeCloseTo(0.4, 9);
    expect(plan.share.get('f3')!.holiday).toBeCloseTo(0.2, 9);

    const limited = fteDept({ fte: { f3: 0.5 } });
    limited.doctors.find((d) => d.id === 'f3')!.exception = { maxCallsPerMonth: 3 };
    limited.rules.maxCallsPerMonth = { ...limited.rules.maxCallsPerMonth, default: 6 };
    const plan2 = fairnessPlan(new MonthContext({ department: limited, month: '2026-04' }));
    expect(plan2.share.get('f3')!.total).toBeCloseTo(0.5 * 0.5 / (1 + 1 + 0.25), 9); // limitFactor × fteFactor
  });

  it('keeps carry-over, Opening Balance and earlier weekends unscaled by FTE', () => {
    const dept = fteDept({ fte: { f3: 0.5 } });
    dept.rules.fairness.carryOver = true;
    const history = [call('f3', '2026-03-05', 'na'), call('f3', '2026-03-12', 'na'), call('f2', '2026-03-05', 'nb')];
    const r = validateRota({
      department: dept,
      month: '2026-04',
      history,
      openingTotals: [{ doctorId: 'f3', total: 4, weekend: 1, holiday: 0 }],
      openingTotalsThrough: '2026-03-31',
      calls: tenCalls(),
    });
    // One seen history Call plus 3 from the Opening Balance: the larger of the two, never their sum, never halved.
    expect(row(r.fairness, 'f3').priorTotal).toBe(4);
    expect(row(r.fairness, 'f3').priorWeekend).toBe(1);
    expect(row(r.fairness, 'f3').priorHoliday).toBe(0);
    // Counts are demand: identical with and without FTE on the same Calls.
    const unset = structuredClone(dept);
    unset.doctors.find((d) => d.id === 'f3')!.contractedFraction = undefined;
    const bare = validateRota({
      department: unset, month: '2026-04', history,
      openingTotals: [{ doctorId: 'f3', total: 4, weekend: 1, holiday: 0 }],
      openingTotalsThrough: '2026-03-31', calls: tenCalls(),
    });
    expect(row(bare.fairness, 'f3').total).toBe(row(r.fairness, 'f3').total);
    expect(row(bare.fairness, 'f3').priorTotal).toBe(4);
    expect(row(bare.fairness, 'f3').targetTotal).not.toBe(row(r.fairness, 'f3').targetTotal);
  });

  it('keeps a fraction stable across departments with different full-time hours', () => {
    const shareOfHalfTimer = (orDay: number) => {
      const dept = department({
        doctors: [doctor('f1', 'junior'), doctor('f2', 'junior'), doctor('f3', 'junior', { contractedFraction: 0.5 })],
        slots: [slot('jr', ['junior'])],
      });
      dept.sessionHours = { orDay };
      return fairnessPlan(new MonthContext({ department: dept, month: '2026-04' })).share.get('f3')!.total;
    };
    expect(shareOfHalfTimer(8)).toBeCloseTo(shareOfHalfTimer(12), 9);
    expect(shareOfHalfTimer(8)).toBeCloseTo(0.2, 9);
  });

  it('adds hours and targetHours to fairness rows only once sessions are configured', () => {
    const dept = fteDept({ fte: { f3: 0.5 } });
    dept.sessionHours = { orDay: 8 };
    dept.doctors.find((d) => d.id === 'f1')!.sessions = { orWeekdays: [4] };
    const calls = tenCalls();
    calls[9] = call('f3', '2026-04-30', 'na'); // f3 takes one Thursday Call
    const r = validateRota({ department: dept, month: '2026-04', calls });
    const f1 = row(r.fairness, 'f1');
    const f2 = row(r.fairness, 'f2');
    const f3 = row(r.fairness, 'f3');
    expect(f1.hours).toBe(5 * 8 + 5 * 24); // every OR Thursday attended, five 24 h Calls
    expect(f2.hours).toBe(4 * 24); // f2's last Call was handed to f3
    expect(f3.hours).toBe(1 * 24); // no OR days; one 24 h Call
    expect(f1.targetHours).toBe(112); // share 0.4 × (160 + 96 + 24) h, one decimal
    expect(r.fairness.every((x) => typeof x.targetHours === 'number')).toBe(true);

    const legacy = validateRota({ department: fteDept(), month: '2026-04', calls: tenCalls() });
    expect(legacy.fairness.every((x) => !('hours' in x) && !('targetHours' in x))).toBe(true);
  });
});
