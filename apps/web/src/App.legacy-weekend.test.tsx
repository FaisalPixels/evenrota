import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { validateRota } from '@rota/engine';
import type { Call, ValidateInput, ValidationResult } from '@rota/engine';
import { setEngineForTests } from './engine/client';
import type { EngineClient } from './engine/client';
import { t } from './i18n';
import { routes } from './routes';
import { emptyState, sampleDepartmentRecord } from './state/factory';
import { useAppStore } from './state/store';
import type { AppState } from './state/types';

const MONTH = '2026-04';
const DATE = '2026-04-01';
const WEEKEND_ERROR = 'Weekend days must leave at least one non-weekend day.';

function call(doctorId: string, date: string, slotId: string): Call {
  return { doctorId, date, slotId } as Call;
}

function legacyAllSevenState(): AppState {
  const record = sampleDepartmentRecord({ newId: () => 'dept-legacy-weekend' });
  record.department = {
    ...record.department,
    id: 'dept-legacy-weekend',
    name: 'Example General Hospital: General Surgery (invented)',
    weekendDays: [0, 1, 2, 3, 4, 5, 6],
    grades: [{ id: 'grade-invented', name: 'Resident', isResident: true }],
    units: [],
    doctors: [{ id: 'dr-a', name: 'Amina Example', gradeId: 'grade-invented' }],
    attachments: [],
    slots: [{
      id: 'day',
      name: 'Day',
      gradeIds: ['grade-invented'],
      count: { weekday: 1, weekend: 1 },
      hours: { weekday: { start: '08:00', hours: 8 }, weekend: { start: '08:00', hours: 8 } },
    }],
    holidays: [],
  };
  record.months = {
    [MONTH]: { month: MONTH, draft: [call('dr-a', DATE, 'day')], pinned: [], revisions: [] },
  };
  const state = emptyState();
  state.departments = [record];
  state.activeDepartmentId = record.department.id;
  return state;
}

function engineWithRealValidation(validate: EngineClient['validate']): EngineClient {
  return {
    generate: vi.fn(async () => { throw new Error('Generation is not used in this test.'); }) as EngineClient['generate'],
    validate,
    whatWouldItTake: vi.fn(async () => { throw new Error('Explanations are not used in this test.'); }) as EngineClient['whatWouldItTake'],
    candidates: vi.fn(async () => []),
    warmup: vi.fn(),
    cancel: vi.fn(),
  };
}

describe('legacy all-seven Rota repair flow', () => {
  beforeEach(async () => {
    await useAppStore.getState().load();
  });

  afterEach(() => {
    setEngineForTests(null);
  });

  it('shows the validation error, repairs Department setup, and revalidates the preserved Call', async () => {
    const state = legacyAllSevenState();
    useAppStore.getState().replaceState(state);
    const completed: { input: ValidateInput; result?: ValidationResult }[] = [];
    const validate = vi.fn(async (input: ValidateInput) => {
      try {
        const result = validateRota(input);
        completed.push({ input, result });
        return result;
      } catch (error) {
        completed.push({ input });
        throw error;
      }
    });
    setEngineForTests(engineWithRealValidation(validate));

    const router = createMemoryRouter(routes, { initialEntries: [`/rota/${MONTH}`] });
    render(<RouterProvider router={router} />);

    const rotaError = t('rota.validationError', { message: WEEKEND_ERROR });
    expect(await screen.findByText(rotaError)).toBeTruthy();
    expect(screen.getByTestId(`cell-${DATE}-day`).textContent).toContain('Amina Example');
    expect(validate.mock.calls.some(([input]) =>
      input.department.weekendDays.length === 7 && input.calls.some(item => item.date === DATE && item.doctorId === 'dr-a')),
    ).toBe(true);

    fireEvent.click(screen.getByRole('link', { name: 'Setup' }));
    const wednesday = await screen.findByRole('checkbox', { name: 'Wednesday' }) as HTMLInputElement;
    expect(wednesday.checked).toBe(true);
    expect(screen.getAllByText(WEEKEND_ERROR).length).toBeGreaterThan(0);

    fireEvent.click(wednesday);
    await waitFor(() => {
      expect(wednesday.checked).toBe(false);
      expect(useAppStore.getState().state.departments[0]!.department.weekendDays).toEqual([0, 1, 2, 4, 5, 6]);
      expect(screen.queryAllByText(WEEKEND_ERROR)).toEqual([]);
    });

    fireEvent.click(screen.getByRole('link', { name: 'Rota' }));
    await screen.findByTestId('rota-grid');
    const validRun = () => completed.find(({ input, result }) =>
      result !== undefined && input.department.weekendDays.length === 6 &&
      !input.department.weekendDays.includes(3) && input.calls.some(item => item.date === DATE && item.doctorId === 'dr-a'),
    );
    await waitFor(() => expect(validRun()).toBeDefined());

    const result = validRun()!.result!;
    expect(result.empty.length).toBeGreaterThan(0);
    const places = result.empty.reduce((total, empty) => total + (empty.missing ?? 1), 0);
    const strict = result.breaks.filter(item => item.strength === 'strict').length;
    const soft = result.breaks.filter(item => item.strength === 'soft').length;
    const hard = result.breaks.filter(item => item.strength === 'hard').length;
    const status = result.empty.some(empty => empty.required !== undefined)
      ? t('staffing.status', { places, cells: result.empty.length, s: strict, f: soft, h: hard })
      : t('rota.status', { n: places, s: strict, f: soft, h: hard });

    await waitFor(() => {
      expect(screen.getByTestId('status-counts').textContent).toBe(status);
      expect(screen.queryByText(rotaError)).toBeNull();
      expect(screen.getByTestId(`cell-${DATE}-day`).textContent).toContain('Amina Example');
    });
  });
});
