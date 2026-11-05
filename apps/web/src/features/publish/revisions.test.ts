import { describe, expect, it } from 'vitest';
import type { Call, ISODate, MonthKey } from '@rota/engine';
import type { MonthRecord } from '../../state/types';
import { affectedDoctors, diffCalls, hasUnpublishedChanges, publish, sameCells, swapCalls } from './revisions';

const MONTH = '2026-04' as MonthKey;

function call(doctorId: string, date: string, slotId = 'jr'): Call {
  return { doctorId, date: date as ISODate, slotId };
}

function monthRecord(parts: Partial<MonthRecord> = {}): MonthRecord {
  return { month: MONTH, draft: [], pinned: [], revisions: [], ...parts };
}

describe('diffCalls', () => {
  it('represents a fill with no `from`, a clear with no `to`, and a replacement with both', () => {
    const before = [call('dr-1', '2026-04-01'), call('dr-2', '2026-04-03')];
    const after = [call('dr-3', '2026-04-01'), call('dr-1', '2026-04-02')];

    const changes = diffCalls(before, after);

    expect(changes).toEqual([
      { date: '2026-04-01', slotId: 'jr', from: 'dr-1', to: 'dr-3', kind: 'assign' }, // replacement
      { date: '2026-04-02', slotId: 'jr', from: undefined, to: 'dr-1', kind: 'assign' }, // fill
      { date: '2026-04-03', slotId: 'jr', from: 'dr-2', to: undefined, kind: 'assign' }, // clear
    ]);
  });

  it('compares order-independently and is deterministic on the same input', () => {
    const before = [call('dr-1', '2026-04-02'), call('dr-2', '2026-04-01')];
    const after = [call('dr-2', '2026-04-01'), call('dr-1', '2026-04-02'), call('dr-3', '2026-04-05', 'er')];

    expect(diffCalls(before, after)).toEqual([{ date: '2026-04-05', slotId: 'er', from: undefined, to: 'dr-3', kind: 'assign' }]);
    expect(diffCalls(before, after)).toEqual(diffCalls([...before].reverse(), [...after].reverse()));
  });

  it('never mutates its inputs', () => {
    const before = [call('dr-1', '2026-04-01')];
    const after = [call('dr-2', '2026-04-01')];
    diffCalls(before, after, 'assign', new Map([['2026-04-01|jr', 'cover' as const]]));
    expect(before).toEqual([call('dr-1', '2026-04-01')]);
    expect(after).toEqual([call('dr-2', '2026-04-01')]);
  });
});

describe('affectedDoctors', () => {
  it('lists unique doctor ids from both sides of every change, in first-appearance order', () => {
    const changes = diffCalls(
      [call('dr-1', '2026-04-01'), call('dr-2', '2026-04-02')],
      [call('dr-2', '2026-04-01'), call('dr-3', '2026-04-02'), call('dr-2', '2026-04-03')],
    );
    expect(affectedDoctors(changes)).toEqual(['dr-1', 'dr-2', 'dr-3']);
  });
});

describe('hasUnpublishedChanges', () => {
  it('is false before publishing and when the Draft equals the latest Revision in any order', () => {
    expect(hasUnpublishedChanges(monthRecord({ draft: [call('dr-1', '2026-04-01')] }))).toBe(false);

    const m = monthRecord({
      draft: [call('dr-2', '2026-04-02'), call('dr-1', '2026-04-01')],
      revisions: [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [call('dr-1', '2026-04-01'), call('dr-2', '2026-04-02')], changes: [] }],
    });
    expect(hasUnpublishedChanges(m)).toBe(false);
  });

  it('is true when the Draft differs from the latest official Calls', () => {
    const m = monthRecord({
      draft: [call('dr-1', '2026-04-01')],
      revisions: [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [call('dr-2', '2026-04-01')], changes: [] }],
    });
    expect(hasUnpublishedChanges(m)).toBe(true);
  });

  it.each([
    ['missing to zero', call('dr-1', '2026-04-01'), { ...call('dr-1', '2026-04-01'), callBackHours: 0 }],
    ['missing to positive', call('dr-1', '2026-04-01'), { ...call('dr-1', '2026-04-01'), callBackHours: 2 }],
    ['positive to different', { ...call('dr-1', '2026-04-01'), callBackHours: 2 }, { ...call('dr-1', '2026-04-01'), callBackHours: 3 }],
    ['positive to missing', { ...call('dr-1', '2026-04-01'), callBackHours: 2 }, call('dr-1', '2026-04-01')],
    ['zero to missing', { ...call('dr-1', '2026-04-01'), callBackHours: 0 }, call('dr-1', '2026-04-01')],
  ] as const)('treats callback-hours change (%s) as unpublished', (_label, official, draft) => {
    const m = monthRecord({
      draft: [draft],
      revisions: [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [official], changes: [] }],
    });

    expect(hasUnpublishedChanges(m)).toBe(true);
  });

  it('keeps editor identity equality and ignores opaque Call metadata for publication', () => {
    const official = { ...call('dr-1', '2026-04-01'), callBackHours: 2, opaque: { version: 1 } } as Call;
    const draft = { ...call('dr-1', '2026-04-01'), callBackHours: 2, opaque: { version: 2 } } as Call;
    const m = monthRecord({
      draft: [draft],
      revisions: [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [official], changes: [] }],
    });

    expect(sameCells([call('dr-1', '2026-04-01')], [{ ...call('dr-1', '2026-04-01'), callBackHours: 2 }])).toBe(true);
    expect(sameCells([official], [draft])).toBe(true);
    expect(hasUnpublishedChanges(m)).toBe(false);
  });

  it('compares unchanged callback-hours Calls in any order', () => {
    const first = { ...call('dr-1', '2026-04-01'), callBackHours: 0 };
    const second = { ...call('dr-2', '2026-04-02'), callBackHours: 4 };
    const m = monthRecord({
      draft: [second, first],
      revisions: [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [first, second], changes: [] }],
    });

    expect(hasUnpublishedChanges(m)).toBe(false);
  });

  it('matches duplicate Calls as a callback-hours-aware multiset', () => {
    const unrecorded = call('dr-1', '2026-04-01');
    const recorded = { ...unrecorded, callBackHours: 0 };
    const unchanged = monthRecord({
      draft: [recorded, unrecorded],
      revisions: [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [unrecorded, recorded], changes: [] }],
    });
    const changedMultiplicity = monthRecord({
      draft: [unrecorded, unrecorded],
      revisions: [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [unrecorded, recorded], changes: [] }],
    });

    expect(hasUnpublishedChanges(unchanged)).toBe(false);
    expect(hasUnpublishedChanges(changedMultiplicity)).toBe(true);
  });
});

describe('publish', () => {
  it('appends Revision 0 with no changes on first publication, clearing Pins and synchronising the Draft', () => {
    const draft = [call('dr-1', '2026-04-01'), call('dr-2', '2026-04-02')];
    const m = monthRecord({ draft, pinned: [call('dr-1', '2026-04-01')] });

    const published = publish(m, '2026-04-03T09:00:00Z', 'April first publish');

    expect(published.revisions).toHaveLength(1);
    expect(published.revisions[0]).toMatchObject({
      number: 0,
      publishedAt: '2026-04-03T09:00:00Z',
      calls: draft,
      changes: [],
      note: 'April first publish',
    });
    expect(published.pinned).toEqual([]);
    expect(published.draft).toEqual(draft);
    // The input record is untouched.
    expect(m.revisions).toHaveLength(0);
    expect(m.pinned).toHaveLength(1);
  });

  it('diffs the next publication against the last Revision’s Calls, clearing Pins and synchronising the Draft', () => {
    const official = [call('dr-1', '2026-04-01'), call('dr-2', '2026-04-02')];
    const m = monthRecord({
      draft: [call('dr-3', '2026-04-01'), call('dr-2', '2026-04-02'), call('dr-1', '2026-04-05')],
      pinned: [call('dr-3', '2026-04-01')],
      revisions: [
        { number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: official, changes: [] },
        // An older, superseded Revision whose Calls must NOT be the diff base.
        { number: 1, publishedAt: '2026-04-02T00:00:00Z', calls: [call('dr-9', '2026-04-09')], changes: [] },
      ],
    });

    const published = publish(m, '2026-04-04T10:00:00Z');

    const revision = published.revisions[2]!;
    expect(revision.number).toBe(2);
    // The base is the LAST Revision's Calls (number 1, dr-9 on 9 April) —
    // not Revision 0's and not some remembered earlier Draft.
    expect(revision.changes).toEqual([
      { date: '2026-04-01', slotId: 'jr', from: undefined, to: 'dr-3', kind: 'assign' },
      { date: '2026-04-02', slotId: 'jr', from: undefined, to: 'dr-2', kind: 'assign' },
      { date: '2026-04-05', slotId: 'jr', from: undefined, to: 'dr-1', kind: 'assign' },
      { date: '2026-04-09', slotId: 'jr', from: 'dr-9', to: undefined, kind: 'assign' },
    ]);
    expect(revision.calls).toEqual(published.draft);
    expect(published.pinned).toEqual([]);
  });

  it('appends callback-hours-only Calls without changing the prior Revision or leaving the Draft dirty', () => {
    const officialCall = call('dr-1', '2026-04-01');
    const changedCall = { ...officialCall, callBackHours: 2.5 };
    const prior = {
      number: 0,
      publishedAt: '2026-04-01T00:00:00Z',
      calls: [officialCall],
      changes: [],
      note: 'Original publication',
    };
    const m = monthRecord({ draft: [changedCall], revisions: [prior] });

    expect(hasUnpublishedChanges(m)).toBe(true);

    const published = publish(m, '2026-04-02T10:00:00Z');

    expect(published.revisions).toHaveLength(2);
    expect(published.revisions[0]).toBe(prior);
    expect(published.revisions[0]).toEqual(prior);
    expect(published.revisions[1]).toMatchObject({
      number: 1,
      calls: [changedCall],
      changes: [],
    });
    expect(published.draft).toEqual([changedCall]);
    expect(hasUnpublishedChanges(published)).toBe(false);
    expect(prior.calls).toEqual([officialCall]);
  });

  it('tags changes with the session kind overrides keyed by date|slotId', () => {
    const m = monthRecord({
      draft: [call('dr-3', '2026-04-01'), call('dr-4', '2026-04-02')],
      revisions: [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [call('dr-1', '2026-04-01'), call('dr-2', '2026-04-02')], changes: [] }],
    });

    const published = publish(m, '2026-04-04T10:00:00Z', undefined, new Map([['2026-04-01|jr', 'cover' as const], ['2026-04-02|jr', 'swap' as const]]));

    expect(published.revisions[1]!.changes).toEqual([
      { date: '2026-04-01', slotId: 'jr', from: 'dr-1', to: 'dr-3', kind: 'cover' },
      { date: '2026-04-02', slotId: 'jr', from: 'dr-2', to: 'dr-4', kind: 'swap' },
    ]);
  });

  it('treats an imported Revision as a valid starting point for the next one', () => {
    const imported = [call('dr-7', '2026-04-01')];
    const m = monthRecord({
      draft: [call('dr-8', '2026-04-01')],
      revisions: [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: imported, changes: [], importedFrom: 'april.xlsx' }],
    });

    const published = publish(m, '2026-04-05T10:00:00Z');

    expect(published.revisions[1]!.number).toBe(1);
    expect(published.revisions[1]!.changes).toEqual([{ date: '2026-04-01', slotId: 'jr', from: 'dr-7', to: 'dr-8', kind: 'assign' }]);
  });

  it('clears the persisted pending kinds on publish, and a record without any serialises exactly as before (plan 206y step 13)', () => {
    const m = monthRecord({
      draft: [call('dr-3', '2026-04-01')],
      revisions: [{ number: 0, publishedAt: '2026-04-01T00:00:00Z', calls: [call('dr-1', '2026-04-01')], changes: [] }],
    });
    expect(JSON.stringify(m)).not.toContain('pendingKinds');

    const withKinds = { ...m, pendingKinds: { '2026-04-01|jr': 'swap' as const } };
    const published = publish(withKinds, '2026-04-04T10:00:00Z', undefined, new Map([['2026-04-01|jr', 'swap']]));
    expect(published.revisions[1]!.changes[0]!.kind).toBe('swap');
    expect('pendingKinds' in published).toBe(false);
    expect(JSON.stringify(published)).not.toContain('pendingKinds');
  });
});

describe('swapCalls', () => {
  it('exchanges the doctors of two Calls on different dates and Slots without mutating the input', () => {
    const calls = [call('dr-1', '2026-04-01'), call('dr-2', '2026-04-02', 'er'), call('dr-3', '2026-04-03')];

    const swapped = swapCalls(calls, { date: '2026-04-01' as ISODate, slotId: 'jr' }, { date: '2026-04-02' as ISODate, slotId: 'er' });

    expect(swapped).toEqual([call('dr-2', '2026-04-01'), call('dr-1', '2026-04-02', 'er'), call('dr-3', '2026-04-03')]);
    expect(calls).toEqual([call('dr-1', '2026-04-01'), call('dr-2', '2026-04-02', 'er'), call('dr-3', '2026-04-03')]);
  });

  it('is a no-op for the same cell and throws a clear error for an empty cell', () => {
    const calls = [call('dr-1', '2026-04-01')];
    const cell = { date: '2026-04-01' as ISODate, slotId: 'jr' };

    expect(swapCalls(calls, cell, cell)).toEqual(calls);
    expect(() => swapCalls(calls, cell, { date: '2026-04-02' as ISODate, slotId: 'jr' })).toThrow(/2026-04-02\|jr/);
  });
});

describe('team revisions', () => {
  it('sees a second-holder replacement and preserves unchanged teammates', () => {
    const a = call('a', '2026-04-01');
    const b = call('b', '2026-04-01');
    const c = call('c', '2026-04-01');
    expect(diffCalls([a, b], [c, a])).toEqual([{ date: a.date, slotId: a.slotId, from: 'b', to: 'c', kind: 'assign' }]);
    expect(diffCalls([a, b], [b, a])).toEqual([]);
  });
  it('refuses an ambiguous swap instead of moving every teammate', () => {
    const calls = [call('a', '2026-04-01'), call('b', '2026-04-01'), call('c', '2026-04-02')];
    expect(() => swapCalls(calls, { date: calls[0]!.date, slotId: 'jr' }, { date: calls[2]!.date, slotId: 'jr' })).toThrow();
  });
});
