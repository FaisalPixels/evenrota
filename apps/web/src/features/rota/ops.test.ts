import { describe, expect, it } from 'vitest';
import type { Call } from '@rota/engine';
import type { MonthRecord } from '../../state/types';
import { applyDraftCalls, editCall, setCallBackHours, swapIndividualCalls, toggleCallPin, transitionKey, CallBackError, CallEditError } from './ops';
const a: Call = { doctorId: 'a', date: '2026-04-01', slotId: 's' };
const b: Call = { ...a, doctorId: 'b' };
const c: Call = { ...a, doctorId: 'c', date: '2026-04-02' };
const m: MonthRecord = { month: '2026-04', draft: [a, b, c], pinned: [a, b, c], revisions: [] };
describe('individual Call operations', () => {
  it('replaces/removes one holder and preserves teammates and their Pins', () => {
    const next = editCall(m, a, 'd', 3);
    expect(next.draft).toEqual([b, c, { ...a, doctorId: 'd' }]);
    expect(next.pinned).toEqual(next.draft);
    expect(editCall(m, a, null, 3).draft).toEqual([b, c]);
    expect(m.draft).toEqual([a, b, c]);
  });
  it('adds only a vacancy, refuses duplicates/capacity/ambiguous or stale sources', () => {
    expect(editCall(m, a, 'd', 3, 'add').draft).toHaveLength(4);
    expect(() => editCall(m, a, 'd', 2, 'add')).toThrow('capacity');
    expect(() => editCall(m, a, 'b', 3)).toThrow('duplicate');
    expect(() => editCall(m, { date: a.date, slotId: a.slotId }, null, 3)).toThrow('ambiguous');
    expect(() => editCall(m, { ...a, doctorId: 'gone' }, 'd', 3)).toThrow('missing');
  });
  it.each([0, 3.5])('does not transfer %s recorded Call-back hours to a replacement Doctor', (hours) => {
    const recorded = setCallBackHours(m, a, hours, 24);
    const sameDoctor = editCall(recorded, a, a.doctorId, 3);
    expect(sameDoctor.draft.at(-1)).toHaveProperty('callBackHours', hours);
    expect(sameDoctor.pinned.at(-1)).toHaveProperty('callBackHours', hours);
    const replacement = editCall(recorded, a, 'd', 3);
    expect(replacement.draft.at(-1)).toEqual({ ...a, doctorId: 'd' });
    expect(replacement.pinned.at(-1)).toEqual({ ...a, doctorId: 'd' });
    expect(replacement.draft.slice(0, 2)).toEqual([b, c]);
    expect(replacement.pinned.slice(0, 2)).toEqual([b, c]);
    expect(recorded.draft[0]).toHaveProperty('callBackHours', hours);
    expect(recorded.pinned[0]).toHaveProperty('callBackHours', hours);
  });
  it('intersects Pins by full identity and toggles only the selected Pin', () => {
    expect(applyDraftCalls(m, [b, c]).pinned).toEqual([b, c]);
    expect(toggleCallPin(m, a).pinned).toEqual([b, c]);
  });
  it('keeps exact-identity recorded data when applying an explanation, never transferring it to a replacement', () => {
    const retained = { ...a, callBackHours: 2, metadata: { source: 'invented' } };
    const current = { ...m, draft: [retained, c], pinned: [retained, c] };
    const before = structuredClone(current);
    expect(applyDraftCalls(current, [a, b]).draft).toEqual([retained, b]);
    expect(applyDraftCalls(current, [b]).draft).toEqual([b]);
    expect(applyDraftCalls(current, [{ ...a, callBackHours: 0 }]).draft).toEqual([{ ...retained, callBackHours: 0 }]);
    expect(current).toEqual(before);
  });
  it('swaps exactly two Calls, preserving teammates', () => {
    expect(swapIndividualCalls(m.draft, a, c)).toEqual([{ ...a, doctorId: 'c' }, b, { ...c, doctorId: 'a' }]);
    expect(swapIndividualCalls(m.draft, a, b)).toEqual(m.draft);
  });
  it('clears recorded hours only when Swap changes the Doctor', () => {
    const first = { ...a, callBackHours: 3, metadata: { source: 'invented-a' } };
    const second = { ...c, callBackHours: 0, metadata: { source: 'invented-c' } };
    const calls = [first, b, second];
    const before = structuredClone(calls);
    const swapped = swapIndividualCalls(calls, first, second);
    expect(swapped).toEqual([
      { ...a, doctorId: c.doctorId, metadata: first.metadata },
      b,
      { ...c, doctorId: a.doctorId, metadata: second.metadata },
    ]);
    expect(swapped[1]).toBe(b);
    expect(swapIndividualCalls(calls, first, b)).toEqual(before);
    const sameDoctor = { ...second, doctorId: first.doctorId };
    expect(swapIndividualCalls([first, sameDoctor], first, sameDoctor)).toEqual([first, sameDoctor]);
    expect(calls).toEqual(before);
  });
  it('encodes transition identity without delimiter collisions', () => {
    expect(transitionKey({ ...a, from: 'a|b', to: 'c' })).not.toBe(transitionKey({ ...a, from: 'a', to: 'b|c' }));
  });
});

describe('setCallBackHours (plan 220b: data only, never duty accounting)', () => {
  const m = (): MonthRecord => ({ month: '2026-05', draft: [{ date: '2026-05-02', slotId: 's1', doctorId: 'd1' }], pinned: [{ date: '2026-05-02', slotId: 's1', doctorId: 'd1' }], revisions: [] });
  const cell = { date: '2026-05-02', slotId: 's1' } as const;

  it('records hours on the draft and the pin, and clearing removes the key', () => {
    const set = setCallBackHours(m(), cell, 3.5, 24);
    expect(set.draft[0]!.callBackHours).toBe(3.5);
    expect(set.pinned[0]!.callBackHours).toBe(3.5);
    expect(JSON.stringify(set.draft[0])).toBe('{"date":"2026-05-02","slotId":"s1","doctorId":"d1","callBackHours":3.5}');
    const cleared = setCallBackHours(set, cell, null, 24);
    expect(cleared.draft[0]!.callBackHours).toBeUndefined();
    expect(JSON.stringify(cleared.draft[0])).toBe('{"date":"2026-05-02","slotId":"s1","doctorId":"d1"}');
  });

  it('refuses negative, non-finite and over-availability values with nothing written', () => {
    for (const value of [-1, Number.NaN, Number.POSITIVE_INFINITY, 25]) {
      expect(() => setCallBackHours(m(), cell, value, 24)).toThrow(CallBackError);
    }
    const before = m();
    expect(setCallBackHours(before, cell, 0, 24).draft[0]!.callBackHours).toBe(0);
    expect(() => setCallBackHours(before, { date: '2026-05-02', slotId: 's-none' }, 1, 24)).toThrow(CallEditError);
  });
});
