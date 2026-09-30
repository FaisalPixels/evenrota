// Gate b (plan 013): Arabic doctor, Slot and Grade names render intact in
// the fairness tables — displayed exactly as stored, never normalised —
// while the counts beside them stay plain display digits in both the month
// and Training Year tabs.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { clear } from 'idb-keyval';
import type { FairnessRow, MonthKey, ValidateInput } from '@rota/engine';
import { routes } from '../../routes';
import { setEngineForTests } from '../../engine/client';
import { useAppStore } from '../../state/store';

const MONTH = '2026-04' as MonthKey;
const DOCTORS = [
  { id: 'd1', name: 'د. سالم الحربي', gradeId: 'junior' },
  { id: 'd2', name: 'د. نورة العتيبي', gradeId: 'junior' },
];

function rowsFor(month: MonthKey): FairnessRow[] {
  if (month !== MONTH) return [];
  return [
    { doctorId: 'd1', doctorName: 'د. سالم الحربي', gradeId: 'junior', total: 8, weekend: 1, holiday: 0, priorTotal: 4, priorWeekend: 1, priorHoliday: 0, targetTotal: 7.5, bySlot: { ward: 4, er: 4 }, availableDays: 30 },
    { doctorId: 'd2', doctorName: 'د. نورة العتيبي', gradeId: 'junior', total: 7, weekend: 1, holiday: 0, priorTotal: 4, priorWeekend: 1, priorHoliday: 0, targetTotal: 7.5, bySlot: { ward: 5, er: 2 }, availableDays: 28 },
  ];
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
      slots: [
        { id: 'ward', name: 'الجناح', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } }, balanceGroup: 'جناح' },
        { id: 'er', name: 'الطوارئ', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } }, balanceGroup: 'جناح' },
      ],
      rules: { ...r.department.rules, fairness: { ...r.department.rules.fairness, carryOver: true } },
    },
    months: { [MONTH]: { month: MONTH, draft: [{ doctorId: 'd1', date: '2026-04-03', slotId: 'ward' }], pinned: [], revisions: [] } },
  }));
}

describe('FairnessPage with Arabic names', () => {
  beforeEach(async () => {
    setEngineForTests({
      generate: vi.fn(),
      validate: vi.fn(async (input: ValidateInput) => ({ breaks: [], empty: [], fairness: rowsFor(input.month), strictCost: 0, softCost: 0 })),
      whatWouldItTake: vi.fn(),
      candidates: vi.fn(async () => []),
      warmup: vi.fn(),
      cancel: vi.fn(),
    });
    await setupArabic();
    render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [`/fairness/${MONTH}`] })} />);
  });

  afterEach(() => {
    setEngineForTests(null);
  });

  it('renders Arabic doctor names, the Grade heading and Slot headers verbatim, with display counts beside them', async () => {
    expect((await screen.findByTestId('fairness-calls-d1')).textContent).toBe('8 (7–8)');
    expect(screen.getByText('د. سالم الحربي')).toBeTruthy();
    expect(screen.getByText('د. نورة العتيبي')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'مقيم' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'الجناح' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'الطوارئ' })).toBeTruthy();
    expect(screen.getByTestId('fairness-slot-d1-er').textContent).toBe('4');
  });

  it('keeps the Balance Group badge readable with Arabic Slot names', async () => {
    await screen.findByTestId('fairness-calls-d1');
    expect(screen.getByTestId('fairness-uneven-d2-ward').textContent).toBe('Uneven الجناح / الطوارئ');
  });

  it('shows Arabic names and digit counts in the Training Year tab too', async () => {
    await screen.findByTestId('fairness-calls-d1');
    fireEvent.click(screen.getByRole('tab', { name: 'Training Year' }));
    expect(await screen.findByTestId('fairness-year-d1-2026-04')).toBeTruthy();
    expect(screen.getByTestId('fairness-year-d1-2026-04').textContent).toBe('8');
    expect(screen.getByText('د. سالم الحربي')).toBeTruthy();
    expect(screen.getByTestId('fairness-year-ytd-calls-d1').textContent).toBe('12');
  });
});
