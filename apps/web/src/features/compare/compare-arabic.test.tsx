// Gate b (plan 014): Arabic doctor, Grade, Slot and balance-group names render
// intact in the compare table and the Differences list — displayed exactly as
// stored, never normalised — while every count beside them stays a plain
// Western display digit. This plan changed no text/number parsing path: all
// numbers arrive from the engine as numbers, and rule labels come from the
// English catalogue, so there is no Arabic-digit matching to exercise here.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { clear } from 'idb-keyval';
import type { Call, GenerateResult, MonthKey, ValidateInput, ValidationResult } from '@rota/engine';
import { routes } from '../../routes';
import { setEngineForTests, type EngineClient } from '../../engine/client';
import { useAppStore } from '../../state/store';

beforeAll(() => {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
    };
  }
});

const MONTH = '2026-04' as MonthKey;
const DOCTORS = [
  { id: 'd1', name: 'د. سالم الحربي', gradeId: 'junior' },
  { id: 'd2', name: 'د. نورة العتيبي', gradeId: 'junior' },
];
const SLOTS = [
  { id: 'ward', name: 'الجناح', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } }, balanceGroup: 'جناح' },
  { id: 'er', name: 'الطوارئ', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } }, balanceGroup: 'جناح' },
];

const call = (doctorId: string, date: string, slotId: string): Call => ({ doctorId, date, slotId });

const OFFICIAL: Call[] = [call('d1', '2026-04-02', 'ward'), call('d2', '2026-04-02', 'er'), call('d1', '2026-04-30', 'ward')];
const ENGINE_CALLS: Call[] = [call('d1', '2026-04-02', 'ward'), call('d1', '2026-04-03', 'er'), call('d1', '2026-04-30', 'ward')];

const RESULT: ValidationResult = {
  breaks: [],
  empty: [],
  fairness: [
    { doctorId: 'd1', doctorName: 'د. سالم الحربي', gradeId: 'junior', total: 8, weekend: 1, holiday: 0, priorTotal: 0, priorWeekend: 0, priorHoliday: 0, targetTotal: 7.5, bySlot: { ward: 8 }, availableDays: 30 },
    { doctorId: 'd2', doctorName: 'د. نورة العتيبي', gradeId: 'junior', total: 7, weekend: 1, holiday: 0, priorTotal: 0, priorWeekend: 0, priorHoliday: 0, targetTotal: 7.5, bySlot: { er: 7 }, availableDays: 30 },
  ],
  strictCost: 3,
  softCost: 0,
};

function fakeEngine(): EngineClient {
  const generate = async (): Promise<GenerateResult> => ({
    breaks: [],
    empty: [],
    fairness: RESULT.fairness,
    strictCost: 0,
    softCost: 0,
    status: 'optimal',
    calls: ENGINE_CALLS,
    stages: [],
    warnings: [],
  });
  const validate = async (input: ValidateInput): Promise<ValidationResult> => (input.calls === ENGINE_CALLS ? { ...RESULT, strictCost: 0 } : RESULT);
  return { generate: vi.fn(generate), validate: vi.fn(validate), whatWouldItTake: vi.fn(), candidates: vi.fn(async () => []), warmup: vi.fn(), cancel: vi.fn() };
}

async function setupArabic(): Promise<void> {
  await clear();
  await useAppStore.getState().load();
  useAppStore.getState().createDepartment('قسم التجربة', 'saudi-scfhs');
  useAppStore.getState().updateRecord(useAppStore.getState().state.activeDepartmentId!, (r) => ({
    ...r,
    department: {
      ...r.department,
      weekendDays: [5, 6],
      trainingYearStartMonth: 10,
      grades: [{ id: 'junior', name: 'مقيم', isResident: true }],
      doctors: DOCTORS,
      slots: SLOTS,
    },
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

describe('ComparePage in Arabic', () => {
  beforeEach(() => setEngineForTests(fakeEngine()));
  afterEach(() => setEngineForTests(null));

  it('renders Arabic names verbatim in the table, the Differences list and the balance-group label', async () => {
    await setupArabic();
    render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [`/compare/${MONTH}`] })} />);

    await screen.findByTestId('compare-table');
    // Arabic Grade and balance-group names inside the row labels…
    expect(screen.getByText('Calls per month — مقيم')).toBeTruthy();
    expect(screen.getByText('Balance gap — جناح')).toBeTruthy();
    // …the strict cost as a plain display digit…
    expect(screen.getByTestId('compare-real-strictCost').textContent).toBe('3');
    // …and a shortest gap of 28 days, also a plain digit.
    expect(screen.getByTestId('compare-real-shortestGap').textContent).toBe('28');

    fireEvent.click(screen.getByTestId('compare-run'));
    await screen.findByTestId('compare-differences');
    // Both sides of a difference render verbatim; an empty cell says so.
    expect(screen.getByTestId('compare-diff-2026-04-02-er').textContent).toBe('2026-04-02 · الطوارئ: د. نورة العتيبي → (empty)');
    expect(screen.getByTestId('compare-diff-2026-04-03-er').textContent).toBe('2026-04-03 · الطوارئ: (empty) → د. سالم الحربي');
    expect(screen.getByTestId('compare-differences-summary').textContent).toBe('2 cells are the same; 2 differ.');
    // Higher minimum spacing is better: the real 28-day gap wins over the engine's 1.
    expect(screen.getByTestId('compare-real-shortestGap').getAttribute('data-better')).toBe('true');
    expect(screen.getByTestId('compare-engine-shortestGap').textContent).toBe('1');
  });
});
