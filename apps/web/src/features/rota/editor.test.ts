import { describe, expect, it } from 'vitest';
import type { Call, RuleBreak } from '@rota/engine';
import type { MonthRecord } from '../../state/types';
import { editCall, removeSlotCalls, swapIndividualCalls } from './ops';
import { ordinaryNewBreaks, sortForCover, swapNewBreaks, clearEditorKinds, clearGeneratedKinds, snapshotEditorState, restoreEditorSnapshot, commitSwapEditor, captureProposalState, sameProposalState } from './editor';
import { runEditorParityScenarios } from './editor-parity.shared';

const month = (draft: Call[], pinned: Call[] = draft) => ({ month: '2026-04', draft, pinned, revisions: [], unknown: { keep: true } } as MonthRecord & { unknown: { keep: boolean } });
const call = (doctorId: string, date = '2026-04-01', slotId = 'jr') => ({ doctorId, date, slotId, callBackHours: 3, metadata: { invented: true } } as Call);

describe('shared editor operations', () => {
  it('removes every holder and Pin atomically, preserves peers and unknown month fields, and returns the same state for a no-op', () => {
    const target = call('target');
    const peer = call('peer', '2026-04-02');
    const record = month([target, peer], [target, peer]);
    const next = removeSlotCalls(record, { date: target.date, slotId: target.slotId });
    expect(next).not.toBe(record);
    expect(next.draft).toEqual([peer]);
    expect(next.pinned).toEqual([peer]);
    expect((next as MonthRecord & { unknown: { keep: boolean } }).unknown).toEqual({ keep: true });
    expect(removeSlotCalls(next, { date: target.date, slotId: target.slotId })).toBe(next);
  });

  it('preserves opaque metadata when replacing a Doctor', () => {
    const old = call('old');
    const next = editCall(month([old], []), { date: old.date, slotId: old.slotId, doctorId: old.doctorId }, 'new');
    expect(next.draft[0]).toMatchObject({ doctorId: 'new' });
    expect(next.draft[0]).toHaveProperty('metadata');
    expect(next.pinned[0]).toMatchObject({ doctorId: 'new', metadata: { invented: true } });
  });

  it('changes the identified second holder while preserving other holders and their metadata', () => {
    const first = call('first');
    const second = call('second');
    const peer = call('peer', '2026-04-02');
    const next = editCall(month([first, second, peer], [first, second]), { date: second.date, slotId: second.slotId, doctorId: second.doctorId }, 'replacement');
    expect(next.draft.map((item) => item.doctorId)).toEqual(['first', 'peer', 'replacement']);
    expect(next.draft[1]).toBe(peer);
    expect(next.draft[2]).toMatchObject({ metadata: { invented: true } });
    expect(next.draft[2]).not.toHaveProperty('callBackHours');
    expect(next.pinned[1]).not.toHaveProperty('callBackHours');
    expect(next.pinned.map((item) => item.doctorId)).toEqual(['first', 'replacement']);
  });

  it('keeps the ordinary and Swap break policies distinct', () => {
    const before = [{ ruleId: 'callGap', strength: 'strict', cost: 1, dates: ['2026-04-01'], slotIds: ['jr'], message: 'same' }] as unknown as RuleBreak[];
    const strengthChanged = [{ ...before[0]!, strength: 'soft' }] as RuleBreak[];
    const slotChanged = [{ ...before[0]!, slotIds: ['senior'] }] as RuleBreak[];
    expect(ordinaryNewBreaks(before, strengthChanged)).toHaveLength(1);
    expect(swapNewBreaks(before, strengthChanged)).toHaveLength(0);
    expect(ordinaryNewBreaks(before, slotChanged)).toHaveLength(1);
    expect(swapNewBreaks(before, slotChanged)).toHaveLength(0);
  });

  it('sorts cover candidates by zero-fallback fairness, name, then id', () => {
    expect(sortForCover([
      { doctorId: 'b', doctorName: 'Same', status: 'free', fairnessTotal: 0 },
      { doctorId: 'a', doctorName: 'Same', status: 'free' },
      { doctorId: 'z', doctorName: 'First', status: 'free', fairnessTotal: 2 },
      { doctorId: 'n', doctorName: 'No fairness', status: 'free' },
    ]).map((candidate) => candidate.doctorId)).toEqual(['n', 'a', 'b', 'z']);
  });

  it('restores Draft, Pins and kinds without mutating the snapshot', () => {
    const target = call('target');
    const original = month([target], [target]);
    const snapshot = snapshotEditorState(original, new Map([['2026-04-01|jr', 'swap']]));
    const restored = restoreEditorSnapshot({ ...original, draft: [], pinned: [], pendingKinds: { stale: 'cover' } }, snapshot);
    expect(restored.draft).toEqual([target]);
    expect(restored.pinned).toEqual([target]);
    expect(restored.pendingKinds).toEqual({ '2026-04-01|jr': 'swap' });
    expect(clearEditorKinds(new Map([['2026-04-01|jr', 'swap'], ['2026-04-02|jr', 'cover']]), { date: '2026-04-01', slotId: 'jr' })).toEqual(new Map([['2026-04-02|jr', 'cover']]));
  });

  it('clears generated transition kinds from the inclusive boundary while retaining earlier kinds', () => {
    const before = JSON.stringify(['2026-04-01', 'jr', 'old', 'new']);
    const boundary = JSON.stringify(['2026-04-02', 'jr', 'old', 'new']);
    const kinds = new Map([[before, 'swap'], [boundary, 'cover'], ['2026-04-03|jr', 'assign']] as const);
    expect(clearGeneratedKinds(kinds, '2026-04-02')).toEqual(new Map([[before, 'swap']]));
  });

  it('runs the reusable two-holder replacement and remove-all scenario through pure web operations', () => {
    const result = runEditorParityScenarios(editCall, removeSlotCalls);
    expect(result.states[1]!.draft.map((item) => item.doctorId)).toEqual(['dr-first', 'dr-peer', 'dr-replacement']);
    expect(result.states[1]!.draft[2]).toMatchObject({
      callbackPayload: { actualHours: 2, source: 'invented-callback' },
      opaquePayload: { owner: 'fixture', revision: 7 },
    });
    expect(result.states[1]!.draft[2]).not.toHaveProperty('callBackHours');
    expect(result.states[1]!.pinned[2]).not.toHaveProperty('callBackHours');
    expect(result.states[2]!.draft).toEqual([result.initial.draft[2]]);
    expect(result.states[2]!.pinned).toEqual([result.initial.pinned[2]]);
    expect(result.states[2]!.pendingKinds).toEqual({
      [JSON.stringify(['2026-04-02', 'jr', 'peer-source', 'peer-target'])]: 'cover',
    });
    expect(result.states[2]!.extra).toEqual(result.initial.extra);
  });

  it('compares canonical unordered proposal content and detects metadata edits', () => {
    const first = { ...call('first'), metadata: { z: 2, a: 1 } } as Call;
    const second = { ...call('second'), metadata: { label: 'second' } } as Call;
    const checked = captureProposalState({ month: '2026-04', options: { z: 2, a: 1 } }, [first, second], [first]);
    const equivalent = captureProposalState(
      { options: { a: 1, z: 2 }, month: '2026-04' },
      [{ ...second, metadata: { label: 'second' } } as Call, { ...first, metadata: { a: 1, z: 2 } } as Call],
      [{ ...first, metadata: { z: 2, a: 1 } } as Call],
    );
    expect(sameProposalState(checked, equivalent)).toBe(true);

    const changedCall = captureProposalState(
      { month: '2026-04', options: { z: 2, a: 1 } },
      [{ ...first, metadata: { z: 9, a: 1 } } as Call, second],
      [first],
    );
    const changedPin = captureProposalState(
      { month: '2026-04', options: { z: 2, a: 1 } },
      [first, second],
      [{ ...first, metadata: { z: 2, a: 9 } } as Call],
    );
    expect(sameProposalState(checked, changedCall)).toBe(false);
    expect(sameProposalState(checked, changedPin)).toBe(false);
  });

  it('pins both resulting team Swap Calls while retaining an unpinned peer and call order', () => {
    const a = call('a');
    const aPeer = call('a-peer');
    const b = call('b', '2026-04-02');
    const original = month([a, aPeer, b], []);
    const cells = [
      { date: a.date as Call['date'], slotId: a.slotId, doctorId: a.doctorId },
      { date: b.date as Call['date'], slotId: b.slotId, doctorId: b.doctorId },
    ];
    const swapped = swapIndividualCalls(original.draft, cells[0]!, cells[1]!);
    const result = commitSwapEditor(original, swapped, cells, new Map(), () => 2)!;
    expect(result.month.draft).toEqual(swapped);
    expect(result.month.draft.map((item) => item.doctorId)).toEqual(['b', 'a-peer', 'a']);
    expect(result.month.pinned.map((item) => item.doctorId)).toEqual(['b', 'a']);
  });
  it.each([1, 2])('clears Swap hours in Calls and Pins and restores them exactly on Undo (count %i)', (count) => {
    const first = call('a');
    const second = { ...call('b', '2026-04-02'), callBackHours: 0 };
    const peer = call('peer', '2026-04-03');
    const original = month([first, second, peer]);
    const before = structuredClone(original);
    const kinds = new Map([['2026-04-03|jr', 'cover']] as const);
    const snapshot = snapshotEditorState(original, kinds);
    const cells = [first, second].map(({ date, slotId, doctorId }) => ({
      date, slotId, ...(count > 1 ? { doctorId } : {}),
    }));
    const swapped = swapIndividualCalls(original.draft, cells[0]!, cells[1]!);
    const result = commitSwapEditor(original, swapped, cells, kinds, () => count)!;
    for (const records of [result.month.draft, result.month.pinned]) {
      for (const record of records.filter(item => item.date !== peer.date)) {
        expect(record).not.toHaveProperty('callBackHours');
        expect(record).toHaveProperty('metadata', { invented: true });
      }
      expect(records.find(item => item.doctorId === 'peer')).toEqual(peer);
    }
    expect(restoreEditorSnapshot(result.month, snapshot)).toEqual({ ...before, pendingKinds: Object.fromEntries(kinds) });
    expect(original).toEqual(before);
  });
});
