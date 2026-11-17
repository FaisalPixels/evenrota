import type { Call, GenerateInput, GenerateOptions, GenerateResult, ISODate, MonthInput, MonthKey } from '@rota/engine';
import { addDays, monthDates, monthOf } from '@rota/engine';
import { emptyMonth } from '../../state/factory';
import { isPublished, latestCalls, monthInput } from '../../state/selectors';
import type { DepartmentRecord, MonthRecord } from '../../state/types';
import { canonicalJson, callContentFingerprint, clearGeneratedKinds, writeKindOverrides } from './editor';
import { callKey } from './ops';

export { canonicalJson };

export function generationInput(record: DepartmentRecord, month: MonthKey): GenerateInput {
  const input = monthInput(record, month);
  const next = monthOf(addDays(monthDates(month).at(-1)!, 1));
  const nextRecord = record.months[next];
  const calls = latestCalls(nextRecord);
  return { ...input, followingMonth: { month: next, calls, published: isPublished(nextRecord) } };
}

export interface GenerationBase {
  draft: Call[];
  pinned: Call[];
  draftFingerprint: string;
  pinnedFingerprint: string;
  revisions: number;
  inputFingerprint: string;
}

export interface GenerationPlan {
  input: GenerateInput;
  seed: number;
  from?: ISODate;
  base: GenerationBase;
}

export function inputFingerprint(input: MonthInput): string {
  return canonicalJson(input);
}

export function prepareGeneration(args: {
  input: MonthInput;
  draft: Call[];
  pinned: Call[];
  revisions: number;
  seed: number;
  from?: ISODate;
  options?: Omit<GenerateOptions, 'seed'>;
}): GenerationPlan {
  const input: GenerateInput = { ...args.input, pinned: args.pinned, options: { ...args.options, seed: args.seed } };
  if (args.from) {
    input.keep = args.draft;
    input.regenerateFrom = args.from;
  }
  return {
    input,
    seed: args.seed,
    from: args.from,
    base: {
      draft: args.draft,
      pinned: args.pinned,
      draftFingerprint: callContentFingerprint(args.draft),
      pinnedFingerprint: callContentFingerprint(args.pinned),
      revisions: args.revisions,
      inputFingerprint: inputFingerprint(args.input),
    },
  };
}

export type GenerationCommit =
  | { outcome: 'applied'; month: MonthRecord }
  | { outcome: 'failed' | 'cancelled' | 'not-shown' | 'draft-changed' | 'inputs-changed' | 'published' };

export function commitGeneration(args: {
  record: DepartmentRecord | null | undefined;
  month: string;
  plan: GenerationPlan;
  result?: GenerateResult;
  now: string;
  cancelled?: boolean;
  currentInputFingerprint: string;
}): GenerationCommit {
  if (args.cancelled) return { outcome: 'cancelled' };
  if (!args.result || args.result.status === 'failed') return { outcome: 'failed' };
  if (!args.record) return { outcome: 'not-shown' };
  const current = args.record.months[args.month as MonthKey] ?? emptyMonth(args.month as MonthKey);
  if (current.revisions.length !== args.plan.base.revisions) return { outcome: 'published' };
  if (
    callContentFingerprint(current.draft) !== args.plan.base.draftFingerprint ||
    callContentFingerprint(current.pinned) !== args.plan.base.pinnedFingerprint
  ) return { outcome: 'draft-changed' };
  if (args.currentInputFingerprint !== args.plan.base.inputFingerprint) return { outcome: 'inputs-changed' };
  if (!args.plan.from && isPublished(current)) return { outcome: 'published' };
  const kinds = clearGeneratedKinds(new Map(Object.entries(current.pendingKinds ?? {})), args.plan.from);
  const previousCalls = new Map([...current.pinned, ...current.draft].map(call => [callKey(call), call]));
  const calls = args.result.calls.map(call => ({ ...previousCalls.get(callKey(call)), ...call }));
  return {
    outcome: 'applied',
    month: writeKindOverrides({
      ...current, draft: calls, lastGeneration: { at: args.now, seed: args.plan.seed, status: args.result.status, stages: args.result.stages },
    }, kinds),
  };
}
