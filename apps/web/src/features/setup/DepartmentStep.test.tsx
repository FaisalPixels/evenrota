import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '../../routes';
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
});
