import { describe, expect, it } from 'vitest';
import type { ISODate } from '@rota/engine';
import { mostWeekendsSingle } from './prefill';

// July 2026: Fridays 3, 10, 17, 24 with Saturdays 4, 11, 18, 25.
const JULY = [3, 10, 17, 24].flatMap((day) => [`2026-07-${String(day).padStart(2, '0')}`, `2026-07-${String(day + 1).padStart(2, '0')}`]) as ISODate[];

function rows(colNames: string[]): { date: ISODate; names: (string | null)[] }[] {
  return JULY.map((date, i) => ({ date, names: [colNames[i] ?? null] }));
}

describe('mostWeekendsSingle', () => {
  it('is true when the same name covers most weekends, even if each weekend differs', () => {
    // Weekend 1: A/A, weekend 2: B/B, weekend 3: C/C, weekend 4: D/D.
    const names = ['A', 'A', 'B', 'B', 'C', 'C', 'D', 'D'];
    expect(mostWeekendsSingle(rows(names), 0, [5, 6])).toBe(true);
  });

  it('is false when only a minority of weekends have one name on both days', () => {
    // Weekend 1: A/A; weekends 2–4: two different names.
    const names = ['A', 'A', 'B', 'C', 'B', 'C', 'B', 'C'];
    expect(mostWeekendsSingle(rows(names), 0, [5, 6])).toBe(false);
  });

  it("pairs each weekend with its own partner, not the month's first weekend", () => {
    // A on the FIRST weekend only, then the same name B on both days of the
    // other three. The old first-partner bug compared everything with
    // weekend 1 and got this wrong.
    const names = ['A', 'A', 'B', 'B', 'B', 'B', 'B', 'B'];
    expect(mostWeekendsSingle(rows(names), 0, [5, 6])).toBe(true);
  });

  it('pairs Sat+Sun weekends even when the weekend days are stored unsorted', () => {
    // weekendDays [0, 6] (Sunday second): Sunday's next day is not a weekend,
    // so only Saturday–Sunday pairs count.
    const july = [4, 11, 18, 25].flatMap((day) => [`2026-07-${String(day).padStart(2, '0')}`, `2026-07-${String(day + 1).padStart(2, '0')}`]) as ISODate[];
    const names = ['A', 'A', 'A', 'A', 'A', 'A', 'B', 'C'];
    const rows = july.map((date, i) => ({ date, names: [names[i] ?? null] }));
    expect(mostWeekendsSingle(rows, 0, [0, 6])).toBe(true);
  });
});
