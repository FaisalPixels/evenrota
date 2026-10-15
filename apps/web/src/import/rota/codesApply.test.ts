import { describe, expect, it } from 'vitest';
import { applyCodesImport, type CodesApplyPlan } from './codesApply';
import { codesMonthDiff, initCodesFiles, newSlotDefaults, proposedCodesCalls, type CodesFileReview, type CodesPersonChoice } from '../../features/import-rota/codesReview';
import type { DepartmentRecord } from '../../state/types';
import type { Slot } from '@rota/engine';

const slots: Slot[] = [
  { id: 'day', name: 'Day', gradeIds: [], hours: { weekday: { start: '07:00', hours: 15 } }, code: 'D' },
];

const record = (months: DepartmentRecord['months'] = {}): DepartmentRecord => ({
  department: {
    id: 'dept', name: 'Test Department', grades: [{ id: 'consultant', name: 'Consultant', isResident: false }], slots,
    doctors: [], units: [], attachments: [], weekendDays: [6, 0], holidays: [], rules: {} as DepartmentRecord['department']['rules'],
    trainingYearStartMonth: 1,
  },
  presetId: 'generic', unitLabel: 'Unit', setupComplete: true, firstMonth: null, leaves: [], dayOffRequests: [],
  requestCapPerMonth: 2, preferences: [], history: [], openingTotals: [], openingBalanceSkipped: false, holidayHistory: [],
  estimatedHolidays: {}, months, exportLayout: { organisation: 'Test', title: 'Rota', signatures: [], includePhonesInHtml: false },
});

/** A decided April review: D keeps the existing Day slot, N creates one, OFF is off, SL is a leave. */
function decidedFile(grid?: string[][]): CodesFileReview {
  const { files } = initCodesFiles([{ kind: 'workbook', fileName: 'a.xlsx', sheets: [{ sheetName: null, grid: grid ?? aprilGrid() }] }], [], slots);
  const file = files[0]!;
  const set = (token: string, meaning: { kind: 'slot'; slotId: string } | { kind: 'slot'; newSlot: ReturnType<typeof newSlotDefaults> } | { kind: 'off' } | { kind: 'leave'; type: string }): void => {
    const entry = file.conventions.tokens.find((candidate) => candidate.token === token);
    if (entry) entry.meaning = meaning;
  };
  set('D', { kind: 'slot', slotId: 'day' });
  set('N', { kind: 'slot', newSlot: newSlotDefaults('N') });
  set('OFF', { kind: 'off' });
  set('SL', { kind: 'leave', type: 'Sick leave' });
  file.conventions.blank = { kind: 'off' };
  return file;
}

function aprilGrid(): string[][] {
  return [
    ['Name', '2026-04-01', '2026-04-02', '2026-04-03'],
    ['Dr Test', 'D', '', 'OFF'],
    ['Dr Other', 'N', 'SL', 'D'],
  ];
}

function planOf(file: CodesFileReview, people: CodesPersonChoice[], slotGrades: Record<string, string | undefined>, replaceMonths: Record<string, boolean> = {}): CodesApplyPlan {
  return { files: [file], people, slotGrades, replaceMonths, firstMonth: '2026-05' };
}

const gradedPeople = (file: CodesFileReview): CodesPersonChoice[] =>
  [...new Set([file])].flatMap(() => [
    { key: 'unknown:test', name: 'Test', hint: 'unknown' as const, gradeId: 'consultant', appearances: 1 },
    { key: 'unknown:other', name: 'Other', hint: 'unknown' as const, gradeId: 'consultant', appearances: 1 },
  ]);

describe('217b codesApply: staged apply', () => {
  it('creates the reviewed Slot with its code and grade, the doctors, and the month with its imported revision', () => {
    const file = decidedFile();
    const warnings: string[] = [];
    let id = 0;
    const applied = applyCodesImport(record(), planOf(file, gradedPeople(file), { n: 'consultant' }), warnings, {
      newId: () => `id-${id++}`,
      now: () => '2026-04-30T12:00:00.000Z',
    });
    expect(warnings).toEqual([]);
    // The new Slot carries its code, reviewed hours and count 1.
    const night = applied.department.slots.find((slot) => slot.code === 'N')!;
    expect(night).toMatchObject({ name: 'N', gradeIds: ['consultant'], count: { weekday: 1 } });
    expect(night.hours.weekday.start).toBe('16:00');
    expect(applied.department.doctors.map((doctor) => [doctor.name, doctor.gradeId])).toEqual([['Test', 'consultant'], ['Other', 'consultant']]);
    const month = applied.months['2026-04']!;
    expect(month.draft.map((call) => [call.date, call.slotId, call.doctorId])).toEqual([
      ['2026-04-01', 'day', 'id-0'],
      ['2026-04-01', 'id-2', 'id-1'],
      ['2026-04-03', 'day', 'id-1'],
    ]);
    expect(month.revisions).toEqual([{ number: 0, publishedAt: '2026-04-30T12:00:00.000Z', calls: month.draft, changes: [], importedFrom: 'a.xlsx' }]);
    expect(applied.firstMonth).toBe('2026-05');
    // History is never written: imported Calls count only through monthInput.
    expect(applied.history).toEqual([]);
  });

  it('refuses a gradeless person before building anything, and an invalid new Slot returns the record unchanged', () => {
    const file = decidedFile();
    const people = gradedPeople(file).map((person, index) => (index === 0 ? { ...person, gradeId: undefined } : person));
    expect(() => applyCodesImport(record(), planOf(file, people, { n: 'consultant' }))).toThrow(/Grade/);
    const invalid = decidedFile();
    invalid.conventions.tokens.find((entry) => entry.token === 'N')!.meaning = { kind: 'slot', newSlot: { ...newSlotDefaults('N'), code: 'TOOLONG' } };
    const warnings: string[] = [];
    const unchanged = applyCodesImport(record(), planOf(invalid, gradedPeople(invalid), {}), warnings);
    expect(unchanged.months['2026-04']).toBeUndefined();
    expect(warnings.join(' ')).toContain('Check this Slot');
  });

  it('never creates a Slot whose code or name already exists, across tokens and files', () => {
    const file = decidedFile([
      ['Name', '2026-04-01', '2026-04-02'],
      ['Dr Test', 'D', ''],
      ['Dr Other', '', 'N'],
    ]);
    // A token wanting the code of the department's existing Day slot joins it.
    file.conventions.tokens.find((entry) => entry.token === 'N')!.meaning = { kind: 'slot', newSlot: { ...newSlotDefaults('N'), name: 'Day Shift', code: 'D' } };
    const applied = applyCodesImport(record(), planOf(file, gradedPeople(file), {}), []);
    expect(applied.department.slots).toHaveLength(1);
    expect(applied.months['2026-04']!.draft.every((call) => call.slotId === 'day')).toBe(true);
  });

  it('deduplicates a cell that maps twice to one Slot, with a warning, and refuses over-capacity cells', () => {
    const both = decidedFile([
      ['Name', '2026-04-01'],
      ['Dr Test', 'D / D2'],
    ]);
    both.conventions.tokens.find((entry) => entry.token === 'D2')!.meaning = { kind: 'slot', slotId: 'day' };
    const warnings: string[] = [];
    const applied = applyCodesImport(record(), planOf(both, gradedPeople(both), {}), warnings);
    expect(applied.months['2026-04']!.draft).toHaveLength(1);
    expect(warnings.join(' ')).toContain('appears twice in this Slot');
    // Two doctors in a count-1 Slot on one date aborts the whole import, as the name grid does.
    const full = decidedFile([
      ['Name', '2026-04-01'],
      ['Dr Test', 'D'],
      ['Dr Other', 'D'],
    ]);
    const capacityWarnings: string[] = [];
    const refused = applyCodesImport(record(), planOf(full, gradedPeople(full), {}), capacityWarnings);
    expect(refused.months['2026-04']).toBeUndefined();
    expect(capacityWarnings.join(' ')).toContain('exceed the reviewed demand');
  });
});

describe('217b codesApply: re-import diff and replaceExisting', () => {
  function appliedRecord(): DepartmentRecord {
    const file = decidedFile();
    let id = 0;
    return applyCodesImport(record(), planOf(file, gradedPeople(file), { n: 'consultant' }), [], { newId: () => `id-${id++}`, now: () => '2026-04-30T12:00:00.000Z' });
  }

  it('shows the reviewable diff of a re-import, with Slot and doctor names', () => {
    const base = appliedRecord();
    // The re-imported grid moves 1 April to the other doctor and drops 3 April.
    const changed = decidedFile([
      ['Name', '2026-04-01', '2026-04-02', '2026-04-03'],
      ['Dr Test', '', '', 'OFF'],
      ['Dr Other', 'D / N', 'SL', ''],
    ]);
    const people = gradedPeople(changed);
    const view = codesMonthDiff(base, changed, people);
    expect(view.counts).toEqual({ added: 1, removed: 2, kept: 1 });
    const byName = view.cells.map((cell) => [cell.date, cell.slotName, cell.added.join('|'), cell.removed.join('|')]);
    // The Night Call is kept (the new-Slot meaning resolves to the applied
    // record's own "N" Slot); the Day Calls move and drop.
    expect(byName).toEqual([
      ['2026-04-01', 'Day', 'Other', 'Test'],
      ['2026-04-03', 'Day', '', 'Other'],
    ]);
    // The proposed view agrees with what a replaced apply would write.
    expect(proposedCodesCalls(base, changed, people)).toHaveLength(2);
  });

  it('keeps an existing month untouched without the explicit authorisation, and replaces it with', () => {
    const base = appliedRecord();
    const before = JSON.stringify(base.months['2026-04']);
    const file = decidedFile();
    const warnings: string[] = [];
    const kept = applyCodesImport(base, planOf(file, gradedPeople(file), { n: 'consultant' }), warnings);
    expect(warnings.join(' ')).toContain('already exists and was left unchanged');
    expect(JSON.stringify(kept.months['2026-04'])).toBe(before);
    expect(kept.department.doctors).toHaveLength(2); // doctors still link, nothing duplicated
    const replaced = applyCodesImport(base, planOf(file, gradedPeople(file), { n: 'consultant' }, { '2026-04': true }), []);
    // A replaced month starts from the imported Calls: a fresh revision list,
    // never a rewrite of the published history.
    expect(replaced.months['2026-04']!.draft).toHaveLength(3);
    expect(replaced.months['2026-04']!.revisions).toHaveLength(1);
    expect(replaced.months['2026-04']!.revisions[0]!.calls).not.toBe(base.months['2026-04']!.revisions[0]!.calls);
  });

  it.each([0, 1])('preserves published Revision %s of a replaced month from a direct caller (history stays readable)', (number) => {
    const base = appliedRecord();
    const published = {
      ...base,
      months: {
        '2026-04': {
          ...base.months['2026-04']!,
          revisions: [
            { number, publishedAt: '2026-04-02T12:00:00.000Z', calls: base.months['2026-04']!.draft, changes: [] },
          ],
        },
      },
    };
    const file = decidedFile();
    const replaced = applyCodesImport(published, planOf(file, gradedPeople(file), { n: 'consultant' }, { '2026-04': true }), []);
    // The import's revision is its own; the published revision object is untouched.
    expect(replaced.months['2026-04']!.revisions).toHaveLength(2);
    expect(replaced.months['2026-04']!.revisions[0]).toEqual(published.months['2026-04']!.revisions[0]);
    expect(published.months['2026-04']!.revisions[0]!.publishedAt).toBe('2026-04-02T12:00:00.000Z');
  });
});

 describe('217b apply refusal boundaries', () => {
  it('refuses unresolved tokens, missing Slots and a second Slot across continuation rows atomically', () => {
    for (const value of ['unknown', 'missing', 'conflict']) {
      const file = decidedFile();
      if (value === 'unknown') file.conventions.tokens.find(t => t.token === 'D')!.meaning = { kind: 'unknown' };
      if (value === 'missing') file.conventions.tokens.find(t => t.token === 'D')!.meaning = { kind: 'slot', slotId: 'missing' };
      if (value === 'conflict') file.grid = [['Name', '2026-04-01'], ['Dr Test', 'D'], ['', 'N']];
      const base = record();
      expect(applyCodesImport(base, planOf(file, gradedPeople(file), { n: 'consultant' }))).toBe(base);
    }
  });
  it('applies the reviewed leave rather than discarding its meaning', () => {
    const file = decidedFile();
    const applied = applyCodesImport(record(), planOf(file, gradedPeople(file), { n: 'consultant' }));
    expect(applied.leaves).toContainEqual(expect.objectContaining({doctorId: applied.department.doctors[1]!.id, from: '2026-04-02', to: '2026-04-02', type: 'Sick leave'}));
  });
  it('does not create people or Slots for a month without replace authorisation', () => {
    const base = record({'2026-04': {month:'2026-04', draft:[], pinned:[], revisions:[]}});
    const file = decidedFile();
    expect(applyCodesImport(base, planOf(file, gradedPeople(file), {n:'consultant'}))).toBe(base);
  });
});

describe('217b remembered code conventions', () => {
  it('a confirmed review remembers resolved meanings, new Slots by their created id, and never the blank rule', () => {
    const file = decidedFile();
    let id = 0;
    const applied = applyCodesImport(record(), planOf(file, gradedPeople(file), { n: 'consultant' }), [], {
      newId: () => `id-${id++}`,
      now: () => '2026-04-30T12:00:00.000Z',
    });
    const nightId = applied.department.slots.find((slot) => slot.code === 'N')!.id;
    expect(applied.codeConventions).toEqual({ tokens: [
      { token: 'D', meaning: { kind: 'slot', slotId: 'day' } },
      { token: 'OFF', meaning: { kind: 'off' } },
      { token: 'N', meaning: { kind: 'slot', slotId: nightId } },
      { token: 'SL', meaning: { kind: 'leave', type: 'Sick leave' } },
    ] });
    // The per-file blank rule is reviewed afresh and never remembered.
    expect(JSON.stringify(applied.codeConventions)).not.toContain('blank');
  });

  it('the latest review wins per token fold and merges what earlier reviews taught', () => {
    const file = decidedFile();
    const base: DepartmentRecord = { ...record(), codeConventions: { tokens: [
      { token: 'D', meaning: { kind: 'slot', slotId: 'day' } },
      { token: 'E', meaning: { kind: 'leave', type: 'Education' } },
      { token: 'OLD', meaning: { kind: 'off' } },
    ] } };
    const applied = applyCodesImport(base, planOf(file, gradedPeople(file), { n: 'consultant' }), [], { newId: () => 'night-id', now: () => '2026-04-30T12:00:00.000Z' });
    const tokens = Object.fromEntries(applied.codeConventions!.tokens.map(({ token, meaning }) => [token, meaning]));
    expect(tokens['E']).toEqual({ kind: 'leave', type: 'Education' });
    expect(tokens['OLD']).toEqual({ kind: 'off' });
    // D was re-confirmed; N joined with the id the apply created.
    expect(tokens['D']).toEqual({ kind: 'slot', slotId: 'day' });
    expect(tokens['N']).toEqual({ kind: 'slot', slotId: 'night-id' });
  });

  it('drops remembered meanings whose Slot no longer exists and omits the key when nothing is left', () => {
    const grid = [
      ['Name', '2026-04-01', '2026-04-02', '2026-04-03'],
      ['Dr Test', 'D', '', 'OFF'],
      ['Dr Other', '', 'SL', 'D'],
    ];
    const file = decidedFile(grid);
    file.conventions.tokens = file.conventions.tokens.filter((entry) => entry.token !== 'N');
    const base: DepartmentRecord = { ...record(), codeConventions: { tokens: [
      { token: 'GONE', meaning: { kind: 'slot', slotId: 'deleted-slot' } },
    ] } };
    const applied = applyCodesImport(base, planOf(file, gradedPeople(file), {}), [], { newId: () => 'x', now: () => '2026-04-30T12:00:00.000Z' });
    expect(applied.codeConventions!.tokens.map(({ token }) => token)).toEqual(['D', 'OFF', 'SL']);
    // A file with no tokens to map teaches nothing: a base whose only memory
    // is stale ends with no key at all, exactly like a department that never
    // confirmed one.
    const blankPeople = [{ key: 'unknown:test', name: 'Test', hint: 'unknown' as const, gradeId: 'consultant', appearances: 1 }];
    const blank = decidedFile([['Name', '2026-04-01'], ['Dr Test', '']]);
    blank.conventions.tokens = [];
    const stale: DepartmentRecord = { ...record(), codeConventions: { tokens: [{ token: 'GONE', meaning: { kind: 'slot', slotId: 'deleted-slot' } }] } };
    const appliedEmpty = applyCodesImport(stale, planOf(blank, blankPeople, {}), [], { newId: () => 'y', now: () => '2026-04-30T12:00:00.000Z' });
    expect('codeConventions' in appliedEmpty).toBe(false);
    const fresh = applyCodesImport(record(), planOf(blank, blankPeople, {}), [], { newId: () => 'z', now: () => '2026-04-30T12:00:00.000Z' });
    expect('codeConventions' in fresh).toBe(false);
  });

  it('initCodesFiles prefills remembered meanings and never offers one whose Slot is gone', () => {
    const grid = aprilGrid();
    const saved: DepartmentRecord['codeConventions'] = { tokens: [
      { token: 'D', meaning: { kind: 'slot', slotId: 'day' } },
      { token: 'N', meaning: { kind: 'slot', slotId: 'deleted-slot' } },
      { token: 'SL', meaning: { kind: 'leave', type: 'Sick leave' } },
    ] };
    const { files } = initCodesFiles([{ kind: 'workbook', fileName: 'a.xlsx', sheets: [{ sheetName: null, grid }] }], [], slots, saved);
    const meaningOf = (token: string) => files[0]!.conventions.tokens.find((entry) => entry.token === token)?.meaning;
    expect(meaningOf('D')).toEqual({ kind: 'slot', slotId: 'day' });
    expect(meaningOf('SL')).toEqual({ kind: 'leave', type: 'Sick leave' });
    // The stale mapping teaches nothing: the token returns to unknown for review.
    expect(meaningOf('N')).toEqual({ kind: 'unknown' });
    // The blank rule is always reviewed afresh, never prefilled.
    expect(files[0]!.conventions.blank).toEqual({ kind: 'unknown' });
  });
});
