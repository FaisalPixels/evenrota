/**
 * Holidays and the Umm al-Qura calendar (plan 009). Pure functions: the
 * Inputs page's Holidays tab calls these; no UI, store or engine code here.
 *
 * Hijri conversion uses the Umm al-Qura calendar that browsers and Node ship
 * in `Intl`, always read in UTC — never local getters of a parsed instant.
 * Holiday names stay identical every year ("Eid al-Fitr", …) so the engine's
 * holiday equity can compare them across years; no department-specific dates
 * are baked in beyond the two fixed Saudi national days the spec names.
 */
import { addDays } from '@rota/engine';
import type { Holiday, ISODate } from '@rota/engine';
import type { DepartmentRecord } from '../../state/types';

const hijriFormatter = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', {
  day: 'numeric',
  month: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

/** The Umm al-Qura (Hijri) year, month and day of a Gregorian ISO date. */
export function hijriParts(date: ISODate): { year: number; month: number; day: number } {
  const parts = hijriFormatter.formatToParts(new Date(`${date}T00:00:00Z`));
  const num = (type: Intl.DateTimeFormatPartTypes) => {
    const value = parts.find((p) => p.type === type)?.value;
    const n = value === undefined ? NaN : Number(value);
    if (Number.isNaN(n)) throw new Error(`Intl produced no ${type} for ${date}`);
    return n;
  };
  return { year: num('year'), month: num('month'), day: num('day') };
}

/**
 * The Gregorian date of a Hijri (month, day) falling in the given Gregorian
 * year, scanning from 1 January; undefined when that day does not occur in
 * the year.
 */
export function findHijri(gregorianYear: number, hMonth: number, hDay: number): ISODate | undefined {
  let date: ISODate = `${gregorianYear}-01-01`;
  const end = `${gregorianYear}-12-31`;
  while (date <= end) {
    const p = hijriParts(date);
    if (p.month === hMonth && p.day === hDay) return date;
    date = addDays(date, 1);
  }
  return undefined;
}

export interface DatedHoliday {
  holiday: Holiday;
  /** Eid dates come from the Umm al-Qura calendar and must be confirmed when announced. */
  estimated: boolean;
}

/**
 * Saudi Arabia's public holidays for a Gregorian year: Founding Day (22 Feb)
 * and National Day (23 Sep) are fixed; Eid al-Fitr is estimated as 1–3
 * Shawwal and Eid al-Adha as 9–12 Dhu al-Hijjah. Acceptance oracles live in
 * holidays.test.ts; if `Intl` ever disagrees with them, that is a STOP, not
 * something to hard-code around.
 */
export function saudiHolidays(year: number): DatedHoliday[] {
  const rows: DatedHoliday[] = [
    { holiday: { name: 'Founding Day', from: `${year}-02-22`, to: `${year}-02-22` }, estimated: false },
    { holiday: { name: 'National Day', from: `${year}-09-23`, to: `${year}-09-23` }, estimated: false },
  ];
  const fitr = findHijri(year, 10, 1); // 1 Shawwal
  if (fitr) rows.push({ holiday: { name: 'Eid al-Fitr', from: fitr, to: addDays(fitr, 2) }, estimated: true });
  const adha = findHijri(year, 12, 9); // 9 Dhu al-Hijjah (Arafah)
  if (adha) rows.push({ holiday: { name: 'Eid al-Adha', from: adha, to: addDays(adha, 3) }, estimated: true });
  return rows;
}

/** The estimate key stored in `Department.estimatedHolidays`. */
export function estimateKey(name: string, from: ISODate): string {
  return `${name}|${from}`;
}

/** The Gregorian year a holiday period starts in. */
export function holidayYear(holiday: Holiday): number {
  return Number(holiday.from.slice(0, 4));
}

/**
 * Adds `saudiHolidays(year)` to the department, skipping any whose name and
 * year already exist, and marks only the Eid estimates. Saudi Preset only:
 * the caller checks `presetId`.
 */
export function addSaudiHolidays(record: DepartmentRecord, year: number): DepartmentRecord {
  const dept = record.department;
  const holidays = [...dept.holidays];
  const estimatedHolidays = { ...record.estimatedHolidays };
  for (const { holiday, estimated } of saudiHolidays(year)) {
    const exists = holidays.some((h) => h.name === holiday.name && holidayYear(h) === year);
    if (exists) continue;
    holidays.push(holiday);
    if (estimated) estimatedHolidays[estimateKey(holiday.name, holiday.from)] = true;
  }
  return { ...record, department: { ...dept, holidays }, estimatedHolidays };
}

/**
 * Replaces the holiday at `index` (the row the user edited) and maintains
 * the estimate keys: the old `${name}|${from}` key is removed, and survives
 * only when the name and start date are unchanged (e.g. only `to` moved).
 */
export function replaceHolidayAt(record: DepartmentRecord, index: number, next: Holiday): DepartmentRecord {
  const old = record.department.holidays[index];
  if (!old) return record;
  const oldKey = estimateKey(old.name, old.from);
  const wasEstimated = !!record.estimatedHolidays[oldKey];
  const estimatedHolidays = { ...record.estimatedHolidays };
  delete estimatedHolidays[oldKey];
  const newKey = estimateKey(next.name, next.from);
  if (wasEstimated && newKey === oldKey) estimatedHolidays[newKey] = true;
  return {
    ...record,
    department: { ...record.department, holidays: record.department.holidays.map((h, i) => (i === index ? next : h)) },
    estimatedHolidays,
  };
}

/** Deletes the holiday at `index` together with its estimate key, if any. */
export function deleteHolidayAt(record: DepartmentRecord, index: number): DepartmentRecord {
  const old = record.department.holidays[index];
  if (!old) return record;
  const estimatedHolidays = { ...record.estimatedHolidays };
  delete estimatedHolidays[estimateKey(old.name, old.from)];
  return {
    ...record,
    department: { ...record.department, holidays: record.department.holidays.filter((_, i) => i !== index) },
    estimatedHolidays,
  };
}
