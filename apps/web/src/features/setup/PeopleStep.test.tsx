import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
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

function renderSetup(step: string) {
  const router = createMemoryRouter(routes, { initialEntries: [`/setup?step=${step}`] });
  render(<RouterProvider router={router} />);
}

function seedDoctor(id: string, name: string, gradeId: string) {
  useAppStore.getState().updateRecord(useAppStore.getState().state.activeDepartmentId!, (r) => ({
    ...r,
    department: { ...r.department, doctors: [...r.department.doctors, { id, name, gradeId }] },
  }));
}

describe('PeopleStep', () => {
  beforeEach(async () => {
    await useAppStore.getState().load();
    useAppStore.getState().createDepartment('People Test Department', 'generic');
  });

  it('a doctor whose Grade no longer exists is listed and can be given a Grade', () => {
    seedDoctor('dr-fellow', 'Dr Fellow', 'fellow');
    renderSetup('people');

    const row = screen.getByRole('row', { name: /Dr Fellow/ });
    expect(within(row).getByText('Grade missing')).not.toBeNull();

    fireEvent.click(within(row).getByRole('button', { name: 'Edit' }));
    expect((screen.getByLabelText('Grade') as HTMLSelectElement).value).toBe('');
    fireEvent.change(screen.getByLabelText('Grade'), { target: { value: 'attending' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const record = useAppStore
      .getState()
      .state.departments.find((r) => r.department.id === useAppStore.getState().state.activeDepartmentId)!;
    const saved = record.department.doctors.find((d) => d.id === 'dr-fellow')!;
    expect(saved.gradeId).toBe('attending');
  });

  it('deleting a doctor removes them from the Academic Day lists', () => {
    useAppStore.getState().createDepartment('Academic Delete Test Department', 'saudi-scfhs');
    seedDoctor('dr-loose', 'Dr Loose', 'consultant');
    useAppStore.getState().updateRecord(useAppStore.getState().state.activeDepartmentId!, (r) => ({
      ...r,
      department: { ...r.department, academicDay: { ...r.department.academicDay!, alsoReleased: ['dr-loose'] } },
    }));
    renderSetup('people');

    const row = screen.getByRole('row', { name: /Dr Loose/ });
    fireEvent.click(within(row).getByRole('button', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));

    const dept = useAppStore
      .getState()
      .state.departments.find((r) => r.department.id === useAppStore.getState().state.activeDepartmentId)!.department;
    expect(dept.doctors.some((d) => d.id === 'dr-loose')).toBe(false);
    expect(dept.academicDay!.alsoReleased ?? []).not.toContain('dr-loose');
  });

  it('the Re-apply Preset dialog names the doctors whose Grade will disappear', () => {
    seedDoctor('dr-fellow', 'Dr Fellow', 'fellow');
    renderSetup('department');

    fireEvent.click(screen.getByRole('button', { name: 'Re-apply preset rules' }));

    expect(within(screen.getByRole('dialog')).getByText('Dr Fellow')).not.toBeNull();
  });
});
