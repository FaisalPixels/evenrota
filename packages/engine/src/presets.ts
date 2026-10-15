/**
 * Presets: named starting sets of rule values that a department picks and then
 * edits. Every value that is not confirmed by an official document says where
 * it came from, so the app can show the source next to it.
 */
import { defaultRuleSettings } from './rules';
import type { AcademicDay, Grade, RuleSettings, Slot, Weekday } from './types';

export interface Preset {
  id: string;
  name: string;
  weekendDays: Weekday[];
  trainingYearStartMonth: number;
  grades: Grade[];
  rules: RuleSettings;
  academicDay?: AcademicDay;
  slots?: Slot[];
  /** Leave entitlements per Training Year, for Leave Balance warnings. */
  leaveEntitlements: { type: string; days: number; source: string }[];
  notes: string[];
}

const SCFHS_LEAVE =
  'SCFHS Executive Rules for Trainee Leave (decision 2020003061, reposted Jan 2026), Article 1';
const REPORTED_2021 =
  'Reported as SCFHS policy in BMC Medical Education 2021 (PMC7789422); not in a published SCFHS document';
const GS_CURRICULUM = 'SCFHS General Surgery curriculum (2015, reposted Sep 2025), p.86 and example timetable p.117';

/** Saudi Commission for Health Specialties. Grades: junior R1–R3, senior R4–R5 (GS curriculum). */
export function saudiScfhsPreset(): Preset {
  const rules = defaultRuleSettings();
  rules.callGap = { ...rules.callGap, minDays: 3, source: 'DMC General Surgery practice; SCFHS publishes no figure' };
  rules.maxCallsPerMonth = {
    ...rules.maxCallsPerMonth,
    byTrainingLevel: { '1': 7, '2': 7, '3': 6, '4': 6, '5': 6 },
    source: `${REPORTED_2021}: PGY1–2 at most 7, PGY3–4 at most 6 (R5 assumed 6)`,
  };
  rules.maxWeekendsPerMonth = {
    ...rules.maxWeekendsPerMonth,
    byGrade: { junior: 2, senior: 2 },
    source: 'SCFHS Critical Care and Family Medicine curricula (not General Surgery)',
  };
  rules.maxContinuousHours = {
    hours: 30,
    source: 'Unconfirmed: 24 h + up to 6 h handover, attributed to a 2014 SCFHS duty-hours committee',
  };
  rules.minRest = { ...rules.minRest, hours: 8, source: 'International norm (ACGME 8 h); SCFHS publishes no figure' };
  // Whoever covers the night before the Academic Day is always Post-call on it, so as a Strict
  // rule it would be broken every week. Product owner's decision (2026-09-28): Soft by default.
  rules.academicPostCall = {
    ...rules.academicPostCall,
    strength: 'soft',
    source: 'Product owner decision: unavoidable every week, so Soft by default',
  };
  rules.weeklyHours = {
    ...rules.weeklyHours,
    source: 'International norm (ACGME 80 h averaged over 4 weeks); SCFHS publishes no figure',
  };
  return {
    id: 'saudi-scfhs',
    name: 'Saudi Arabia (SCFHS)',
    weekendDays: [5, 6],
    trainingYearStartMonth: 10,
    grades: [
      { id: 'consultant', name: 'Consultant', isResident: false },
      { id: 'assistant-consultant', name: 'Assistant Consultant', isResident: false },
      { id: 'senior', name: 'Senior Resident', isResident: true },
      { id: 'junior', name: 'Junior Resident', isResident: true },
    ],
    rules,
    academicDay: { weekday: 4, start: '12:00', end: '15:00' },
    leaveEntitlements: [
      { type: 'annual', days: 28, source: `${SCFHS_LEAVE}: 4 weeks` },
      { type: 'eid', days: 0, source: `${SCFHS_LEAVE}: one of the two Eids, length set by the hospital` },
      { type: 'conference', days: 7, source: SCFHS_LEAVE },
      { type: 'emergency', days: 4, source: SCFHS_LEAVE },
    ],
    notes: [
      `Academic half-day: all residents released weekly; day and time are the curriculum's example (${GS_CURRICULUM}).`,
      'SCFHS sets no rule on call or post-call around the Academic Day for General Surgery; avoiding post-call on it is this preset’s choice.',
      'Training year start (October) is an assumption; change it to match the program.',
    ],
  };
}

/** A neutral starting point with no country-specific values. */
export function genericPreset(): Preset {
  return {
    id: 'generic',
    name: 'Generic',
    weekendDays: [6, 0],
    trainingYearStartMonth: 7,
    grades: [
      { id: 'attending', name: 'Attending', isResident: false },
      { id: 'senior', name: 'Senior Resident', isResident: true },
      { id: 'junior', name: 'Junior Resident', isResident: true },
    ],
    rules: defaultRuleSettings(),
    leaveEntitlements: [],
    notes: [],
  };
}

/** Editable shift starting points; no rule pack or compliance claim. */
function shiftPreset(id: string, name: string, shifts: [string, string, string, string][], hours: number, limit: number): Preset {
  const base = genericPreset();
  const rules = base.rules;
  rules.callGap = { ...rules.callGap, minDays: 1 };
  rules.minRest = { ...rules.minRest, hours: 10 };
  rules.maxCallsPerMonth = { ...rules.maxCallsPerMonth, default: limit };
  rules.maxWeekendsPerMonth = { ...rules.maxWeekendsPerMonth, default: 8 };
  return {
    ...base, id, name, rules,
    slots: shifts.map(([slotId, slotName, start, code]) => ({ id: slotId, name: slotName, code, gradeIds: base.grades.map(g => g.id), hours: { weekday: { start, hours } } })),
    notes: ['An editable starting point, not a compliance standard or certification. Every rule value is the department’s to set.'],
  };
}

export function emergencyThreeByEightPreset(): Preset {
  return shiftPreset('emergency-3x8h', 'Emergency: three 8-hour shifts', [['er-morning', 'Morning', '07:00', 'D'], ['er-evening', 'Evening', '15:00', 'E'], ['er-night', 'Night', '23:00', 'N']], 8, 20);
}

export function medicineTwelveHourPreset(): Preset {
  return shiftPreset('medicine-2x12h', 'Medicine: two 12-hour shifts', [['medicine-day', 'Day', '08:00', 'D'], ['medicine-night', 'Night', '20:00', 'N']], 12, 16);
}

export type PresetId = 'saudi-scfhs' | 'generic' | 'emergency-3x8h' | 'medicine-2x12h';

/** Unknown historical ids retain the existing Generic fallback. */
export function presetById(id: string): Preset {
  switch (id) {
    case 'saudi-scfhs': return saudiScfhsPreset();
    case 'emergency-3x8h': return emergencyThreeByEightPreset();
    case 'medicine-2x12h': return medicineTwelveHourPreset();
    default: return genericPreset();
  }
}
