/**
 * Builders for empty state: a new Department from a Preset, an empty month,
 * and an empty AppState (before the first load). Kept separate from
 * store.ts so tests can build fixtures without pulling in zustand.
 */
import { genericPreset, saudiScfhsPreset } from '@rota/engine';
import type { MonthKey } from '@rota/engine';
import { sampleDepartment } from '../engine/sample';
import { SCHEMA_VERSION } from './types';
import type { AppState, DepartmentRecord, LeaveEntitlement, MonthRecord } from './types';

/** The Preset's Leave entitlements, copied: the starting values a department then edits. */
export function presetLeaveEntitlements(presetId: string): LeaveEntitlement[] {
  const preset = presetId === 'saudi-scfhs' ? saudiScfhsPreset() : genericPreset();
  return preset.leaveEntitlements.map((e) => ({ type: e.type, days: e.days, source: e.source }));
}

/**
 * Defaults for every DepartmentRecord field except `department` and
 * `presetId` — those are the department's actual data, never a default.
 * Shared by newDepartmentRecord() below and by migrate() in
 * persistence.ts, which uses it to fill gaps left by an older schema.
 */
export function defaultDepartmentRecordFields(name: string): Omit<DepartmentRecord, 'department' | 'presetId'> {
  return {
    unitLabel: 'Unit',
    setupComplete: false,
    firstMonth: null,
    leaves: [],
    dayOffRequests: [],
    requestCapPerMonth: 2,
    preferences: [],
    history: [],
    openingTotals: [],
    openingBalanceSkipped: false,
    holidayHistory: [],
    estimatedHolidays: {},
    months: {},
    exportLayout: {
      organisation: '',
      title: name.toUpperCase() + ' ROTA',
      signatures: [],
      includePhonesInHtml: false,
    },
  };
}

/** A new, empty Department, with rules and Grades seeded from a Preset. */
export function newDepartmentRecord(name: string, presetId: 'saudi-scfhs' | 'generic'): DepartmentRecord {
  const preset = presetId === 'saudi-scfhs' ? saudiScfhsPreset() : genericPreset();
  return {
    department: {
      id: crypto.randomUUID(),
      name,
      weekendDays: preset.weekendDays,
      trainingYearStartMonth: preset.trainingYearStartMonth,
      grades: preset.grades,
      units: [],
      doctors: [],
      attachments: [],
      slots: [],
      academicDay: preset.academicDay,
      holidays: [],
      rules: preset.rules,
    },
    presetId,
    ...defaultDepartmentRecordFields(name),
    leaveEntitlements: presetLeaveEntitlements(presetId),
  };
}

/**
 * The department used for demos and, via the "Try a sample department"
 * button, as the seed every later plan's E2E tests start from (see
 * apps/web/e2e/helpers/seed.ts). Built from sampleDepartment() (the same
 * fully-staffed department the Diagnostics self-test uses) rather than a
 * Preset, since it is already fully set up.
 */
export function sampleDepartmentRecord(deps: { newId(): string }): DepartmentRecord {
  // A fresh id every time: trying the sample twice must give two independent departments.
  const department = { ...sampleDepartment(), id: deps.newId() };
  return {
    department,
    presetId: 'generic',
    ...defaultDepartmentRecordFields(department.name),
    setupComplete: true,
    firstMonth: '2026-04',
  };
}

/** A new, empty month: no Draft, no Pinned Calls, never generated, never published. */
export function emptyMonth(month: MonthKey): MonthRecord {
  return { month, draft: [], pinned: [], revisions: [] };
}

/** The state before anything has been loaded from, or saved to, IndexedDB. */
export function emptyState(): AppState {
  return { schemaVersion: SCHEMA_VERSION, departments: [], activeDepartmentId: null, lastBackupAt: null };
}
