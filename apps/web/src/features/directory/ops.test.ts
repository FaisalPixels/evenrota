import { describe, expect, it } from 'vitest';
import {
  addCalendarMonths,
  addEntry,
  applyDirectoryImport,
  createHospital,
  deleteEntry,
  deleteHospital,
  isReviewOverdue,
  markChecked,
  normaliseEntryNumber,
  renameHospital,
  reopenEntry,
  retireEntry,
  updateEntry,
  validateDirectoryEntry,
  validateHospitalRecord,
} from './ops';
import { CONTACT_TYPES } from './types';
import type { DirectoryOpDeps } from './ops';
import type { DirectoryEntry, HospitalRecord } from './types';
import type { DirectoryImportRow } from '../../import/directory/rows';

function deps(today = '2026-04-01'): DirectoryOpDeps {
  let n = 0;
  return { newId: () => `id-${++n}`, today: () => today };
}

function hospital(): HospitalRecord {
  const [h] = createHospital([], { name: 'Ward A Hospital', nameAr: 'مستشفى الجناح أ' }, deps());
  return addEntry(h!, { service: 'Kitchen', serviceAr: 'المطبخ', contactType: 'extension', number: '0123', provenance: 'manual' }, deps());
}

describe('directory ops: hospitals', () => {
  it('creates a hospital with an empty directory', () => {
    const [h] = createHospital([], { name: 'Ward A Hospital' }, deps());
    expect(h).toMatchObject({ id: 'id-1', name: 'Ward A Hospital', entries: [] });
    expect(h!.nameAr).toBeUndefined();
  });

  it('refuses a blank hospital name', () => {
    expect(() => createHospital([], { name: '   ' }, deps())).toThrow(/non-empty/);
  });

  it('renames a hospital and replaces the Arabic name', () => {
    const start = hospital();
    const [renamed] = renameHospital([start], start.id, { name: 'Ward B Hospital', nameAr: 'مستشفى الجناح ب' });
    expect(renamed!.name).toBe('Ward B Hospital');
    expect(renamed!.nameAr).toBe('مستشفى الجناح ب');
  });

  it('renaming without an Arabic name drops the old one instead of keeping stale text', () => {
    const start = hospital();
    const [renamed] = renameHospital([start], start.id, { name: 'Ward B Hospital' });
    expect(renamed!.nameAr).toBeUndefined();
  });

  it('throws for unknown hospital ids and never mutates the input', () => {
    const start = hospital();
    const frozen = structuredClone(start);
    expect(() => renameHospital([start], 'nope', { name: 'X' })).toThrow(/Unknown hospital/);
    expect(() => deleteHospital([start], 'nope')).toThrow(/Unknown hospital/);
    expect(start).toEqual(frozen);
  });

  it('deletes a hospital', () => {
    const start = hospital();
    expect(deleteHospital([start], start.id)).toEqual([]);
  });
});

describe('directory ops: numbers are exact', () => {
  it('keeps leading zeros: "0123" is stored as "0123", never "123"', () => {
    expect(normaliseEntryNumber('0123')).toBe('0123');
    const h = addEntry(hospital(), { service: 'Lab', contactType: 'extension', number: '0012', provenance: 'manual' }, deps());
    expect(h.entries[1]!.number).toBe('0012');
  });

  it('folds Arabic digit families to ASCII without losing digits', () => {
    expect(normaliseEntryNumber('٠١٢٣')).toBe('0123');
    expect(normaliseEntryNumber('۰۱۲۳')).toBe('0123');
  });

  it('keeps a leading + and strips separators', () => {
    expect(normaliseEntryNumber('+966 11-234 567')).toBe('+96611234567');
  });

  it('refuses a number with no digit at all', () => {
    expect(() => normaliseEntryNumber(' - ext - ')).toThrow(/at least one digit/);
    expect(() => normaliseEntryNumber('')).toThrow(/at least one digit/);
  });
});

describe('directory ops: no mobile type exists', () => {
  it('accepts exactly extension, direct, switchboard and pager', () => {
    expect([...CONTACT_TYPES].sort()).toEqual(['direct', 'extension', 'pager', 'switchboard']);
  });

  it('refuses a mobile contact type at runtime', () => {
    expect(() =>
      validateDirectoryEntry({ id: 'e1', service: 'On call', contactType: 'mobile', number: '0500000001', provenance: 'manual', status: 'suggested' }),
    ).toThrow(/contactType/);
  });

  it('refuses to add or patch an entry into a mobile type', () => {
    const start = hospital();
    expect(() =>
      addEntry(start, { service: 'On call', contactType: 'mobile' as never, number: '0500000001', provenance: 'manual' }, deps()),
    ).toThrow(/contactType/);
    expect(() => updateEntry(start, start.entries[0]!.id, { contactType: 'mobile' as never })).toThrow(/contactType/);
  });
});

describe('directory ops: strict validation refuses every malformed field', () => {
  const valid = {
    id: 'e1', service: 'Kitchen', contactType: 'extension', number: '0123', provenance: 'manual', status: 'suggested',
  };
  const cases: [string, unknown][] = [
    ['missing id', { ...valid, id: undefined }],
    ['missing service', { ...valid, service: '  ' }],
    ['unknown contactType', { ...valid, contactType: 'radio' }],
    ['missing number', { ...valid, number: '' }],
    ['unnormalised number', { ...valid, number: '01-23' }],
    ['unknown status', { ...valid, status: 'approved' }],
    ['unknown provenance', { ...valid, provenance: 'crowd' }],
    ['bad serviceAr', { ...valid, serviceAr: '' }],
    ['bad aliases', { ...valid, aliases: ['Catering', 7] }],
    ['bad verifiedAt', { ...valid, verifiedAt: 'yesterday' }],
    ['bad reviewDue', { ...valid, reviewDue: '01/04/2026' }],
  ];
  for (const [name, raw] of cases) {
    it(`refuses ${name}`, () => {
      expect(() => validateDirectoryEntry(raw)).toThrow();
    });
  }

  it('refuses a malformed hospital without writing anything', () => {
    const start = hospital();
    const frozen = structuredClone(start);
    expect(() => validateHospitalRecord({ ...start, entries: [{ ...start.entries[0], number: '' }] })).toThrow();
    expect(() => validateHospitalRecord({ ...start, entries: 'kitchen' })).toThrow();
    expect(() => validateHospitalRecord({ ...start, name: '' })).toThrow();
    expect(start).toEqual(frozen);
  });
});

describe('directory ops: entry lifecycle', () => {
  it('new entries land as suggested with manual provenance', () => {
    const h = hospital();
    expect(h.entries[0]).toMatchObject({ status: 'suggested', provenance: 'manual' });
  });

  it('updates an entry and re-normalises its number', () => {
    const start = hospital();
    const id = start.entries[0]!.id;
    const next = updateEntry(start, id, { service: 'Catering', number: '٠٤٥٦' });
    expect(next.entries[0]).toMatchObject({ service: 'Catering', number: '0456' });
    expect(start.entries[0]!.number).toBe('0123');
  });

  it('retires, then re-opens as suggested for re-review', () => {
    const start = hospital();
    const id = start.entries[0]!.id;
    const retired = retireEntry(start, id);
    expect(retired.entries[0]!.status).toBe('retired');
    const reopened = reopenEntry(retired, id);
    expect(reopened.entries[0]!.status).toBe('suggested');
  });

  it('re-opening a non-retired entry throws', () => {
    const start = hospital();
    expect(() => reopenEntry(start, start.entries[0]!.id)).toThrow(/retired/);
  });

  it('throws for unknown entry ids', () => {
    const start = hospital();
    expect(() => updateEntry(start, 'nope', { service: 'X' })).toThrow(/Unknown directory entry/);
    expect(() => retireEntry(start, 'nope')).toThrow(/Unknown directory entry/);
    expect(() => deleteEntry(start, 'nope')).toThrow(/Unknown directory entry/);
  });

  it('deletes the last entry, leaving an empty directory', () => {
    const start = hospital();
    const next = deleteEntry(start, start.entries[0]!.id);
    expect(next.entries).toEqual([]);
    expect(start.entries).toHaveLength(1);
  });
});

describe('directory ops: mark checked', () => {
  it('stamps verifiedAt and defaults reviewDue to today + 12 months', () => {
    const start = hospital();
    const next = markChecked(start, start.entries[0]!.id, deps('2026-04-01'));
    expect(next.entries[0]).toMatchObject({ verifiedAt: '2026-04-01', reviewDue: '2027-04-01', status: 'confirmed' });
  });

  it('accepts an explicit review date and keeps a confirmed status', () => {
    let start = hospital();
    start = markChecked(start, start.entries[0]!.id, deps('2026-04-01'));
    const next = markChecked(start, start.entries[0]!.id, deps('2026-06-01'), '2026-09-01');
    expect(next.entries[0]).toMatchObject({ verifiedAt: '2026-06-01', reviewDue: '2026-09-01', status: 'confirmed' });
  });

  it('refuses to mark a retired entry checked', () => {
    const start = hospital();
    const retired = retireEntry(start, start.entries[0]!.id);
    expect(() => markChecked(retired, start.entries[0]!.id, deps())).toThrow(/Re-open/);
  });

  it('adds calendar months without a Date, clamped to month end', () => {
    expect(addCalendarMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addCalendarMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addCalendarMonths('2026-04-01', 12)).toBe('2027-04-01');
    expect(addCalendarMonths('2026-10-15', 3)).toBe('2027-01-15');
  });
});

describe('directory ops: review overdue', () => {
  const entry = (reviewDue?: string): DirectoryEntry => ({
    id: 'e1', service: 'Kitchen', contactType: 'extension', number: '0123', provenance: 'manual', status: 'confirmed', ...(reviewDue ? { reviewDue } : {}),
  });

  it('is overdue only when reviewDue is past today', () => {
    expect(isReviewOverdue(entry('2026-03-31'), '2026-04-01')).toBe(true);
    expect(isReviewOverdue(entry('2026-04-01'), '2026-04-01')).toBe(false);
    expect(isReviewOverdue(entry('2026-04-02'), '2026-04-01')).toBe(false);
    expect(isReviewOverdue(entry(), '2026-04-01')).toBe(false);
  });
});

describe('directory ops: applyDirectoryImport', () => {
  const rows: DirectoryImportRow[] = [
    { include: true, service: 'Kitchen', serviceAr: 'المطبخ', contactType: 'extension', number: '0123', problems: [] },
    { include: false, service: 'Lab', contactType: 'extension', number: '0456', problems: ['Already in the directory'] },
    { include: true, service: 'On-call pager', contactType: 'pager', number: '9207', problems: [] },
  ];

  it('adds only the ticked rows, always as suggested with excel provenance', () => {
    const next = applyDirectoryImport(hospital(), rows, deps());
    expect(next.entries).toHaveLength(3); // the manual Kitchen plus two imported
    const imported = next.entries.slice(1);
    expect(imported.map((e) => [e.service, e.number, e.status, e.provenance])).toEqual([
      ['Kitchen', '0123', 'suggested', 'excel'],
      ['On-call pager', '9207', 'suggested', 'excel'],
    ]);
    expect(imported[0]).toMatchObject({ serviceAr: 'المطبخ' });
  });

  it('never marks an import confirmed even when the caller asks otherwise in the row', () => {
    const next = applyDirectoryImport(hospital(), [{ include: true, service: 'Kitchen', contactType: 'extension', number: '0123', problems: [], status: 'confirmed' } as DirectoryImportRow], deps());
    expect(next.entries[1]).toMatchObject({ status: 'suggested', provenance: 'excel' });
  });

  it('writes hospitals only: the hospital identity is intact and no other record shape is returned', () => {
    const start = hospital();
    const next = applyDirectoryImport(start, rows, deps());
    expect(next).toEqual({ id: start.id, name: start.name, nameAr: start.nameAr, entries: [...start.entries, ...next.entries.slice(1)] });
    expect(Object.keys(next).sort()).toEqual(['entries', 'id', 'name', 'nameAr']);
  });

  it('refuses a malformed included row instead of defaulting it', () => {
    expect(() => applyDirectoryImport(hospital(), [{ include: true, service: '  ', contactType: 'extension', number: '0123', problems: [] }], deps())).toThrow(/service/);
    expect(() => applyDirectoryImport(hospital(), [{ include: true, service: 'Kitchen', contactType: 'extension', number: '', problems: [] }], deps())).toThrow();
    expect(() => applyDirectoryImport(hospital(), [{ include: true, service: 'Kitchen', contactType: 'mobile' as never, number: '0500000001', problems: [] }], deps())).toThrow(/contactType/);
  });

  it('keeps the input rows and hospital untouched', () => {
    const start = hospital();
    const frozenRows = structuredClone(rows);
    const frozen = structuredClone(start);
    applyDirectoryImport(start, rows, deps());
    expect(rows).toEqual(frozenRows);
    expect(start).toEqual(frozen);
  });
});
