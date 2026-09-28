import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { Slot } from '@rota/engine';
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
  const router = createMemoryRouter(routes, { initialEntries: ['/setup?step=slots'] });
  render(<RouterProvider router={router} />);
}

function activeDepartment() {
  return useAppStore
    .getState()
    .state.departments.find((r) => r.department.id === useAppStore.getState().state.activeDepartmentId)!;
}

const WARD: Slot = { id: 'slot-ward', name: 'Ward', gradeIds: ['junior'], hours: { weekday: { start: '16:00', hours: 15 } } };
const ER: Slot = { id: 'slot-er', name: 'ER', gradeIds: ['junior'], hours: { weekday: { start: '16:00', hours: 15 } } };

describe('SlotsStep', () => {
  beforeEach(async () => {
    await useAppStore.getState().load();
    useAppStore.getState().createDepartment('Slots Test Department', 'generic');
  });

  it('reordering changes dept.slots order', () => {
    useAppStore.getState().updateRecord(useAppStore.getState().state.activeDepartmentId!, (r) => ({
      ...r,
      department: { ...r.department, slots: [WARD, ER] },
    }));
    renderSetup();

    const wardRow = screen.getByRole('row', { name: /Ward/ });
    fireEvent.click(within(wardRow).getByRole('button', { name: 'Move down' }));

    expect(activeDepartment().department.slots.map((s) => s.name)).toEqual(['ER', 'Ward']);
  });

  it('removing a Slot strips it from a doctor\'s excludedSlotIds', () => {
    useAppStore.getState().updateRecord(useAppStore.getState().state.activeDepartmentId!, (r) => ({
      ...r,
      department: {
        ...r.department,
        slots: [WARD],
        doctors: [...r.department.doctors, { id: 'dr-1', name: 'Dr One', gradeId: 'junior', exception: { excludedSlotIds: ['slot-ward'] } }],
      },
    }));
    renderSetup();

    const wardRow = screen.getByRole('row', { name: /Ward/ });
    fireEvent.click(within(wardRow).getByRole('button', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));

    const dept = activeDepartment().department;
    expect(dept.slots).toHaveLength(0);
    expect(dept.doctors[0]!.exception!.excludedSlotIds).toEqual([]);
  });

  it('editing a Slot re-seeds the form with that Slot', () => {
    useAppStore.getState().updateRecord(useAppStore.getState().state.activeDepartmentId!, (r) => ({
      ...r,
      department: { ...r.department, slots: [WARD] },
    }));
    renderSetup();

    fireEvent.click(within(screen.getByRole('row', { name: /Ward/ })).getByRole('button', { name: 'Edit' }));

    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Ward');
    expect((screen.getByLabelText('Weekday — Hours') as HTMLInputElement).value).toBe('15');
  });

  it('the "Junior Ward + Junior ER" template creates two Slots with the same balanceGroup', () => {
    renderSetup();

    fireEvent.click(screen.getByText('Start from a template'));
    fireEvent.click(screen.getByRole('button', { name: 'Junior Ward + Junior ER (balanced)' }));

    const slots = activeDepartment().department.slots;
    expect(slots.map((s) => s.name)).toEqual(['Junior Ward', 'Junior ER']);
    expect(slots.every((s) => s.balanceGroup === 'junior')).toBe(true);
    expect(slots[0]!.gradeIds).toEqual(['junior']);
    expect(slots[0]!.hours.weekday).toEqual({ start: '16:00', hours: 15 });
    expect(slots[0]!.hours.weekend).toEqual({ start: '07:00', hours: 24 });
  });
});
