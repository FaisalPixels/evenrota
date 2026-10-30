import type { Call, ISODate } from '@rota/engine';
import { editCall, removeSlotCalls } from './ops';
import { clearEditorKinds, writeKindOverrides } from './editor';
import type { MonthRecord } from '../../state/types';
import type { ChangeKind } from '../publish/revisions';

export type EditorParityAction =
  | { type: 'replace-holder'; date: ISODate; slotId: string; sourceDoctorId: string; replacementDoctorId: string }
  | { type: 'remove-all'; date: ISODate; slotId: string };

export type EditorParityMonth = MonthRecord & { extra: { source: string } };

export function createEditorParityScenario(): { initial: EditorParityMonth; actions: EditorParityAction[] } {
  const date = '2026-04-01' as ISODate;
  const first = { date, slotId: 'jr', doctorId: 'dr-first', note: { source: 'invented-first' } } as Call;
  const second = {
    date,
    slotId: 'jr',
    doctorId: 'dr-second',
    callBackHours: 3,
    callbackPayload: { actualHours: 2, source: 'invented-callback' },
    opaquePayload: { owner: 'fixture', revision: 7 },
  } as Call;
  const unrelated = {
    date: '2026-04-02' as ISODate,
    slotId: 'jr',
    doctorId: 'dr-peer',
    opaquePayload: { owner: 'unrelated-fixture' },
  } as Call;
  const initial: EditorParityMonth = {
    month: '2026-04',
    draft: [first, second, unrelated],
    pinned: [first, second, unrelated],
    revisions: [],
    pendingKinds: {
      [JSON.stringify([date, 'jr', 'prior-source', 'prior-target'])]: 'swap',
      [JSON.stringify(['2026-04-02', 'jr', 'peer-source', 'peer-target'])]: 'cover',
    },
    extra: { source: 'invented-month-payload' },
  };
  return {
    initial,
    actions: [
      { type: 'replace-holder', date, slotId: 'jr', sourceDoctorId: 'dr-second', replacementDoctorId: 'dr-replacement' },
      { type: 'remove-all', date, slotId: 'jr' },
    ],
  };
}

export function runEditorParityScenarios(edit: typeof editCall = editCall, remove: typeof removeSlotCalls = removeSlotCalls) {
  const scenario = createEditorParityScenario();
  let current = scenario.initial;
  let kinds = new Map<string, ChangeKind>(Object.entries(scenario.initial.pendingKinds ?? {}));
  const states: EditorParityMonth[] = [current];
  for (const action of scenario.actions) {
    if (action.type === 'replace-holder') {
      const next = edit(current, { date: action.date, slotId: action.slotId, doctorId: action.sourceDoctorId }, action.replacementDoctorId);
      kinds = clearEditorKinds(kinds, action, action.sourceDoctorId, action.replacementDoctorId);
      current = writeKindOverrides(next, kinds) as EditorParityMonth;
    } else {
      const next = remove(current, action);
      if (next !== current) kinds = clearEditorKinds(kinds, action);
      current = writeKindOverrides(next, kinds) as EditorParityMonth;
    }
    states.push(current);
  }
  return { ...scenario, states };
}
