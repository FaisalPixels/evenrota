/**
 * Calendar-date arithmetic on `YYYY-MM-DD` strings. Dates are counted as whole
 * days since 1970-01-01 in UTC, so there are no time-zone or daylight-saving
 * surprises anywhere in the engine.
 */

export type ISODate = string;
export type MonthKey = string;
/** 0 = Sunday … 6 = Saturday, as in JavaScript. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

const DAY_MS = 86_400_000;
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_RE = /^(\d{4})-(\d{2})$/;
const TIME_RE = /^(\d{1,2}):(\d{2})$/;

export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function isISODate(value: string): boolean {
  const m = ISO_RE.exec(value);
  if (!m) return false;
  return fromDayNumber(toDayNumber(value)) === value;
}

export function toDayNumber(date: ISODate): number {
  const m = ISO_RE.exec(date);
  if (!m) throw new Error(`Not a YYYY-MM-DD date: "${date}"`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY_MS;
}

export function fromDayNumber(day: number): ISODate {
  const d = new Date(day * DAY_MS);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function addDays(date: ISODate, days: number): ISODate {
  return fromDayNumber(toDayNumber(date) + days);
}

/** Whole days from `a` to `b` (positive when `b` is later). */
export function diffDays(a: ISODate, b: ISODate): number {
  return toDayNumber(b) - toDayNumber(a);
}

export function weekdayOf(date: ISODate): Weekday {
  // 1970-01-01 was a Thursday.
  return (((toDayNumber(date) + 4) % 7) + 7) % 7 as Weekday;
}

export function monthOf(date: ISODate): MonthKey {
  return date.slice(0, 7);
}

export function yearOf(date: ISODate): number {
  return Number(date.slice(0, 4));
}

export function monthDates(month: MonthKey): ISODate[] {
  const m = MONTH_RE.exec(month);
  if (!m) throw new Error(`Not a YYYY-MM month: "${month}"`);
  if (Number(m[2]) < 1 || Number(m[2]) > 12) throw new Error(`Invalid month "${month}"`);
  const first = `${month}-01`;
  const out: ISODate[] = [];
  for (let d = first; monthOf(d) === month; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Inclusive range. Empty when `to` is before `from`. */
export function datesBetween(from: ISODate, to: ISODate): ISODate[] {
  const out: ISODate[] = [];
  for (let n = toDayNumber(from), end = toDayNumber(to); n <= end; n++) out.push(fromDayNumber(n));
  return out;
}

/** "07:30" → 450 minutes after midnight. */
export function parseTime(hhmm: string): number {
  const m = TIME_RE.exec(hhmm);
  if (!m) throw new Error(`Not an HH:MM time: "${hhmm}"`);
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59 || (h === 24 && min > 0)) throw new Error(`Not a valid time: "${hhmm}"`);
  return h * 60 + min;
}

/** "Thu 14 May" — the form used in every explanation. */
export function formatDate(date: ISODate): string {
  const n = toDayNumber(date);
  const d = new Date(n * DAY_MS);
  return `${WEEKDAY_SHORT[weekdayOf(date)]} ${d.getUTCDate()} ${MONTH_SHORT[d.getUTCMonth()]}`;
}

/** "14 May" — for lists where the weekday would be noise. */
export function formatShortDate(date: ISODate): string {
  const d = new Date(toDayNumber(date) * DAY_MS);
  return `${d.getUTCDate()} ${MONTH_SHORT[d.getUTCMonth()]}`;
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}
