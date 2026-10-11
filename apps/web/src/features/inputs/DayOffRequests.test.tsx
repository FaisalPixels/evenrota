import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '../../routes';
import { setEngineForTests, type EngineClient } from '../../engine/client';
import { useAppStore } from '../../state/store';
import { emptyMonth } from '../../state/factory';
import type { CandidateNote, EmptySlot, ValidateInput, ValidationResult } from '@rota/engine';
import type { DayOffRequestRecord } from '../../state/types';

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
const REQUEST_DATE = '2026-04-14';

function note(status: CandidateNote['status'], id: string): CandidateNote {
  return { doctorId: id, doctorName: id, status, reasons: status === 'blocked' ? [`on Leave (${id})`] : [] };
}

function emptyOn(date: string, slotId: string, candidates: CandidateNote[]): EmptySlot {
  return { date, slotId, message: `${slotId} on ${date} is empty`, candidates };
}

/**
 * Validates twice with no Calls: the stored department (nothing approved)
 * gets `baseline`; the proposed approval gets `proposed`.
 */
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

function result(empty: EmptySlot[]): ValidationResult {
  return { breaks: [], empty, fairness: [], strictCost: 0, softCost: 0 };
}

/**
 * An engine whose validate only settles once the test calls `resolve()`,
 * so the store can change while a Day-off check is running.
 */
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

async function setup(options: { cap?: number; requestDeadline?: string; extraRequests?: DayOffRequestRecord[] } = {}) {
  await useAppStore.getState().load();
  useAppStore.getState().createDepartment('Request Test Department', 'saudi-scfhs');
  const id = useAppStore.getState().state.activeDepartmentId!;
  useAppStore.getState().updateRecord(id, (r) => ({
    ...r,
    department: {
      ...r.department,
      doctors: [
        { id: 'dr-1', name: 'Resident One', gradeId: 'junior' },
        { id: 'dr-2', name: 'Resident Two', gradeId: 'junior' },
        { id: 'dr-3', name: 'Resident Three', gradeId: 'junior' },
      ],
      slots: [{ id: 'ward', name: 'Junior Ward', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } } }],
    },
    requestCapPerMonth: options.cap ?? 2,
    dayOffRequests: [
      { id: 'r1', doctorId: 'dr-1', date: REQUEST_DATE, status: 'pending', createdAt: '2026-03-01T10:00:00.000Z' },
      ...(options.extraRequests ?? []),
    ],
    months: {
      [MONTH]: { ...emptyMonth(MONTH), ...(options.requestDeadline ? { requestDeadline: options.requestDeadline } : {}) },
    },
  }));
  const router = createMemoryRouter(routes, { initialEntries: [`/inputs/${MONTH}`] });
  render(<RouterProvider router={router} />);
  fireEvent.click(await screen.findByRole('tab', { name: 'Day-off Requests' }));
  return id;
}

function storedRecord() {
  const id = useAppStore.getState().state.activeDepartmentId!;
  return useAppStore.getState().state.departments.find((r) => r.department.id === id)!;
}

async function savedToIndexedDb() {
  await waitFor(() => expect(useAppStore.getState().pendingSave).toBe(false));
}

describe('DayOffRequests approval', () => {
  afterEach(() => {
    setEngineForTests(null);
  });

  it('warns only for newly unfillable Slots, with candidate reasons', async () => {
    setEngineForTests(
      fakeEngine(
        result([
          emptyOn(REQUEST_DATE, 'ward', [note('blocked', 'dr-2'), note('free', 'dr-3')]),
          emptyOn(REQUEST_DATE, 'er', [note('free', 'dr-2'), note('free', 'dr-3')]),
        ]),
        result([
          emptyOn(REQUEST_DATE, 'ward', [note('blocked', 'dr-2'), note('blocked', 'dr-3')]),
          emptyOn(REQUEST_DATE, 'er', [note('blocked', 'dr-1'), note('free', 'dr-2'), note('free', 'dr-3')]),
        ]),
      ),
    );
    await setup();

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Approving this leaves Junior Ward on Tue 14 Apr with nobody who can cover it: on Leave (dr-2); on Leave (dr-3)');
    // The other Slot still has free candidates: it must not be listed.
    expect(dialog.textContent.match(/with nobody who can cover it/g)).toHaveLength(1);
    expect(dialog.textContent).not.toContain('Junior ER');
    // Nothing persisted yet.
    expect(storedRecord().dayOffRequests[0]!.status).toBe('pending');
  });

  it('"Approve anyway" persists the approval', async () => {
    setEngineForTests(
      fakeEngine(
        result([emptyOn(REQUEST_DATE, 'ward', [note('free', 'dr-2')])]),
        result([emptyOn(REQUEST_DATE, 'ward', [note('blocked', 'dr-2')])]),
      ),
    );
    await setup();

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Approve anyway' }));
    await waitFor(() => expect(storedRecord().dayOffRequests[0]!.status).toBe('approved'));
    await savedToIndexedDb();
  });

  it('"Cancel" leaves the request pending and the store untouched', async () => {
    setEngineForTests(
      fakeEngine(
        result([emptyOn(REQUEST_DATE, 'ward', [note('free', 'dr-2')])]),
        result([emptyOn(REQUEST_DATE, 'ward', [note('blocked', 'dr-2')])]),
      ),
    );
    await setup();

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(storedRecord().dayOffRequests[0]!.status).toBe('pending');
  });

  it('approves straight away when every Slot stays coverable', async () => {
    setEngineForTests(
      fakeEngine(
        result([emptyOn(REQUEST_DATE, 'ward', [note('free', 'dr-2'), note('free', 'dr-3')])]),
        result([emptyOn(REQUEST_DATE, 'ward', [note('blocked', 'dr-1'), note('free', 'dr-2'), note('free', 'dr-3')])]),
      ),
    );
    await setup();

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(storedRecord().dayOffRequests[0]!.status).toBe('approved'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a baseline-all-blocked Slot does not warn', async () => {
    setEngineForTests(
      fakeEngine(
        result([emptyOn(REQUEST_DATE, 'ward', [note('blocked', 'dr-2'), note('blocked', 'dr-3')])]),
        result([emptyOn(REQUEST_DATE, 'ward', [note('blocked', 'dr-2'), note('blocked', 'dr-3')])]),
      ),
    );
    await setup();

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(storedRecord().dayOffRequests[0]!.status).toBe('approved'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('cap rejection names the doctor, count and cap, and preserves state', async () => {
    setEngineForTests(fakeEngine(result([]), result([])));
    await setup({
      cap: 0,
      extraRequests: [{ id: 'r0', doctorId: 'dr-1', date: '2026-04-07', status: 'approved' as const, createdAt: '2026-03-01T09:00:00.000Z' }],
    });

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Resident One already has 1 approved Day-off Requests this month; the cap is 0. Nothing was changed.');
    expect(storedRecord().dayOffRequests.find((d) => d.id === 'r1')!.status).toBe('pending');
    expect(storedRecord().dayOffRequests.find((d) => d.id === 'r0')!.status).toBe('approved');
    // The engine was never asked: the cap blocks before the validate.
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('never approves a request deleted while its check ran; a short notice says so (plan 206y step 14)', async () => {
    const slow = slowEngine(result([]), result([]));
    setEngineForTests(slow.engine);
    const id = await setup();

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    // Another tab deletes the request while the check is running.
    useAppStore.getState().updateRecord(id, (r) => ({ ...r, dayOffRequests: r.dayOffRequests.filter((d) => d.id !== 'r1') }));
    slow.resolve();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('changed or was deleted');
    expect(storedRecord().dayOffRequests.find((d) => d.id === 'r1')).toBeUndefined();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('never approves a request whose status changed while its check ran (plan 206y step 14)', async () => {
    const slow = slowEngine(result([]), result([]));
    setEngineForTests(slow.engine);
    const id = await setup();

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    // Declined from another tab while the check is running.
    useAppStore.getState().updateRecord(id, (r) => ({
      ...r,
      dayOffRequests: r.dayOffRequests.map((d) => (d.id === 'r1' ? { ...d, status: 'declined' as const } : d)),
    }));
    slow.resolve();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('changed or was deleted');
    expect(storedRecord().dayOffRequests.find((d) => d.id === 'r1')!.status).toBe('declined');
  });

  it('never approves a request whose dates changed while its check ran (plan 206y step 14)', async () => {
    const slow = slowEngine(result([]), result([]));
    setEngineForTests(slow.engine);
    const id = await setup();

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    useAppStore.getState().updateRecord(id, (r) => ({
      ...r,
      dayOffRequests: r.dayOffRequests.map((d) => (d.id === 'r1' ? { ...d, date: '2026-04-20' } : d)),
    }));
    slow.resolve();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('changed or was deleted');
    const stored = storedRecord().dayOffRequests.find((d) => d.id === 'r1')!;
    expect(stored.status).toBe('pending');
    expect(stored.date).toBe('2026-04-20');
  });

  it('"Approve anyway" also re-reads: deleted while the Dialog was open, it is not approved (plan 206y step 14)', async () => {
    const slow = slowEngine(
      result([emptyOn(REQUEST_DATE, 'ward', [note('free', 'dr-2')])]),
      result([emptyOn(REQUEST_DATE, 'ward', [note('blocked', 'dr-2')])]),
    );
    setEngineForTests(slow.engine);
    const id = await setup();

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    slow.resolve();
    await screen.findByRole('dialog');
    // Deleted from another tab while the Scheduler reads the Dialog.
    useAppStore.getState().updateRecord(id, (r) => ({ ...r, dayOffRequests: r.dayOffRequests.filter((d) => d.id !== 'r1') }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve anyway' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('changed or was deleted');
    expect(storedRecord().dayOffRequests.find((d) => d.id === 'r1')).toBeUndefined();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('disables Delete, Decline and Reset for the request being checked, and only that one (plan 206y step 14)', async () => {
    const slow = slowEngine(result([]), result([]));
    setEngineForTests(slow.engine);
    await setup({
      extraRequests: [{ id: 'r0', doctorId: 'dr-2', date: '2026-04-07', status: 'approved' as const, createdAt: '2026-03-01T09:00:00.000Z' }],
    });

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    // Rows sort by date, so r0 (7 April) comes before r1 (14 April).
    // r1, being checked: Decline and Delete are disabled…
    expect((screen.getByRole('button', { name: 'Decline' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getAllByRole('button', { name: 'Delete' })[1]! as HTMLButtonElement).disabled).toBe(true);
    // …while r0, not being checked, keeps its Reset and Delete.
    expect((screen.getByRole('button', { name: 'Reset to pending' }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getAllByRole('button', { name: 'Delete' })[0]! as HTMLButtonElement).disabled).toBe(false);

    slow.resolve();
    await waitFor(() => expect((screen.getAllByRole('button', { name: 'Delete' })[1]! as HTMLButtonElement).disabled).toBe(false));
    // r1 was approved by the finished check, so its row now offers Reset, not Decline.
    expect(screen.getAllByRole('button', { name: 'Reset to pending' })).toHaveLength(2);
    expect(storedRecord().dayOffRequests.find((d) => d.id === 'r1')!.status).toBe('approved');
  });

  it('re-checks the cap at the final approval update: a second approval meanwhile aborts with the cap message (plan 209w edge case)', async () => {
    const slow = slowEngine(result([]), result([]));
    setEngineForTests(slow.engine);
    const id = await setup({
      cap: 1,
      extraRequests: [{ id: 'r2', doctorId: 'dr-1', date: '2026-04-08', status: 'pending' as const, createdAt: '2026-03-01T09:00:00.000Z' }],
    });

    // Rows sort by date, so r2 (8 April) comes first; approve r1 (14 April).
    fireEvent.click(screen.getAllByRole('button', { name: 'Approve' })[1]!);
    // Another tab approves r2 while the check runs: the doctor is now at the cap.
    useAppStore.getState().updateRecord(id, (r) => ({
      ...r,
      dayOffRequests: r.dayOffRequests.map((d) => (d.id === 'r2' ? { ...d, status: 'approved' as const } : d)),
    }));
    slow.resolve();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Resident One already has 1 approved Day-off Requests this month; the cap is 1. Nothing was changed.');
    const stored = storedRecord().dayOffRequests;
    expect(stored.find((d) => d.id === 'r1')!.status).toBe('pending');
    expect(stored.find((d) => d.id === 'r2')!.status).toBe('approved');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('"Approve anyway" re-checks the cap too: the dialog’s confirm cannot take the doctor over it (plan 209w edge case)', async () => {
    const slow = slowEngine(
      result([emptyOn(REQUEST_DATE, 'ward', [note('free', 'dr-2')])]),
      result([emptyOn(REQUEST_DATE, 'ward', [note('blocked', 'dr-2')])]),
    );
    setEngineForTests(slow.engine);
    const id = await setup({
      cap: 1,
      extraRequests: [{ id: 'r2', doctorId: 'dr-1', date: '2026-04-08', status: 'pending' as const, createdAt: '2026-03-01T09:00:00.000Z' }],
    });

    fireEvent.click(screen.getAllByRole('button', { name: 'Approve' })[1]!);
    slow.resolve();
    await screen.findByRole('dialog');
    // Another tab approves r2 while the Scheduler reads the dialog.
    useAppStore.getState().updateRecord(id, (r) => ({
      ...r,
      dayOffRequests: r.dayOffRequests.map((d) => (d.id === 'r2' ? { ...d, status: 'approved' as const } : d)),
    }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve anyway' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Resident One already has 1 approved Day-off Requests this month; the cap is 1. Nothing was changed.');
    const stored = storedRecord().dayOffRequests;
    expect(stored.find((d) => d.id === 'r1')!.status).toBe('pending');
    expect(stored.find((d) => d.id === 'r2')!.status).toBe('approved');
  });
});

describe('adding a request after the Request Deadline', () => {
  it('needs the confirm tick once the deadline has passed, and saves on tick', async () => {
    await setup({ requestDeadline: '2026-04-01' });

    fireEvent.click(screen.getByRole('button', { name: 'Add request' }));
    const save = screen.getByRole('button', { name: 'Save' });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/The Request Deadline .* has passed/)).not.toBeNull();

    fireEvent.click(screen.getByLabelText('Add it after the deadline anyway'));
    expect((save as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(storedRecord().dayOffRequests).toHaveLength(2));
    await savedToIndexedDb();
  });

  it('adds without a tick before the deadline', async () => {
    await setup({ requestDeadline: '2026-04-30' });

    fireEvent.click(screen.getByRole('button', { name: 'Add request' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(storedRecord().dayOffRequests).toHaveLength(1));
  });
});
