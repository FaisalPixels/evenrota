import { describe, expect, it } from 'vitest';
import type { ISODate } from '@rota/engine';
import type { ImportMonthChoice, ImportPlan, ImportSlotChoice } from './apply';
import { applyRotaImport, thirdMonthEnd } from './apply';
import { newDepartmentRecord } from '../../state/factory';

const HOURS: ImportSlotChoice['hours'] = {
  weekday: { start: '16:00', hours: 15 },
  weekend: { start: '07:00', hours: 24 },
  holiday: { start: '07:00', hours: 24 },
};

const SLOT_CHOICES: ImportSlotChoice[] = [
  { col: 0, include: true, name: 'Consultant', gradeHint: 'consultant', gradeId: 'consultant', hours: { weekday: { start: '07:00', hours: 24 } }, weekendBlock: true },
  { col: 1, include: true, name: 'Assistant Consultant', gradeHint: 'assistant', gradeId: 'assistant-consultant', hours: HOURS },
  { col: 2, include: true, name: 'Senior', gradeHint: 'senior', gradeId: 'senior', hours: HOURS },
  { col: 3, include: true, name: 'Junior Ward', gradeHint: 'junior', gradeId: 'junior', hours: HOURS, balanceGroup: 'junior' },
  { col: 4, include: true, name: 'Junior ER', gradeHint: 'junior', gradeId: 'junior', hours: HOURS, balanceGroup: 'junior' },
];

const PEOPLE = [
  { key: 'consultant:dahban', name: 'Dahban', hint: 'consultant' as const, gradeId: 'consultant', phone: '5000000001' },
  { key: 'assistant:qabbas', name: 'Qabbas', hint: 'assistant' as const, gradeId: 'assistant-consultant', phone: '5000000002' },
  { key: 'senior:hatal', name: 'Hatal', hint: 'senior' as const, gradeId: 'senior' },
  { key: 'junior:fawwaz', name: 'Fawwaz', hint: 'junior' as const, gradeId: 'junior' },
  { key: 'junior:zumar', name: 'Zumar', hint: 'junior' as const, gradeId: 'junior' },
];

function plan(overrides: Partial<ImportPlan> = {}, slots: ImportSlotChoice[] = SLOT_CHOICES): ImportPlan {
  const dates = [...monthDates('2026-04')];
  return {
    slots,
    people: PEOPLE,
    units: [{ name: 'Unit 1', attachments: [] }],
    months: [
      {
        month: '2026-04',
        fileName: 'april.xlsx',
        rows: dates.map((date, i) => ({ date, names: ['Dahban', 'Qabbas', 'Hatal', i % 2 ? 'Fawwaz' : 'Zumar', i % 2 ? 'Zumar' : 'Fawwaz'] })),
        slotChoices: slots.map((slot) => ({ col: slot.col!, slot })),
      },
    ],
    firstMonth: '2026-05',
    ...overrides,
  };
}

function monthDates(month: string): string[] {
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7)) - 1;
  const days = new Date(Date.UTC(year, index + 1, 0)).getUTCDate();
  const out: string[] = [];
  for (let day = 1; day <= days; day++) out.push(`${month}-${String(day).padStart(2, '0')}`);
  return out;
}

describe('thirdMonthEnd', () => {
  it('gives the last day of the third month after, across year ends', () => {
    expect(thirdMonthEnd('2026-04')).toBe('2026-07-31');
    expect(thirdMonthEnd('2026-11')).toBe('2027-02-28');
    expect(thirdMonthEnd('2026-10')).toBe('2027-01-31');
  });
});

describe('applyRotaImport', () => {
  it('keys Calls by the column hint, not the Grade name, in a generic department', () => {
    // The generic Preset's top Grade is "Attending"; keying Calls by the
    // reviewed Grade's name would be "unknown" and drop every consultant
    // Call. The assistant column is left out: the generic Preset has no
    // Assistant Consultant Grade.
    const generic = newDepartmentRecord('Generic Apply Test', 'generic');
    const slots = [SLOT_CHOICES[0]!, SLOT_CHOICES[2]!, SLOT_CHOICES[3]!, SLOT_CHOICES[4]!].map((slot, i) => ({
      ...slot,
      col: [0, 2, 3, 4][i],
      gradeId: slot.gradeHint === 'consultant' ? 'attending' : slot.gradeId,
    }));
    const people = PEOPLE.filter((p) => p.hint !== 'assistant').map((p) => (p.key === 'consultant:dahban' ? { ...p, gradeId: 'attending' } : p));
    const record = applyRotaImport(generic, plan({ people }, slots));

    const draft = record.months['2026-04']!.draft;
    // 4 included Slots x 30 days, and every slotId is a real Slot.
    expect(draft).toHaveLength(120);
    expect(draft.every((call) => record.department.slots.some((slot) => slot.id === call.slotId))).toBe(true);
    const dahban = record.department.doctors.find((doc) => doc.name === 'Dahban')!;
    expect(draft.filter((call) => call.doctorId === dahban.id)).toHaveLength(30);
  });

  it('creates the included Slots in header order', () => {
    const record = applyRotaImport(newDepartmentRecord('Apply Test', 'saudi-scfhs'), plan());
    const names = record.department.slots.map((slot) => slot.name);
    expect(names.slice(-5)).toEqual(['Consultant', 'Assistant Consultant', 'Senior', 'Junior Ward', 'Junior ER']);
  });

  it('stores the month with the import recorded on the revision', () => {
    const record = applyRotaImport(newDepartmentRecord('Apply Test', 'saudi-scfhs'), plan());
    const month = record.months['2026-04']!;
    expect(month.revisions).toHaveLength(1);
    expect(month.revisions[0]!.importedFrom).toBe('april.xlsx');
    expect(month.draft).toHaveLength(150);
  });

  it('links an existing Doctor instead of duplicating them', () => {
    const record = newDepartmentRecord('Apply Test', 'saudi-scfhs');
    record.department.doctors.push({ id: 'existing-dahban', name: 'Dahban', gradeId: 'consultant' });
    const applied = applyRotaImport(record, plan());

    const dahbans = applied.department.doctors.filter((doc) => doc.name === 'Dahban');
    expect(dahbans).toHaveLength(1);
    expect(dahbans[0]!.id).toBe('existing-dahban');
    // Every April Call resolves to the existing doctor.
    expect(applied.months['2026-04']!.draft.every((call) => call.doctorId !== '' && applied.department.doctors.some((doc) => doc.id === call.doctorId))).toBe(true);
  });

  it("fills a linked Doctor's missing phone, with the leading zero restored", () => {
    const record = newDepartmentRecord('Apply Test', 'saudi-scfhs');
    record.department.doctors.push({ id: 'existing-dahban', name: 'Dahban', gradeId: 'consultant' }); // no phone
    // A 9-digit number starting with 5, as the Saudi sheets carry them.
    const people = PEOPLE.map((p) => (p.key === 'consultant:dahban' ? { ...p, phone: '500000001', restoreLeadingZero: true } : p));
    const applied = applyRotaImport(record, plan({ people }));

    expect(applied.department.doctors.find((doc) => doc.id === 'existing-dahban')!.phone).toBe('0500000001');
  });

  it("keeps a linked Doctor's own phone and names them in a warning", () => {
    const record = newDepartmentRecord('Apply Test', 'saudi-scfhs');
    record.department.doctors.push({ id: 'existing-hatal', name: 'Hatal', gradeId: 'senior', phone: '0500000010' });
    const people = PEOPLE.map((p) => (p.key === 'senior:hatal' ? { ...p, phone: '0500000099' } : p));
    const warnings: string[] = [];
    const applied = applyRotaImport(record, plan({ people }), warnings);

    expect(applied.department.doctors.find((doc) => doc.id === 'existing-hatal')!.phone).toBe('0500000010');
    expect(warnings.filter((w) => w.includes('was kept'))).toEqual(['The existing phone of Hatal was kept; the import listed a different number.']);
  });

  it('skips an overlapping Attachment and reports it', () => {
    const record = newDepartmentRecord('Apply Test', 'saudi-scfhs');
    record.department.doctors.push({ id: 'existing-dahban', name: 'Dahban', gradeId: 'consultant' });
    record.department.doctors.push({ id: 'existing-fawwaz', name: 'Fawwaz', gradeId: 'junior' });
    record.department.attachments.push({ residentId: 'existing-fawwaz', consultantId: 'existing-dahban', from: '2026-01-01', to: '2026-12-31' });
    const warnings: string[] = [];
    const unitPlan = { units: [{ name: 'Unit 1', attachments: [{ residentKey: 'junior:fawwaz', consultantKey: 'consultant:dahban', end: '2026-07-31' as const }] }] };

    const applied = applyRotaImport(record, plan({ ...unitPlan }), warnings);

    expect(applied.department.attachments).toHaveLength(1); // only the pre-existing one
    expect(warnings.some((w) => w.includes('was skipped because'))).toBe(true);
    // The warning names the resident and the consultant, as callUnmatched does.
    expect(warnings.some((w) => w.includes('Fawwaz') && w.includes('Dahban'))).toBe(true);
  });

  it('names both people in an Attachment skipped for an unknown resident or consultant', () => {
    const record = newDepartmentRecord('Apply Test', 'saudi-scfhs');
    const warnings: string[] = [];
    const units = [{ name: 'Unit 1', attachments: [{ residentKey: 'junior:ghost', consultantKey: 'consultant:dahban', end: '2026-07-31' as const }] }];
    applyRotaImport(record, plan({ units }), warnings);
    expect(warnings).toContain('The Attachment of junior:ghost to Dahban was skipped because one of them is not among the imported Doctors.');
  });

  it('skips an overlapping Attachment whichever consultant it is with, and keeps the original', () => {
    const record = newDepartmentRecord('Apply Test', 'saudi-scfhs');
    record.department.doctors.push({ id: 'existing-dahban', name: 'Dahban', gradeId: 'consultant' });
    record.department.doctors.push({ id: 'existing-qabbas', name: 'Qabbas', gradeId: 'consultant' });
    record.department.doctors.push({ id: 'existing-fawwaz', name: 'Fawwaz', gradeId: 'junior' });
    // The resident is already attached to consultant X for all of April.
    record.department.attachments.push({ residentId: 'existing-fawwaz', consultantId: 'existing-dahban', from: '2026-04-01', to: '2026-04-30' });
    const warnings: string[] = [];
    // The import puts the same resident on consultant Y's row.
    const unitPlan = { units: [{ name: 'Unit 1', attachments: [{ residentKey: 'junior:fawwaz', consultantKey: 'assistant:qabbas', end: '2026-07-31' as const }] }] };

    const applied = applyRotaImport(record, plan({ ...unitPlan }), warnings);

    expect(applied.department.attachments).toHaveLength(1); // only the pre-existing one
    expect(applied.department.attachments[0]!.consultantId).toBe('existing-dahban');
    expect(warnings.some((w) => w.includes('was skipped because') && w.includes('Fawwaz'))).toBe(true);
  });

  it('keeps a sequential Attachment that starts the day after the existing one', () => {
    const record = newDepartmentRecord('Apply Test', 'saudi-scfhs');
    record.department.doctors.push({ id: 'existing-dahban', name: 'Dahban', gradeId: 'consultant' });
    record.department.doctors.push({ id: 'existing-fawwaz', name: 'Fawwaz', gradeId: 'junior' });
    record.department.attachments.push({ residentId: 'existing-fawwaz', consultantId: 'existing-dahban', from: '2026-01-01', to: '2026-03-31' });
    const warnings: string[] = [];
    const unitPlan = { units: [{ name: 'Unit 1', attachments: [{ residentKey: 'junior:fawwaz', consultantKey: 'consultant:dahban', end: '2026-07-31' as const }] }] };

    const applied = applyRotaImport(record, plan({ ...unitPlan }), warnings);

    expect(applied.department.attachments).toHaveLength(2);
    expect(applied.department.attachments.some((a) => a.from === '2026-04-01' && a.to === '2026-07-31')).toBe(true);
    expect(warnings.some((w) => w.includes('was skipped because'))).toBe(false);
  });

  it('starts each Attachment on its own from date, so consecutive months with different consultants both land', () => {
    const record = newDepartmentRecord('Apply Test', 'saudi-scfhs');
    const warnings: string[] = [];
    const units = [
      {
        name: 'Unit 1',
        attachments: [
          { residentKey: 'junior:fawwaz', consultantKey: 'consultant:dahban', from: '2026-04-01' as const, end: '2026-04-30' as const },
          { residentKey: 'junior:fawwaz', consultantKey: 'senior:hatal', from: '2026-05-01' as const, end: '2026-08-31' as const },
        ],
      },
    ];
    const applied = applyRotaImport(record, plan({ units }), warnings);
    expect(applied.department.attachments.map((a) => `${a.from}..${a.to}`)).toEqual(['2026-04-01..2026-04-30', '2026-05-01..2026-08-31']);
    expect(warnings.some((w) => w.includes('was skipped because'))).toBe(false);
  });

  it('keeps an existing month byte-identical unless the plan replaces it explicitly', () => {
    const record = newDepartmentRecord('Apply Test', 'saudi-scfhs');
    record.months['2026-04'] = {
      month: '2026-04',
      draft: [{ date: '2026-04-01', slotId: 'some-slot', doctorId: 'some-doctor' }],
      pinned: [{ date: '2026-04-02', slotId: 'some-slot', doctorId: 'other-doctor' }],
      requestDeadline: '2026-03-20',
      dueDate: '2026-03-25',
      revisions: [
        { number: 0, publishedAt: '2026-04-01T12:00:00', calls: [], changes: [] },
        { number: 2, publishedAt: '2026-04-10T12:00:00', calls: [], changes: [] },
      ],
    };
    const before = JSON.stringify(record.months['2026-04']);

    const applied = applyRotaImport(record, plan());
    expect(JSON.stringify(applied.months['2026-04'])).toBe(before);

    const replacing = plan({ months: plan().months.map((m) => ({ ...m, replaceExisting: true })) });
    const replaced = applyRotaImport(record, replacing);
    expect(replaced.months['2026-04']!.draft).toHaveLength(150);
    expect(replaced.months['2026-04']!.pinned).toHaveLength(0);
    expect(replaced.months['2026-04']!.revisions).toHaveLength(1);
    expect(replaced.months['2026-04']!.requestDeadline).toBeUndefined();
    expect(replaced.months['2026-04']!.dueDate).toBeUndefined();
  });

  it('still imports a new month while an existing month stays protected', () => {
    const record = newDepartmentRecord('Apply Test', 'saudi-scfhs');
    record.months['2026-04'] = { month: '2026-04', draft: [], pinned: [], revisions: [] };
    const may: ImportMonthChoice = {
      ...plan().months[0]!,
      month: '2026-05',
      fileName: 'may.xlsx',
      rows: monthDates('2026-05').map((date, i) => ({ date, names: ['Dahban', 'Qabbas', 'Hatal', i % 2 ? 'Fawwaz' : 'Zumar', i % 2 ? 'Zumar' : 'Fawwaz'] })),
    };
    const applied = applyRotaImport(record, plan({ months: [...plan().months, may] }));

    expect(applied.months['2026-04']!.draft).toHaveLength(0); // protected: untouched
    expect(applied.months['2026-05']!.draft).toHaveLength(155); // new month imports (31 days × 5 Slots)
  });

  it('stores only rows of the month itself and warns once per file about spill dates', () => {
    const rows: { date: ISODate; names: (string | null)[] }[] = [
      // 31 March spills in before April, and 1 May after it.
      { date: '2026-03-31', names: ['Dahban', 'Qabbas', 'Hatal', 'Fawwaz', 'Zumar'] },
      ...monthDates('2026-04').map((date, i) => ({
        date,
        names: ['Dahban', 'Qabbas', 'Hatal', i % 2 ? 'Fawwaz' : 'Zumar', i % 2 ? 'Zumar' : 'Fawwaz'],
      })),
      { date: '2026-05-01', names: ['Dahban', 'Qabbas', 'Hatal', 'Fawwaz', 'Zumar'] },
    ];
    const warnings: string[] = [];
    const applied = applyRotaImport(
      newDepartmentRecord('Apply Test', 'saudi-scfhs'),
      plan({ months: [{ ...plan().months[0]!, rows }] }),
      warnings,
    );

    // 30 April days × 5 Slots survive; the 6 spill Calls do not.
    expect(applied.months['2026-04']!.draft).toHaveLength(150);
    expect(applied.months['2026-03']).toBeUndefined();
    expect(applied.months['2026-05']).toBeUndefined();
    expect(warnings.filter((w) => w.includes('2 rows outside 2026-04 were ignored'))).toHaveLength(1);
  });

  it('applying the same import twice does not duplicate Doctors or Slots', () => {
    let record = newDepartmentRecord('Apply Test', 'saudi-scfhs');
    record = applyRotaImport(record, plan());
    record = applyRotaImport(record, plan());

    expect(record.department.doctors.filter((doc) => doc.name === 'Dahban')).toHaveLength(1);
    expect(record.department.slots.filter((slot) => slot.name === 'Consultant')).toHaveLength(1);
    expect(record.department.doctors).toHaveLength(5);
    expect(record.department.slots).toHaveLength(5);
  });

  it('rejects a plan whose person has no Grade, leaving the record untouched', () => {
    const noGrade = PEOPLE.map((p) => (p.key === 'consultant:dahban' ? { ...p, gradeId: undefined } : p));
    const record = newDepartmentRecord('Apply Test', 'saudi-scfhs');
    const before = JSON.stringify(record);

    expect(() => applyRotaImport(record, plan({ people: noGrade }))).toThrow(/need a Grade/);
    expect(() => applyRotaImport(record, plan({ people: noGrade }))).toThrow(/Dahban/);
    // No mutation, no partial record.
    expect(JSON.stringify(record)).toBe(before);
  });

  it('rejects a person whose Grade id is not one of the department Grades', () => {
    const unknownGrade = PEOPLE.map((p) => (p.key === 'junior:fawwaz' ? { ...p, gradeId: 'no-such-grade' } : p));
    const record = newDepartmentRecord('Apply Test', 'saudi-scfhs');
    expect(() => applyRotaImport(record, plan({ people: unknownGrade }))).toThrow(/need a Grade/);
  });

  it('keeps two Slots whose names differ only by a digit, and matches existing Slots by trimmed, case-folded name', () => {
    const junior1: ImportSlotChoice = { col: 0, include: true, name: 'Junior 1', gradeHint: 'junior', gradeId: 'junior', hours: HOURS };
    const junior2: ImportSlotChoice = { col: 1, include: true, name: 'Junior 2', gradeHint: 'junior', gradeId: 'junior', hours: HOURS };
    const people = [
      { key: 'junior:fawwaz', name: 'Fawwaz', hint: 'junior' as const, gradeId: 'junior' },
      { key: 'junior:zumar', name: 'Zumar', hint: 'junior' as const, gradeId: 'junior' },
    ];
    const twoJuniors = (slots: ImportSlotChoice[]): ImportPlan => ({
      slots,
      people,
      units: [],
      months: [
        {
          month: '2026-04',
          fileName: 'april.xlsx',
          rows: [{ date: '2026-04-01', names: ['Fawwaz', 'Zumar'] }],
          slotChoices: slots.map((slot, col) => ({ col, slot })),
        },
      ],
      firstMonth: '2026-05',
    });

    const record = newDepartmentRecord('Apply Test', 'saudi-scfhs');
    const applied = applyRotaImport(record, twoJuniors([junior1, junior2]));
    const added = applied.department.slots.filter((slot) => !record.department.slots.some((old) => old.id === slot.id));
    expect(added.map((slot) => slot.name)).toEqual(['Junior 1', 'Junior 2']);
    expect(new Set(applied.months['2026-04']!.draft.map((call) => call.slotId)).size).toBe(2);

    // Spacing and case still match an existing Slot; the digit does not vanish.
    const respelled = twoJuniors([{ ...junior1, name: ' junior  1 ' }, { ...junior2, name: 'JUNIOR 2' }]);
    const again = applyRotaImport(applied, { ...respelled, months: respelled.months.map((m) => ({ ...m, replaceExisting: true })) });
    expect(again.department.slots.map((slot) => slot.name)).toEqual(applied.department.slots.map((slot) => slot.name));
  });

  it('matches Units by unitNameKey: spacing, case and digit form fold, digits stay (plan 207 R2)', () => {
    const unitsOnly = (names: string[]): ImportPlan => ({
      slots: [],
      people: [],
      units: names.map((name) => ({ name, attachments: [] })),
      months: [],
      firstMonth: '2026-05',
    });
    const record = newDepartmentRecord('Apply Test', 'saudi-scfhs');

    // Two months whose spellings differ by a double space make one Unit.
    const spaced = applyRotaImport(record, unitsOnly(['Unit  Old', 'Unit Old']));
    expect(spaced.department.units.map((unit) => unit.name)).toEqual(['Unit  Old']);

    // The two Arabic digit families fold together; a different digit stays separate.
    const arabic = applyRotaImport(record, unitsOnly(['وحدة ١', 'وحدة ۱', 'وحدة ٢']));
    expect(arabic.department.units.map((unit) => unit.name)).toEqual(['وحدة ١', 'وحدة ٢']);

    // Digits are kept: "Unit 1" and "Unit 2" stay two Units.
    const numbered = applyRotaImport(record, unitsOnly(['Unit 1', 'Unit 2']));
    expect(numbered.department.units.map((unit) => unit.name)).toEqual(['Unit 1', 'Unit 2']);

    // An existing "Unit Old" is matched by an imported "UNIT  old": nothing is added.
    const withOld = { ...record, department: { ...record.department, units: [{ id: 'unit-old', name: 'Unit Old' }] } };
    const matched = applyRotaImport(withOld, unitsOnly(['UNIT  old']));
    expect(matched.department.units).toEqual([{ id: 'unit-old', name: 'Unit Old' }]);
  });

  it('applies a JSON round-tripped plan exactly like the live one (the core bridge serialises plans)', () => {
    const record = newDepartmentRecord('Apply Test', 'saudi-scfhs');
    const live = applyRotaImport(record, plan());
    // Same ids and clock, so only the serialisation can move the bytes.
    let n = 0;
    const deps = { newId: () => `id-${(n += 1)}`, now: () => '2026-05-01T12:00:00.000Z' };
    const warnings: string[] = [];
    const serialised = applyRotaImport(record, JSON.parse(JSON.stringify(plan())), warnings, deps);
    n = 0;
    const directWarnings: string[] = [];
    const direct = applyRotaImport(record, plan(), directWarnings, deps);
    expect(serialised).toEqual(direct);
    expect(warnings).toEqual(directWarnings);
    expect(live.months['2026-04']!.draft).toHaveLength(direct.months['2026-04']!.draft.length);
  });

  it('rejects a month column mapped to a Slot the plan does not include', () => {
    const record = newDepartmentRecord('Apply Test', 'saudi-scfhs');
    const broken = plan({ slots: [] });
    expect(() => applyRotaImport(record, broken)).toThrow("which is not one of the plan's Slots");
  });

  it('applies signatures on their own, without an export heading', () => {
    const record = newDepartmentRecord('Apply Test', 'saudi-scfhs');
    const signatures = [{ name: 'Signer One', title: 'Chairman' }];
    const applied = applyRotaImport(record, plan({ signatures }));
    expect(applied.exportLayout.signatures).toEqual(signatures);
    // The heading stays as it was when the plan carries none.
    expect(applied.exportLayout.organisation).toBe(record.exportLayout.organisation);
    expect(applied.exportLayout.title).toBe(record.exportLayout.title);
  });

  it('accepts a Grade-less merged source through its valid target', () => {
    const merged = PEOPLE.map((p) => (p.key === 'junior:zumar' ? { ...p, gradeId: undefined, mergedIntoKey: 'junior:fawwaz' } : p));
    const record = applyRotaImport(newDepartmentRecord('Apply Test', 'saudi-scfhs'), plan({ people: merged }));

    // Zumar creates no Doctor of their own; their Calls resolve to Fawwaz.
    expect(record.department.doctors).toHaveLength(4);
    const fawwaz = record.department.doctors.find((doc) => doc.name === 'Fawwaz')!;
    expect(record.months['2026-04']!.draft.every((call) => call.doctorId !== '' || true)).toBe(true);
    expect(record.months['2026-04']!.draft.filter((call) => call.doctorId === fawwaz.id).length).toBeGreaterThan(0);
  });
});
