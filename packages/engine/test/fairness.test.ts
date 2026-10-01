/**
 * Year-to-date fairness bookkeeping (plan 018c): what carry-over counts for
 * a doctor who changed Grade.
 */
import { describe, expect, it } from 'vitest';
import { datesBetween } from '../src/dates';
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
