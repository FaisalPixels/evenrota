import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { validateRota } from '@rota/engine';
import type { Call, MonthKey, ValidationResult } from '@rota/engine';
import { setEngineForTests, type EngineClient } from '../../engine/client';
import { newDepartmentRecord } from '../../state/factory';
import { latestCalls, monthInput } from '../../state/selectors';
import { useAppStore } from '../../state/store';
import { SCHEMA_VERSION, type DepartmentRecord } from '../../state/types';
import { useRotaMonth } from '../rota/useRotaMonth';
import { PublishDialog } from './PublishDialog';

const MONTH = '2026-04' as MonthKey;
const NEXT_MONTH = '2026-05' as MonthKey;
const DRAFT: Call[] = [
  { doctorId: 'dr-1', date: '2026-04-01', slotId: 'jr' },
  { doctorId: 'dr-2', date: '2026-04-02', slotId: 'jr' },
];

let clicks = 0;

beforeAll(() => {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
    };
  }
  // jsdom's Blob is not one Node's URL.createObjectURL accepts: stand in for the browser's.
  Object.assign(URL, { createObjectURL: () => 'blob:test', revokeObjectURL: () => {} });
  HTMLAnchorElement.prototype.click = function () {
    clicks++;
  };
});

function emptyValidation(): ValidationResult {
  return { breaks: [], empty: [], fairness: [], strictCost: 0, softCost: 0 };
}

function engine(validate: EngineClient['validate'] = async () => emptyValidation()): EngineClient {
  return {
    generate: vi.fn(),
    validate: vi.fn(validate),
    whatWouldItTake: vi.fn(),
    candidates: vi.fn(async () => []),
    warmup: vi.fn(),
    cancel: vi.fn(),
  };
}

/** One department with an unpublished April Draft, in a ready store. */
function seed(): string {
  useAppStore.setState({ status: 'ready', state: { schemaVersion: SCHEMA_VERSION, departments: [], hospitals: [], activeDepartmentId: null, lastBackupAt: null } });
  const id = useAppStore.getState().createDepartment('Publish Dialog Test Department', 'saudi-scfhs');
  useAppStore.getState().updateRecord(id, (r) => ({ ...r, months: { ...r.months, [MONTH]: { month: MONTH, draft: DRAFT, pinned: [], revisions: [] } } }));
  return id;
}

function revisions(id: string) {
  return useAppStore.getState().state.departments.find((r) => r.department.id === id)!.months[MONTH]!.revisions;
}

function seedBoundary() {
  const record = newDepartmentRecord('Example General Hospital: General Surgery (invented)', 'generic');
  const id = 'dept-publish-boundary';
  const monthCall: Call = { doctorId: 'invented-a', date: '2026-04-30', slotId: 'night' };
  const nextCall: Call = { ...monthCall, date: '2026-05-01' };
  const workingCopy: Call = { ...nextCall, date: '2026-05-02' };
  record.department.id = id;
  record.department.grades = [{ id: 'g', name: 'Invented grade', isResident: true }];
  record.department.doctors = [{
    id: 'invented-a', name: 'Invented Doctor', gradeId: 'g',
    activeFrom: '2026-04-30', activeTo: '2026-05-02',
  }];
  record.department.slots = [{
    id: 'night', name: 'Night', gradeIds: ['g'], count: { weekday: 1, weekend: 1 },
    hours: { weekday: { start: '20:00', hours: 8 } },
  }];
  record.department.attachments = [];
  record.department.holidays = [];
  record.department.weekendDays = [0, 6];
  delete record.department.academicDay;
  for (const rule of Object.values(record.department.rules)) {
    if ('strength' in rule) rule.strength = 'off';
  }
  record.department.rules.minRest = { strength: 'hard', weight: 1, hours: 24 };
  record.department.rules.postCallOff = { strength: 'hard', weight: 1 };
  record.department.rules.weeklyHours = { strength: 'hard', weight: 1, maxAverage: 1, windowDays: 7 };
  record.firstMonth = MONTH;
  record.openingBalanceSkipped = true;
  record.history = [{ doctorId: 'invented-a', date: '2026-03-01', slotId: 'night' }];
  record.months = {
    [MONTH]: { month: MONTH, draft: [monthCall], pinned: [], revisions: [] },
    [NEXT_MONTH]: {
      month: NEXT_MONTH,
      draft: [workingCopy],
      pinned: [],
      revisions: [{
        number: 0, publishedAt: '2026-05-01T10:00:00.000Z', calls: [nextCall], changes: [],
      }],
    },
  };
  useAppStore.setState({
    status: 'ready',
    state: {
      schemaVersion: SCHEMA_VERSION, departments: [record], hospitals: [],
      activeDepartmentId: id, lastBackupAt: null,
    },
  });
  return { id, monthCall, nextCall, workingCopy };
}

function seedSessionBoundary() {
  const { id, monthCall } = seedBoundary();
  useAppStore.getState().updateRecord(id, (current) => {
    const department = structuredClone(current.department);
    department.doctors = department.doctors.map((doctor) => doctor.id === 'invented-a'
      ? { ...doctor, activeTo: '2026-05-31', sessions: { orDates: ['2026-05-01'] } }
      : doctor);
    department.sessionHours = { orDay: 12 };
    for (const rule of Object.values(department.rules)) {
      if ('strength' in rule) rule.strength = 'off';
    }
    department.rules.rollingHours = { strength: 'hard', weight: 1, max: 16, windowHours: 48 };
    return {
      ...current,
      department,
      months: {
        ...current.months,
        [NEXT_MONTH]: { month: NEXT_MONTH, draft: [], pinned: [], revisions: [] },
      },
    };
  });
  return { id, monthCall };
}

/** The dialog over the real editor hook, re-rendered by every store change — as on the Rota page. */
function Harness({ onClose }: { onClose: () => void }) {
  const rota = useRotaMonth(MONTH);
  if (!rota.record) return null;
  return <PublishDialog record={rota.record} month={MONTH} rota={rota} open={true} onClose={onClose} />;
}

function FrozenRecordHarness({ record, onClose }: { record: DepartmentRecord; onClose: () => void }) {
  const rota = useRotaMonth(MONTH);
  return <PublishDialog record={record} month={MONTH} rota={rota} open={true} onClose={onClose} />;
}

describe('PublishDialog when the backup step throws (review finding 9)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    setEngineForTests(null);
    clicks = 0;
  });

  it('says the Rota IS published, never publishes a second time, and offers "Download backup again"', async () => {
    const id = seed();
    setEngineForTests(engine());
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      throw new Error('The browser refused to create the file.');
    });
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);

    const confirm = await screen.findByTestId('publish-confirm') as HTMLButtonElement;
    await waitFor(() => expect(confirm.disabled).toBe(false));
    fireEvent.click(confirm);
    // A second Confirm (the dialog used to stay open) must not publish again.
    const again = screen.queryByTestId('publish-confirm');
    if (again) fireEvent.click(again);

    expect(revisions(id)).toHaveLength(1);
    expect(revisions(id)[0]!.calls).toEqual(DRAFT);
    const message = await screen.findByTestId('publish-backup-failed');
    expect(message.textContent).toContain('The Rota is published, but the backup file could not be created.');
    expect(onClose).not.toHaveBeenCalled();

    // "Download backup again" works once the browser can create the file.
    createObjectURL.mockImplementation(() => 'blob:test');
    fireEvent.click(screen.getByRole('button', { name: 'Download backup again' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(clicks).toBe(1);
    expect(revisions(id)).toHaveLength(1);
  });

  it('explains callback-hours-only changes without an empty assignment list', async () => {
    const id = seed();
    const official = DRAFT;
    const hoursOnly = [{ ...DRAFT[0]!, callBackHours: 2 }, DRAFT[1]!];
    useAppStore.getState().updateRecord(id, (r) => ({
      ...r,
      months: {
        ...r.months,
        [MONTH]: {
          month: MONTH,
          draft: hoursOnly,
          pinned: [],
          revisions: [{
            number: 0,
            publishedAt: '2026-04-01T00:00:00Z',
            calls: official,
            changes: [],
          }],
        },
      },
    }));
    setEngineForTests(engine());

    render(<Harness onClose={vi.fn()} />);

    expect(await screen.findByText('Recorded Call-back hours have changed. Call assignments are unchanged.')).toBeTruthy();
    expect(screen.queryByTestId('publish-changes')).toBeNull();
    expect(screen.queryByText('Changes')).toBeNull();
  });

  it('reviews next-month boundary Hard breaks before allowing Publish and leaves future Calls and history unchanged', async () => {
    const { id, monthCall } = seedBoundary();
    const record = useAppStore.getState().state.departments[0]!;
    const before = structuredClone(record);
    const currentValidation = validateRota({
      ...monthInput(record, MONTH),
      calls: record.months[MONTH]!.draft,
    });
    const nextValidation = validateRota({
      ...monthInput(record, NEXT_MONTH),
      calls: latestCalls(record.months[NEXT_MONTH]),
      allHardWindows: true,
    });
    const currentHard = currentValidation.breaks.filter((item) => item.strength === 'hard');
    const nextHard = nextValidation.breaks.filter((item) => item.strength === 'hard');
    expect(nextHard.map((item) => item.ruleId)).toEqual(expect.arrayContaining([
      'minRest', 'postCallOff', 'weeklyHours',
    ]));
    setEngineForTests(engine(async (input) => validateRota(input)));
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);

    await waitFor(() => expect((screen.getByTestId('publish-confirm') as HTMLButtonElement).disabled).toBe(false));
    expect(screen.getByTestId('publish-hard-warning').textContent).toContain(
      `${currentHard.length + nextHard.length} Hard`,
    );
    expect(screen.getByTestId('publish-following-month').textContent).toContain('May 2026');
    for (const item of nextHard) expect(screen.getByText(item.message)).toBeTruthy();
    expect(screen.getByTestId('publish-counts').textContent).toContain('Strict break(s)');

    fireEvent.click(screen.getByTestId('publish-confirm'));
    await waitFor(() => expect(revisions(id)).toHaveLength(1));
    const after = useAppStore.getState().state.departments.find((item) => item.department.id === id)!;
    expect(after.months[MONTH]!.revisions[0]!.calls).toEqual([monthCall]);
    expect(after.months[NEXT_MONTH]).toEqual(before.months[NEXT_MONTH]);
    expect(after.history).toEqual(before.history);
    expect(onClose).toHaveBeenCalled();
  });

  it('warns about a Session-only May rolling-hours break and confirms without creating May Calls', async () => {
    const { id, monthCall } = seedSessionBoundary();
    const record = useAppStore.getState().state.departments[0]!;
    const before = structuredClone(record);
    const exact = validateRota({
      ...monthInput(record, NEXT_MONTH),
      calls: [],
      allHardWindows: true,
    }).breaks.find((item) => item.ruleId === 'rollingHours' && item.strength === 'hard');
    expect(exact?.message).toContain('20 h');
    setEngineForTests(engine(async (input) => validateRota(input)));
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);

    await waitFor(() => expect((screen.getByTestId('publish-confirm') as HTMLButtonElement).disabled).toBe(false));
    expect(screen.getByTestId('publish-hard-warning').textContent).toContain('1 Hard');
    expect(screen.getByTestId('publish-following-month').textContent).toContain('May 2026');
    expect(screen.getByText(exact!.message)).toBeTruthy();

    fireEvent.click(screen.getByTestId('publish-confirm'));
    await waitFor(() => expect(revisions(id)).toHaveLength(1));
    const after = useAppStore.getState().state.departments.find((item) => item.department.id === id)!;
    expect(after.months[MONTH]!.revisions[0]!.calls).toEqual([monthCall]);
    expect(after.months[NEXT_MONTH]).toEqual(before.months[NEXT_MONTH]);
    expect(after.history).toEqual(before.history);
    expect(onClose).toHaveBeenCalled();
  });

  it('refuses confirmation synchronously when the authoritative next-month Revision changed after review', async () => {
    const { id } = seedBoundary();
    const record = useAppStore.getState().state.departments[0]!;
    setEngineForTests(engine(async (input) => validateRota(input)));
    const onClose = vi.fn();
    render(<FrozenRecordHarness record={record} onClose={onClose} />);
    const confirm = screen.getByTestId('publish-confirm') as HTMLButtonElement;
    await waitFor(() => expect(confirm.disabled).toBe(false));

    act(() => useAppStore.getState().updateRecord(id, (current) => ({
      ...current,
      months: {
        ...current.months,
        [NEXT_MONTH]: {
          ...current.months[NEXT_MONTH]!,
          revisions: [{
            ...current.months[NEXT_MONTH]!.revisions[0]!,
            calls: [{ ...current.months[NEXT_MONTH]!.revisions[0]!.calls[0]!, date: '2026-05-03' }],
          }],
        },
      },
    })));
    fireEvent.click(confirm);

    expect((await screen.findByTestId('publish-stale')).textContent).toContain('changed after this review');
    expect(revisions(id)).toHaveLength(0);
    expect(clicks).toBe(0);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps counts hidden and Confirm disabled when asynchronous validation rejects', async () => {
    seedBoundary();
    let rejectValidation!: (error: Error) => void;
    const rejected = new Promise<ValidationResult>((_resolve, reject) => {
      rejectValidation = reject;
    });
    setEngineForTests(engine(() => rejected));
    render(<Harness onClose={vi.fn()} />);
    expect(screen.getByTestId('publish-review-pending')).toBeTruthy();
    expect((screen.getByTestId('publish-confirm') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByTestId('publish-counts')).toBeNull();
    rejectValidation(new Error('validation failed'));
    expect((await screen.findByTestId('publish-review-error')).textContent)
      .toContain('The Publish review could not be checked.');
    expect(screen.queryByTestId('publish-counts')).toBeNull();
    expect((screen.getByTestId('publish-confirm') as HTMLButtonElement).disabled).toBe(true);
  });
});
