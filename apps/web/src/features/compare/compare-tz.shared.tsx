import { strict as assert } from 'node:assert';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, vi } from 'vitest';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { clear } from 'idb-keyval';
import type { Call, GenerateResult, MonthKey, ValidateInput, ValidationResult } from '@rota/engine';
import { defaultRuleSettings } from '@rota/engine';
import { routes } from '../../routes';
import { setEngineForTests, type EngineClient } from '../../engine/client';
import { useAppStore } from '../../state/store';
import { rotaMetrics } from './metrics';

/**
 * The plan 014 gate-c scenarios, run once per pinned time zone by the two
 * compare-tz-*.test.ts files. Month navigation is calendar-key arithmetic on
 * `YYYY-MM` strings, day differences parse ISO dates as UTC midnight and
 * round, and gap computation groups dates per calendar month — none of it
 * reads a local getter of a parsed instant, so every expectation is identical
 * east and west of UTC.
 */
const GRADES = [{ id: 'junior', name: 'Junior', isResident: true }];
const SLOTS = [
  { id: 'ward', name: 'Junior Ward', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } }, balanceGroup: 'jr' },
  { id: 'er', name: 'Junior ER', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } }, balanceGroup: 'jr' },
];
const DOCTORS = [
  { id: 'd1', name: 'Doctor One', gradeId: 'junior' },
  { id: 'd2', name: 'Doctor Two', gradeId: 'junior' },
];
const MONTH = '2026-04' as MonthKey;

const call = (doctorId: string, date: string, slotId: string): Call => ({ doctorId, date, slotId });

/** Real Calls spanning the March/April boundary; the boundary pair must never become a 1-day gap. */
const OFFICIAL: Call[] = [
  call('d1', '2026-03-31', 'ward'),
  call('d1', '2026-04-01', 'ward'),
  call('d1', '2026-04-04', 'ward'),
  call('d2', '2026-04-06', 'er'),
];
const ENGINE_CALLS: Call[] = [call('d1', '2026-04-01', 'ward'), call('d1', '2026-04-02', 'er'), call('d2', '2026-04-06', 'er')];

const FAIRNESS: ValidationResult['fairness'] = [
  { doctorId: 'd1', doctorName: 'Doctor One', gradeId: 'junior', total: 5, weekend: 1, holiday: 0, priorTotal: 0, priorWeekend: 0, priorHoliday: 0, targetTotal: 7.5, bySlot: { ward: 5 }, availableDays: 30 },
  { doctorId: 'd2', doctorName: 'Doctor Two', gradeId: 'junior', total: 6, weekend: 2, holiday: 0, priorTotal: 0, priorWeekend: 0, priorHoliday: 0, targetTotal: 7.5, bySlot: { er: 6 }, availableDays: 30 },
];

function fakeEngine(): EngineClient {
  return {
    generate: vi.fn(async (): Promise<GenerateResult> => ({ breaks: [], empty: [], fairness: FAIRNESS, strictCost: 0, softCost: 0, status: 'optimal', calls: ENGINE_CALLS, stages: [], warnings: [] })),
    validate: vi.fn(async (input: ValidateInput): Promise<ValidationResult> => ({
      breaks: [],
      empty: [],
      fairness: FAIRNESS,
      strictCost: input.calls === ENGINE_CALLS ? 0 : 7,
      softCost: 0,
    })),
    whatWouldItTake: vi.fn(),
    candidates: vi.fn(async () => []),
    warmup: vi.fn(),
    cancel: vi.fn(),
  };
}

async function setupTzStore(): Promise<void> {
  await clear();
  await useAppStore.getState().load();
  useAppStore.getState().createDepartment('Compare TZ Department', 'saudi-scfhs');
  useAppStore.getState().updateRecord(useAppStore.getState().state.activeDepartmentId!, (r) => ({
    ...r,
    department: { ...r.department, weekendDays: [5, 6], trainingYearStartMonth: 10, grades: GRADES, doctors: DOCTORS, slots: SLOTS },
    months: {
      [MONTH]: {
        month: MONTH,
        draft: OFFICIAL,
        pinned: [],
        revisions: [{ number: 0, publishedAt: '2026-04-01T10:00:00.000Z', calls: OFFICIAL, changes: [] }],
      },
    },
  }));
}

export async function runCompareTzScenarios(): Promise<void> {
  const dept = tzDepartment();
  const metrics = rotaMetrics(
    dept,
    {
      breaks: [],
      empty: [],
      fairness: FAIRNESS,
      strictCost: 7,
      softCost: 0,
    },
    OFFICIAL,
  );
  // The March→April pair (1 day apart on the calendar) is not a gap; the
  // shortest within-April gap of Doctor One is 3 days.
  assert.equal(metrics.shortestGapDays, 3);
  assert.deepEqual(metrics.callsRange.junior, [5, 6]);
  assert.equal(metrics.strictCost, 7);

  // The rendered page: identical numbers and calendar-key navigation in any zone.
  await setupTzStore();
  setEngineForTests(fakeEngine());
  const router = createMemoryRouter(routes, { initialEntries: [`/compare/${MONTH}`] });
  render(<RouterProvider router={router} />);

  await screen.findByTestId('compare-table');
  expect(screen.getByTestId('compare-month-title').textContent).toBe('April 2026');
  expect(screen.getByLabelText('Previous month').getAttribute('href')).toBe('/compare/2026-03');
  expect(screen.getByLabelText('Next month').getAttribute('href')).toBe('/compare/2026-05');
  expect(screen.getByTestId('compare-real-shortestGap').textContent).toBe('3');

  // The engine column matches the same fixed values, and the Differences list
  // is date-keyed — no local-time arithmetic anywhere.
  fireEvent.click(screen.getByTestId('compare-run'));
  await screen.findByTestId('compare-engine-meta');
  expect(screen.getByTestId('compare-engine-shortestGap').textContent).toBe('1');
  expect(screen.getByTestId('compare-real-strictCost').textContent).toBe('7');
  expect(screen.getByTestId('compare-engine-strictCost').textContent).toBe('0');
  await waitFor(() => expect(screen.getByTestId('compare-diff-2026-04-02-er')).toBeTruthy());
  setEngineForTests(null);
}

/** A minimal Department for the pure metrics assertions, built without touching the store. */
function tzDepartment(): Parameters<typeof rotaMetrics>[0] {
  return {
    id: 'dept',
    name: 'Compare TZ Department',
    weekendDays: [5, 6],
    trainingYearStartMonth: 10,
    grades: GRADES,
    units: [],
    doctors: DOCTORS,
    attachments: [],
    slots: SLOTS,
    holidays: [],
    rules: defaultRuleSettings(),
  };
}
