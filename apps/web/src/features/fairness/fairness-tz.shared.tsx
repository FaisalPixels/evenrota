import { strict as assert } from 'node:assert';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, vi } from 'vitest';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { clear } from 'idb-keyval';
import type { FairnessRow, MonthKey } from '@rota/engine';
import { routes } from '../../routes';
import { setEngineForTests, type EngineClient } from '../../engine/client';
import { useAppStore } from '../../state/store';
import { trainingYearMonths, ytdWithCarryOver, ytdWithoutCarryOver } from './bands';

/**
 * The plan 013 gate-c scenarios, run once per pinned time zone by the two
 * fairness-tz-*.test.tsx files. Month navigation, Training Year bounds and
 * YTD figures are all calendar-key arithmetic on `YYYY-MM` strings — never
 * local getters of parsed instants — so every expectation is identical east
 * and west of UTC.
 */
export async function runFairnessTzScenarios(): Promise<void> {
  // 1. Training Year bounds: the month before the start month belongs to the
  //    previous Training Year, whichever side of UTC the zone is on.
  assert.deepEqual(trainingYearMonths(10, '2026-01' as MonthKey), ['2025-10', '2025-11', '2025-12', '2026-01']);
  const twelve = trainingYearMonths(10, '2026-09' as MonthKey);
  assert.equal(twelve.length, 12);
  assert.equal(twelve[11], '2026-09');
  assert.deepEqual(trainingYearMonths(10, '2026-10' as MonthKey), ['2026-10']);

  // 2. YTD figures from fixed rows do not depend on the zone either.
  const march = { doctorId: 'd1', doctorName: 'D', gradeId: 'j', total: 3, weekend: 1, holiday: 0, priorTotal: 7, priorWeekend: 1, priorHoliday: 0, targetTotal: 7.5, bySlot: {}, availableDays: 30 } satisfies FairnessRow;
  const april = { ...march, total: 2, priorTotal: 10 };
  assert.deepEqual(ytdWithCarryOver([march, april]), { total: 12, weekend: 2, holiday: 0 });
  assert.deepEqual(ytdWithoutCarryOver([{ total: 3, weekend: 1, holiday: 0 }, { total: 2, weekend: 0, holiday: 1 }]), { total: 5, weekend: 1, holiday: 1 });

  // 3. The rendered page navigates across the year boundary on calendar
  //    month keys alone: from January 2026 the links point at 2025-12 and
  //    2026-02 in any zone.
  await clear();
  await useAppStore.getState().load();
  useAppStore.getState().createDepartment('Fairness TZ Department', 'saudi-scfhs');
  useAppStore.getState().updateRecord(useAppStore.getState().state.activeDepartmentId!, (r) => ({
    ...r,
    department: {
      ...r.department,
      weekendDays: [5, 6],
      trainingYearStartMonth: 10,
      grades: [{ id: 'junior', name: 'Junior', isResident: true }],
      doctors: [{ id: 'd1', name: 'Doctor One', gradeId: 'junior' }],
      slots: [{ id: 'jr', name: 'Junior', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } } }],
    },
    months: { '2026-01': { month: '2026-01', draft: [{ doctorId: 'd1', date: '2026-01-02', slotId: 'jr' }], pinned: [], revisions: [] } },
  }));

  const engine: EngineClient = {
    generate: vi.fn(),
    validate: vi.fn(async () => ({
      breaks: [],
      empty: [],
      fairness: [{ doctorId: 'd1', doctorName: 'Doctor One', gradeId: 'junior', total: 2, weekend: 0, holiday: 0, priorTotal: 10, priorWeekend: 1, priorHoliday: 0, targetTotal: 7.5, bySlot: { jr: 2 }, availableDays: 31 }],
      strictCost: 0,
      softCost: 0,
    })),
    whatWouldItTake: vi.fn(),
    candidates: vi.fn(async () => []),
    warmup: vi.fn(),
    cancel: vi.fn(),
  };
  setEngineForTests(engine);
  const router = createMemoryRouter(routes, { initialEntries: ['/fairness/2026-01'] });
  render(<RouterProvider router={router} />);

  await screen.findByTestId('fairness-calls-d1');
  assert.equal(screen.getByTestId('fairness-month-title').textContent, 'January 2026');
  expect(screen.getByLabelText('Previous month').getAttribute('href')).toBe('/fairness/2025-12');
  expect(screen.getByLabelText('Next month').getAttribute('href')).toBe('/fairness/2026-02');

  // The Training Year tab covers 2025-10 through 2026-01 in this zone too.
  fireEvent.click(screen.getByRole('tab', { name: 'Training Year' }));
  await waitFor(() => expect(screen.getByTestId('fairness-year-table')).toBeTruthy());
  expect(screen.getByTestId('fairness-year-d1-2025-12').textContent).toBe('—');
  expect(screen.getByTestId('fairness-year-d1-2026-01').textContent).toBe('2');
  setEngineForTests(null);
}
