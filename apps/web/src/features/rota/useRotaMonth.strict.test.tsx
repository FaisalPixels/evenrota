import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import type { MonthKey, ValidationResult } from '@rota/engine';
import { setEngineForTests, type EngineClient } from '../../engine/client';
import { useAppStore } from '../../state/store';
import { useRotaMonth, type RotaMonthState } from './useRotaMonth';

const MONTH = '2026-04' as MonthKey;

/**
 * Development builds render inside <StrictMode>, which mounts every
 * component, unmounts it and mounts it again. The editor must survive that:
 * live validation has to finish (no "Checking rules…" forever) and its
 * result has to show.
 */
describe('useRotaMonth under StrictMode (development builds)', () => {
  afterEach(() => setEngineForTests(null));

  it('finishes live validation and shows its result after the double mount', async () => {
    await useAppStore.getState().load();
    useAppStore.getState().createDepartment('Strict Mode Department', 'saudi-scfhs');
    const result: ValidationResult = { breaks: [], empty: [], fairness: [], strictCost: 0, softCost: 0 };
    const engine: EngineClient = {
      generate: vi.fn(),
      validate: vi.fn(async () => result),
      whatWouldItTake: vi.fn(),
      candidates: vi.fn(async () => []),
      warmup: vi.fn(),
      cancel: vi.fn(),
    };
    setEngineForTests(engine);

    const ref: { current: RotaMonthState | null } = { current: null };
    function Harness() {
      ref.current = useRotaMonth(MONTH);
      return null;
    }
    render(
      <StrictMode>
        <Harness />
      </StrictMode>,
    );

    await waitFor(() => expect(engine.validate).toHaveBeenCalled());
    await waitFor(() => expect(ref.current!.validation).not.toBeNull());
    expect(ref.current!.validating).toBe(false);
  });
});
