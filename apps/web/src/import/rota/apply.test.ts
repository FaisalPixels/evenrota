import { describe, expect, it } from 'vitest';
import type { ImportPlan, ImportSlotChoice } from './apply';
import { applyRotaImport } from './apply';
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
  { key: 'consultant:Dahban', name: 'Dahban', hint: 'consultant' as const, gradeId: 'consultant', phone: '5000000001' },
  { key: 'assistant:qasim', name: 'Qasim', hint: 'assistant' as const, gradeId: 'assistant-consultant', phone: '5000000002' },
  { key: 'senior:Hathal', name: 'Hathal', hint: 'senior' as const, gradeId: 'senior' },
  { key: 'junior:Fawwaz', name: 'Fawwaz', hint: 'junior' as const, gradeId: 'junior' },
  { key: 'junior:zafar', name: 'Zafar', hint: 'junior' as const, gradeId: 'junior' },
];

function plan(overrides: Partial<ImportPlan> = {}): ImportPlan {
  const dates = [...monthDates('2026-04')];
  return {
    slots: SLOT_CHOICES,
    people: PEOPLE,
    units: [{ name: 'Unit 1', attachments: [] }],
    months: [
      {
        month: '2026-04',
        fileName: 'april.xlsx',
        rows: dates.map((date, i) => ({ date, names: ['Dahban', 'Qasim', 'Hathal', i % 2 ? 'Fawwaz' : 'Zafar', i % 2 ? 'Zafar' : 'Fawwaz'] })),
        slotChoices: SLOT_CHOICES.map((slot, col) => ({ col, slot })),
      },
    ],
    firstMonth: '2026-05',
    ...overrides,
  };
}

function monthDates(month: string): string[] {
  const out: string[] = [];
  for (let day = 1; day <= 30; day++) out.push(`${month}-${String(day).padStart(2, '0')}`);
  return out;
}

describe('applyRotaImport', () => {
  it('keys Calls by the column hint, not the Grade name, in a generic department', () => {
    // The generic Preset's top Grade is "Attending"; hintToKeyHint on that
    // name would be "unknown" and drop every consultant Call.
    const generic = newDepartmentRecord('Generic Apply Test', 'generic');
    const consultantSlot = { ...SLOT_CHOICES[0]!, gradeId: 'attending', gradeHint: 'consultant' as const };
    const genericPlan = plan({
      slots: [consultantSlot, ...SLOT_CHOICES.slice(1)],
      people: PEOPLE.map((p) => (p.key === 'consultant:Dahban' ? { ...p, gradeId: 'attending' } : p)),
    });
    const record = applyRotaImport(generic, genericPlan);
    // Dahban heads the Consultant column in every one of the 30 rows.
    expect(record.months['2026-04']!.draft.filter((call) => call.doctorId === record.department.doctors.find((doc) => doc.name === 'Dahban')!.id)).toHaveLength(30);
    expect(record.months['2026-04']!.draft).toHaveLength(150);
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
    record.department.doctors.push({ id: 'existing-Dahban', name: 'Dahban', gradeId: 'consultant' });
    const applied = applyRotaImport(record, plan());

    const suhaimis = applied.department.doctors.filter((doc) => doc.name === 'Dahban');
    expect(suhaimis).toHaveLength(1);
    expect(suhaimis[0]!.id).toBe('existing-Dahban');
    // Every April Call resolves to the existing doctor.
    expect(applied.months['2026-04']!.draft.every((call) => call.doctorId !== '' && applied.department.doctors.some((doc) => doc.id === call.doctorId))).toBe(true);
  });

  it('skips an overlapping Attachment and reports it', () => {
    const record = newDepartmentRecord('Apply Test', 'saudi-scfhs');
    record.department.doctors.push({ id: 'existing-Dahban', name: 'Dahban', gradeId: 'consultant' });
    record.department.doctors.push({ id: 'existing-Fawwaz', name: 'Fawwaz', gradeId: 'junior' });
    record.department.attachments.push({ residentId: 'existing-Fawwaz', consultantId: 'existing-Dahban', from: '2026-01-01', to: '2026-12-31' });
    const warnings: string[] = [];
    const unitPlan = { units: [{ name: 'Unit 1', attachments: [{ residentKey: 'junior:Fawwaz', consultantKey: 'consultant:Dahban', end: '2026-07-31' as const }] }] };

    const applied = applyRotaImport(record, plan({ ...unitPlan }), warnings);

    expect(applied.department.attachments).toHaveLength(1); // only the pre-existing one
    expect(warnings.some((w) => w.includes('Attachment was skipped'))).toBe(true);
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

  it('a person without a Grade is matched by the fallback Grade on the next import', () => {
    const noGrade = PEOPLE.map((p) => (p.key === 'consultant:Dahban' ? { ...p, gradeId: undefined } : p));
    let record = newDepartmentRecord('Apply Test', 'saudi-scfhs');
    record = applyRotaImport(record, plan({ people: noGrade }));
    record = applyRotaImport(record, plan({ people: noGrade }));

    expect(record.department.doctors.filter((doc) => doc.name === 'Dahban')).toHaveLength(1);
  });
});
