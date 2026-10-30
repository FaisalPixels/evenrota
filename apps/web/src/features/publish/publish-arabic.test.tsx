// Gate b (plan 011): Arabic doctor names, Slot names, revision notes and
// both Arabic digit families render exactly as stored — display text is
// never normalised — in the publish surfaces: the changes lists, the
// affected-doctors banner and the History panel.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { MonthKey } from '@rota/engine';
import { newDepartmentRecord } from '../../state/factory';
import type { DepartmentRecord } from '../../state/types';
import type { RotaMonthState } from '../rota/useRotaMonth';
import { HistoryPanel } from './HistoryPanel';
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

function arabicDepartment(): DepartmentRecord {
  const record = newDepartmentRecord('قسم الجراحة', 'saudi-scfhs');
  return {
    ...record,
    department: {
      ...record.department,
      doctors: [
        { id: 'dr-a', name: 'د. سالم الحربي', gradeId: 'junior' },
        { id: 'dr-b', name: 'د. نورة العتيبي', gradeId: 'junior' },
      ],
      slots: [{ id: 'jr', name: 'جناح النهاري', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } } }],
    },
  };
}

function rotaWithChanges(): RotaMonthState {
  const calls = [
    { doctorId: 'dr-a', date: '2026-04-01', slotId: 'jr' },
    { doctorId: 'dr-b', date: '2026-04-02', slotId: 'jr' },
  ];
  // The working Draft carries one more Call than the last official set, so
  // the month has unpublished changes and the banner renders.
  const draft = [...calls, { doctorId: 'dr-a', date: '2026-04-03', slotId: 'jr' }];
  return {
    record: null,
    monthRecord: {
      month: MONTH,
      draft,
      pinned: [],
      revisions: [
        { number: 0, publishedAt: '2026-04-01T08:00:00Z', calls: [calls[0]!], changes: [], note: 'النشر الأول' },
        {
          number: 1,
          publishedAt: '2026-04-05T09:30:00Z',
          calls,
          changes: [{ date: '2026-04-02', slotId: 'jr', from: undefined, to: 'dr-b', kind: 'cover' }],
          note: '١st revise — تغطية ٢ أبريل',
        },
      ],
    },
    published: true,
    editing: true,
    calls: draft,
    pinned: [],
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
    removeSlotCalls: vi.fn(),
    undo: vi.fn(),
    canUndo: false,
    makeChanges: vi.fn(),
    discardChanges: vi.fn(),
    kindOverrides: new Map(),
    commitSwap: vi.fn(),
    markCover: vi.fn(),
    recordCallBack: vi.fn(),
  };
}

describe('Arabic text in the publish surfaces', () => {
  it('renders Arabic names, slots and notes in the banner and History, with the Cover tag and safe unknown-id fallback', () => {
    const record = arabicDepartment();
    // Give the working Draft a change so the banner renders.
    render(<PublishControls record={record} month={MONTH} rota={rotaWithChanges()} viewingRevision={null} onViewRevision={() => {}} />);

    // The affected-doctors banner resolves the Arabic name (the change adds
    // a 3 April Call held by د. سالم الحربي).
    expect(screen.getByTestId('unpublished-banner').textContent).toContain('د. سالم الحربي');

    // History, newest first: Arabic note, imported-from names and change
    // lines keep their exact text; the Cover tag renders.
    fireEvent.click(screen.getByTestId('history'));
    const panel = screen.getByTestId('history-panel');
    expect(panel.textContent).toContain('١st revise — تغطية ٢ أبريل');
    expect(panel.textContent).toContain('النشر الأول');
    expect(panel.textContent).toContain('جناح النهاري');
    expect(panel.textContent).toContain('د. نورة العتيبي');
    expect(panel.textContent).toContain('Cover');
  });

  it('falls back safely for a doctor id the department no longer knows', () => {
    const record = arabicDepartment();
    const rota = rotaWithChanges();
    rota.monthRecord.revisions[1]!.changes.push({ date: '2026-04-03', slotId: 'jr', from: 'dr-gone', to: 'dr-b', kind: 'assign' });

    render(<HistoryPanel record={record} revisions={rota.monthRecord.revisions} onView={() => {}} onClose={() => {}} />);

    const panel = screen.getByTestId('history-panel');
    expect(panel.textContent).toContain('unknown doctor (dr-gone)');
    expect(panel.textContent).toContain('د. نورة العتيبي');
  });
});
