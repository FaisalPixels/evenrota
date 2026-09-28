import { defaultRuleSettings } from '@rota/engine';
import type { Department, Doctor, Grade, RuleSettings, Slot } from '@rota/engine';

const H24 = { start: '07:00', hours: 24 };

function grade(id: string, name: string, isResident: boolean): Grade {
  return { id, name, isResident };
}

function doctor(id: string, gradeId: string): Doctor {
  return { id, name: id[0]!.toUpperCase() + id.slice(1), gradeId };
}

function slot(id: string, name: string, gradeIds: string[], extra: Partial<Slot> = {}): Slot {
  return { id, name, gradeIds, hours: { weekday: H24 }, ...extra };
}

function sampleRuleSettings(): RuleSettings {
  const rules = defaultRuleSettings();
  rules.spacing.strength = 'off';
  rules.weeklyHours.strength = 'off';
  return rules;
}

/**
 * A small but fully staffed department, used only by the engine self-test
 * (the Diagnostics page) to prove the solver runs correctly inside a browser
 * Web Worker. Mirrors the shape of standardDepartment() in
 * packages/engine/test/generate.test.ts (4 consultants, 4 seniors,
 * 8 juniors, 4 Slots) but is written out here rather than imported from the
 * engine's test/ folder, since the app must not depend on the engine's test
 * code.
 */
export function sampleDepartment(): Department {
  return {
    id: 'sample',
    name: 'Sample department',
    weekendDays: [5, 6],
    trainingYearStartMonth: 10,
    grades: [
      grade('consultant', 'Consultant', false),
      grade('senior', 'Senior Resident', true),
      grade('junior', 'Junior Resident', true),
    ],
    units: [],
    doctors: [
      ...Array.from({ length: 4 }, (_, i) => doctor(`c${i + 1}`, 'consultant')),
      ...Array.from({ length: 4 }, (_, i) => doctor(`s${i + 1}`, 'senior')),
      ...Array.from({ length: 8 }, (_, i) => doctor(`j${i + 1}`, 'junior')),
    ],
    attachments: [],
    slots: [
      slot('cons', 'Consultant', ['consultant'], { weekendBlock: true }),
      slot('senior', 'Senior', ['senior']),
      slot('ward', 'Junior Ward', ['junior'], { balanceGroup: 'junior' }),
      slot('er', 'Junior ER', ['junior'], { balanceGroup: 'junior' }),
    ],
    holidays: [],
    rules: sampleRuleSettings(),
  };
}
