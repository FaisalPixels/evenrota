import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { newDepartmentRecord } from '../../state/factory';
import type { DepartmentRecord, Revision } from '../../state/types';
import { HistoryPanel } from './HistoryPanel';

function record(): DepartmentRecord {
  const base = newDepartmentRecord('History Test Department', 'generic');
  return {
    ...base,
    department: {
      ...base.department,
      doctors: [{ id: 'dr-1', name: 'Doctor One', gradeId: 'junior' }],
      slots: [{ id: 'jr', name: 'Ward', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } } }],
    },
  };
}

function revision(number: number, calls: Revision['calls']): Revision {
  return { number, publishedAt: `2026-04-${String(number + 1).padStart(2, '0')}T10:00:00Z`, calls, changes: [] };
}

describe('HistoryPanel callback-hours history', () => {
  it('shows deltas between adjacent stored Revisions, handles zero and fallbacks, and keeps View actions', () => {
    const baseCall = { date: '2026-04-02' as const, slotId: 'jr', doctorId: 'dr-1' };
    const removedCall = { date: '2026-04-02' as const, slotId: 'gone', doctorId: 'dr-gone' };
    const revisions = [
      revision(0, [{ ...baseCall, callBackHours: 2 }]),
      revision(4, [{ ...baseCall, callBackHours: 4 }]),
      revision(9, [baseCall, removedCall]),
      revision(12, [{ ...baseCall, callBackHours: 0 }, { ...removedCall, callBackHours: 0 }]),
    ];
    const onView = vi.fn();

    render(<HistoryPanel record={record()} revisions={revisions} onView={onView} onClose={vi.fn()} />);

    expect(within(screen.getByTestId('history-revision-4')).getByText('Ward on Thu 2 Apr · Doctor One: 2 h → 4 h')).toBeTruthy();
    expect(within(screen.getByTestId('history-revision-9')).getByText('Ward on Thu 2 Apr · Doctor One: 4 h → Not recorded')).toBeTruthy();
    expect(within(screen.getByTestId('history-revision-12')).getByText('Ward on Thu 2 Apr · Doctor One: Not recorded → 0 h')).toBeTruthy();
    expect(within(screen.getByTestId('history-revision-12')).getByText('Removed Slot on Thu 2 Apr · unknown doctor (dr-gone): Not recorded → 0 h')).toBeTruthy();
    expect(screen.getAllByText('Recorded Call-back hours')).toHaveLength(3);
    expect(screen.queryByTestId('history-callback-hours-0')).toBeNull();

    fireEvent.click(screen.getByTestId('history-view-0'));
    fireEvent.click(screen.getByTestId('history-view-4'));
    expect(onView.mock.calls).toEqual([[0], [4]]);
  });
});
