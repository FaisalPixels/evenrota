import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { weekdayOf } from '@rota/engine';
import { routes } from '../../routes';
import { useAppStore } from '../../state/store';
import { lastDaysBefore } from './openingBalance';
import { weekdayShortLabel } from './labels';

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
  const router = createMemoryRouter(routes, { initialEntries: ['/setup?step=opening'] });
  return render(<RouterProvider router={router} />);
}

function activeRecord() {
  return useAppStore
    .getState()
    .state.departments.find((r) => r.department.id === useAppStore.getState().state.activeDepartmentId)!;
}

/** The wizard defaults firstMonth to the current month on mount. */
function currentDates(): string[] {
  return lastDaysBefore(activeRecord().firstMonth!);
}

function cellLabel(slot: string, date: string): string {
  return `${slot} — ${weekdayShortLabel(weekdayOf(date))} ${date}`;
}

describe('OpeningBalanceStep', () => {
  beforeEach(async () => {
    await useAppStore.getState().load();
    useAppStore.getState().createDepartment('Opening Test Department', 'generic');
    useAppStore.getState().updateRecord(useAppStore.getState().state.activeDepartmentId!, (r) => ({
      ...r,
      department: {
        ...r.department,
        slots: [
          { id: 's-con', name: 'Consultant Slot', gradeIds: ['attending'], hours: { weekday: { start: '07:00', hours: 24 } } },
          { id: 's-jun', name: 'Junior Slot', gradeIds: ['junior'], hours: { weekday: { start: '16:00', hours: 15 } } },
        ],
        doctors: [
          { id: 'dr-a', name: 'Consultant A', gradeId: 'attending' },
          { id: 'dr-j', name: 'Junior J', gradeId: 'junior' },
        ],
      },
    }));
  });

  it('limits each cell to the doctors of that Slot\'s Grades', () => {
    renderSetup();
    const [date] = currentDates();

    const consultantCell = screen.getByLabelText(cellLabel('Consultant Slot', date));
    const consultantOptions = Array.from((consultantCell as HTMLSelectElement).options).map((o) => o.textContent);
    expect(consultantOptions).toEqual(['— nobody —', 'Consultant A']);

    const juniorCell = screen.getByLabelText(cellLabel('Junior Slot', date));
    const juniorOptions = Array.from((juniorCell as HTMLSelectElement).options).map((o) => o.textContent);
    expect(juniorOptions).toEqual(['— nobody —', 'Junior J']);
  });

  it('cannot finish without resolving the Opening Balance, and a filled cell enables it', () => {
    renderSetup();
    const [date] = currentDates();

    const finish = screen.getByRole('button', { name: 'Finish setup' }) as HTMLButtonElement;
    expect(finish.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText(cellLabel('Consultant Slot', date)), { target: { value: 'dr-a' } });
    expect((screen.getByRole('button', { name: 'Finish setup' }) as HTMLButtonElement).disabled).toBe(false);
    expect(activeRecord().history).toContainEqual({ date, slotId: 's-con', doctorId: 'dr-a' });
  });

  it('"Skip for now" sets the flag, shows the warning, and enables Finish', () => {
    renderSetup();

    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));

    expect(activeRecord().openingBalanceSkipped).toBe(true);
    expect(screen.getByText(/start from zero in/)).not.toBeNull();
    expect((screen.getByRole('button', { name: 'Finish setup' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('keeps invalid text-fallback months out of saved state and allows correction or clearing', () => {
    renderSetup();
    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    const input = screen.getByLabelText('First month to schedule') as HTMLInputElement;
    const savedMonth = activeRecord().firstMonth;
    // WebKit can render type="month" as a text field.
    for (const value of ['2026-0', '2026-102026-11']) {
      input.type = 'text';
      fireEvent.change(input, { target: { value } });
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(activeRecord().firstMonth).toBe(savedMonth);
      expect((screen.getByRole('button', { name: 'Finish setup' }) as HTMLButtonElement).disabled).toBe(true);
      expect(screen.getByText('Enter a valid month in YYYY-MM format.')).not.toBeNull();
    }
    fireEvent.change(input, { target: { value: '2026-11' } });
    expect(activeRecord().firstMonth).toBe('2026-11');
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect((screen.getByRole('button', { name: 'Finish setup' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.change(input, { target: { value: 'bad' } });
    fireEvent.change(input, { target: { value: '' } });
    expect(activeRecord().firstMonth).toBeNull();
    expect(input.value).toBe('');
    expect(input.getAttribute('aria-invalid')).toBeNull();
  });

  it('editing one doctor\'s total keeps another doctor\'s saved totals', () => {
    useAppStore.getState().updateRecord(useAppStore.getState().state.activeDepartmentId!, (r) => ({
      ...r,
      openingTotals: [{ doctorId: 'dr-a', total: 5, weekend: 1, holiday: 0 }],
    }));
    renderSetup();
    const [date] = currentDates();

    fireEvent.change(screen.getByLabelText(cellLabel('Consultant Slot', date)), { target: { value: 'dr-a' } });
    fireEvent.change(screen.getByLabelText('Junior J — Calls'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Finish setup' }));

    const totals = activeRecord().openingTotals;
    expect(totals).toContainEqual({ doctorId: 'dr-a', total: 5, weekend: 1, holiday: 0 });
    expect(totals).toContainEqual({ doctorId: 'dr-j', total: 3, weekend: 0, holiday: 0 });
  });

  it('says the totals include the days entered above, each Call counted once (plan 018c finding 10)', () => {
    renderSetup();
    expect(screen.getByText('Totals so far this Training Year, including the days entered above (optional)')).not.toBeNull();
    expect(screen.getByText(/each Call counts once/)).not.toBeNull();
  });

  it('names the Training Year start date in the totals hint', () => {
    renderSetup();
    // The generic Preset starts its Training Year in July; the first month is
    // the current month, so the most recent start is July of this year or last.
    const firstMonth = activeRecord().firstMonth!;
    const expectedStart = Number(firstMonth.slice(5, 7)) >= 7 ? `${firstMonth.slice(0, 4)}-07-01` : `${Number(firstMonth.slice(0, 4)) - 1}-07-01`;
    expect(screen.getByText(new RegExp(`started on ${expectedStart}`))).not.toBeNull();
  });

  it('totals rows with all blanks are not saved', () => {
    renderSetup();
    const [date] = currentDates();

    fireEvent.change(screen.getByLabelText(cellLabel('Consultant Slot', date)), { target: { value: 'dr-a' } });
    fireEvent.change(screen.getByLabelText('Consultant A — Calls'), { target: { value: '5' } });
    // Junior J's row stays blank.
    fireEvent.click(screen.getByRole('button', { name: 'Finish setup' }));

    const totals = activeRecord().openingTotals;
    expect(totals).toHaveLength(1);
    expect(totals[0]).toEqual({ doctorId: 'dr-a', total: 5, weekend: 0, holiday: 0 });
    expect(activeRecord().setupComplete).toBe(true);
  });

  it('clearing "First month" keeps it cleared: no snap back to the current month (plan 206y step 9)', () => {
    renderSetup();
    expect(activeRecord().firstMonth).not.toBeNull(); // the fresh record got the default once

    fireEvent.change(screen.getByLabelText('First month to schedule'), { target: { value: '' } });

    // The cleared field stays cleared until the Scheduler picks a month…
    expect(activeRecord().firstMonth).toBeNull();
    expect((screen.getByLabelText('First month to schedule') as HTMLInputElement).value).toBe('');
    // …and nothing downstream assumes a value: the step lists it as missing
    // (Finish setup needs the Opening Balance resolved, and it cannot be
    // without a month).
    expect((screen.getByRole('button', { name: 'Finish setup' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('The first days of the new month are checked against these Calls (Call Gap, Post-call, rest).')).not.toBeNull();
  });

  it('a record that already carries Opening-Balance data never gets a re-defaulted month', () => {
    // A department whose history was entered and whose month was then cleared.
    useAppStore.getState().updateRecord(useAppStore.getState().state.activeDepartmentId!, (r) => ({
      ...r,
      history: [{ date: '2026-03-29', slotId: 's-con', doctorId: 'dr-a' }],
      firstMonth: null,
    }));
    const { unmount } = renderSetup();
    expect(activeRecord().firstMonth).toBeNull();
    // Arriving again (the step remounts on wizard navigation) still does not default it.
    unmount();
    renderSetup();
    expect(activeRecord().firstMonth).toBeNull();
    expect((screen.getByLabelText('First month to schedule') as HTMLInputElement).value).toBe('');
  });
});
