import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '../../routes';
import { useAppStore } from '../../state/store';
import { thisMonthRange } from './dates';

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

/** A consultant and a resident in the active department, by id. */
function seedDoctor(id: string, name: string, gradeId: string) {
  useAppStore.getState().updateRecord(useAppStore.getState().state.activeDepartmentId!, (r) => ({
    ...r,
    department: { ...r.department, doctors: [...r.department.doctors, { id, name, gradeId }] },
  }));
}

describe('ResidentsStep', () => {
  beforeEach(async () => {
    await useAppStore.getState().load();
    useAppStore.getState().createDepartment('Residents Test Department', 'generic');
  });

  it('adding an Attachment saves it with resident, consultant and range', async () => {
    seedDoctor('dr-consultant', 'Consultant One', 'attending');
    seedDoctor('dr-resident', 'Resident One', 'junior');
    renderSetup('residents');

    fireEvent.click(await screen.findByRole('button', { name: 'Add resident' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Test Resident' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Attachment' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const record = useAppStore
      .getState()
      .state.departments.find((r) => r.department.id === useAppStore.getState().state.activeDepartmentId)!;
    expect(record.department.attachments).toHaveLength(1);
    const { from, to } = thisMonthRange();
    expect(record.department.attachments[0]).toEqual({
      residentId: record.department.doctors.find((d) => d.name === 'Test Resident')!.id,
      consultantId: 'dr-consultant',
      from,
      to,
    });
  });

  it('the overlap check names the resident, not their id', async () => {
    const uuid = '3f2a1b2c-0000-4000-8000-000000000000';
    seedDoctor('dr-consultant', 'Consultant One', 'attending');
    seedDoctor(uuid, 'Resident One', 'junior');
    useAppStore.getState().updateRecord(useAppStore.getState().state.activeDepartmentId!, (r) => ({
      ...r,
      department: {
        ...r.department,
        attachments: [
          { residentId: uuid, consultantId: 'dr-consultant', from: '2026-04-01', to: '2026-04-15' },
          { residentId: uuid, consultantId: 'dr-consultant', from: '2026-04-10', to: '2026-04-30' },
        ],
      },
    }));
    renderSetup('residents');

    const checks = await screen.findByText(/has overlapping Attachments/);
    expect(checks.textContent).toContain('Resident One');
    expect(checks.textContent).not.toContain(uuid);
  });

  it('two overlapping Attachments show the engine warning in the Set-up checks', async () => {
    seedDoctor('dr-consultant', 'Consultant One', 'attending');
    seedDoctor('dr-resident', 'Resident One', 'junior');
    useAppStore.getState().updateRecord(useAppStore.getState().state.activeDepartmentId!, (r) => ({
      ...r,
      department: {
        ...r.department,
        attachments: [
          { residentId: 'dr-resident', consultantId: 'dr-consultant', from: '2026-04-01', to: '2026-04-30' },
          { residentId: 'dr-resident', consultantId: 'dr-consultant', from: '2026-04-15', to: '2026-05-15' },
        ],
      },
    }));
    renderSetup('residents');

    const checks = await screen.findByText(/has overlapping Attachments/);
    expect(checks).not.toBeNull();
  });

  it('editing a resident re-seeds the form with that resident', async () => {
    seedDoctor('dr-resident', 'Resident One', 'junior');
    renderSetup('residents');

    fireEvent.click(within(screen.getByRole('row', { name: /Resident One/ })).getByRole('button', { name: 'Edit' }));

    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Resident One');
  });

  it('deleting the consultant removes their Attachment', async () => {
    seedDoctor('dr-consultant', 'Consultant One', 'attending');
    seedDoctor('dr-resident', 'Resident One', 'junior');
    useAppStore.getState().updateRecord(useAppStore.getState().state.activeDepartmentId!, (r) => ({
      ...r,
      department: {
        ...r.department,
        attachments: [{ residentId: 'dr-resident', consultantId: 'dr-consultant', from: '2026-04-01', to: '2026-04-30' }],
      },
    }));
    renderSetup('people');

    const row = screen.getByRole('row', { name: /Consultant One/ });
    fireEvent.click(within(row).getByRole('button', { name: 'Delete' }));
    // The confirmation names what goes.
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('the Attachment of Dr Resident One, 1–30 Apr')).not.toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    const record = useAppStore
      .getState()
      .state.departments.find((r) => r.department.id === useAppStore.getState().state.activeDepartmentId)!;
    expect(record.department.doctors.some((d) => d.id === 'dr-consultant')).toBe(false);
    expect(record.department.attachments).toHaveLength(0);
  });

  describe('gate c: the current Attachment follows the local date', () => {
    const originalTz = process.env.TZ;
    afterEach(() => {
      process.env.TZ = originalTz;
      vi.useRealTimers();
    });

    const cases = [
      // 01:30 on 1 May in Riyadh is still 30 April in UTC.
      { tz: 'Asia/Riyadh', instant: '2026-04-30T22:30:00Z', from: '2026-04-01', to: '2026-04-30', next: '2026-05-01', nextTo: '2026-05-31', current: 'Consultant May' },
      // 23:30 on 30 April in New York is already 1 May in UTC.
      { tz: 'America/New_York', instant: '2026-05-01T03:30:00Z', from: '2026-04-01', to: '2026-04-30', next: '2026-05-01', nextTo: '2026-05-31', current: 'Consultant April' },
    ];

    for (const c of cases) {
      it(`${c.tz}: the residents table shows ${c.current}`, async () => {
        process.env.TZ = c.tz;
        vi.useFakeTimers({ toFake: ['Date'], now: new Date(c.instant) });
        seedDoctor('dr-april', 'Consultant April', 'attending');
        seedDoctor('dr-may', 'Consultant May', 'attending');
        seedDoctor('dr-resident', 'Resident One', 'junior');
        useAppStore.getState().updateRecord(useAppStore.getState().state.activeDepartmentId!, (r) => ({
          ...r,
          department: {
            ...r.department,
            attachments: [
              { residentId: 'dr-resident', consultantId: 'dr-april', from: c.from, to: c.to },
              { residentId: 'dr-resident', consultantId: 'dr-may', from: c.next, to: c.nextTo },
            ],
          },
        }));
        renderSetup('residents');

        const row = await screen.findByRole('row', { name: /Resident One/ });
        expect(row.textContent).toContain(c.current);
      });
    }
  });
});
