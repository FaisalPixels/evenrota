import { defaultRuleSettings } from '../src/rules';
import type { CallHours, Department, Doctor, RuleSettings, Slot } from '../src/types';

// The existing real-solver generation budget, shared by solver-backed proofs.
export const T = 60_000;

export const H24: CallHours = { start: '07:00', hours: 24 };

export function doctor(id: string, gradeId: string, extra: Partial<Doctor> = {}): Doctor {
  return { id, name: id[0]!.toUpperCase() + id.slice(1), gradeId, ...extra };
}

export function slot(id: string, gradeIds: string[], extra: Partial<Slot> = {}): Slot {
  return { id, name: id[0]!.toUpperCase() + id.slice(1), gradeIds, hours: { weekday: H24 }, ...extra };
}

/**
 * A minimal department: consultant/senior/junior Grades, Fri–Sat weekend, no
 * holidays, rules at their defaults with every optional Soft rule switched off
 * unless a test turns it on — so each test sees only the rule it is about.
 */
export function department(parts: Omit<Partial<Department>, 'rules'> & { rules?: Partial<RuleSettings> } = {}): Department {
  const rules = defaultRuleSettings();
  rules.spacing.strength = 'off';
  rules.weeklyHours.strength = 'off';
  return {
    id: 'dept',
    name: 'Test department',
    weekendDays: [5, 6],
    trainingYearStartMonth: 10,
    grades: [
      { id: 'consultant', name: 'Consultant', isResident: false },
      { id: 'senior', name: 'Senior Resident', isResident: true },
      { id: 'junior', name: 'Junior Resident', isResident: true },
    ],
    units: [],
    doctors: [],
    attachments: [],
    slots: [],
    holidays: [],
    ...parts,
    rules: { ...rules, ...parts.rules },
  };
}

export function juniors(n: number, extra: Partial<Doctor> = {}): Doctor[] {
  return Array.from({ length: n }, (_, i) => doctor(`j${i + 1}`, 'junior', extra));
}

export function seniors(n: number, extra: Partial<Doctor> = {}): Doctor[] {
  return Array.from({ length: n }, (_, i) => doctor(`s${i + 1}`, 'senior', extra));
}
