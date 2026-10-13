import { describe, expect, it } from 'vitest';
import {
  codesConflicts,
  codesMonthLabel,
  codesPeopleGradeError,
  codesSpillCount,
  codesWarnings,
  collectCodesPeople,
  initCodesFiles,
  initCodesReview,
  keptTokens,
  legendConventions,
  legendEntries,
  legendStart,
  leaveVocabulary,
  newSlotDefaults,
  newSlotProblems,
  parseCodesFile,
  proposedCodesCalls,
  tokenPreviews,
  unresolvedCodesTokens,
} from './codesReview';
import type { TextItem } from '../../import/rota/pdfGrid';
import { personItemsToGrid } from '../../import/rota/personGridPdf';
import type { DepartmentRecord } from '../../state/types';
import type { Slot } from '@rota/engine';

const slots: Slot[] = [
  { id: 'day', name: 'Day', gradeIds: [], hours: { weekday: { start: '07:00', hours: 15 } }, code: 'D' },
  { id: 'night', name: 'Night', gradeIds: [], hours: { weekday: { start: '20:00', hours: 12 } }, code: 'N' },
];

const record = (months: DepartmentRecord['months'] = {}, doctors: DepartmentRecord['department']['doctors'] = []): DepartmentRecord => ({
  department: {
    id: 'dept', name: 'Test Department', grades: [{ id: 'consultant', name: 'Consultant', isResident: false }], slots,
    doctors, units: [], attachments: [], weekendDays: [6, 0], holidays: [], rules: {} as DepartmentRecord['department']['rules'],
    trainingYearStartMonth: 1,
  },
  presetId: 'generic', unitLabel: 'Unit', setupComplete: true, firstMonth: null, leaves: [], dayOffRequests: [],
  requestCapPerMonth: 2, preferences: [], history: [], openingTotals: [], openingBalanceSkipped: false, holidayHistory: [],
  estimatedHolidays: {}, months, exportLayout: { organisation: 'Test', title: 'Rota', signatures: [], includePhonesInHtml: false },
});

const aprilGrid = (): string[][] => [
  ['Name', '2026-04-01', '2026-04-02', '2026-04-03'],
  ['Dr Test', 'D', '', 'OFF'],
  ['Dr Other', 'N', 'SL', 'D'],
  [],
  ['Legend'],
  ['D', 'Day', '07:00 x15 h'],
  ['N', 'Night', '20:00 x12 h'],
];

describe('217b codes review: legend and prefill', () => {
  it('slices the legend off the grid and reads its entries', () => {
    expect(legendStart(aprilGrid())).toBe(4);
    expect(legendEntries([['D', 'Day', '07:00 x15 h'], ['junk'], ['N', 'Night']])).toEqual([
      { code: 'D', name: 'Day', hours: '07:00 x15 h' },
      { code: 'N', name: 'Night' },
    ]);
  });

  it('prefills from the legend by code, then by name, and leaves the rest unknown', () => {
    const conventions = legendConventions([{ code: 'D', name: 'Day' }, { code: 'N', name: 'Night Shift' }, { code: 'SL', name: 'Sick leave' }], slots);
    expect(conventions.tokens).toEqual([
      { token: 'D', meaning: { kind: 'slot', slotId: 'day' } },
      // The code matches Night even where the legend's name is its own.
      { token: 'N', meaning: { kind: 'slot', slotId: 'night' } },
      { token: 'SL', meaning: { kind: 'unknown' } },
    ]);
    const byName = legendConventions([{ code: 'DY', name: 'Night' }], slots);
    expect(byName.tokens).toEqual([{ token: 'DY', meaning: { kind: 'slot', slotId: 'night' } }]);
  });
});

describe('217b codes review: file loading', () => {
  it('accepts a sheet per month, rejects duplicates and unreadable grids', () => {
    const twoMonths = [
      ['Doctor', '2026-04-30', '2026-05-01'],
      ['Dr Test', 'D', 'N'],
    ];
    const first = initCodesFiles([{ kind: 'workbook', fileName: 'a.xlsx', sheets: [{ sheetName: null, grid: twoMonths }] }], [], slots);
    expect(first.files.map((file) => file.month)).toEqual(['2026-04', '2026-05']);
    // Two months label each file with its month, exactly as extraMonth name files do.
    expect(first.files.every((file) => file.fileName.startsWith('a.xlsx'))).toBe(true);
    const second = initCodesFiles([{ kind: 'workbook', fileName: 'b.xlsx', sheets: [{ sheetName: null, grid: twoMonths }] }], ['2026-04'], slots);
    expect(second.files.map((file) => file.month)).toEqual(['2026-05']);
    expect(second.errors.map((error) => error.message).join(' ')).toContain('2026-04');
    const refused = initCodesFiles([{ kind: 'workbook', fileName: 'c.xlsx', sheets: [{ sheetName: null, grid: [['Date', 'Day'], ['1', 'Wed']] }] }], [], slots);
    expect(refused.files).toHaveLength(0);
    expect(refused.errors).toHaveLength(1);
  });

  it('prefills conventions from the legend and keeps blanks unknown', () => {
    const { files } = initCodesFiles([{ kind: 'workbook', fileName: 'a.xlsx', sheets: [{ sheetName: null, grid: aprilGrid() }] }], [], slots);
    expect(files).toHaveLength(1);
    const conventions = files[0]!.conventions;
    expect(conventions.blank).toEqual({ kind: 'unknown' });
    expect(conventions.tokens.find((entry) => entry.token === 'D')?.meaning).toEqual({ kind: 'slot', slotId: 'day' });
    expect(conventions.tokens.find((entry) => entry.token === 'OFF')?.meaning).toEqual({ kind: 'unknown' });
    expect(conventions.tokens.find((entry) => entry.token === 'SL')?.meaning).toEqual({ kind: 'unknown' });
    // The legend rows themselves never enter the parsed people.
    expect(parseCodesFile(files[0]!).rows.map((row) => row.name)).toEqual(['Test', 'Other']);
  });

  it('summarises a file and its warnings, counting spill cells', () => {
    const { files } = initCodesFiles([{ kind: 'workbook', fileName: 'a.xlsx', sheets: [{ sheetName: null, grid: aprilGrid() }] }], [], slots);
    expect(codesMonthLabel(files[0]!)).toBe('2026-04: 2 people, 4 codes');
    expect(codesSpillCount(files[0]!)).toBe(0);
    expect(codesWarnings(files[0]!)).toEqual([]);
    const totals = [['Name', '2026-04-01'], ['Dr Test', 'D'], ['Total', '1']];
    const { files: warned } = initCodesFiles([{ kind: 'workbook', fileName: 't.xlsx', sheets: [{ sheetName: null, grid: totals }] }], [], slots);
    expect(codesWarnings(warned[0]!).join(' ')).toContain('totals row');
  });
});

describe('217b codes review: readiness and conflicts', () => {
  const loaded = () => initCodesFiles([{ kind: 'workbook', fileName: 'a.xlsx', sheets: [{ sheetName: null, grid: aprilGrid() }] }], [], slots).files;

  it('gates on present tokens and on the blank decision, never guessing', () => {
    const file = loaded()[0]!;
    expect(unresolvedCodesTokens(file).sort()).toEqual(['', 'OFF', 'SL'].sort());
    file.conventions.tokens.find((entry) => entry.token === 'SL')!.meaning = { kind: 'leave', type: 'Sick leave' };
    file.conventions.tokens.find((entry) => entry.token === 'OFF')!.meaning = { kind: 'off' };
    expect(unresolvedCodesTokens(file)).toEqual(['']);
    file.conventions.blank = { kind: 'off' };
    expect(unresolvedCodesTokens(file)).toEqual([]);
  });

  it('excludes spill cells from the gate and the tokens', () => {
    const grid = [['Name', '2026-04-30', '2026-05-01'], ['Dr Test', 'D', 'ZZ']];
    const { files } = initCodesFiles([{ kind: 'workbook', fileName: 'a.xlsx', sheets: [{ sheetName: null, grid }] }], ['2026-05'], slots);
    expect(files.map((file) => file.month)).toEqual(['2026-04']);
    expect(keptTokens(parseCodesFile(files[0]!))).toEqual([{ token: 'D', count: 1 }]);
    expect(codesSpillCount(files[0]!)).toBe(1);
  });

  it('surfaces two Slot meanings on one person-date, without reconciling them', () => {
    const file = loaded()[0]!;
    file.conventions.tokens.find((entry) => entry.token === 'OFF')!.meaning = { kind: 'slot', slotId: 'night' };
    file.conventions.blank = { kind: 'off' };
    file.grid = [['Name', '2026-04-01'], ['Dr Test', 'D / N']];
    expect(codesConflicts(file)).toEqual([{ person: 'Test', date: '2026-04-01', value: 'D / N', tokens: ['D', 'N'] }]);
    // Two tokens meaning the SAME Slot are a duplicate, not a conflict.
    file.conventions.tokens.find((entry) => entry.token === 'N')!.meaning = { kind: 'slot', slotId: 'day' };
    expect(codesConflicts(file)).toHaveLength(0);
  });

  it('previews tokens with their person, date and raw cell', () => {
    const file = loaded()[0]!;
    expect(tokenPreviews(file, 'D')).toEqual([{ person: 'Test', date: '2026-04-01', value: 'D' }, { person: 'Other', date: '2026-04-03', value: 'D' }]);
    expect(tokenPreviews(file, '')).toEqual([{ person: 'Test', date: '2026-04-02', value: '(blank)' }]);
  });

  it('collects people once per key and gates their Grades', () => {
    const file = loaded()[0]!;
    const people = collectCodesPeople([file]);
    // cleanName strips the "Dr" prefix, as it does in the name-grid import.
    expect(people.map((person) => [person.name, person.hint, person.appearances])).toEqual([['Test', 'unknown', 1], ['Other', 'unknown', 1]]);
    expect(codesPeopleGradeError(people, [{ id: 'consultant' }])).toContain('Test');
    people[0]!.gradeId = 'consultant';
    people[1]!.gradeId = 'consultant';
    expect(codesPeopleGradeError(people, [{ id: 'consultant' }])).toBeNull();
  });

  it('checks a Slot created from a token like the Slot form does', () => {
    const file = loaded()[0]!;
    const token = file.conventions.tokens.find((entry) => entry.token === 'SL')!;
    token.meaning = { kind: 'slot', newSlot: newSlotDefaults('SL') };
    expect(newSlotProblems([file])).toEqual([]);
    token.meaning = { kind: 'slot', newSlot: { ...newSlotDefaults('SL'), code: 'TOOLONG', hours: { weekday: { start: '07:00', hours: 0 } } } };
    expect(newSlotProblems([file])).toHaveLength(1);
  });

  it('offers the leave vocabulary of the department first', () => {
    const base = record();
    base.leaves = [{ id: 'l1', doctorId: 'x', type: 'Quarantine', from: '2026-04-01', to: '2026-04-02' }];
    expect(leaveVocabulary(base).slice(0, 3)).toEqual(['Quarantine', 'annual', 'sick']);
  });
});

describe('217b codes review: proposed Calls', () => {
  it('resolves existing doctors and Slots, and keeps new ones as placeholders', () => {
    const doctors = [{ id: 'doc-1', name: 'Dr Test', gradeId: 'consultant' }] as DepartmentRecord['department']['doctors'];
    const state = record({}, doctors);
    const { files } = initCodesFiles([{ kind: 'workbook', fileName: 'a.xlsx', sheets: [{ sheetName: null, grid: aprilGrid() }] }], [], slots);
    const file = files[0]!;
    file.conventions.tokens.find((entry) => entry.token === 'D')!.meaning = { kind: 'slot', slotId: 'day' };
    file.conventions.tokens.find((entry) => entry.token === 'N')!.meaning = { kind: 'slot', newSlot: newSlotDefaults('N') };
    file.conventions.tokens.find((entry) => entry.token === 'OFF')!.meaning = { kind: 'off' };
    file.conventions.tokens.find((entry) => entry.token === 'SL')!.meaning = { kind: 'leave', type: 'Sick leave' };
    file.conventions.blank = { kind: 'off' };
    const people = collectCodesPeople([file]).map((person) => ({ ...person, gradeId: 'consultant' }));
    const review = initCodesReview([file], state.department);
    expect(review.firstMonth).toBe('2026-05');
    expect(proposedCodesCalls(state, file, people)).toEqual([
      { date: '2026-04-01', slotId: 'day', doctorId: 'doc-1' },
      { date: '2026-04-01', slotId: 'night', doctorId: 'person:["other","consultant"]'  },
      { date: '2026-04-03', slotId: 'day', doctorId: 'person:["other","consultant"]'  },
    ]);
  });
});

describe('217b person-major PDF grid', () => {
  const item = (text: string, x: number, y: number, width = 30): TextItem => ({ text, x, y, width, height: 8 });

  it('reads a pdfmake-shaped person grid, joining wrapped cells and stopping at the legend', () => {
    const items: TextItem[] = [
      item('Test Hospital', 100, 0),
      item('Person', 10, 20, 40), item('2026-04-01', 100, 20, 28), item('2026-04-02', 140, 20, 28),
      item('Dr Test', 10, 40, 40), item('D', 100, 40, 28), item('N', 100, 44, 28),
      item('Dr Other', 10, 60, 40), item('D', 100, 60, 28),
      item('Legend', 10, 80),
      item('D', 10, 100), item('Day', 60, 100),
    ];
    const { grid, legend } = personItemsToGrid(items);
    expect(grid).toEqual([['Person', '2026-04-01', '2026-04-02'], ['Dr Test', 'D\nN'], ['Dr Other', 'D']]);
    expect(legendEntries(legend)).toEqual([{ code: 'D', name: 'Day' }]);
  });

  it('drops repeated page headers', () => {
    const items: TextItem[] = [
      item('Person', 10, 0, 40), item('2026-04-01', 100, 0, 28),
      item('Dr Test', 10, 20, 40), item('D', 100, 20, 28),
      item('Person', 10, 40, 40), item('2026-04-01', 100, 40, 28),
      item('Dr Other', 10, 60, 40), item('N', 100, 60, 28),
    ];
    expect(personItemsToGrid(items).grid).toEqual([['Person', '2026-04-01'], ['Dr Test', 'D'], ['Dr Other', 'N']]);
  });
});
