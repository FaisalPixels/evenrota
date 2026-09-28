import { describe, expect, it } from 'vitest';
import { currentMonth } from './month';

describe('currentMonth', () => {
  it('formats a mid-year date as YYYY-MM', () => {
    expect(currentMonth(new Date(2026, 3, 15))).toBe('2026-04');
  });

  it('pads single-digit months', () => {
    expect(currentMonth(new Date(2026, 0, 1))).toBe('2026-01');
  });

  it('defaults to the current date when none is given', () => {
    expect(currentMonth()).toMatch(/^\d{4}-\d{2}$/);
  });
});
