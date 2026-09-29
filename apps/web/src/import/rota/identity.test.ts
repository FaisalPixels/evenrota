import { describe, expect, it } from 'vitest';
import type { ParsedRota } from './parse';
import { collectPeople, personKey, suggestMerges } from './identity';

describe('personKey', () => {
  it('separates two people who share a name across Grades', () => {
    expect(personKey('Ziyad', 'consultant')).not.toBe(personKey('Ziyad', 'junior'));
  });
});

describe('suggestMerges', () => {
  const people = [
    { key: 'consultant:hamdi', name: 'Hamdi', hint: 'consultant' as const },
    { key: 'consultant:hamdy', name: 'Hamdy', hint: 'consultant' as const },
    { key: 'consultant:gharbi', name: 'Gharbi', hint: 'consultant' as const },
    { key: 'consultant:ghrbii', name: 'Ghrbii', hint: 'consultant' as const },
    { key: 'junior:fgharbi', name: 'F. Gharbi', hint: 'junior' as const },
    { key: 'junior:ziyad', name: 'Ziyad', hint: 'junior' as const },
  ];

  it('suggests one-edit spellings within the same hint', () => {
    const suggestions = suggestMerges(people);
    expect(suggestions).toContainEqual({ keep: 'consultant:hamdi', merge: 'consultant:hamdy', reason: expect.stringContaining('1 edit') });
  });

  it('suggests two edits when both names are six letters or more', () => {
    const suggestions = suggestMerges(people);
    expect(suggestions).toContainEqual({ keep: 'consultant:gharbi', merge: 'consultant:ghrbii', reason: expect.stringContaining('2 edits') });
  });

  it('never suggests across hints', () => {
    const suggestions = suggestMerges(people);
    expect(suggestions.every((s) => s.keep.split(':')[0] === s.merge.split(':')[0])).toBe(true);
    expect(suggestions.find((s) => s.keep === 'junior:fgharbi' && s.merge === 'consultant:gharbi')).toBeUndefined();
  });
});

describe('collectPeople', () => {
  const base: ParsedRota = {
    month: '2026-04',
    slotColumns: [
      { col: 2, header: 'Consultant', gradeHint: 'consultant', empty: false },
      { col: 3, header: 'Jonior ward', gradeHint: 'junior', empty: false },
    ],
    rows: [
      { date: '2026-04-01', names: ['Hamdi', 'Fawwaz'] },
      { date: '2026-04-02', names: ['Hamdi', 'Fawwaz'] },
      { date: '2026-04-03', names: ['Hamdy', 'Fawwaz'] },
    ],
    contacts: [
      { name: 'Dr. Hamdi', phone: '5000000001', section: 'consultant' },
      { name: 'Dr. Hamdy', phone: '5000000002', section: 'consultant' },
    ],
    units: [],
    header: {},
    signatures: [],
    warnings: [],
  };

  it('merges by key, keeps the most frequent spelling, and attaches phones', () => {
    const people = collectPeople([base]);
    const hamdi = people.find((p) => p.key === 'consultant:hamdi');
    expect(hamdi).toMatchObject({ name: 'Hamdi', hint: 'consultant', phone: '5000000001', appearances: 2 });
  });

  it('introduces contact-only people with zero appearances', () => {
    const withNeverOnCall: ParsedRota = {
      ...base,
      contacts: [...base.contacts, { name: 'Dr. Newcomer', phone: '5000000009', section: 'consultant' }],
    };
    const newcomer = collectPeople([withNeverOnCall]).find((p) => p.key === 'consultant:newcomer');
    expect(newcomer).toMatchObject({ appearances: 0, phone: '5000000009' });
  });

  it('merges people across several files', () => {
    const may: ParsedRota = { ...base, month: '2026-05', rows: [{ date: '2026-05-01', names: ['Hamdi', 'Fawwaz'] }] };
    const hamdi = collectPeople([base, may]).find((p) => p.key === 'consultant:hamdi');
    expect(hamdi!.appearances).toBe(3);
  });
});
