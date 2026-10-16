import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { readPastedText, readTableFile } from '../table';
import { detectDirectoryColumns } from './detect';
import { buildDirectoryRows, type DirectoryImportRow } from './rows';
import type { DirectoryEntry } from '../../features/directory/types';

function detect(header: string[]) {
  return detectDirectoryColumns(header);
}

function extract(grid: string[][], header: string[], existing?: DirectoryEntry[]) {
  return buildDirectoryRows(grid, detect(header), existing);
}

function entry(partial: Partial<DirectoryEntry> & { service: string; number: string }): DirectoryEntry {
  return { id: 'e-existing', contactType: 'extension', provenance: 'manual', status: 'suggested', ...partial };
}

describe('directory import rows: extraction', () => {
  it('extracts services and exact numbers, leading zeros and + kept', () => {
    const { rows, markerSkips } = extract(
      [
        ['Department', 'Ext'],
        ['Kitchen', '0123'],
        ['Pharmacy line', '+96611234567'],
      ],
      ['Department', 'Ext'],
    );
    expect(markerSkips).toBe(0);
    expect(rows).toEqual([
      { include: true, service: 'Kitchen', contactType: 'extension', number: '0123', problems: [] },
      { include: true, service: 'Pharmacy line', contactType: 'extension', number: '+96611234567', problems: [] },
    ]);
  });

  it('reads every repeated pair', () => {
    const { rows } = extract(
      [
        ['Department', 'Ext', 'Department', 'Ext'],
        ['Kitchen', '0123', 'Lab', '0456'],
        ['IT', '1111', 'Maintenance', '2222'],
      ],
      ['Department', 'Ext', 'Department', 'Ext'],
    );
    expect(rows.map((r) => [r.service, r.number])).toEqual([
      ['Kitchen', '0123'],
      ['Lab', '0456'],
      ['IT', '1111'],
      ['Maintenance', '2222'],
    ]);
  });

  it('folds Arabic digits to ASCII and notes the digit family', () => {
    const { rows } = extract(
      [
        ['القسم', 'التحويلة'],
        ['المطبخ', '٠١٢٣'],
      ],
      ['القسم', 'التحويلة'],
    );
    expect(rows[0]!.number).toBe('0123');
    expect(rows[0]!.service).toBe('المطبخ');
    expect(rows[0]!.problems).toEqual(['Number was written in Arabic digits; stored as Western digits.']);
  });

  it('carries hours and notes from singleton columns', () => {
    const { rows } = extract(
      [
        ['Service', 'Number', 'Hours', 'Notes'],
        ['Kitchen', '0123', 'Sun-Thu 07:00-15:00', 'Ask for the supervisor'],
      ],
      ['Service', 'Number', 'Hours', 'Notes'],
    );
    expect(rows[0]).toMatchObject({ hours: 'Sun-Thu 07:00-15:00', notes: 'Ask for the supervisor' });
  });

  it('guesses the type per pair and lets a type column override it', () => {
    const withColumn = extract(
      [
        ['Department', 'Ext', 'Type'],
        ['Kitchen', '0123', 'direct'],
        ['Lab', '0456', 'بيجر'],
        ['IT', '1111', 'anything'],
      ],
      ['Department', 'Ext', 'Type'],
    );
    expect(withColumn.rows.map((r) => r.contactType)).toEqual(['direct', 'pager', 'extension']);

    const perPair = extract(
      [
        ['Department', 'Ext', 'Department', 'Pager'],
        ['Kitchen', '0123', 'On-call pager', '9207'],
      ],
      ['Department', 'Ext', 'Department', 'Pager'],
    );
    expect(perPair.rows.map((r) => r.contactType)).toEqual(['extension', 'pager']);
  });
});

describe('directory import rows: markers and duplicates', () => {
  it('counts and skips marker cells, never importing them', () => {
    const { rows, markerSkips } = extract(
      [
        ['Department', 'Ext'],
        ['Kitchen', '0123'],
        ['Radiology', '-'],
        ['Stores', 'n/a'],
        ['', '0456'],
        ['Lab', '0456'],
      ],
      ['Department', 'Ext'],
    );
    expect(markerSkips).toBe(3);
    expect(rows.map((r) => r.service)).toEqual(['Kitchen', 'Lab']);
  });

  it('skips fully blank rows without counting them', () => {
    const { rows, markerSkips } = extract(
      [
        ['Department', 'Ext'],
        ['Kitchen', '0123'],
        ['', ''],
        ['', ''],
        ['Lab', '0456'],
      ],
      ['Department', 'Ext'],
    );
    expect(markerSkips).toBe(0);
    expect(rows.map((r) => r.service)).toEqual(['Kitchen', 'Lab']);
  });

  it('unticks an in-file duplicate service+number and names the earlier row', () => {
    const { rows } = extract(
      [
        ['Department', 'Ext'],
        ['Kitchen', '0123'],
        ['kitchen', '0123'],
      ],
      ['Department', 'Ext'],
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]!.include).toBe(true);
    expect(rows[1]!.include).toBe(false);
    expect(rows[1]!.problems).toEqual(['Same service and number as row 1']);
  });

  it('keeps the same service with a different number for the user\'s decision', () => {
    const { rows } = extract(
      [
        ['Department', 'Ext'],
        ['Kitchen', '0123'],
        ['Kitchen', '0456'],
      ],
      ['Department', 'Ext'],
    );
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.include)).toBe(true);
    expect(rows[1]!.problems).toEqual(['Same service, different number — kept for you to decide']);
  });
});

describe('directory import rows: EN/AR pairing', () => {
  it('merges two language columns pairing the same numbers into one bilingual row', () => {
    const { rows } = extract(
      [
        ['Department', 'Ext', 'القسم', 'التحويلة'],
        ['Kitchen', '0123', 'المطبخ', '0123'],
        ['Lab', '0456', 'المختبر', '0456'],
      ],
      ['Department', 'Ext', 'القسم', 'التحويلة'],
    );
    expect(rows).toEqual([
      { include: true, service: 'Kitchen', serviceAr: 'المطبخ', contactType: 'extension', number: '0123', problems: [] },
      { include: true, service: 'Lab', serviceAr: 'المختبر', contactType: 'extension', number: '0456', problems: [] },
    ]);
  });

  it('captures a further same-number name as an alias, not a duplicate', () => {
    const { rows } = extract(
      [
        ['Department', 'Ext', 'Service', 'القسم', 'التحويلة'],
        ['Kitchen', '0123', 'المطبخ', 'المطبخ', '0123'],
      ],
      ['Department', 'Ext', 'Service', 'القسم', 'التحويلة'],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ service: 'Kitchen', serviceAr: 'المطبخ', number: '0123' });
    // The unpaired "Service" column (no number column of its own) is skipped,
    // and the Arabic duplicate does not become an alias of itself.
    expect(rows[0]!.aliases).toBeUndefined();
  });

  it('captures a second Latin name for the same number as an alias', () => {
    const { rows } = extract(
      [
        ['Department', 'Ext', 'Service', 'Ext'],
        ['Kitchen', '0123', 'Catering', '0123'],
      ],
      ['Department', 'Ext', 'Service', 'Ext'],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ service: 'Kitchen', aliases: ['Catering'], number: '0123' });
  });
});

describe('directory import rows: diff against the existing directory', () => {
  it('unticks a row that already exists verbatim', () => {
    const { rows } = extract(
      [
        ['Department', 'Ext'],
        ['Kitchen', '0123'],
        ['Lab', '0456'],
      ],
      ['Department', 'Ext'],
      [entry({ service: 'Kitchen', number: '0123' })],
    );
    expect(rows[0]).toMatchObject({ include: false, problems: ['Already in the directory'] });
    expect(rows[1]!.include).toBe(true);
  });

  it('matches an existing entry through its Arabic name', () => {
    const { rows } = extract(
      [
        ['القسم', 'التحويلة'],
        ['المطبخ', '0123'],
      ],
      ['القسم', 'التحويلة'],
      [entry({ service: 'Kitchen', serviceAr: 'المطبخ', number: '0123' })],
    );
    expect(rows[0]!.include).toBe(false);
    expect(rows[0]!.problems).toEqual(['Already in the directory']);
  });

  it('keeps a changed number ticked and shows the existing one', () => {
    const { rows } = extract(
      [
        ['Department', 'Ext'],
        ['Kitchen', '0456'],
      ],
      ['Department', 'Ext'],
      [entry({ service: 'Kitchen', number: '0123' })],
    );
    expect(rows[0]!.include).toBe(true);
    expect(rows[0]!.problems).toEqual(['The existing entry has 0123']);
  });

  it('is pure: nothing is saved and the inputs are never mutated', () => {
    const grid = [
      ['Department', 'Ext'],
      ['Kitchen', '0123'],
    ];
    const frozen = structuredClone(grid);
    const existing = [entry({ service: 'Kitchen', number: '0123' })];
    const frozenExisting = structuredClone(existing);
    const { rows } = extract(grid, ['Department', 'Ext'], existing);
    expect(rows[0]!.include).toBe(false);
    expect(grid).toEqual(frozen);
    expect(existing).toEqual(frozenExisting);
  });
});

describe('directory import rows: real file round trips (invented data)', () => {
  it('round-trips an .xlsx built with ExcelJS through detection and extraction', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Directory');
    sheet.addRow(['Department', 'Ext', 'Department', 'Ext']);
    sheet.addRow(['Kitchen', '0123', 'Lab', '0456']);
    sheet.addRow(['Radiology', '-', 'Stores', '1111']);
    const file = new File([await workbook.xlsx.writeBuffer()], 'directory.xlsx');

    const sheets = await readTableFile(file);
    const columns = detectDirectoryColumns(sheets[0]!.grid[0]!);
    const { rows, markerSkips } = buildDirectoryRows(sheets[0]!.grid, columns);

    expect(columns.pairs).toHaveLength(2);
    expect(markerSkips).toBe(1);
    expect(rows.map((r: DirectoryImportRow) => [r.service, r.number])).toEqual([
      ['Kitchen', '0123'],
      ['Lab', '0456'],
      ['Stores', '1111'],
    ]);
  });

  it('round-trips a pasted CSV through detection and extraction', async () => {
    const grid = await readPastedText('القسم,التحويلة\nالمطبخ,٠١٢٣\nالمختبر,0456');
    const columns = detectDirectoryColumns(grid[0]!);
    const { rows } = buildDirectoryRows(grid, columns);

    expect(columns.pairs).toEqual([{ service: 0, number: 1, contactType: 'extension' }]);
    expect(rows.map((r) => [r.service, r.number])).toEqual([
      ['المطبخ', '0123'],
      ['المختبر', '0456'],
    ]);
    expect(rows[0]!.problems).toEqual(['Number was written in Arabic digits; stored as Western digits.']);
  });

  it('round-trips a .csv File object end to end', async () => {
    const file = new File([['Department,Ext', 'Kitchen,0123'].join('\n')], 'directory.csv', { type: 'text/csv' });
    const sheets = await readTableFile(file);
    const { rows } = buildDirectoryRows(sheets[0]!.grid, detectDirectoryColumns(sheets[0]!.grid[0]!));
    expect(rows.map((r) => [r.service, r.number])).toEqual([['Kitchen', '0123']]);
  });
});
