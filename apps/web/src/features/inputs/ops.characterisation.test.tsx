/**
 * Characterisation tests for plan 209w: each drives today's inputs tabs
 * through the UI, with a deterministic id generator and a fixed clock, and
 * snapshots the resulting record JSON. The snapshots were written before the
 * edit rules moved into ops.ts and must stay byte-identical afterwards.
 *
 * The fixed clock is mid-day UTC so the run is stable in every time zone:
 * todayISO() reads local calendar getters (both gate zones land on
 * 2026-04-15) and new Date().toISOString() is zone-independent by design.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { clear } from 'idb-keyval';
import { routes } from '../../routes';
import { setEngineForTests, type EngineClient } from '../../engine/client';
import { useAppStore } from '../../state/store';
import { addSaudiHolidays } from './holidays';
import type { CandidateNote, EmptySlot, ValidateInput, ValidationResult } from '@rota/engine';
import type { DayOffRequestRecord, DepartmentRecord, LeaveRecord, PreferenceRecord } from '../../state/types';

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

const MONTH = '2026-04';
const NOW = new Date(Date.UTC(2026, 3, 15, 12, 0, 0));

const LEAVE_1: LeaveRecord = { id: 'l1', doctorId: 'dr-1', from: '2026-04-01', to: '2026-04-03', type: 'annual' };
const LEAVE_2: LeaveRecord = { id: 'l2', doctorId: 'dr-2', from: '2026-04-10', to: '2026-04-12', type: 'conference' };
const REQUEST: DayOffRequestRecord = { id: 'r1', doctorId: 'dr-1', date: '2026-04-05', status: 'pending', createdAt: '2026-03-01T10:00:00.000Z' };
const PREFERENCE: PreferenceRecord = { id: 'p1', doctorId: 'dr-1', kind: 'avoid-date', date: '2026-04-20', weight: 2 };

let counter = 0;
beforeEach(async () => {
  counter = 0;
  vi.spyOn(crypto, 'randomUUID').mockImplementation(() => `id-${++counter}` as ReturnType<Crypto['randomUUID']>);
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  await clear();
  await useAppStore.getState().load();
  useAppStore.getState().createDepartment('Inputs Characterisation', 'saudi-scfhs');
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
  const router = createMemoryRouter(routes, { initialEntries: [`/inputs/${MONTH}`] });
  render(<RouterProvider router={router} />);
});

afterEach(() => {
  setEngineForTests(null);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function active(): DepartmentRecord {
  const { state } = useAppStore.getState();
  return state.departments.find((r) => r.department.id === state.activeDepartmentId)!;
}

function json(): string {
  return JSON.stringify(active());
}

async function clickTab(name: string) {
  fireEvent.click(await screen.findByRole('tab', { name }));
  await waitFor(() => expect(screen.getByRole('tab', { selected: true }).textContent).toBe(name));
}

// ── engine fakes (as DayOffRequests.test.tsx builds them) ─────────────────

function note(status: CandidateNote['status'], id: string): CandidateNote {
  return { doctorId: id, doctorName: id, status, reasons: status === 'blocked' ? [`on Leave (${id})`] : [] };
}

function emptyOn(date: string, slotId: string, candidates: CandidateNote[]): EmptySlot {
  return { date, slotId, message: `${slotId} on ${date} is empty`, candidates };
}

function result(empty: EmptySlot[]): ValidationResult {
  return { breaks: [], empty, fairness: [], strictCost: 0, softCost: 0 };
}

function fakeEngine(baseline: ValidationResult, proposed: ValidationResult): EngineClient {
  return {
    generate: vi.fn(),
    validate: vi.fn((input: ValidateInput) => Promise.resolve(input.dayOffRequests?.some((d) => d.status === 'approved') ? proposed : baseline)),
    whatWouldItTake: vi.fn(),
    candidates: vi.fn(),
    warmup: vi.fn(),
    cancel: vi.fn(),
  };
}

function slowEngine(baseline: ValidationResult, proposed: ValidationResult): { engine: EngineClient; resolve(): void } {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  return {
    engine: {
      generate: vi.fn(),
      validate: vi.fn(async (input: ValidateInput) => {
        await gate;
        return input.dayOffRequests?.some((d) => d.status === 'approved') ? proposed : baseline;
      }),
      whatWouldItTake: vi.fn(),
      candidates: vi.fn(),
      warmup: vi.fn(),
      cancel: vi.fn(),
    },
    resolve: release,
  };
}

// ── Leave ─────────────────────────────────────────────────────────────────

describe('characterisation: Leave', () => {
  it('add (with the to-follows-from rule), edit, remove', async () => {
    await clickTab('Leave');
    fireEvent.click(screen.getByRole('button', { name: 'Add Leave' }));
    // Narrow To first, then move From past it: To follows From.
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-04-10' } });
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-04-20' } });
    expect((screen.getByLabelText('To') as HTMLInputElement).value).toBe('2026-04-20');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(json()).toMatchSnapshot('after add');

    const row = screen.getByRole('row', { name: /1 Apr/ });
    fireEvent.click(within(row).getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-04-06' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(json()).toMatchSnapshot('after edit');

    fireEvent.click(within(screen.getByRole('row', { name: /Consultant One/ })).getByRole('button', { name: 'Delete' }));
    expect(json()).toMatchSnapshot('after remove');
  });

  it('entitlements: edit, zero, empty keeps, unreadable refused (plan 206y step 16)', async () => {
    await clickTab('Leave');
    fireEvent.click(screen.getByRole('button', { name: 'Balances' }));
    const annual = (await screen.findByLabelText('Annual days per Training Year')) as HTMLInputElement;
    expect(annual.value).toBe('28');

    fireEvent.change(annual, { target: { value: '40' } });
    fireEvent.blur(annual);
    await waitFor(() => expect(active().leaveEntitlements!.find((e) => e.type === 'annual')!.days).toBe(40));
    expect(json()).toMatchSnapshot('annual 40');

    const conference = screen.getByLabelText('Conference days per Training Year') as HTMLInputElement;
    fireEvent.change(conference, { target: { value: '0' } });
    fireEvent.blur(conference);
    await waitFor(() => expect(active().leaveEntitlements!.find((e) => e.type === 'conference')!.days).toBe(0));
    expect(json()).toMatchSnapshot('conference 0');

    // An empty value keeps what was there.
    fireEvent.change(annual, { target: { value: '' } });
    fireEvent.blur(annual);
    expect(annual.value).toBe('40');
    expect(json()).toMatchSnapshot('empty keeps 40');

    // Unreadable text is refused: inline error, field keeps it, record still.
    fireEvent.change(annual, { target: { value: 'plenty' } });
    fireEvent.blur(annual);
    expect(annual.getAttribute('aria-invalid')).toBe('true');
    expect(json()).toMatchSnapshot('plenty refused');
  });
});

// ── Day-off Requests ──────────────────────────────────────────────────────

describe('characterisation: Day-off Requests', () => {
  it('add with a trimmed note, add without a note, decline, reset, delete', async () => {
    await clickTab('Day-off Requests');
    fireEvent.click(screen.getByRole('button', { name: 'Add request' }));
    fireEvent.change(screen.getByLabelText('Doctor'), { target: { value: 'dr-2' } });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-04-08' } });
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: '  wedding  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(json()).toMatchSnapshot('after add with note');

    fireEvent.click(screen.getByRole('button', { name: 'Add request' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(json()).toMatchSnapshot('after add without note');

    // Rows sort by date: 1 Apr (default doctor), 5 Apr (r1), 8 Apr.
    fireEvent.click(within(screen.getByRole('row', { name: /5 Apr/ })).getByRole('button', { name: 'Decline' }));
    expect(json()).toMatchSnapshot('after decline');

    fireEvent.click(screen.getByRole('button', { name: 'Reset to pending' }));
    expect(json()).toMatchSnapshot('after reset');

    fireEvent.click(within(screen.getByRole('row', { name: /5 Apr/ })).getByRole('button', { name: 'Delete' }));
    expect(json()).toMatchSnapshot('after delete');
  });

  it('approves straight away when every Slot stays coverable', async () => {
    setEngineForTests(
      fakeEngine(
        result([emptyOn('2026-04-05', 'ward', [note('free', 'dr-2'), note('free', 'dr-1')])]),
        result([emptyOn('2026-04-05', 'ward', [note('blocked', 'dr-1'), note('free', 'dr-2')])]),
      ),
    );
    await clickTab('Day-off Requests');
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(active().dayOffRequests.find((d) => d.id === 'r1')!.status).toBe('approved'));
    expect(json()).toMatchSnapshot('after straight approve');
  });

  it('approves through the unfillable dialog with "Approve anyway"', async () => {
    setEngineForTests(
      fakeEngine(
        result([emptyOn('2026-04-05', 'ward', [note('free', 'dr-2')])]),
        result([emptyOn('2026-04-05', 'ward', [note('blocked', 'dr-2')])]),
      ),
    );
    await clickTab('Day-off Requests');
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Approve anyway' }));
    await waitFor(() => expect(active().dayOffRequests.find((d) => d.id === 'r1')!.status).toBe('approved'));
    expect(json()).toMatchSnapshot('after approve anyway');
  });

  it('never approves a request deleted while its check ran (plan 206y step 14)', async () => {
    const slow = slowEngine(result([]), result([]));
    setEngineForTests(slow.engine);
    await clickTab('Day-off Requests');
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    useAppStore.getState().updateRecord(useAppStore.getState().state.activeDepartmentId!, (r) => ({
      ...r,
      dayOffRequests: r.dayOffRequests.filter((d) => d.id !== 'r1'),
    }));
    slow.resolve();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('changed or was deleted');
    expect(json()).toMatchSnapshot('after stale abort');
  });

  it('disables the checked row’s actions while the check runs (plan 206y step 14)', async () => {
    const slow = slowEngine(result([]), result([]));
    setEngineForTests(slow.engine);
    await clickTab('Day-off Requests');
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect((screen.getByRole('button', { name: 'Decline' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Delete' }) as HTMLButtonElement).disabled).toBe(true);
    slow.resolve();
    await waitFor(() => expect((screen.getByRole('button', { name: 'Delete' }) as HTMLButtonElement).disabled).toBe(false));
  });
});

// ── Preferences ───────────────────────────────────────────────────────────

describe('characterisation: Preferences', () => {
  it('add each kind with its weight, edit, remove', async () => {
    await clickTab('Preferences');
    fireEvent.click(screen.getByRole('button', { name: 'Add preference' }));
    fireEvent.change(screen.getByLabelText('Doctor'), { target: { value: 'dr-2' } });
    fireEvent.change(screen.getByLabelText('Kind'), { target: { value: 'want-date' } });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-04-09' } });
    fireEvent.change(screen.getByLabelText('Strength'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(json()).toMatchSnapshot('after want-date 3');

    fireEvent.click(screen.getByRole('button', { name: 'Add preference' }));
    fireEvent.change(screen.getByLabelText('Kind'), { target: { value: 'avoid-weekday' } });
    fireEvent.change(screen.getByLabelText('Weekday'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Strength'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(json()).toMatchSnapshot('after avoid-weekday 1');

    fireEvent.click(within(screen.getByRole('row', { name: /Avoid a date/ })).getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Strength'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(json()).toMatchSnapshot('after edit weight');

    fireEvent.click(within(screen.getByRole('row', { name: /Avoid a weekday Friday/ })).getByRole('button', { name: 'Delete' }));
    expect(json()).toMatchSnapshot('after remove');
  });
});

// ── Holidays ──────────────────────────────────────────────────────────────

describe('characterisation: Holidays', () => {
  it('add, edit by index among identical twins (plan 206y step 17), remove estimated', async () => {
    await clickTab('Holidays');
    fireEvent.click(screen.getByRole('button', { name: 'Add Holiday' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Department Day' } });
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-07-01' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-07-02' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(json()).toMatchSnapshot('after add');

    // Two identical rows: the second edited, the first intact.
    useAppStore.getState().updateRecord(useAppStore.getState().state.activeDepartmentId!, (r) => ({
      ...r,
      department: {
        ...r.department,
        holidays: [
          ...r.department.holidays,
          { name: 'Twin Day', from: '2026-07-01', to: '2026-07-01' },
          { name: 'Twin Day', from: '2026-07-01', to: '2026-07-01' },
        ],
      },
    }));
    const twins = await screen.findAllByRole('row', { name: /Twin Day/ });
    expect(twins).toHaveLength(2);
    fireEvent.click(within(twins[1]!).getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-07-02' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(json()).toMatchSnapshot('after twin edit');

    fireEvent.click(within(screen.getByRole('row', { name: /Eid al-Adha/ })).getByRole('button', { name: 'Delete' }));
    expect(json()).toMatchSnapshot('after remove estimated');
  });

  it('saves an edit to the right Holiday after an earlier row is deleted meanwhile (plan 018c finding 15)', async () => {
    await clickTab('Holidays');
    fireEvent.click(within(screen.getByRole('row', { name: /National Day/ })).getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-09-24' } });
    fireEvent.click(within(screen.getByRole('row', { name: /Founding Day/ })).getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(json()).toMatchSnapshot('after shifted edit');
  });
});

// ── Deadlines ─────────────────────────────────────────────────────────────

describe('characterisation: Deadlines', () => {
  it('set both deadlines, clear both, and the cap: empty, zero, Arabic-Indic, refused', async () => {
    await clickTab('Deadlines');
    fireEvent.change(screen.getByLabelText('Request Deadline'), { target: { value: '2026-04-10' } });
    fireEvent.change(screen.getByLabelText('Due Date'), { target: { value: '2026-04-25' } });
    await waitFor(() => expect(active().months[MONTH]!.requestDeadline).toBe('2026-04-10'));
    expect(json()).toMatchSnapshot('both set');

    fireEvent.click(screen.getAllByRole('button', { name: 'Clear' })[0]!);
    await waitFor(() => expect(active().months[MONTH]?.requestDeadline).toBeUndefined());
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear' })[0]!);
    await waitFor(() => expect(active().months[MONTH]?.dueDate).toBeUndefined());
    expect(json()).toMatchSnapshot('both cleared');

    const cap = (await screen.findByTestId('request-cap')) as HTMLInputElement;
    fireEvent.change(cap, { target: { value: '' } });
    fireEvent.blur(cap);
    await waitFor(() => expect(active().requestCapPerMonth).toBeNull());
    fireEvent.change(cap, { target: { value: '0' } });
    fireEvent.blur(cap);
    await waitFor(() => expect(active().requestCapPerMonth).toBe(0));
    fireEvent.change(cap, { target: { value: '٤' } });
    fireEvent.blur(cap);
    await waitFor(() => expect(active().requestCapPerMonth).toBe(4));
    fireEvent.change(cap, { target: { value: 'twelve' } });
    fireEvent.blur(cap);
    expect(json()).toMatchSnapshot('cap journey');
  });
});
