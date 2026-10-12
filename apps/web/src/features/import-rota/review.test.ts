// @vitest-environment node
import { describe, expect, it } from 'vitest';
import * as legacyPdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { MonthKey } from '@rota/engine';
import { t } from '../../i18n';
import { readRotaPdf, type PdfjsModule, type PdfRota } from '../../import/rota/pdf';
import { parseRotaGrid, type ParsedRota } from '../../import/rota/parse';
import { applyRotaImport } from '../../import/rota/apply';
import { personKey } from '../../import/rota/identity';
import { newDepartmentRecord } from '../../state/factory';
import { makeRotaPdf } from '../../../e2e/fixtures/make-rota-pdf';
import {
  attachmentId,
  buildPlan,
  buildUnitPlan,
  defaultEnd,
  defaultUnitNameMap,
  fileCards,
  fixSlotName,
  gradeForHint,
  DEFAULT_HOURS,
  initFiles,
  initReview,
  latestReviewMonth,
  monthCalls,
  monthLabel,
  nextMonth,
  observedCount,
  peopleGradeError,
  refreshPeople,
  reviewedRotas,
  signatureCount,
  skipReason,
  slotsGradeError,
  spillSet,
  staffingWarnings,
  stripState,
  suggestFirstMonth,
  unitPerson,
  unitTableNames,
  unmatchedUnitNames,
  withoutNameModeDependents,
  type ReviewFile,
  type RotaFileSource,
} from './review';

/**
 * Plan 207 step 2.2: one test per review.ts export (fixSlotName's own
 * suite lives in slot-name.test.ts). Invented names throughout.
 */
const legacy = legacyPdfjs as unknown as PdfjsModule;
const record = newDepartmentRecord('Review Test', 'saudi-scfhs');
const dept = record.department;

/** April 2026: two Slot columns, a list cell, a weekend pair, a Units table. */
function fixtureGrid(): string[][] {
  return [
    ['Date', 'Day', 'Consultant', 'Jonior ward'],
    ['46113', 'Wed', 'Dahban', 'Fawwaz'],
    ['46114', 'Thu', 'Qabbas', 'Zumar'],
    ['46115', 'Fri', 'Dahban', 'Fawwaz / Zumar'],
    ['46116', 'Sat', 'Dahban', 'Fawwaz'],
    ['46117', 'Sun', 'Dahban', 'Fawwaz'],
    [],
    ['Units distribution', '', '', ''],
    ['Units', 'Consultant', 'Senior', 'Junior'],
    ['Unit 1', 'Dahban', 'Hatal', 'Fawwaz / Zumar'],
  ];
}

const parsed: ParsedRota = parseRotaGrid(fixtureGrid(), undefined, dept.grades);

function reviewFiles(): ReviewFile[] {
  return initFiles([{ kind: 'workbook', fileName: 'april.xlsx', sheets: [{ sheetName: null, grid: fixtureGrid() }] }], dept.grades, []).files;
}

describe('fixSlotName', () => {
  it('fixes typos and title-cases, keeping acronyms', () => {
    expect(fixSlotName('Jonior ward')).toBe('Junior Ward');
    expect(fixSlotName('PHC Resident ')).toBe('PHC Resident');
  });
});

describe('gradeForHint', () => {
  const grades = [
    { id: 'c', name: 'Consultant' },
    { id: 'a', name: 'Assistant Consultant' },
    { id: 's', name: 'Senior Resident' },
    { id: 'j', name: 'Junior Resident' },
  ];
  it('maps each hint to the matching Grade, preferring assistant over consultant', () => {
    expect(gradeForHint('consultant', grades)).toBe('c');
    expect(gradeForHint('assistant', grades)).toBe('a');
    expect(gradeForHint('senior', grades)).toBe('s');
    expect(gradeForHint('junior', grades)).toBe('j');
    expect(gradeForHint('unknown', grades)).toBe('j');
    expect(gradeForHint('consultant', [])).toBeUndefined();
  });
});

describe('DEFAULT_HOURS', () => {
  it('starts evenings at 16:00 for 15 hours, weekends and holidays at 07:00 for 24', () => {
    expect(DEFAULT_HOURS).toEqual({
      weekday: { start: '16:00', hours: 15 },
      weekend: { start: '07:00', hours: 24 },
      holiday: { start: '07:00', hours: 24 },
    });
  });
});

describe('nextMonth', () => {
  it('rolls December into January of the next year', () => {
    expect(nextMonth('2026-04')).toBe('2026-05');
    expect(nextMonth('2026-12')).toBe('2027-01');
  });
});

describe('skipReason', () => {
  it('names why a sheet cannot be imported, or null when it can', () => {
    expect(skipReason({ ...parsed, rows: [] })).toBe(t('importRota.reason.noDatedRows'));
    expect(skipReason({ ...parsed, slotColumns: [] })).toBe(t('importRota.reason.noSlots'));
    expect(skipReason({ ...parsed, month: null })).toBe(t('importRota.reason.noMonth'));
    expect(skipReason(parsed, [['no header here']])).toBe(t('importRota.reason.noHeader'));
    expect(skipReason(parsed)).toBeNull();
  });
});

describe('unitTableNames', () => {
  it('lists every Units-table name once per person key, with its Units', () => {
    const names = unitTableNames([parsed]);
    expect(names.map((entry) => [entry.key, entry.hint, entry.units])).toEqual([
      [personKey('Dahban', 'consultant'), 'consultant', ['Unit 1']],
      [personKey('Hatal', 'senior'), 'senior', ['Unit 1']],
      [personKey('Fawwaz', 'junior'), 'junior', ['Unit 1']],
      [personKey('Zumar', 'junior'), 'junior', ['Unit 1']],
    ]);
  });
});

describe('attachmentId', () => {
  it('keys an Attachment by resident, consultant and first day', () => {
    expect(attachmentId({ residentKey: 'junior:fawwaz', consultantKey: 'consultant:dahban', from: '2026-04-01' })).toBe(
      'junior:fawwaz|consultant:dahban|2026-04-01',
    );
  });
});

describe('spillSet', () => {
  it('holds the rows dated outside the month', () => {
    const spill = spillSet({ ...parsed, rows: [...parsed.rows, { date: '2026-05-01', names: ['Dahban', 'Fawwaz'] }] });
    expect(spill.size).toBe(1);
    expect(spillSet(parsed).size).toBe(0);
  });
});

describe('initFiles', () => {
  it('accepts a usable sheet with its file name and month', () => {
    const files = reviewFiles();
    expect(files).toHaveLength(1);
    expect(files[0]!.fileName).toBe('april.xlsx');
    expect(files[0]!.rota.month).toBe('2026-04');
  });

  it('rejects a duplicate month, naming the file and the month', () => {
    const source: RotaFileSource = { kind: 'workbook', fileName: 'april.xlsx', sheets: [{ sheetName: null, grid: fixtureGrid() }] };
    const second = initFiles([source], dept.grades, ['2026-04' as MonthKey]);
    expect(second.files).toEqual([]);
    expect(second.errors).toHaveLength(1);
    expect(second.errors[0]!.message).toContain('2026-04');
  });

  it('rejects an unreadable sheet with its file name and reason', () => {
    const { files, errors } = initFiles(
      [{ kind: 'workbook', fileName: 'blank.xlsx', sheets: [{ sheetName: null, grid: [['nothing here']] }] }],
      dept.grades,
      [],
    );
    expect(files).toEqual([]);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.fileName).toBe('blank.xlsx');
  });

  it('splits a two-month sheet into two labelled files', () => {
    const twoMonth: ParsedRota = { ...parsed, extraMonth: { month: '2026-05', rows: [{ date: '2026-05-01', names: ['Dahban', 'Fawwaz'] }] } };
    const rota: PdfRota = { ...twoMonth, pages: [1] };
    const { files, errors } = initFiles([{ kind: 'pdf', fileName: 'april.pdf', rotas: [rota] }], dept.grades, []);
    expect(errors).toEqual([]);
    expect(files.map((file) => file.rota.month)).toEqual(['2026-04', '2026-05']);
    // Only the two-month table spells the month out in its label.
    expect(files[0]!.fileName).toContain('2026-04');
    expect(files[1]!.fileName).toContain('2026-05');
  });

  it('accepts the invented PDF month under its file name', async () => {
    const pdf = await makeRotaPdf();
    const rotas = await readRotaPdf(new File([pdf], 'june-2026.pdf', { type: 'application/pdf' }), legacy);
    const { files, errors } = initFiles([{ kind: 'pdf', fileName: 'june-2026.pdf', rotas }], dept.grades, []);
    expect(errors).toEqual([]);
    expect(files).toHaveLength(1);
    expect(files[0]!.fileName).toBe('june-2026.pdf');
    expect(files[0]!.rota.month).toBe('2026-06');
  });
});

describe('fileCards', () => {
  it('shows each file with its warnings and spill line', () => {
    const files = reviewFiles();
    expect(fileCards(files)).toEqual([{ fileName: 'april.xlsx', warnings: files[0]!.rota.warnings, spill: null }]);
    const spilled: ReviewFile = { ...files[0]!, rota: { ...files[0]!.rota, rows: [...files[0]!.rota.rows, { date: '2026-05-01', names: ['Dahban', 'Fawwaz'] }] } };
    expect(fileCards([spilled])[0]!.spill).toContain('2026-05');
  });
});

describe('monthCalls and monthLabel', () => {
  it('counts one Call per name in the month\u2019s own rows', () => {
    const files = reviewFiles();
    const state = initReview(files, dept, 'saudi-scfhs');
    // Five rows of two names; the list cell counts once in single mode.
    expect(monthCalls(files[0]!.rota, state.slotChoices)).toBe(10);
    expect(monthLabel(files[0]!.rota, state.slotChoices)).toBe('30 days, 10 Calls');
  });
});

describe('latestReviewMonth and suggestFirstMonth', () => {
  it('suggests the month after the latest import', () => {
    const files = reviewFiles();
    expect(latestReviewMonth(files)).toBe('2026-04');
    expect(suggestFirstMonth(files)).toBe('2026-05');
    expect(latestReviewMonth([])).toBeUndefined();
    expect(suggestFirstMonth([])).toBeNull();
  });
});

describe('defaultUnitNameMap', () => {
  it('leaves matched names out and maps nobody to a same-hint suggestion', () => {
    const state = initReview(reviewFiles(), dept, 'saudi-scfhs');
    // Hatal (senior) matches nobody and resembles no senior: unmapped.
    expect(state.unitNameMap[personKey('Hatal', 'senior')]).toBe('');
    expect(personKey('Dahban', 'consultant') in state.unitNameMap).toBe(false);
    expect(defaultUnitNameMap([parsed], state.people)).toEqual(state.unitNameMap);
  });
});

describe('initReview', () => {
  it('builds one Slot row per header with fixed names, Grades and Saudi restore', () => {
    const state = initReview(reviewFiles(), dept, 'saudi-scfhs');
    expect(state.slotChoices.map((slot) => [slot.header, slot.name, slot.include])).toEqual([
      ['Consultant', 'Consultant', true],
      ['Jonior ward', 'Junior Ward', true],
    ]);
    expect(state.slotChoices.map((slot) => slot.gradeId)).toEqual(['consultant', 'junior']);
    // Four row people plus the combined list cell, which is one name in single mode.
    expect(state.people.map((person) => person.name)).toEqual(['Dahban', 'Fawwaz', 'Qabbas', 'Zumar', 'Fawwaz / Zumar']);
    expect(state.people.map((person) => person.restore)).toEqual([true, true, true, true, true]);
    expect(state.restoreAll).toBe(true);
    expect(state.firstMonth).toBe('2026-05');
    expect(state.useHeading).toBe(false);
    expect(state.useSignatures).toBe(false);
    expect(state.replaceMonths).toEqual({});
    expect(state.attachmentEnds).toEqual({});
  });

  it('pre-ticks Weekend Block when weekends repeat one name, and shares the junior balance group', () => {
    const state = initReview(reviewFiles(), dept, 'saudi-scfhs');
    expect(state.slotChoices.find((slot) => slot.header === 'Consultant')!.weekendBlock).toBe(true);
    expect(state.slotChoices.find((slot) => slot.header === 'Jonior ward')!.balanceGroup).toBeUndefined();
  });

  it('marks the list column as needing a mode choice', () => {
    const state = initReview(reviewFiles(), dept, 'saudi-scfhs');
    const ward = state.slotChoices.find((slot) => slot.header === 'Jonior ward')!;
    expect(ward.needsMode).toBe(true);
    expect(ward.nameMode).toBeUndefined();
    expect(state.slotChoices.find((slot) => slot.header === 'Consultant')!.nameMode).toBe('single');
  });

  it('does not restore leading zeroes outside the Saudi preset', () => {
    const generic = newDepartmentRecord('Review Test', 'generic');
    const state = initReview(reviewFiles(), generic.department, 'generic');
    expect(state.restoreAll).toBe(false);
    expect(state.people.every((person) => person.restore === false)).toBe(true);
  });
});

describe('reviewedRotas', () => {
  it('carries the reviewed single/list mode per column', () => {
    const files = reviewFiles();
    const state = initReview(files, dept, 'saudi-scfhs');
    // The list column starts undecided: single-mode fallback, like the wizard.
    expect(reviewedRotas(state.slotChoices, files)[0]!.nameModes).toEqual(['single', 'single']);
    const listed = { ...state, slotChoices: state.slotChoices.map((slot) => ({ ...slot, nameMode: 'list' as const })) };
    expect(reviewedRotas(listed.slotChoices, files)[0]!.nameModes).toEqual(['list', 'list']);
  });
});

describe('refreshPeople', () => {
  it('recollects after a mode change, keeping Grades, restores and merges', () => {
    const files = reviewFiles();
    const state = initReview(files, dept, 'saudi-scfhs');
    const listed = { ...state, slotChoices: state.slotChoices.map((slot) => ({ ...slot, nameMode: 'list' as const })) };
    const kept = refreshPeople(listed.slotChoices, files, state.people, dept, 'saudi-scfhs');
    // The list cell splits into its members: four people now, and every kept Grade survives.
    expect(kept).toHaveLength(4);
    expect(kept.map((person) => person.gradeId).sort()).toEqual(['consultant', 'consultant', 'junior', 'junior']);
    const merged = refreshPeople(listed.slotChoices, files, state.people.map((person) => ({ ...person, mergedIntoKey: 'kept' })), dept, 'saudi-scfhs');
    expect(merged.every((person) => person.mergedIntoKey === 'kept')).toBe(true);
  });
});

describe('withoutNameModeDependents', () => {
  it('clears the Unit mappings and attachment ends after a mode change', () => {
    const state = initReview(reviewFiles(), dept, 'saudi-scfhs');
    const cleared = withoutNameModeDependents({ ...state, attachmentEnds: { 'a|b|2026-04-01': '2026-07-31' } });
    expect(cleared.unitNameMap).toEqual({});
    expect(cleared.attachmentEnds).toEqual({});
    expect(cleared.slotChoices).toBe(state.slotChoices);
  });
});

describe('staffingWarnings', () => {
  it('asks for the mode choice before any capacity check', () => {
    const files = reviewFiles();
    const state = initReview(files, dept, 'saudi-scfhs');
    expect(staffingWarnings(state.slotChoices, files, dept)).toEqual([t('importRota.staffing.chooseMode')]);
  });

  it('stays quiet once modes are chosen and every cell fits its count', () => {
    const files = reviewFiles();
    const state = initReview(files, dept, 'saudi-scfhs');
    const decided = { ...state, slotChoices: state.slotChoices.map((slot) => ({ ...slot, nameMode: 'single' as const })) };
    expect(staffingWarnings(decided.slotChoices, files, dept)).toEqual([]);
  });
});

describe('observedCount', () => {
  it('reports the fullest cell under the reviewed mode', () => {
    const files = reviewFiles();
    const state = initReview(files, dept, 'saudi-scfhs');
    const ward = state.slotChoices.find((slot) => slot.header === 'Jonior ward')!;
    expect(observedCount(ward, files)).toBe(1);
    expect(observedCount({ ...ward, nameMode: 'list' }, files)).toBe(2);
  });
});

describe('peopleGradeError and slotsGradeError', () => {
  it('names the gradeless, and stays null when everyone has a Grade', () => {
    const files = reviewFiles();
    const state = initReview(files, dept, 'saudi-scfhs');
    expect(peopleGradeError(state.people, dept.grades)).toBeNull();
    expect(slotsGradeError(state.slotChoices, dept.grades)).toBeNull();
    const gradeless = { ...state, people: state.people.map((person) => ({ ...person, gradeId: undefined })) };
    expect(peopleGradeError(gradeless.people, dept.grades)).toContain('Dahban');
    const gradelessSlots = { ...state, slotChoices: state.slotChoices.map((slot) => ({ ...slot, gradeId: undefined })) };
    expect(slotsGradeError(gradelessSlots.slotChoices, dept.grades)).toContain('Consultant');
  });
});

describe('unitPerson', () => {
  it('prefers the same person key, then the mapping, then nothing', () => {
    const state = initReview(reviewFiles(), dept, 'saudi-scfhs');
    expect(unitPerson('Dahban', 'consultant', state.people, state.unitNameMap)?.name).toBe('Dahban');
    const mapped = { ...state, unitNameMap: { ...state.unitNameMap, [personKey('Hatal', 'senior')]: personKey('Dahban', 'consultant') } };
    expect(unitPerson('Hatal', 'senior', mapped.people, mapped.unitNameMap)?.name).toBe('Dahban');
    expect(unitPerson('Nobody', 'junior', state.people, state.unitNameMap)).toBeUndefined();
  });
});

describe('buildUnitPlan and defaultEnd', () => {
  it('pairs each Units-table row into Attachments ending on the default', () => {
    const state = initReview(reviewFiles(), dept, 'saudi-scfhs');
    expect(defaultEnd(state.files)).toBe('2026-07-31');
    const units = buildUnitPlan(state);
    expect(units.map((unit) => unit.name)).toEqual(['Unit 1']);
    const attachments = units[0]!.attachments;
    expect(attachments).toHaveLength(2);
    expect(attachments.map((attachment) => [attachment.residentKey, attachment.consultantKey, attachment.from, attachment.end])).toEqual([
      [personKey('Fawwaz', 'junior'), personKey('Dahban', 'consultant'), '2026-04-01', '2026-07-31'],
      [personKey('Zumar', 'junior'), personKey('Dahban', 'consultant'), '2026-04-01', '2026-07-31'],
    ]);
  });

  it('keeps an edited end', () => {
    const state = initReview(reviewFiles(), dept, 'saudi-scfhs');
    const [first] = buildUnitPlan(state)[0]!.attachments;
    const edited = { ...state, attachmentEnds: { [`${first!.residentKey}|${first!.consultantKey}|${first!.from}`]: '2026-06-30' as const } };
    expect(buildUnitPlan(edited)[0]!.attachments[0]!.end).toBe('2026-06-30');
  });
});

describe('signatureCount and unmatchedUnitNames', () => {
  it('counts distinct signatures and lists unmapped Units-table names', () => {
    const files = reviewFiles();
    const state = initReview(files, dept, 'saudi-scfhs');
    expect(signatureCount(files)).toBe(0);
    expect(unmatchedUnitNames(files, state.people).map((entry) => entry.name)).toEqual(['Hatal']);
  });
});

describe('stripState', () => {
  it('drops wizard-only fields and parses the counts', () => {
    const state = initReview(reviewFiles(), dept, 'saudi-scfhs');
    const stripped = stripState(state.slotChoices[0]!);
    expect(stripped).toMatchObject({ include: true, name: 'Consultant', gradeHint: 'consultant', gradeId: 'consultant' });
    expect(stripped).not.toHaveProperty('header');
    expect(stripped).not.toHaveProperty('cols');
    expect(stripped).not.toHaveProperty('needsMode');
    expect(stripState({ ...state.slotChoices[0]!, hours: { weekday: { hours: 8, start: '09:00' } } }).hours)
      .toEqual({ weekday: { start: '09:00', hours: 8 } });
    expect(() => stripState({ ...state.slotChoices[0]!, weekdayCount: 'abc' })).toThrow(t('setup.slot.count.invalid'));
  });
});

describe('buildPlan', () => {
  it('saves byte-identical state after review JSON reorders every object key', () => {
    const files = reviewFiles();
    files[0]!.rota.signatures = [{ name: 'Doctor A', title: 'Head of Surgery' }];
    const state = initReview(files, dept, 'saudi-scfhs');
    // Model JSONEncoder's wire ordering throughout the review, including
    // day/hour objects and the PDF's signature objects, without changing values.
    function reverseKeys(value: unknown): unknown {
      if (Array.isArray(value)) return value.map(reverseKeys);
      if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).reverse().map(([key, member]) => [key, reverseKeys(member)]));
      }
      return value;
    }
    const reordered = reverseKeys(state) as typeof state;
    expect(reordered).toEqual(state);
    function saved(review: typeof state): string {
      let id = 0;
      return JSON.stringify(applyRotaImport(record, buildPlan(review, record), [], {
        newId: () => `id-${++id}`,
        now: () => '2026-05-20T09:30:00.000Z',
      }));
    }
    expect(saved(reordered)).toBe(saved(state));
  });

  it('turns the reviewed state into the apply\u2019s plan', () => {
    const files = reviewFiles();
    const state = initReview(files, dept, 'saudi-scfhs');
    const decided = { ...state, slotChoices: state.slotChoices.map((slot) => ({ ...slot, nameMode: 'single' as const })) };
    const plan = buildPlan(decided, record);
    expect(plan.slots.map((slot) => slot.name)).toEqual(['Consultant', 'Junior Ward']);
    expect(plan.people).toHaveLength(5);
    expect(plan.units.map((unit) => unit.name)).toEqual(['Unit 1']);
    expect(plan.months.map((month) => month.month)).toEqual(['2026-04']);
    expect(plan.months[0]!.rows).toHaveLength(5);
    expect(plan.firstMonth).toBe('2026-05');
    expect(plan.heading).toBeUndefined();
    expect(plan.signatures).toBeUndefined();
  });
});
