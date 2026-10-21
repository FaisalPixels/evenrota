import { describe, expect, it } from 'vitest';
import { contactTypeFromValue, detectDirectoryColumns, detectDirectoryColumnsInGrid } from './detect';

describe('directory import detection: repeated pairs', () => {
  it('finds two side-by-side pairs', () => {
    const detected = detectDirectoryColumns(['Department', 'Ext', 'Department', 'Ext']);
    expect(detected.headerRow).toBe(true);
    expect(detected.pairs).toEqual([
      { service: 0, number: 1, contactType: 'extension' },
      { service: 2, number: 3, contactType: 'extension' },
    ]);
  });

  it('finds three side-by-side pairs', () => {
    const detected = detectDirectoryColumns(['Department', 'Ext', 'Department', 'Ext', 'Department', 'Ext']);
    expect(detected.pairs.map((p) => [p.service, p.number])).toEqual([
      [0, 1],
      [2, 3],
      [4, 5],
    ]);
  });

  it('finds one pair', () => {
    const detected = detectDirectoryColumns(['Service', 'Number']);
    expect(detected.pairs).toEqual([{ service: 0, number: 1, contactType: 'extension' }]);
  });

  it('guesses the contact type from each pair\'s number header', () => {
    const detected = detectDirectoryColumns(['Department', 'Extension', 'Department', 'Direct', 'Department', 'Pager', 'Department', 'المقسم']);
    expect(detected.pairs.map((p) => p.contactType)).toEqual(['extension', 'direct', 'pager', 'switchboard']);
  });

  it('pairs across an intervening Type column', () => {
    const detected = detectDirectoryColumns(['Service', 'Type', 'Number']);
    expect(detected.pairs).toEqual([{ service: 0, number: 2, contactType: 'extension' }]);
    expect(detected.type).toBe(1);
  });

  it('does not pair a number column with the next pair\'s service column', () => {
    // In a service-first sheet, pair 1's Ext never pairs with pair 2's Department.
    const detected = detectDirectoryColumns(['Department', 'Ext', 'Department', 'Ext']);
    expect(detected.pairs).toEqual([
      { service: 0, number: 1, contactType: 'extension' },
      { service: 2, number: 3, contactType: 'extension' },
    ]);
  });

  it('pairs a number-first sheet ("Ext | Department") number to the left', () => {
    expect(detectDirectoryColumns(['Ext', 'Department']).pairs).toEqual([{ service: 1, number: 0, contactType: 'extension' }]);
    expect(detectDirectoryColumns(['Ext', 'Department', 'Pager', 'Service']).pairs).toEqual([
      { service: 1, number: 0, contactType: 'extension' },
      { service: 3, number: 2, contactType: 'pager' },
    ]);
  });

  it('reads punctuated and phone-style headers', () => {
    for (const header of ['Ext.', 'Ext No', 'Ext. No.', 'Tel', 'Tel:', 'Phone', 'Telephone', 'هاتف']) {
      expect(detectDirectoryColumns(['Department', header]).pairs, header).toEqual([{ service: 0, number: 1, contactType: 'extension' }]);
    }
  });

  it('pairs a twin Arabic service column with the number column on its left', () => {
    expect(detectDirectoryColumns(['Department', 'Ext', 'القسم']).pairs).toEqual([
      { service: 0, number: 1, contactType: 'extension' },
      { service: 2, number: 1, contactType: 'extension' },
    ]);
  });

  it('finds the header under title rows', () => {
    const detected = detectDirectoryColumnsInGrid([['Hospital directory 2026'], [''], ['Department', 'Ext'], ['Kitchen', '0123']]);
    expect(detected).toMatchObject({ headerRow: true, headerRowIndex: 2, pairs: [{ service: 0, number: 1 }] });
  });
});

describe('directory import detection: headers', () => {
  it('reads bilingual Arabic headers', () => {
    const detected = detectDirectoryColumns(['القسم', 'التحويلة', 'الوحدة', 'رقم التحويلة']);
    expect(detected.headerRow).toBe(true);
    expect(detected.pairs.map((p) => [p.service, p.number, p.contactType])).toEqual([
      [0, 1, 'extension'],
      [2, 3, 'extension'],
    ]);
  });

  it('normalises header spacing and case', () => {
    const detected = detectDirectoryColumns(['  Department  ', 'EXT']);
    expect(detected.pairs).toEqual([{ service: 0, number: 1, contactType: 'extension' }]);
  });

  it('detects type, hours and notes singleton columns beside the pairs', () => {
    const detected = detectDirectoryColumns(['Department', 'Ext', 'Hours', 'Notes', 'Department', 'Ext']);
    expect(detected.pairs.map((p) => [p.service, p.number])).toEqual([
      [0, 1],
      [4, 5],
    ]);
    expect(detected.type).toBeUndefined();
    expect(detected.hours).toBe(2);
    expect(detected.notes).toBe(3);
  });

  it('maps a type column value to a contact type in both languages', () => {
    expect(contactTypeFromValue('Extension')).toBe('extension');
    expect(contactTypeFromValue('direct line')).toBe('direct');
    expect(contactTypeFromValue('البيجر')).toBe('pager');
    expect(contactTypeFromValue('المقسم')).toBe('switchboard');
    expect(contactTypeFromValue('whatever')).toBeUndefined();
  });
});

describe('directory import detection: no header and refusals', () => {
  it('proposes the first two columns for headerless data', () => {
    const detected = detectDirectoryColumns(['Kitchen', '0123', 'Lab', '0456']);
    expect(detected.headerRow).toBe(false);
    expect(detected.pairs).toEqual([{ service: 0, number: 1, contactType: 'extension' }]);
  });

  it('proposes zero pairs for a Name/Grade/Phone sheet', () => {
    const detected = detectDirectoryColumns(['Name', 'Grade', 'Level', 'Mobile', 'Unit']);
    expect(detected.pairs).toEqual([]);
    expect(detected.headerRow).toBe(true);
  });

  it('proposes zero pairs for a staff sheet with Unit/Ward and Phone/Tel columns (never a doctor\'s number as a service)', () => {
    for (const header of [['Name', 'Unit', 'Phone'], ['Name', 'Ward', 'Tel'], ['Doctor', 'Unit', 'Mobile']]) {
      expect(detectDirectoryColumns(header).pairs, header.join('|')).toEqual([]);
      expect(detectDirectoryColumnsInGrid([header, ['Test Resident A', 'Ward 5', '0500000001']]).pairs, header.join('|')).toEqual([]);
    }
  });

  it('proposes zero pairs for an empty header', () => {
    expect(detectDirectoryColumns([]).pairs).toEqual([]);
  });
});
