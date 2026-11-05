import type { Call, Doctor, Slot } from '@rota/engine';
import { defaultRuleSettings } from '@rota/engine';
import { defaultDepartmentRecordFields, emptyMonth, emptyState } from '../../apps/web/src/state/factory';
import type { AppState, DepartmentRecord } from '../../apps/web/src/state/types';

export const ACCEPTANCE_MONTH = '2026-04';
export const ACCEPTANCE_PUBLISHED_MONTH = '2026-05';

const grades = [
  { id: 'junior', name: 'Junior Resident', isResident: true },
  { id: 'senior', name: 'Senior Resident', isResident: true },
  { id: 'specialist', name: 'Specialist', isResident: false },
  { id: 'consultant', name: 'Consultant', isResident: false },
];

function record(alternative: boolean): DepartmentRecord {
  const id = alternative ? 'acceptance-alternative' : 'acceptance-separate';
  const name = alternative
    ? 'Example General Hospital: Alternative Cover (invented)'
    : 'Example General Hospital: General Surgery (invented)';
  const doctors: Doctor[] = grades.flatMap(grade => [1, 2, 3, 4].map(number => ({
    id: `${grade.id}-${number}`,
    name: number === 1 ? `طبيب تجريبي ${grade.name}` :
      number === 2 ? `Invented ${grade.name} With A Deliberately Long Name` : `Invented ${grade.name} ${number}`,
    gradeId: grade.id,
    ...(grade.isResident ? { trainingLevel: grade.id === 'junior' ? 1 : 4 } : {}),
  })));
  const slots: Slot[] = grades.filter(grade => !alternative || grade.id !== 'specialist').map(grade => ({
    id: grade.id,
    name: `${grade.name} position`,
    code: { junior: 'JR', senior: 'SR', specialist: 'SP', consultant: 'CO' }[grade.id],
    gradeIds: alternative && grade.id === 'senior' ? ['senior', 'specialist'] : [grade.id],
    hours: { weekday: { start: '08:00', hours: 8 } },
    ...(grade.id === 'consultant' ? { presence: 'home' as const } : {}),
  }));
  const calls = (month: '2026-04' | '2026-05'): Call[] => [
    { date: `${month}-01`, slotId: 'junior', doctorId: 'junior-1' },
    { date: `${month}-01`, slotId: 'senior', doctorId: alternative ? 'specialist-1' : 'senior-1' },
    { date: `${month}-01`, slotId: 'consultant', doctorId: 'consultant-1', callBackHours: 1.5 },
    { date: `${month}-02`, slotId: 'junior', doctorId: 'junior-2' },
    { date: `${month}-02`, slotId: 'consultant', doctorId: 'consultant-2', callBackHours: 2 },
  ];
  // Ordinary Department settings, not clinical defaults. Leave the separate Specialist position empty.
  const rules = defaultRuleSettings();
  rules.spacing.strength = 'off';
  rules.weeklyHours.strength = 'off';
  rules.fairness.carryOver = true;
  const draft = calls(ACCEPTANCE_MONTH);
  const published = calls(ACCEPTANCE_PUBLISHED_MONTH);
  return {
    ...defaultDepartmentRecordFields(name),
    department: {
      id, name, grades: structuredClone(grades), doctors, slots, rules,
      units: [], attachments: [], holidays: [], weekendDays: [5, 6], trainingYearStartMonth: 4,
    },
    presetId: 'generic', setupComplete: true, firstMonth: ACCEPTANCE_MONTH,
    openingBalanceSkipped: true, leaveEntitlements: [],
    months: {
      [ACCEPTANCE_MONTH]: { ...emptyMonth(ACCEPTANCE_MONTH), draft, pinned: [structuredClone(draft[0]!)] },
      [ACCEPTANCE_PUBLISHED_MONTH]: {
        ...emptyMonth(ACCEPTANCE_PUBLISHED_MONTH), draft: structuredClone(published),
        revisions: [{ number: 0, publishedAt: '2026-05-01T00:00:00.000Z', changes: [], calls: published }],
      },
    },
  };
}

/** Fresh invented state for each test; never shares mutable state with another test. */
export function acceptanceState(alternative = false): AppState {
  return {
    ...emptyState(), departments: [record(false), record(true)],
    activeDepartmentId: alternative ? 'acceptance-alternative' : 'acceptance-separate',
  };
}
