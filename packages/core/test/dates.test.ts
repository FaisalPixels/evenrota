import { describe, expect, it } from 'vitest';
import {
  addDays,
  dateRangeDays,
  datesInMonth,
  diffDays,
  daysInMonth,
  formatHour,
  isISODate,
  isValidWeekday,
  monthGrid,
  monthOf,
  shiftMonth,
  weekdayOf,
} from '../src/dates';

describe('dates', () => {
  it('knows weekdays without timezone drift', () => {
    expect(weekdayOf('2026-01-01')).toBe(4); // Thursday
    expect(weekdayOf('2026-09-28')).toBe(1); // Monday
    expect(weekdayOf('2024-02-29')).toBe(4); // leap day
  });

  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
  });

  it('counts days in both directions', () => {
    expect(diffDays('2026-01-01', '2026-01-31')).toBe(30);
    expect(diffDays('2026-01-31', '2026-01-01')).toBe(-30);
    expect(diffDays('2026-01-01', '2026-01-01')).toBe(0);
  });

  it('handles month lengths including February', () => {
    expect(daysInMonth('2026-02')).toBe(28);
    expect(daysInMonth('2024-02')).toBe(29);
    expect(daysInMonth('2026-09')).toBe(30);
    expect(datesInMonth('2026-09')).toHaveLength(30);
    expect(datesInMonth('2026-09')[0]).toBe('2026-09-01');
  });

  it('shifts months in both directions', () => {
    expect(shiftMonth('2026-01', 1)).toBe('2026-02');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
  });

  it('builds a padded calendar grid starting on the chosen weekday', () => {
    const grid = monthGrid('2026-09', 6); // week starts Saturday
    expect(grid).toHaveLength(42);
    // 1 September 2026 is a Tuesday, so the first row starts Sat 29 Aug.
    expect(grid[0]).toBe('2026-08-29');
    expect(grid[6]).toBe('2026-09-04');
    expect(grid[42 - 1]).toBe('2026-10-09');
    // Every grid starts on the requested weekday.
    expect(weekdayOf(grid[0]!)).toBe(6);
    expect(weekdayOf(grid[7]!)).toBe(6);
  });

  it('validates input defensively', () => {
    expect(isISODate('2026-09-28')).toBe(true);
    expect(isISODate('2026-02-30')).toBe(false);
    expect(isISODate('2026-13-01')).toBe(false);
    expect(isISODate('not-a-date')).toBe(false);
    expect(isValidWeekday(0)).toBe(true);
    expect(isValidWeekday(7)).toBe(false);
    expect(isValidWeekday(1.5)).toBe(false);
  });

  it('exposes small helpers used by exports', () => {
    expect(monthOf('2026-09-28')).toBe('2026-09');
    expect(formatHour(8)).toBe('08:00');
    expect(formatHour(0)).toBe('00:00');
  });
});

describe('dateRangeDays', () => {
  it('lists every day inclusively', () => {
    expect(dateRangeDays('2026-09-01', '2026-09-04')).toEqual([
      '2026-09-01',
      '2026-09-02',
      '2026-09-03',
      '2026-09-04',
    ]);
  });

  it('returns a single day for a zero-length range', () => {
    expect(dateRangeDays('2026-09-01', '2026-09-01')).toEqual(['2026-09-01']);
  });

  it('returns nothing when the range is inverted', () => {
    expect(dateRangeDays('2026-09-05', '2026-09-01')).toEqual([]);
  });
});
