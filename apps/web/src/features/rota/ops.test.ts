import { describe, expect, it } from 'vitest';
import type { Call } from '@rota/engine';
import type { MonthRecord } from '../../state/types';
import { applyDraftCalls, editCall, swapIndividualCalls, toggleCallPin, transitionKey } from './ops';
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
  it('intersects Pins by full identity and toggles only the selected Pin', () => {
    expect(applyDraftCalls(m, [b, c]).pinned).toEqual([b, c]);
    expect(toggleCallPin(m, a).pinned).toEqual([b, c]);
  });
  it('swaps exactly two Calls, preserving teammates', () => {
    expect(swapIndividualCalls(m.draft, a, c)).toEqual([{ ...a, doctorId: 'c' }, b, { ...c, doctorId: 'a' }]);
    expect(swapIndividualCalls(m.draft, a, b)).toEqual(m.draft);
  });
  it('encodes transition identity without delimiter collisions', () => {
    expect(transitionKey({ ...a, from: 'a|b', to: 'c' })).not.toBe(transitionKey({ ...a, from: 'a', to: 'b|c' }));
  });
});
