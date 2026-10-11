import { describe, expect, it } from 'vitest';
import type { Grid } from '../table';
import { parseRotaGrid } from './parse';
import type { ParsedRota } from './parse';
import { collectPeople, personKey, suggestMerges, suggestPerson } from './identity';

const EMPTY = '';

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

  it('suggests a merge for the same name under two different hints (206i)', () => {
    // A Consultant column and a "Specialist" contact can name one person;
    // the suggestion is offered, never applied.
    const mixed = [
      ...people,
      { key: 'assistant:qabbas', name: 'Qabbas', hint: 'assistant' as const, appearances: 0 },
      { key: 'consultant:qabbas', name: 'Qabbas', hint: 'consultant' as const, appearances: 5 },
    ];
    const suggestions = suggestMerges(mixed);
    expect(suggestions).toContainEqual({
      keep: 'consultant:qabbas',
      merge: 'assistant:qabbas',
      reason: expect.stringContaining('two different Grades'),
    });
    // A merely similar name across hints is not one.
    expect(suggestions.find((s) => s.merge === 'junior:hamdy' && s.keep === 'consultant:hamdi')).toBeUndefined();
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

  it('gives a contact-table person their own section Grade — no phantom consultant twin', () => {
    // Real-file shape (plan 017w): a Specialist listed in the contact table
    // under "SPECIALISTS" who also holds included Calls in the Assitant
    // Consultant column is ONE assistant-Grade person — not a second
    // consultant-Grade Doctor.
    const grid: Grid = [
      ['Date', 'Day', 'Consultant', 'Assitant Consultant', EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'NAME', 'MOBILE', 'NAME', 'MOBILE'],
      [EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'CONSULTANT', EMPTY, 'SPECIALISTS', EMPTY],
      ['46113', 'Wed', 'Dahban', 'Qabbas', EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Dr. Hamdi', '5000000001', 'Dr. Qabbas', '5000000002'],
      [EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Units distribution', EMPTY, EMPTY, EMPTY],
    ];
    const people = collectPeople([parseRotaGrid(grid)]);
    expect(people.find((p) => p.key === 'assistant:qabbas')).toMatchObject({ appearances: 1, phone: '5000000002' });
    expect(people.find((p) => p.key === 'consultant:qabbas')).toBeUndefined();
  });

  it('never collects people from Units rows alone', () => {
    // A name that appears only in the Units table (outside the included Slot
    // columns and the contact table) creates no Doctor (plan 017w).
    const pad = [EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY];
    const lead = [EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY];
    const grid: Grid = [
      ['Date', 'Day', 'Consultant', ...pad, 'NAME', 'MOBILE'],
      ['46113', 'Wed', 'Dahban', ...pad, EMPTY, EMPTY],
      [...lead, 'Units distribution', EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY],
      [...lead, 'Units', 'Consultant', 'A.Consultant', 'Senior', 'Junior'],
      [...lead, 'Unit 1', 'Hamdy', 'Qabbas', 'Hatal', 'Unitsbody'],
    ];
    const people = collectPeople([parseRotaGrid(grid)]);
    expect(people.map((p) => p.key)).toEqual(['consultant:dahban']);
  });

  it('marks a person suspect when a Slot cell is not a name and not a marker', () => {
    // A cell that survives the marker filter but fails looksLikeName stays
    // in the import (nothing is silently dropped) and carries the Check
    // badge into review.
    const base2: ParsedRota = {
      ...base,
      rows: [
        ...base.rows.slice(0, 2),
        { date: '2026-04-03', names: ['Please swap with a colleague soon', 'Fawwaz'] },
      ],
    };
    const people = collectPeople([base2]);
    expect(people.find((p) => p.key === 'consultant:pleaseswapwithacolleaguesoon')).toMatchObject({ suspect: true });
    expect(people.find((p) => p.key === 'consultant:hamdi')?.suspect).toBeUndefined();
  });
});

describe('suggestPerson', () => {
  const people = [
    { key: 'consultant:hamdi', name: 'Hamdi', hint: 'consultant' as const },
    { key: 'consultant:gharbi', name: 'Gharbi', hint: 'consultant' as const },
    { key: 'junior:hamdy', name: 'Hamdy', hint: 'junior' as const },
  ];

  it('suggests the closest person of the same hint under the merge rule', () => {
    expect(suggestPerson('Hamdy', 'consultant', people)?.key).toBe('consultant:hamdi');
    expect(suggestPerson('Ghrbii', 'consultant', people)?.key).toBe('consultant:gharbi');
  });

  it('suggests nobody across hints, for distant names, or for the same name', () => {
    expect(suggestPerson('Hamdi', 'senior', people)).toBeUndefined();
    expect(suggestPerson('Zaid', 'consultant', people)).toBeUndefined();
    expect(suggestPerson('Hamdi', 'consultant', people)).toBeUndefined();
  });
});
