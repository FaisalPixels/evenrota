import { describe, expect, it } from 'vitest';
import { monthDates } from '../src/dates';

describe('monthDates', () => {
  it('rejects a month number outside 01-12 instead of rolling over', () => {
    expect(() => monthDates('2026-13')).toThrow('Invalid month "2026-13"');
    expect(() => monthDates('2026-00')).toThrow('Invalid month "2026-00"');
  });

  it('still lists every day of a valid month', () => {
    const dates = monthDates('2026-02');
    expect(dates).toHaveLength(28);
    expect(dates[0]).toBe('2026-02-01');
    expect(dates[27]).toBe('2026-02-28');
  });
});
