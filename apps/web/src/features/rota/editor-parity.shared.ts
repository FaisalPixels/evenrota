import type { Call } from '@rota/engine';
import { editCall, removeSlotCalls } from './ops';
import type { MonthRecord } from '../../state/types';

export function runEditorParityScenarios(edit: typeof editCall) {
  const old = { date: '2026-04-01', slotId: 'jr', doctorId: 'old', callback: { source: 'invented' } } as Call;
  const peer = { date: '2026-04-01', slotId: 'jr', doctorId: 'peer' } as Call;
  const month = { month: '2026-04', draft: [old, peer], pinned: [old], revisions: [], extra: 'kept' } as MonthRecord & { extra: string };
  const removed = removeSlotCalls(month, { date: old.date, slotId: old.slotId }) as MonthRecord & { extra: string };
  return {
    removed,
    edited: edit(month, { date: old.date, slotId: old.slotId, doctorId: old.doctorId }, 'new'),
  };
}
