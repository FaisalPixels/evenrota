import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { RULES } from '@rota/engine';
import { routes } from '../../routes';
import { useAppStore } from '../../state/store';

// jsdom has the <dialog> element but no showModal(), which ui/Dialog needs.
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

function renderSetup() {
  const router = createMemoryRouter(routes, { initialEntries: ['/setup?step=rules'] });
  render(<RouterProvider router={router} />);
}

function activeRules() {
  return activeDepartment().department.rules;
}

function activeDepartment() {
  return useAppStore
    .getState()
    .state.departments.find((r) => r.department.id === useAppStore.getState().state.activeDepartmentId)!;
}

describe('RulesStep', () => {
  beforeEach(async () => {
    await useAppStore.getState().load();
    useAppStore.getState().createDepartment('Rules Test Department', 'generic');
  });

  it('shows a row for every non-structural rule and no structural rule', () => {
    renderSetup();

    expect(screen.queryByText('On leave')).toBeNull();
    const structural = Object.values(RULES).filter((rule) => rule.structural);
    expect(structural.length).toBeGreaterThan(0);
    for (const rule of structural) expect(screen.queryByText(rule.title)).toBeNull();

    const configurable = Object.values(RULES).filter((rule) => !rule.structural);
    for (const rule of configurable) expect(screen.getByText(rule.title)).not.toBeNull();
  });

  it('changing a strength persists', () => {
    renderSetup();

    fireEvent.change(screen.getByLabelText('Call Gap — Strength'), { target: { value: 'soft' } });
    expect(activeRules().callGap.strength).toBe('soft');
  });

  it('the fairness row offers only Soft and Off', () => {
    renderSetup();

    const options = within(screen.getByLabelText('Fairness — Strength')).getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['Soft', 'Off']);
  });

  it('the OR-Day rule can include a non-resident Grade', async () => {
    useAppStore.getState().createDepartment('Saudi Grade Test Department', 'saudi-scfhs');
    renderSetup();

    const orDayRow = screen.getByText('OR Day').closest('tr')!;
    const assistant = within(orDayRow).getByRole('checkbox', { name: 'Assistant Consultant' });
    fireEvent.click(assistant);

    expect((assistant as HTMLInputElement).checked).toBe(true);
    expect(activeRules().orDay.gradeIds).toContain('assistant-consultant');
  });

  it('a cleared number input keeps its draft until a valid value is typed', () => {
    renderSetup();

    const input = screen.getByLabelText('Minimum days between Calls') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '' } });
    expect(input.value).toBe('');
    expect(activeRules().callGap.minDays).toBe(3);

    fireEvent.change(input, { target: { value: '4' } });
    expect(activeRules().callGap.minDays).toBe(4);

    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    expect(input.value).toBe('4');
  });

  it('an optional per-Grade limit can be cleared back to unset', async () => {
    useAppStore.getState().createDepartment('Saudi Grade Test Department', 'saudi-scfhs');
    renderSetup();

    const weekendsRow = screen.getByText('Maximum weekends per month').closest('tr')!;
    const input = within(weekendsRow).getByLabelText('Per Grade: Junior Resident') as HTMLInputElement;
    expect(input.value).toBe('2');
    fireEvent.change(input, { target: { value: '' } });

    expect(activeRules().maxWeekendsPerMonth.byGrade?.junior).toBeUndefined();
    expect(input.value).toBe('');
  });

  it('"Reset rules to Preset" restores callGap.minDays', () => {
    renderSetup();

    fireEvent.change(screen.getByLabelText('Minimum days between Calls'), { target: { value: '4' } });
    expect(activeRules().callGap.minDays).toBe(4);

    fireEvent.click(screen.getByRole('button', { name: 'Reset rules to Preset' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset' }));
    expect(activeRules().callGap.minDays).toBe(3);
    // The draft follows the outside write, not the stale typed value.
    expect((screen.getByLabelText('Minimum days between Calls') as HTMLInputElement).value).toBe('3');
  });

  it('the Saudi callout is hidden at Soft, appears at Strict, and disappears again at Soft', async () => {
    useAppStore.getState().createDepartment('Saudi Rules Test Department', 'saudi-scfhs');
    renderSetup();

    expect(screen.queryByText(/Whoever covers the night before the Academic Day/)).toBeNull();

    const strength = screen.getByLabelText('Post-call on the Academic Day — Strength');
    fireEvent.change(strength, { target: { value: 'strict' } });
    expect(screen.getByText(/Whoever covers the night before the Academic Day/)).not.toBeNull();

    fireEvent.change(strength, { target: { value: 'soft' } });
    expect(screen.queryByText(/Whoever covers the night before the Academic Day/)).toBeNull();
  });
});
