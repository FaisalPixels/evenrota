import { describe, beforeEach, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { clear } from 'idb-keyval';
import { routes } from '../../routes';
import { useAppStore } from '../../state/store';
import { addSaudiHolidays } from './holidays';
import { monthInput } from '../../state/selectors';
import type { DepartmentRecord, DayOffRequestRecord, LeaveRecord, PreferenceRecord } from '../../state/types';

const MONTH = '2026-04';

const LEAVE_1: LeaveRecord = { id: 'l1', doctorId: 'dr-1', from: '2026-04-01', to: '2026-04-03', type: 'annual' };
const LEAVE_2: LeaveRecord = { id: 'l2', doctorId: 'dr-2', from: '2026-04-10', to: '2026-04-12', type: 'conference' };
const REQUEST: DayOffRequestRecord = { id: 'r1', doctorId: 'dr-1', date: '2026-04-05', status: 'pending', createdAt: '2026-03-01T10:00:00.000Z' };
const PREFERENCE: PreferenceRecord = { id: 'p1', doctorId: 'dr-1', kind: 'avoid-date', date: '2026-04-20', weight: 2 };

async function savedToIndexedDb() {
  await waitFor(() => expect(useAppStore.getState().pendingSave).toBe(false));
}

/** The real reload path: every change is in IndexedDB, then the document is read back. */
async function reload() {
  await savedToIndexedDb();
  await useAppStore.getState().load();
}

function storedRecord(): DepartmentRecord {
  const id = useAppStore.getState().state.activeDepartmentId!;
  const found = useAppStore.getState().state.departments.find((r) => r.department.id === id);
  if (!found) throw new Error('active department missing');
  return found;
}

async function renderInputs() {
  const router = createMemoryRouter(routes, { initialEntries: [`/inputs/${MONTH}`] });
  render(<RouterProvider router={router} />);
}

async function setup() {
  await clear();
  await useAppStore.getState().load();
  useAppStore.getState().createDepartment('Inputs Test Department', 'saudi-scfhs');
  useAppStore.getState().updateRecord(useAppStore.getState().state.activeDepartmentId!, (r) =>
    addSaudiHolidays(
      {
        ...r,
        department: {
          ...r.department,
          doctors: [
            { id: 'dr-1', name: 'Resident One', gradeId: 'junior' },
            { id: 'dr-2', name: 'Consultant One', gradeId: 'consultant' },
          ],
        },
        leaves: [LEAVE_1, LEAVE_2],
        dayOffRequests: [REQUEST],
        preferences: [PREFERENCE],
      },
      2026,
    ),
  );
  await renderInputs();
}

async function clickTab(name: string) {
  fireEvent.click(await screen.findByRole('tab', { name }));
  await waitFor(() => expect(screen.getByRole('tab', { selected: true }).textContent).toBe(name));
}

describe('Inputs removal and persistence', () => {
  beforeEach(async () => {
    await setup();
  });

  it('removes a Leave, and it stays removed after a reload', async () => {
    await clickTab('Leave');
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
    await waitFor(() => expect(storedRecord().leaves).toHaveLength(1));
    await reload();
    await clickTab('Leave');
    expect(storedRecord().leaves.map((l) => l.id)).toEqual(['l2']);
    expect(screen.queryByText('Resident One')).toBeNull();
  });

  it('removes a Day-off Request, and it stays removed after a reload', async () => {
    await clickTab('Day-off Requests');
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(storedRecord().dayOffRequests).toHaveLength(0));
    await reload();
    await clickTab('Day-off Requests');
    expect(storedRecord().dayOffRequests).toEqual([]);
    expect(screen.getByText('No Day-off Requests for April 2026.')).not.toBeNull();
  });

  it('removes a Preference, and it stays removed after a reload', async () => {
    await clickTab('Preferences');
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(storedRecord().preferences).toHaveLength(0));
    await reload();
    expect(storedRecord().preferences).toEqual([]);
  });

  it('removes an estimated Holiday, its estimate key, and keeps the other keys', async () => {
    await clickTab('Holidays');
    expect(screen.getByTestId('estimated-Eid al-Adha')).not.toBeNull();
    const row = screen.getByRole('row', { name: /Eid al-Adha/ });
    fireEvent.click(within(row).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(storedRecord().department.holidays).toHaveLength(3));
    await reload();
    const record = storedRecord();
    expect(record.department.holidays.map((h) => h.name)).toEqual(['Founding Day', 'National Day', 'Eid al-Fitr']);
    expect(record.estimatedHolidays['Eid al-Adha|2026-05-26']).toBeUndefined();
    expect(record.estimatedHolidays['Eid al-Fitr|2026-03-20']).toBe(true);
  });

  it('editing one Leave preserves the other records', async () => {
    await clickTab('Leave');
    const row = screen.getByRole('row', { name: /1 Apr/ });
    fireEvent.click(within(row).getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-04-05' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(storedRecord().leaves.find((l) => l.id === 'l1')!.to).toBe('2026-04-05'));
    await reload();
    const record = storedRecord();
    expect(record.leaves.find((l) => l.id === 'l1')).toMatchObject({ doctorId: 'dr-1', from: '2026-04-01', to: '2026-04-05', type: 'annual' });
    expect(record.leaves.find((l) => l.id === 'l2')).toEqual(LEAVE_2);
    expect(record.dayOffRequests[0]).toEqual(REQUEST);
    expect(record.preferences[0]).toEqual(PREFERENCE);
  });

  it('clearing the Request Deadline removes the value, not an empty string', async () => {
    await clickTab('Deadlines');
    fireEvent.change(screen.getByLabelText('Request Deadline'), { target: { value: '2026-04-01' } });
    await waitFor(() => expect(storedRecord().months[MONTH]!.requestDeadline).toBe('2026-04-01'));
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(storedRecord().months[MONTH]?.requestDeadline).toBeUndefined());
    await reload();
    const monthRecord = storedRecord().months[MONTH]!;
    expect(monthRecord.requestDeadline).toBeUndefined();
    expect(Object.hasOwn(monthRecord, 'requestDeadline')).toBe(false);
  });

  it('clearing the Due Date removes the value as well', async () => {
    await clickTab('Deadlines');
    fireEvent.change(screen.getByLabelText('Due Date'), { target: { value: '2026-04-20' } });
    await waitFor(() => expect(storedRecord().months[MONTH]!.dueDate).toBe('2026-04-20'));
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(storedRecord().months[MONTH]?.dueDate).toBeUndefined());
    await reload();
    const monthRecord = storedRecord().months[MONTH]!;
    expect(monthRecord.dueDate).toBeUndefined();
    expect(Object.hasOwn(monthRecord, 'dueDate')).toBe(false);
    // The month record itself exists and survived with its empty field.
    expect(monthRecord.month).toBe(MONTH);
  });

  it('a zero request cap saves and reloads as 0, not as the default', async () => {
    await clickTab('Deadlines');
    const cap = (await screen.findByTestId('request-cap')) as HTMLInputElement;
    fireEvent.change(cap, { target: { value: '0' } });
    fireEvent.blur(cap);
    await waitFor(() => expect(storedRecord().requestCapPerMonth).toBe(0));
    await reload();
    expect(storedRecord().requestCapPerMonth).toBe(0);
    await clickTab('Deadlines');
    expect(((await screen.findByTestId('request-cap')) as HTMLInputElement).value).toBe('0');
  });

  it('clearing the request cap means no cap, not 0, and survives a reload', async () => {
    await clickTab('Deadlines');
    const cap = (await screen.findByTestId('request-cap')) as HTMLInputElement;
    expect(cap.value).toBe('2');
    fireEvent.change(cap, { target: { value: '' } });
    fireEvent.blur(cap);
    await waitFor(() => expect(storedRecord().requestCapPerMonth).toBeNull());
    await reload();
    expect(storedRecord().requestCapPerMonth).toBeNull();
    await clickTab('Deadlines');
    expect(((await screen.findByTestId('request-cap')) as HTMLInputElement).value).toBe('');
  });

  it('accepts Arabic-Indic digits in the cap and keeps what was typed on screen', async () => {
    await clickTab('Deadlines');
    const cap = (await screen.findByTestId('request-cap')) as HTMLInputElement;
    fireEvent.change(cap, { target: { value: '٤' } });
    expect(cap.value).toBe('٤');
    fireEvent.blur(cap);
    await waitFor(() => expect(storedRecord().requestCapPerMonth).toBe(4));
    await reload();
    expect(storedRecord().requestCapPerMonth).toBe(4);
    await clickTab('Deadlines');

    // Eastern Arabic-Indic zero: a saved 0 stays 0.
    const reloaded = (await screen.findByTestId('request-cap')) as HTMLInputElement;
    fireEvent.change(reloaded, { target: { value: '۰' } });
    expect(reloaded.value).toBe('۰');
    fireEvent.blur(reloaded);
    await waitFor(() => expect(storedRecord().requestCapPerMonth).toBe(0));
    await reload();
    expect(storedRecord().requestCapPerMonth).toBe(0);
  });

  it('edits a Leave entitlement per department, and the balances use it (plan 018c finding 13)', async () => {
    await clickTab('Leave');
    fireEvent.click(screen.getByRole('button', { name: 'Balances' }));
    const annual = (await screen.findByLabelText('Annual days per Training Year')) as HTMLInputElement;
    expect(annual.value).toBe('28');
    fireEvent.change(annual, { target: { value: '40' } });
    fireEvent.blur(annual);
    await waitFor(() => expect(storedRecord().leaveEntitlements!.find((e) => e.type === 'annual')!.days).toBe(40));
    // A zero saves as 0 ("set by the hospital: do not warn"), not as the Preset value.
    const conference = screen.getByLabelText('Conference days per Training Year') as HTMLInputElement;
    fireEvent.change(conference, { target: { value: '0' } });
    fireEvent.blur(conference);
    await waitFor(() => expect(storedRecord().leaveEntitlements!.find((e) => e.type === 'conference')!.days).toBe(0));
    await reload();
    expect(storedRecord().leaveEntitlements!.find((e) => e.type === 'annual')).toMatchObject({ days: 40 });

    // The default new Leave is 1–30 Apr: with the 3 days already taken, 33 of the
    // edited 40 — within the balance, so no warning (28 would have warned).
    await clickTab('Leave');
    fireEvent.click(screen.getByRole('button', { name: 'Add Leave' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('row', { name: /Annual 40 33 7/ })).not.toBeNull();
  });

  it('shows an inline error for an unreadable entitlement value, and keeps it for correcting (plan 206y step 16)', async () => {
    await clickTab('Leave');
    fireEvent.click(screen.getByRole('button', { name: 'Balances' }));
    const annual = (await screen.findByLabelText('Annual days per Training Year')) as HTMLInputElement;
    expect(annual.value).toBe('28');

    // Unreadable input is not silently dropped: the field shows the error
    // pattern of the Leave date fields, and keeps what was typed.
    fireEvent.change(annual, { target: { value: 'plenty' } });
    fireEvent.blur(annual);
    expect(annual.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Enter a whole number of days, 0 or more.')).not.toBeNull();
    expect(annual.value).toBe('plenty');
    expect(storedRecord().leaveEntitlements?.find((e) => e.type === 'annual')?.days ?? 28).toBe(28);

    // A negative is equally refused.
    fireEvent.change(annual, { target: { value: '-5' } });
    fireEvent.blur(annual);
    expect(annual.getAttribute('aria-invalid')).toBe('true');

    // Correcting it commits as before, and the error clears.
    fireEvent.change(annual, { target: { value: '40' } });
    fireEvent.blur(annual);
    await waitFor(() => expect(storedRecord().leaveEntitlements!.find((e) => e.type === 'annual')!.days).toBe(40));
    expect(annual.getAttribute('aria-invalid')).toBeNull();
  });

  it('warns about the balance overrun but still saves the Leave', async () => {
    await clickTab('Leave');
    fireEvent.click(screen.getByRole('button', { name: 'Add Leave' }));
    // Default draft: Resident One, annual, 1–30 Apr = 30 days over the 28-day entitlement.
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('would be over the Annual balance');
    expect(alert.textContent).toContain('SCFHS');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(storedRecord().leaves).toHaveLength(3));
    await reload();
    expect(storedRecord().leaves).toHaveLength(3);
  });

  it('a new Preference saved before a date is chosen is blocked with a field error, never stored blank', async () => {
    await clickTab('Preferences');
    fireEvent.click(screen.getByRole('button', { name: 'Add preference' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const dateInput = screen.getByLabelText('Date');
    expect(dateInput.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Enter a valid date.')).not.toBeNull();
    // Nothing new was stored, and the tab still renders the existing Preference.
    expect(storedRecord().preferences).toEqual([PREFERENCE]);
    await reload();
    await clickTab('Preferences');
    expect(storedRecord().preferences).toEqual([PREFERENCE]);
    expect(screen.getByRole('row', { name: /Resident One/ })).not.toBeNull();
  });

  it('"avoid a weekday" saves the chosen weekday, not Sunday, and hands it to the engine (plan 018c finding 9)', async () => {
    await clickTab('Preferences');
    fireEvent.click(screen.getByRole('button', { name: 'Add preference' }));
    fireEvent.change(screen.getByLabelText('Kind'), { target: { value: 'avoid-weekday' } });
    fireEvent.change(screen.getByLabelText('Weekday'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(storedRecord().preferences).toHaveLength(2));
    const saved = storedRecord().preferences.find((p) => p.kind === 'avoid-weekday')!;
    expect(saved).toMatchObject({ doctorId: 'dr-1', kind: 'avoid-weekday', weekday: 5 });
    expect(screen.getByRole('row', { name: /Avoid a weekday Friday/ })).not.toBeNull();
    await reload();
    expect(monthInput(storedRecord(), MONTH).preferences).toContainEqual({ doctorId: 'dr-1', kind: 'avoid-weekday', weekday: 5, weight: 2 });
  });

  it('a stored Preference with a blank date shows as invalid with Delete, and the tab never crashes', async () => {
    const id = useAppStore.getState().state.activeDepartmentId!;
    useAppStore.getState().updateRecord(id, (r) => ({
      ...r,
      preferences: [...r.preferences, { id: 'bad', doctorId: 'dr-1', kind: 'want-date', date: '' }],
    }));
    await clickTab('Preferences');
    const row = screen.getByRole('row', { name: /Invalid date/ });
    fireEvent.click(within(row).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(storedRecord().preferences).toEqual([PREFERENCE]));
  });

  it('clearing From while editing a resident’s Leave shows a field error and never crashes', async () => {
    await clickTab('Leave');
    const row = screen.getByRole('row', { name: /1 Apr/ });
    fireEvent.click(within(row).getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '' } });
    expect(screen.getByLabelText('From').getAttribute('aria-invalid')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    // The stored Leave is untouched.
    expect(storedRecord().leaves.find((l) => l.id === 'l1')).toEqual(LEAVE_1);
    expect(screen.getByText('Enter a valid date.')).not.toBeNull();
  });

  it('a consultant’s Leave cannot be saved with a blank From, so it never becomes Leave from the beginning of time', async () => {
    await clickTab('Leave');
    const row = screen.getByRole('row', { name: /Consultant One/ });
    fireEvent.click(within(row).getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(storedRecord().leaves.find((l) => l.id === 'l2')).toEqual(LEAVE_2);
    // From after To is blocked too.
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-04-12' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-04-11' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('The end date must be on or after the start date.')).not.toBeNull();
    expect(storedRecord().leaves.find((l) => l.id === 'l2')).toEqual(LEAVE_2);
  });

  it('a stored Leave with a blank date shows as invalid with Delete, in the list and the balances', async () => {
    const id = useAppStore.getState().state.activeDepartmentId!;
    useAppStore.getState().updateRecord(id, (r) => ({
      ...r,
      leaves: [...r.leaves, { id: 'bad', doctorId: 'dr-1', from: '', to: '2026-04-20', type: 'annual' }],
    }));
    await clickTab('Leave');
    fireEvent.click(screen.getByRole('button', { name: 'Balances' }));
    expect(await screen.findByText(/Balances for the Training Year/)).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Leaves' }));
    const row = screen.getByRole('row', { name: /Invalid date/ });
    fireEvent.click(within(row).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(storedRecord().leaves.map((l) => l.id)).toEqual(['l1', 'l2']));
  });

  it('saves a Holiday edit to that Holiday even after another row is deleted meanwhile (plan 018c finding 15)', async () => {
    await clickTab('Holidays');
    fireEvent.click(within(screen.getByRole('row', { name: /National Day/ })).getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-09-24' } });
    // While the form is open, delete a row stored before it.
    fireEvent.click(within(screen.getByRole('row', { name: /Founding Day/ })).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(storedRecord().department.holidays).toHaveLength(3));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(storedRecord().department.holidays.find((h) => h.name === 'National Day')!.to).toBe('2026-09-24'));
    expect(storedRecord().department.holidays).toEqual([
      { name: 'National Day', from: '2026-09-23', to: '2026-09-24' },
      { name: 'Eid al-Fitr', from: '2026-03-20', to: '2026-03-22' },
      { name: 'Eid al-Adha', from: '2026-05-26', to: '2026-05-29' },
    ]);
  });

  it('edits the second of two identical Holidays, not the first (plan 206y step 17)', async () => {
    await clickTab('Holidays');
    // Two rows with the same name and dates: only their list position differs.
    useAppStore.getState().updateRecord(useAppStore.getState().state.activeDepartmentId!, (r) => ({
      ...r,
      department: {
        ...r.department,
        holidays: [
          ...r.department.holidays,
          { name: 'Department Day', from: '2026-07-01', to: '2026-07-01' },
          { name: 'Department Day', from: '2026-07-01', to: '2026-07-01' },
        ],
      },
    }));
    const rows = await screen.findAllByRole('row', { name: /Department Day/ });
    expect(rows).toHaveLength(2);

    // Edit the second one and extend it by a day.
    fireEvent.click(within(rows[1]!).getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-07-02' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(storedRecord().department.holidays.filter((h) => h.name === 'Department Day')).toEqual([
        { name: 'Department Day', from: '2026-07-01', to: '2026-07-01' },
        { name: 'Department Day', from: '2026-07-01', to: '2026-07-02' },
      ]),
    );
  });

  it('drops the estimate key when an estimated holiday is moved, and keeps the badge off', async () => {
    await clickTab('Holidays');
    const row = screen.getByRole('row', { name: /Eid al-Adha/ });
    fireEvent.click(within(row).getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-05-27' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-05-30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(storedRecord().department.holidays.find((h) => h.name === 'Eid al-Adha')!.from).toBe('2026-05-27'));
    await reload();
    const record = storedRecord();
    expect(record.estimatedHolidays['Eid al-Adha|2026-05-26']).toBeUndefined();
    expect(record.estimatedHolidays['Eid al-Adha|2026-05-27']).toBeUndefined();
    await clickTab('Holidays');
    expect(screen.queryByTestId('estimated-Eid al-Adha')).toBeNull();
    // The untouched Eid al-Fitr estimate is intact.
    expect(screen.getByTestId('estimated-Eid al-Fitr')).not.toBeNull();
  });

  it('a Holiday deleted while its form was open stays deleted, even beside an identical twin (plan 209w edge case)', async () => {
    await clickTab('Holidays');
    // Two rows sharing name and start, differing only in their end date, so
    // the edited row's own Delete button removes that row, not its twin.
    useAppStore.getState().updateRecord(useAppStore.getState().state.activeDepartmentId!, (r) => ({
      ...r,
      department: {
        ...r.department,
        holidays: [
          ...r.department.holidays,
          { name: 'Department Day', from: '2026-07-01', to: '2026-07-03' },
          { name: 'Department Day', from: '2026-07-01', to: '2026-07-05' },
        ],
      },
    }));
    const rows = await screen.findAllByRole('row', { name: /Department Day/ });
    expect(rows).toHaveLength(2);

    // Edit the first (extending it to 4 July), then delete that same row.
    fireEvent.click(within(rows[0]!).getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-07-04' } });
    fireEvent.click(within(rows[0]!).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(storedRecord().department.holidays).toHaveLength(5));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    // The save found the row gone: the twin is not edited in its place.
    await waitFor(() => expect(storedRecord().department.holidays.filter((h) => h.name === 'Department Day')).toEqual([
      { name: 'Department Day', from: '2026-07-01', to: '2026-07-05' },
    ]));
  });
});
