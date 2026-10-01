import { describe, expect, it } from 'vitest';
import {
  addSaudiHolidays,
  deleteHolidayAt,
  estimateKey,
  findHijri,
  hijriParts,
  replaceHolidayAt,
  saudiHolidays,
} from './holidays';
import { newDepartmentRecord } from '../../state/factory';

describe('Umm al-Qura conversion (acceptance oracles)', () => {
  it('reads 1 Shawwal 2026 as 20 March', () => {
    expect(hijriParts('2026-03-20')).toEqual({ year: 1447, month: 10, day: 1 });
  });

  it('reads 9 Dhu al-Hijjah 2026 as 26 May', () => {
    expect(hijriParts('2026-05-26')).toEqual({ year: 1447, month: 12, day: 9 });
  });

  it('finds Eid dates by Hijri month and day', () => {
    expect(findHijri(2026, 10, 1)).toBe('2026-03-20');
    expect(findHijri(2026, 12, 9)).toBe('2026-05-26');
    expect(findHijri(2025, 10, 1)).toBe('2025-03-30');
    expect(findHijri(2025, 12, 9)).toBe('2025-06-05');
    expect(findHijri(2027, 10, 1)).toBe('2027-03-09');
    expect(findHijri(2027, 12, 9)).toBe('2027-05-15');
  });

  it('returns undefined for a Hijri date the year does not contain', () => {
    // 30 Shawwal exists in no Umm al-Qura year (Shawwal always has 29 days).
    expect(findHijri(2026, 10, 30)).toBeUndefined();
  });
});

describe('saudiHolidays', () => {
  it('gives the 2026 oracle: Eid al-Fitr 20–22 Mar, Eid al-Adha 26–29 May, both estimated', () => {
    expect(saudiHolidays(2026)).toEqual([
      { holiday: { name: 'Founding Day', from: '2026-02-22', to: '2026-02-22' }, estimated: false },
      { holiday: { name: 'National Day', from: '2026-09-23', to: '2026-09-23' }, estimated: false },
      { holiday: { name: 'Eid al-Fitr', from: '2026-03-20', to: '2026-03-22' }, estimated: true },
      { holiday: { name: 'Eid al-Adha', from: '2026-05-26', to: '2026-05-29' }, estimated: true },
    ]);
  });

  it('gives the 2025 and 2027 Eid starts', () => {
    const adha2025 = saudiHolidays(2025).find((r) => r.holiday.name === 'Eid al-Adha');
    expect(adha2025?.holiday.from).toBe('2025-06-05');
    const fitr2027 = saudiHolidays(2027).find((r) => r.holiday.name === 'Eid al-Fitr');
    expect(fitr2027?.holiday.from).toBe('2027-03-09');
  });

  it('adds every Eid that falls in the Gregorian year: two Eid al-Fitr in 2033 (plan 018c finding 14)', () => {
    const fitr = saudiHolidays(2033).filter((r) => r.holiday.name === 'Eid al-Fitr');
    expect(fitr.map((r) => [r.holiday.from, r.holiday.to, r.estimated])).toEqual([
      ['2033-01-03', '2033-01-05', true],
      ['2033-12-23', '2033-12-25', true],
    ]);
    expect(saudiHolidays(2033).filter((r) => r.holiday.name === 'Eid al-Adha').map((r) => r.holiday.from)).toEqual(['2033-03-11']);
  });

  it('adds both Eid al-Adha of 2039 (plan 018c finding 14)', () => {
    const adha = saudiHolidays(2039).filter((r) => r.holiday.name === 'Eid al-Adha');
    expect(adha.map((r) => [r.holiday.from, r.holiday.to])).toEqual([
      ['2039-01-04', '2039-01-07'],
      ['2039-12-25', '2039-12-28'],
    ]);
  });

  it('keeps holiday names identical across years (holiday equity compares by name)', () => {
    for (const year of [2025, 2026, 2027]) {
      expect(
        saudiHolidays(year)
          .map((r) => r.holiday.name)
          .sort(),
      ).toEqual(['Eid al-Adha', 'Eid al-Fitr', 'Founding Day', 'National Day']);
    }
  });
});

describe('estimate-key hygiene on the department', () => {
  function dept() {
    return newDepartmentRecord('Holiday Test Dept', 'saudi-scfhs');
  }

  it('adds the Saudi holidays for a year, marking only the Eid estimates', () => {
    const d = addSaudiHolidays(dept(), 2026);
    expect(d.department.holidays).toHaveLength(4);
    expect(Object.keys(d.estimatedHolidays).sort()).toEqual(
      ['Eid al-Adha|2026-05-26', 'Eid al-Fitr|2026-03-20'].sort(),
    );
  });

  it('skips holidays whose name and year already exist, and is idempotent', () => {
    const once = addSaudiHolidays(dept(), 2026);
    const twice = addSaudiHolidays(once, 2026);
    expect(twice.department.holidays).toHaveLength(4);
    expect(twice.estimatedHolidays).toEqual(once.estimatedHolidays);
  });

  it('adds both same-name Eids of one Gregorian year, each with its estimate key, idempotently (plan 018c finding 14)', () => {
    const once = addSaudiHolidays(dept(), 2033);
    expect(once.department.holidays.filter((h) => h.name === 'Eid al-Fitr').map((h) => h.from)).toEqual(['2033-01-03', '2033-12-23']);
    expect(Object.keys(once.estimatedHolidays).sort()).toEqual(['Eid al-Adha|2033-03-11', 'Eid al-Fitr|2033-01-03', 'Eid al-Fitr|2033-12-23']);
    const twice = addSaudiHolidays(once, 2033);
    expect(twice.department.holidays).toHaveLength(5);
    // A neighbouring year never re-adds an Eid that is already there.
    expect(addSaudiHolidays(twice, 2034).department.holidays.filter((h) => h.from === '2033-12-23')).toHaveLength(1);
  });

  it('keeps a same-name holiday from a different year', () => {
    let d = addSaudiHolidays(dept(), 2026);
    d = addSaudiHolidays(d, 2027);
    expect(d.department.holidays).toHaveLength(8);
    expect(d.department.holidays.filter((h) => h.name === 'Eid al-Fitr')).toHaveLength(2);
  });

  it('removes the stale estimate key when an estimated holiday moves', () => {
    const d0 = addSaudiHolidays(dept(), 2026);
    const index = d0.department.holidays.findIndex((h) => h.name === 'Eid al-Adha');
    const d = replaceHolidayAt(d0, index, { name: 'Eid al-Adha', from: '2026-05-27', to: '2026-05-30' });
    expect(d.estimatedHolidays['Eid al-Adha|2026-05-26']).toBeUndefined();
    expect(d.estimatedHolidays['Eid al-Adha|2026-05-27']).toBeUndefined();
  });

  it('keeps the estimate when only the end date changed', () => {
    const d0 = addSaudiHolidays(dept(), 2026);
    const index = d0.department.holidays.findIndex((h) => h.name === 'Eid al-Adha');
    const d = replaceHolidayAt(d0, index, { name: 'Eid al-Adha', from: '2026-05-26', to: '2026-05-30' });
    expect(d.estimatedHolidays[estimateKey('Eid al-Adha', '2026-05-26')]).toBe(true);
  });

  it('removes the estimate key when an estimated holiday is deleted', () => {
    const d0 = addSaudiHolidays(dept(), 2026);
    const index = d0.department.holidays.findIndex((h) => h.name === 'Eid al-Fitr');
    const d = deleteHolidayAt(d0, index);
    expect(d.department.holidays).toHaveLength(3);
    expect(d.estimatedHolidays['Eid al-Fitr|2026-03-20']).toBeUndefined();
    expect(d.estimatedHolidays['Eid al-Adha|2026-05-26']).toBe(true);
  });

  it('leaves a non-estimated holiday without keys when edited or deleted', () => {
    const d0 = addSaudiHolidays(dept(), 2026);
    const index = d0.department.holidays.findIndex((h) => h.name === 'National Day');
    const d1 = replaceHolidayAt(d0, index, { name: 'National Day', from: '2026-09-23', to: '2026-09-24' });
    const d = deleteHolidayAt(d1, index);
    expect(Object.keys(d.estimatedHolidays)).toHaveLength(2);
  });
});
