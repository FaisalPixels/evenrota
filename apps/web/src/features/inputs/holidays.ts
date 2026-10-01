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
import { isValidDate } from '../../lib/validDates';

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
  return findHijriAll(gregorianYear, hMonth, hDay)[0];
}

/**
 * Every Gregorian date of a Hijri (month, day) in the given Gregorian year,
 * in order. The Hijri year is about 11 days shorter, so roughly every 33
 * years one Hijri date falls twice in one Gregorian year (e.g. 1 Shawwal on
 * 3 Jan and 23 Dec 2033).
 */
export function findHijriAll(gregorianYear: number, hMonth: number, hDay: number): ISODate[] {
  const found: ISODate[] = [];
  let date: ISODate = `${gregorianYear}-01-01`;
  const end = `${gregorianYear}-12-31`;
  while (date <= end) {
    const p = hijriParts(date);
    if (p.month === hMonth && p.day === hDay) found.push(date);
    date = addDays(date, 1);
  }
  return found;
}

export interface DatedHoliday {
  holiday: Holiday;
  /** Eid dates come from the Umm al-Qura calendar and must be confirmed when announced. */
  estimated: boolean;
}

/**
 * Saudi Arabia's public holidays for a Gregorian year: Founding Day (22 Feb)
 * and National Day (23 Sep) are fixed; Eid al-Fitr is estimated as 1–3
 * Shawwal and Eid al-Adha as 9–12 Dhu al-Hijjah — every one that starts in
 * the year, so a year with two (Eid al-Fitr in 2033, Eid al-Adha in 2039)
 * gets both. Acceptance oracles live in holidays.test.ts; if `Intl` ever
 * disagrees with them, that is a STOP, not something to hard-code around.
 */
export function saudiHolidays(year: number): DatedHoliday[] {
  const rows: DatedHoliday[] = [
    { holiday: { name: 'Founding Day', from: `${year}-02-22`, to: `${year}-02-22` }, estimated: false },
    { holiday: { name: 'National Day', from: `${year}-09-23`, to: `${year}-09-23` }, estimated: false },
  ];
  for (const fitr of findHijriAll(year, 10, 1)) {
    // 1 Shawwal
    rows.push({ holiday: { name: 'Eid al-Fitr', from: fitr, to: addDays(fitr, 2) }, estimated: true });
  }
  for (const adha of findHijriAll(year, 12, 9)) {
    // 9 Dhu al-Hijjah (Arafah)
    rows.push({ holiday: { name: 'Eid al-Adha', from: adha, to: addDays(adha, 3) }, estimated: true });
  }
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

/** The Umm al-Qura year a holiday starts in, or undefined when its start is not a real date. */
function hijriYearOf(holiday: Holiday): number | undefined {
  return isValidDate(holiday.from) ? hijriParts(holiday.from).year : undefined;
}

/**
 * Adds `saudiHolidays(year)` to the department, skipping any already there,
 * and marks only the Eid estimates. A fixed holiday is "already there" when
 * its name exists in that Gregorian year; an Eid when its name exists in that
 * Hijri year, so both Eids of one name in a Gregorian year are added while a
 * date the Scheduler corrected after the announcement is never duplicated.
 * Saudi Preset only: the caller checks `presetId`.
 */
export function addSaudiHolidays(record: DepartmentRecord, year: number): DepartmentRecord {
  const dept = record.department;
  const holidays = [...dept.holidays];
  const estimatedHolidays = { ...record.estimatedHolidays };
  for (const { holiday, estimated } of saudiHolidays(year)) {
    const exists = estimated
      ? holidays.some((h) => h.name === holiday.name && hijriYearOf(h) === hijriYearOf(holiday))
      : holidays.some((h) => h.name === holiday.name && holidayYear(h) === year);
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
