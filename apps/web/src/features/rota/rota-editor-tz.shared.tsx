import { strict as assert } from 'node:assert';
import { render, screen, waitFor } from '@testing-library/react';
import { expect } from 'vitest';
import type { MonthKey, ValidateInput } from '@rota/engine';
import { setEngineForTests, type EngineClient } from '../../engine/client';
import { useAppStore } from '../../state/store';
import { RotaGrid } from './RotaGrid';
import { useRotaMonth, type RotaMonthState } from './useRotaMonth';
import type { DepartmentRecord } from '../../state/types';
import { newDepartmentRecord } from '../../state/factory';

/**
 * The plan 010 gate-c scenarios, run once per pinned time zone by the two
 * rota-tz-*.test.tsx files. None of these may depend on the host zone: the
 * grid's date rows, the partial-regeneration boundary and the validation
 * input all travel as ISO calendar strings.
 */
export async function runEditorTzScenarios(): Promise<void> {
  const MONTH = '2026-04' as MonthKey;

  // 1. Date row generation.
  const department: DepartmentRecord['department'] = {
    ...newDepartmentRecord('TZ Dept', 'saudi-scfhs').department,
    weekendDays: [5, 6],
    doctors: [{ id: 'dr-1', name: 'Resident One', gradeId: 'junior' }],
    slots: [{ id: 'jr', name: 'Junior Ward', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } } }],
  };
  const record: DepartmentRecord = {
    ...newDepartmentRecord('TZ Dept', 'saudi-scfhs'),
    setupComplete: true,
    firstMonth: MONTH,
    department,
    months: { [MONTH]: { month: MONTH, draft: [], pinned: [], revisions: [] } },
  };
  render(<RotaGrid record={record} month={MONTH} calls={[]} pinned={[]} validation={null} selected={null} onSelect={() => {}} />);
  expect(screen.getAllByRole('row')).toHaveLength(31);
  assert.equal(screen.getByTestId('cell-2026-04-01-jr').getAttribute('aria-label'), 'Junior Ward, Wed 1 Apr: Empty');
  assert.equal(screen.getByTestId('cell-2026-04-30-jr').getAttribute('aria-label'), 'Junior Ward, Thu 30 Apr: Empty');

  // 2. Partial-regeneration boundary and 3. validation input, through the hook.
  await useAppStore.getState().load();
  useAppStore.getState().createDepartment('TZ Hook Dept', 'saudi-scfhs');
  const id = useAppStore.getState().state.activeDepartmentId!;
  useAppStore.getState().updateRecord(id, (r) => ({
    ...r,
    department: { ...r.department, weekendDays: department.weekendDays, doctors: department.doctors, slots: department.slots },
    months: { ...r.months, [MONTH]: { month: MONTH, draft: [{ date: '2026-04-10', slotId: 'jr', doctorId: 'dr-1' }], pinned: [], revisions: [] } },
  }));

  const validateInputs: ValidateInput[] = [];
  let generateFrom: string | undefined;
  let keepDates: string[] = [];
  const engine: EngineClient = {
    generate: (async (input: { regenerateFrom?: string; keep?: { date: string }[] }) => {
      generateFrom = input.regenerateFrom;
      keepDates = (input.keep ?? []).map((c) => c.date);
      return {
        breaks: [],
        empty: [],
        fairness: [],
        strictCost: 0,
        softCost: 0,
        status: 'optimal',
        calls: [{ date: '2026-04-20', slotId: 'jr', doctorId: 'dr-1' }],
        stages: [],
        warnings: [],
      };
    }) as EngineClient['generate'],
    validate: (async (input: ValidateInput) => {
      validateInputs.push(input);
      return { breaks: [], empty: [], fairness: [], strictCost: 0, softCost: 0 };
    }) as EngineClient['validate'],
    whatWouldItTake: (() => Promise.resolve({ date: '', slotId: '', possible: false, message: '', addedBreaks: [], newlyEmpty: [] })) as EngineClient['whatWouldItTake'],
    candidates: (() => Promise.resolve([])) as EngineClient['candidates'],
    warmup: () => {},
    cancel: () => {},
  };
  setEngineForTests(engine);

  let state: RotaMonthState | null = null;
  function Harness(): null {
    state = useRotaMonth(MONTH);
    return null;
  }
  render(<Harness />);
  await waitFor(() => expect(state).not.toBeNull());
  await waitFor(() => expect(validateInputs.length).toBeGreaterThanOrEqual(1), { timeout: 3000 });
  await waitFor(() => expect(state!.validation).not.toBeNull(), { timeout: 3000 });
  // The validation input travels as ISO strings, untouched by the zone.
  expect(validateInputs.at(-1)!.month).toBe('2026-04');
  expect(validateInputs.at(-1)!.calls.map((c) => c.date)).toEqual(['2026-04-10']);

  await state!.generate({ from: '2026-04-15' });
  // The boundary is the exact ISO date, inclusive, and the earlier cells were passed as keep.
  expect(generateFrom).toBe('2026-04-15');
  expect(keepDates).toEqual(['2026-04-10']);
  await waitFor(() => expect(state!.calls.map((c) => c.date)).toEqual(['2026-04-20']));

  setEngineForTests(null);
  useAppStore.getState().replaceState({ schemaVersion: 1, departments: [], hospitals: [], activeDepartmentId: null, lastBackupAt: null });
}
