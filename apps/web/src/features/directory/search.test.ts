import { describe, expect, it } from 'vitest';
import { displayName, entryMatches, numberKey, searchEntries, searchKey } from './search';
import type { DirectoryEntry } from './types';

function entry(over: Partial<DirectoryEntry> = {}): DirectoryEntry {
  return {
    id: 'e1',
    service: 'Kitchen',
    serviceAr: 'المطبخ',
    aliases: ['Catering', 'التموين'],
    contactType: 'extension',
    number: '0123',
    provenance: 'manual',
    status: 'suggested',
    ...over,
  };
}

describe('directory search keys', () => {
  it('normalises case and spacing', () => {
    expect(searchKey('  KITCHEN  Main ')).toBe('kitchen main');
  });

  it('folds both Arabic digit families', () => {
    expect(searchKey('٠١٢٣')).toBe('0123');
    expect(searchKey('۰۱۲۳')).toBe('0123');
    expect(numberKey('01-23')).toBe('0123');
    expect(numberKey('+966 11')).toBe('+96611');
  });
});

describe('directory bilingual search matrix', () => {
  it('finds the Kitchen from English, Arabic, aliases and digits', () => {
    const e = entry();
    for (const query of ['kitchen', 'KITCHEN', 'مطبخ', 'المطبخ', 'catering', 'التموين', '0123', '123', '٠١٢٣', '۰۱۲۳']) {
      expect(entryMatches(e, query), `query ${query}`).toBe(true);
    }
  });

  it('matches leading-zero numbers exactly, without confusing 0123 with a bare 123 entry', () => {
    const zero = entry({ id: 'a', number: '0123' });
    const bare = entry({ id: 'b', number: '1234' });
    expect(searchEntries([zero, bare], '0123').map((e) => e.id)).toEqual(['a']);
  });

  it('does not match unrelated text', () => {
    expect(entryMatches(entry(), 'pharmacy')).toBe(false);
    expect(entryMatches(entry(), '9999')).toBe(false);
  });

  it('an empty query matches everything', () => {
    expect(entryMatches(entry(), '   ')).toBe(true);
  });

  it('hides retired entries by default but keeps them behind the history flag', () => {
    const retired = entry({ id: 'r', status: 'retired' });
    expect(searchEntries([retired], '')).toEqual([]);
    expect(searchEntries([retired], '', true).map((e) => e.id)).toEqual(['r']);
  });
});

describe('directory display names', () => {
  it('shows English in English and Arabic in Arabic', () => {
    const e = entry();
    expect(displayName(e, 'en')).toBe('Kitchen');
    expect(displayName(e, 'ar')).toBe('المطبخ');
  });

  it('falls back to English when no Arabic name exists', () => {
    const e = entry({ serviceAr: undefined });
    expect(displayName(e, 'ar')).toBe('Kitchen');
  });
});
