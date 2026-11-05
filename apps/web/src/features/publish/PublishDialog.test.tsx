import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Call, MonthKey, ValidationResult } from '@rota/engine';
import { setEngineForTests, type EngineClient } from '../../engine/client';
import { useAppStore } from '../../state/store';
import { SCHEMA_VERSION } from '../../state/types';
import { useRotaMonth } from '../rota/useRotaMonth';
import { PublishDialog } from './PublishDialog';

const MONTH = '2026-04' as MonthKey;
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

function engine(): EngineClient {
  return {
    generate: vi.fn(),
    validate: vi.fn(async () => emptyValidation()),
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

/** The dialog over the real editor hook, re-rendered by every store change — as on the Rota page. */
function Harness({ onClose }: { onClose: () => void }) {
  const rota = useRotaMonth(MONTH);
  if (!rota.record) return null;
  return <PublishDialog record={rota.record} month={MONTH} rota={rota} open={true} onClose={onClose} />;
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

    fireEvent.click(await screen.findByTestId('publish-confirm'));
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

  it('explains callback-hours-only changes without an empty assignment list', () => {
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

    expect(screen.getByText('Recorded Call-back hours have changed. Call assignments are unchanged.')).toBeTruthy();
    expect(screen.queryByTestId('publish-changes')).toBeNull();
    expect(screen.queryByText('Changes')).toBeNull();
  });
});
