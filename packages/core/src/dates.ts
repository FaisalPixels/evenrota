/**
 * Date helpers working on plain 'YYYY-MM-DD' strings.
 *
 * Every date in this app is a calendar day, not an instant. There is no time
 * component anywhere in the rota, so we deliberately avoid Date/timezone maths
 * that could shift a day across a boundary: parsing builds UTC parts, and only
 * UTC getters are used to derive weekdays.
 */

export type ISODate = string; // 'YYYY-MM-DD'
export type MonthKey = string; // 'YYYY-MM'
/** 0 = Sunday … 6 = Saturday */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const WEEKDAY_SHORT = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;
export const WEEKDAY_LONG = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;
export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_RE = /^(\d{4})-(\d{2})$/;

export function isISODate(value: unknown): value is ISODate {
  if (typeof value !== 'string' || !ISO_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  if (m < 1 || m > 12) return false;
  return d >= 1 && d <= daysInMonth(`${y}-${String(m).padStart(2, '0')}`);
}

export function isMonthKey(value: unknown): value is MonthKey {
  if (typeof value !== 'string' || !MONTH_RE.test(value)) return false;
  const month = Number(value.slice(5, 7));
  return month >= 1 && month <= 12;
}

/** Days in a given 'YYYY-MM' month. */
export function daysInMonth(month: MonthKey): number {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Every calendar day of the month, in order. */
export function datesInMonth(month: MonthKey): ISODate[] {
  const total = daysInMonth(month);
  return Array.from({ length: total }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

export function toISODate(date: Date): ISODate {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(
    date.getUTCDate(),
  ).padStart(2, '0')}`;
}

function parts(date: ISODate): { y: number; m: number; d: number } {
  const match = ISO_RE.exec(date);
  if (!match) throw new Error(`Invalid ISO date: ${date}`);
  const [, y, m, d] = match;
  return { y: Number(y), m: Number(m), d: Number(d) };
}

function epochDay(date: ISODate): number {
  const { y, m, d } = parts(date);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

export function fromEpochDay(epoch: number): ISODate {
  const date = new Date(epoch * 86_400_000);
  return toISODate(date);
}

export function addDays(date: ISODate, days: number): ISODate {
  return fromEpochDay(epochDay(date) + days);
}

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function diffDays(from: ISODate, to: ISODate): number {
  return epochDay(to) - epochDay(from);
}

export function compareISO(a: ISODate, b: ISODate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function minISO(a: ISODate, b: ISODate): ISODate {
  return a <= b ? a : b;
}

export function maxISO(a: ISODate, b: ISODate): ISODate {
  return a >= b ? a : b;
}

export function weekdayOf(date: ISODate): Weekday {
  const { y, m, d } = parts(date);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() as Weekday;
}

export function isValidWeekday(value: unknown): value is Weekday {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 6;
}

export function monthOf(date: ISODate): MonthKey {
  return date.slice(0, 7);
}

export function monthLabel(month: MonthKey): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

export function shiftMonth(month: MonthKey, delta: number): MonthKey {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const zeroBased = y * 12 + (m - 1) + delta;
  const year = Math.floor(zeroBased / 12);
  const monthIndex = zeroBased - year * 12;
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
}

export function formatShort(date: ISODate): string {
  const { m, d } = parts(date);
  return `${d} ${MONTH_NAMES[m - 1]?.slice(0, 3) ?? ''}`;
}

export function formatLong(date: ISODate): string {
  const { m, d } = parts(date);
  return `${WEEKDAY_LONG[weekdayOf(date)]}, ${d} ${MONTH_NAMES[m - 1]} ${parts(date).y}`;
}

/** Inclusive range check; either bound may be undefined for an open range. */
export function isWithin(
  date: ISODate,
  start: ISODate | undefined,
  end: ISODate | undefined,
): boolean {
  if (start && date < start) return false;
  if (end && date > end) return false;
  return true;
}

/** Builds a 6x7 grid of dates covering the month, padded to whole weeks. */
export function monthGrid(month: MonthKey, weekStartsOn: Weekday = 6): ISODate[] {
  const first = `${month}-01`;
  const lead = (weekdayOf(first) - weekStartsOn + 7) % 7;
  const start = addDays(first, -lead);
  const total = daysInMonth(month);
  // Always 6 rows keeps the calendar from changing height between months.
  const cells = 42;
  const needed = lead + total;
  return Array.from({ length: Math.max(cells, needed) }, (_, i) => addDays(start, i));
}

export function startOfWeek(date: ISODate, weekStartsOn: Weekday = 6): ISODate {
  const back = (weekdayOf(date) - weekStartsOn + 7) % 7;
  return addDays(date, -back);
}

/** Today in the device's local calendar, expressed as an ISO day string. */
export function todayISO(now: Date = new Date()): ISODate {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate(),
  ).padStart(2, '0')}`;
}

/** '08:00' style clock string from an hour number. */
/** Every day from `start` to `end` inclusive; empty when the range is inverted. */
export function dateRangeDays(start: ISODate, end: ISODate): ISODate[] {
  const span = diffDays(start, end);
  if (span < 0) return [];
  return Array.from({ length: span + 1 }, (_, i) => addDays(start, i));
}

export function formatHour(hour: number): string {
  const h = ((Math.round(hour) % 24) + 24) % 24;
  return `${String(h).padStart(2, '0')}:00`;
}
