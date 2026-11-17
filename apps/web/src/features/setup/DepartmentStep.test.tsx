import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { validateRota } from '@rota/engine';
import { routes } from '../../routes';
import { monthInput } from '../../state/selectors';
import { useAppStore } from '../../state/store';

function renderSetup(step: string) {
  const router = createMemoryRouter(routes, { initialEntries: [`/setup?step=${step}`] });
  render(<RouterProvider router={router} />);
}

function activeRecord() {
  return useAppStore
    .getState()
    .state.departments.find((r) => r.department.id === useAppStore.getState().state.activeDepartmentId)!;
}

describe('DepartmentStep', () => {
  beforeEach(async () => {
    await useAppStore.getState().load();
    useAppStore.getState().createDepartment('Department Test', 'generic');
  });

  it('edits session defaults, refuses unsafe hours and clears to absent', () => {
    renderSetup('department');
    const field = screen.getByLabelText('OR Day hours');
    fireEvent.change(field, { target: { value: '8' } });
    fireEvent.blur(field);
    expect(activeRecord().department.sessionHours).toEqual({ orDay: 8 });
    fireEvent.change(field, { target: { value: '25' } });
    fireEvent.blur(field);
    expect(activeRecord().department.sessionHours).toEqual({ orDay: 8 });
    expect(field.getAttribute('aria-invalid')).toBe('true');
    fireEvent.change(field, { target: { value: '' } });
    fireEvent.blur(field);
    expect(JSON.stringify(activeRecord().department)).not.toContain('sessionHours');
    expect(screen.getByText(/Sessions do not accrue on Leave/)).not.toBeNull();
  });

  it('removing a Grade in use is blocked and names the Doctor', async () => {
    useAppStore.getState().updateRecord(activeRecord().department.id, (r) => ({
      ...r,
      department: { ...r.department, doctors: [{ id: 'dr-1', name: 'Dr Busy', gradeId: 'attending' }] },
    }));
    renderSetup('department');

    const row = screen.getByText('In use by: Dr Busy').closest('div')!;
    const removeButton = within(row).getByRole('button', { name: 'Remove' }) as HTMLButtonElement;
    expect(removeButton.disabled).toBe(true);
  });

  it('changing the unit label to Team changes the People step heading', async () => {
    renderSetup('department');

    fireEvent.change(screen.getByLabelText('Unit label'), { target: { value: 'Team' } });
    expect(activeRecord().unitLabel).toBe('Team');

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('heading', { name: 'Teams and consultants' })).not.toBeNull();
  });

  it('changing the weekend days changes which days count as weekends (plan 018c finding 9)', () => {
    // A doctor on call on Friday 3 April and Sunday 5 April 2026.
    useAppStore.getState().updateRecord(activeRecord().department.id, (r) => ({
      ...r,
      department: {
        ...r.department,
        doctors: [{ id: 'dr-1', name: 'Dr Weekend', gradeId: 'attending' }],
        slots: [{ id: 'att', name: 'Attending', gradeIds: ['attending'], hours: { weekday: { start: '07:00', hours: 24 } } }],
      },
    }));
    const calls = [
      { doctorId: 'dr-1', date: '2026-04-03', slotId: 'att' },
      { doctorId: 'dr-1', date: '2026-04-05', slotId: 'att' },
    ];
    const weekendDates = () => {
      const input = monthInput(activeRecord(), '2026-04');
      const row = validateRota({ ...input, calls }).fairness.find((f) => f.doctorId === 'dr-1')!;
      return { days: [...input.department.weekendDays].sort(), weekends: row.weekend };
    };
    renderSetup('department');
    const picker = within(screen.getByRole('group', { name: 'Weekend days' }));

    // The Generic Preset's weekend is Saturday–Sunday: only Sunday 5 April counts.
    expect(weekendDates()).toEqual({ days: [0, 6], weekends: 1 });
    // Make it Friday–Saturday: now only Friday 3 April counts.
    fireEvent.click(picker.getByLabelText('Friday'));
    fireEvent.click(picker.getByLabelText('Sunday'));
    expect(weekendDates()).toEqual({ days: [5, 6], weekends: 1 });
    expect(validateRota({ ...monthInput(activeRecord(), '2026-04'), calls: [calls[1]!] }).fairness[0]!.weekend).toBe(0);
    // Friday, Saturday and Sunday: both Calls fall in one weekend.
    fireEvent.click(picker.getByLabelText('Sunday'));
    expect(weekendDates()).toEqual({ days: [0, 5, 6], weekends: 1 });
    expect(validateRota({ ...monthInput(activeRecord(), '2026-04'), calls: [calls[0]!] }).fairness[0]!.weekend).toBe(1);
  });

  it('rejects selecting all seven weekend days with an inline alert', () => {
    useAppStore.getState().updateRecord(activeRecord().department.id, (r) => ({
      ...r,
      department: { ...r.department, weekendDays: [0, 1, 2, 3, 4, 5] },
    }));
    renderSetup('department');

    fireEvent.click(screen.getByLabelText('Saturday'));

    expect(screen.getByRole('alert').textContent).toBe('Weekend days must leave at least one non-weekend day.');
    expect(activeRecord().department.weekendDays).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('warns for a legacy all-seven Department and allows deselecting a day', () => {
    useAppStore.getState().updateRecord(activeRecord().department.id, (r) => ({
      ...r,
      department: { ...r.department, weekendDays: [0, 1, 2, 3, 4, 5, 6] },
    }));
    renderSetup('department');

    expect(screen.getByRole('alert').textContent).toBe('Weekend days must leave at least one non-weekend day.');
    fireEvent.click(screen.getByLabelText('Sunday'));

    expect(activeRecord().department.weekendDays).toEqual([1, 2, 3, 4, 5, 6]);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
