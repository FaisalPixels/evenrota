import { describe, expect, it } from 'vitest';
import type { Call, GenerateResult, MonthInput } from '@rota/engine';
import type { DepartmentRecord, MonthRecord } from '../../state/types';
import { commitGeneration, prepareGeneration } from './generation';

const input = { departmentId: 'invented', month: '2026-04', dates: [], slots: [], doctors: [], leaves: [], requests: [], preferences: [], history: [], openingBalance: [] } as unknown as MonthInput;
const call = (doctorId: string, date = '2026-04-01'): Call => ({ doctorId, date, slotId: 'jr' });
const result: GenerateResult = { status: 'optimal', calls: [call('new')], breaks: [], empty: [], fairness: [], strictCost: 0, softCost: 0, stages: [], warnings: [] };

function record(draft: Call[] = [call('old')], pinned: Call[] = [], revisions: MonthRecord['revisions'] = []): DepartmentRecord {
  return {
    department: { id: 'dept' },
    months: { '2026-04': { month: '2026-04', draft, pinned, revisions } },
  } as unknown as DepartmentRecord;
}

describe('generation policy', () => {
  it('prepares full and inclusive partial generations with injected seeds', () => {
    const plan = prepareGeneration({ input, draft: [call('old')], pinned: [call('pin')], revisions: 2, seed: 7, from: '2026-04-02' });
    expect(plan.input.options?.seed).toBe(7);
    expect(plan.input.keep).toEqual([call('old')]);
    expect(plan.input.regenerateFrom).toBe('2026-04-02');
    expect(plan.base.revisions).toBe(2);
  });

  it('applies only a current successful result and writes the injected clock', () => {
    const plan = prepareGeneration({ input, draft: [call('old')], pinned: [], revisions: 0, seed: 7 });
    const decision = commitGeneration({ record: record(), month: '2026-04', plan, result, now: '2026-04-01T00:00:00Z', currentInputFingerprint: plan.base.inputFingerprint });
    expect(decision.outcome).toBe('applied');
    if (decision.outcome === 'applied') expect(decision.month.lastGeneration?.at).toBe('2026-04-01T00:00:00Z');
  });

  it.each([undefined, '2026-04-02'])('retains exact-identity Call metadata during generation from %s', from => {
    const kept = { ...call('old'), callBackHours: 3, metadata: { nested: ['keep', 42] } };
    const zero = { ...call('peer', '2026-04-02'), callBackHours: 0, note: 'keep zero' };
    const pinOnly = { ...call('pin', '2026-04-03'), callBackHours: 1, note: 'only in Pins' };
    const current = record([kept, zero], [kept, pinOnly]);
    const original = structuredClone(current);
    const output = { ...result, calls: [call('peer', '2026-04-02'), call('old'), call('pin', '2026-04-03')] };
    const originalOutput = structuredClone(output);
    const plan = prepareGeneration({ input, draft: current.months['2026-04']!.draft,
      pinned: current.months['2026-04']!.pinned, revisions: 0, seed: 7, from });
    const decision = commitGeneration({ record: current, month: '2026-04', plan, result: output,
      now: '2026-04-15T10:00:00Z', currentInputFingerprint: plan.base.inputFingerprint });
    expect(decision.outcome).toBe('applied');
    if (decision.outcome !== 'applied') throw new Error('Expected generation commit');
    expect(decision.month.draft).toEqual([zero, kept, pinOnly]);
    expect(decision.month.pinned).toEqual([kept, pinOnly]);
    expect(current).toEqual(original);
    expect(output).toEqual(originalOutput);
  });

  it.each([
    call('replacement'),
    call('old', '2026-04-02'),
    { ...call('old'), slotId: 'other' },
  ])('never transfers actual-work metadata to a different Call identity %j', replacement => {
    const prior = { ...call('old'), callBackHours: 3, metadata: { owner: 'old' } };
    const current = record([prior], [prior]);
    const plan = prepareGeneration({ input, draft: [prior], pinned: [prior], revisions: 0, seed: 7 });
    const output = { ...result, calls: [replacement] };
    const decision = commitGeneration({ record: current, month: '2026-04', plan, result: output, now: 'now',
      currentInputFingerprint: plan.base.inputFingerprint });
    expect(decision.outcome).toBe('applied');
    if (decision.outcome !== 'applied') throw new Error('Expected generation commit');
    expect(decision.month.draft).toEqual([replacement]);
    expect(decision.month.draft[0]).not.toHaveProperty('callBackHours');
    expect(decision.month.draft[0]).not.toHaveProperty('metadata');
  });

  it.each([undefined, '2026-04-02'])('atomically clears generated kinds from %s without mutating the source', (from) => {
    const current = record();
    const before = JSON.stringify(['2026-04-01', 'jr', 'old', 'new']);
    const boundary = JSON.stringify(['2026-04-02', 'jr', 'old', 'new']);
    const pendingKinds = { [before]: 'swap', [boundary]: 'cover', '2026-04-03|jr': 'swap' } as const;
    current.months['2026-04']!.pendingKinds = pendingKinds;
    const plan = prepareGeneration({ input, draft: [call('old')], pinned: [], revisions: 0, seed: 7, from });
    const decision = commitGeneration({ record: current, month: '2026-04', plan, result, now: 'now', currentInputFingerprint: plan.base.inputFingerprint });
    expect(decision.outcome).toBe('applied');
    if (decision.outcome === 'applied') {
      expect(decision.month.draft).toEqual(result.calls);
      expect(decision.month.pendingKinds).toEqual(from ? { [before]: 'swap' } : undefined);
    }
    expect(current.months['2026-04']!.pendingKinds).toEqual(pendingKinds);
  });

  it('refuses a result when the same referenced Draft Call changes callback metadata after preparation', () => {
    const original = { ...call('old'), callBackHours: 2 } as Call;
    const draft = [original];
    const pinned = [call('pin')];
    const current = record(draft, pinned);
    const plan = prepareGeneration({ input, draft, pinned, revisions: 0, seed: 7 });
    Object.assign(original, { callBackHours: 9 });
    const decision = commitGeneration({ record: current, month: '2026-04', plan, result, now: 'now', currentInputFingerprint: plan.base.inputFingerprint });
    expect(decision.outcome).toBe('draft-changed');
    expect([original.date, original.slotId, original.doctorId]).toEqual(['2026-04-01', 'jr', 'old']);
    expect(current.months['2026-04']!.draft).toBe(draft);
    expect(current.months['2026-04']!.lastGeneration).toBeUndefined();
  });

  it('refuses a result when the same referenced Pin changes metadata after preparation', () => {
    const draft = [call('old')];
    const pinnedCall = { ...call('pin'), pinPayload: { revision: 1 } } as Call;
    const pinned = [pinnedCall];
    const current = record(draft, pinned);
    const plan = prepareGeneration({ input, draft, pinned, revisions: 0, seed: 7 });
    Object.assign(pinnedCall, { pinPayload: { revision: 2 } });
    const decision = commitGeneration({ record: current, month: '2026-04', plan, result, now: 'now', currentInputFingerprint: plan.base.inputFingerprint });
    expect(decision.outcome).toBe('draft-changed');
    expect([pinnedCall.date, pinnedCall.slotId, pinnedCall.doctorId]).toEqual(['2026-04-01', 'jr', 'pin']);
    expect(current.months['2026-04']!.pinned).toBe(pinned);
    expect(current.months['2026-04']!.lastGeneration).toBeUndefined();
  });

  it.each([
    ['failed', { result: { ...result, status: 'failed' as const } }],
    ['cancelled', { cancelled: true }],
    ['draft-changed', { record: record([call('changed')]) }],
    ['pin-changed', { record: record([call('old')], [call('pin')]) }],
    ['revision-changed', { record: record([call('old')], [], [{ number: 0, publishedAt: 'now', calls: [], changes: [] }]) }],
    ['stale-input', { currentInputFingerprint: 'changed' }],
  ])('does not write for %s', (_name, overrides) => {
    const plan = prepareGeneration({ input, draft: [call('old')], pinned: [], revisions: 0, seed: 7 });
    const decision = commitGeneration({ record: record(), month: '2026-04', plan, result, now: 'now', currentInputFingerprint: plan.base.inputFingerprint, ...overrides } as never);
    expect(decision.outcome).not.toBe('applied');
  });
});
