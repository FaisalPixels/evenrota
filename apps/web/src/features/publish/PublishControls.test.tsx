import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Call, MonthKey } from '@rota/engine';
import { newDepartmentRecord } from '../../state/factory';
import type { DepartmentRecord, MonthRecord } from '../../state/types';
import type { RotaMonthState } from '../rota/useRotaMonth';
import { PublishControls } from './PublishControls';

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

const MONTH = '2026-04' as MonthKey;
const OFFICIAL: Call[] = [{ doctorId: 'dr-1', date: '2026-04-01', slotId: 'jr' }];

function record(): DepartmentRecord {
  const r = newDepartmentRecord('Controls Test Department', 'saudi-scfhs');
  return { ...r, department: { ...r.department, doctors: [{ id: 'dr-1', name: 'Alice One', gradeId: 'junior' }, { id: 'dr-2', name: 'Bob Two', gradeId: 'junior' }] } };
}

function rotaOf(monthRecord: MonthRecord, parts: Partial<RotaMonthState>): RotaMonthState {
  return {
    record: null,
    monthRecord,
    published: monthRecord.revisions.length > 0,
    editing: true,
    calls: monthRecord.draft,
    pinned: monthRecord.pinned,
    validation: null,
    validating: false,
    validationError: null,
    generating: null,
    generateError: null,
    generateNotice: null,
    lastResult: null,
    generate: vi.fn(async () => {}),
    cancel: vi.fn(),
    assign: vi.fn(),
    togglePin: vi.fn(),
    applyCalls: vi.fn(),
    undo: vi.fn(),
    canUndo: false,
    makeChanges: vi.fn(),
    discardChanges: vi.fn(),
    kindOverrides: new Map(),
    commitSwap: vi.fn(),
    markCover: vi.fn(),
    recordCallBack: vi.fn(),
    ...parts,
    removeSlotCalls: parts.removeSlotCalls ?? vi.fn(),
  };
}

const published = (draft: Call[]): MonthRecord => ({
  month: MONTH,
  draft,
  pinned: [],
  revisions: [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: OFFICIAL, changes: [] }],
});

describe('PublishControls while a generate runs', () => {
  it('disables "Make changes" and "Discard changes"', () => {
    const generating = { startedAt: 0 };
    const clean = render(
      <PublishControls record={record()} month={MONTH} rota={rotaOf(published(OFFICIAL), { editing: false, generating })} viewingRevision={null} onViewRevision={vi.fn()} />,
    );
    expect(screen.getByTestId<HTMLButtonElement>('make-changes').disabled).toBe(true);
    clean.unmount();

    render(
      <PublishControls
        record={record()}
        month={MONTH}
        rota={rotaOf(published([{ doctorId: 'dr-2', date: '2026-04-01', slotId: 'jr' }]), { generating })}
        viewingRevision={null}
        onViewRevision={vi.fn()}
      />,
    );
    expect(screen.getByTestId<HTMLButtonElement>('discard').disabled).toBe(true);
  });

  it('disables "Publish" and "Publish {next}" (review finding 2)', () => {
    const generating = { startedAt: 0 };
    const unpublished: MonthRecord = { month: MONTH, draft: OFFICIAL, pinned: [], revisions: [] };
    const first = render(<PublishControls record={record()} month={MONTH} rota={rotaOf(unpublished, { generating })} viewingRevision={null} onViewRevision={vi.fn()} />);
    expect(screen.getByTestId<HTMLButtonElement>('publish').disabled).toBe(true);
    first.unmount();

    render(
      <PublishControls
        record={record()}
        month={MONTH}
        rota={rotaOf(published([{ doctorId: 'dr-2', date: '2026-04-01', slotId: 'jr' }]), { generating })}
        viewingRevision={null}
        onViewRevision={vi.fn()}
      />,
    );
    expect(screen.getByTestId<HTMLButtonElement>('publish-next').disabled).toBe(true);
  });
});

describe('PublishControls for callback-hours-only revisions', () => {
  it('offers publish and discard with an explanation when only callback hours changed', () => {
    const hoursOnly = {
      month: MONTH,
      draft: [{ ...OFFICIAL[0]!, callBackHours: 3 }],
      pinned: [],
      revisions: [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: OFFICIAL, changes: [] }],
    } satisfies MonthRecord;

    render(
      <PublishControls
        record={record()}
        month={MONTH}
        rota={rotaOf(hoursOnly, {})}
        viewingRevision={null}
        onViewRevision={vi.fn()}
      />,
    );

    expect(screen.getByTestId<HTMLButtonElement>('publish-next').disabled).toBe(false);
    expect(screen.getByTestId<HTMLButtonElement>('discard').disabled).toBe(false);
    expect(screen.getByText('Recorded Call-back hours have changed. Call assignments are unchanged.')).toBeTruthy();
  });

  it('does not offer publish-next when callback hours are unchanged', () => {
    const unchanged = published(OFFICIAL);

    render(
      <PublishControls
        record={record()}
        month={MONTH}
        rota={rotaOf(unchanged, {})}
        viewingRevision={null}
        onViewRevision={vi.fn()}
      />,
    );

    expect(screen.queryByTestId('publish-next')).toBeNull();
  });
});
