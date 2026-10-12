import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { resolve } from 'node:path';
import { createHighsSolver, generate, RULES } from '@rota/engine';
import backupV1 from '../../../../../apple/EvenrotaTests/Fixtures/backup-v1.json?raw';
import backupV2 from '../../../../../apple/EvenrotaTests/Fixtures/backup-v2-sample.json?raw';
import { parseBackup } from '../../state/backup';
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


describe('216a shift-duty rows', () => {
  const ids = ['maxConsecutiveNights', 'maxConsecutiveLongShifts', 'maxConsecutiveDays', 'noQuickReturn', 'postCallOff', 'rollingHours', 'dayOffPer7', 'maxShiftLength'] as const;
  beforeEach(async () => {
    await useAppStore.getState().load();
    useAppStore.getState().createDepartment('Shift rules test', 'generic');
  });
  it.each([['v1', backupV1], ['v2', backupV2]])('loads and generates the existing %s backup through web parse/migrate without the eight new keys', async (_name, raw) => {
    const old=JSON.parse(raw);
    for (const record of old.state.departments) for (const id of ids) delete record.department.rules[id];
    const parsed=parseBackup(JSON.stringify(old));
    for (const record of parsed.departments) {
      for (const id of ids) expect(record.department.rules[id]).toBeUndefined();
      const result=await generate({ department:record.department, month:'2026-04', regenerateFrom:'2026-04-30', history:record.history }, createHighsSolver({ locateFile: () => resolve('../../packages/highs-wasm/wasm/highs.wasm') }));
      expect(result.status).toBe('optimal');expect(result.warnings.join()).not.toContain('Internal check failed');
    }
  });
  it('all eight new rules render Off by default', () => {
    renderSetup();
    for (const id of ids) expect((screen.getByLabelText(`${RULES[id].title} — Strength`) as HTMLSelectElement).value).toBe('off');
  });
  it('old stored rules render Off; enabling one writes only that key with its default parameters', () => {
    const state=useAppStore.getState().state;
    const old=structuredClone(activeDepartment());
    for(const id of ids) delete (old.department.rules as Partial<typeof old.department.rules>)[id];
    useAppStore.setState({state:{...state,departments:[old]}});
    renderSetup();
    for(const id of ids) expect((screen.getByLabelText(`${RULES[id].title} — Strength`) as HTMLSelectElement).value).toBe('off');
    expect(activeRules()).toEqual(old.department.rules);
    fireEvent.change(screen.getByLabelText('Maximum consecutive nights — Strength'),{target:{value:'strict'}});
    expect(activeRules()).toEqual({...old.department.rules,maxConsecutiveNights:{strength:'strict',weight:300,max:4,restHoursAfter:46}});
  });
  it('refused zero/fractional caps and partial-day windows revert on blur without changing the stored rule', () => {
    renderSetup();
    const cap = screen.getByLabelText('Maximum nights in a row') as HTMLInputElement;
    for (const value of ['0', '3.5']) {
      fireEvent.change(cap, { target: { value } });
      fireEvent.blur(cap);
      expect(cap.value).toBe('4');
      expect(activeRules().maxConsecutiveNights.max).toBe(4);
    }
    const hours = screen.getByLabelText('Window (hours)') as HTMLInputElement;
    fireEvent.change(hours, { target: { value: '25' } });
    fireEvent.blur(hours);
    expect(hours.value).toBe('168');
    expect(activeRules().rollingHours.windowHours).toBe(168);
  });
  it('strength, cap and day-off mode edits persist through the shared operation', () => {
    renderSetup();
    fireEvent.change(screen.getByLabelText('Maximum consecutive nights — Strength'), {target:{value:'strict'}});
    fireEvent.change(screen.getByLabelText('Maximum nights in a row'),{target:{value:'3'}});
    fireEvent.change(screen.getByLabelText('Free-day window'),{target:{value:'average-28'}});
    expect(activeRules().maxConsecutiveNights.max).toBe(3);expect(activeRules().maxConsecutiveNights.strength).toBe('strict');expect(activeRules().dayOffPer7.mode).toBe('average-28');
  });
});
