import type { Call, GenerateInput, GenerateResult, ISODate, MonthInput, MonthKey } from '@rota/engine';
import { sameCells } from '../publish/revisions';
import { emptyMonth } from '../../state/factory';
import { isPublished } from '../../state/selectors';
import type { DepartmentRecord, MonthRecord } from '../../state/types';
import { clearGeneratedKinds, writeKindOverrides } from './editor';

export interface GenerationBase {
  draft: Call[];
  pinned: Call[];
  revisions: number;
  inputFingerprint: string;
}

export interface GenerationPlan {
  input: GenerateInput;
  seed: number;
  from?: ISODate;
  base: GenerationBase;
}

export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>).filter(([, item]) => item !== undefined);
  entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`;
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
}): GenerationPlan {
  const input: GenerateInput = { ...args.input, pinned: args.pinned, options: { seed: args.seed } };
  if (args.from) {
    input.keep = args.draft;
    input.regenerateFrom = args.from;
  }
  return { input, seed: args.seed, from: args.from, base: { draft: args.draft, pinned: args.pinned, revisions: args.revisions, inputFingerprint: inputFingerprint(args.input) } };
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
  if (!sameCells(current.draft, args.plan.base.draft) || !sameCells(current.pinned, args.plan.base.pinned)) return { outcome: 'draft-changed' };
  if (args.currentInputFingerprint !== args.plan.base.inputFingerprint) return { outcome: 'inputs-changed' };
  if (!args.plan.from && isPublished(current)) return { outcome: 'published' };
  const kinds = clearGeneratedKinds(new Map(Object.entries(current.pendingKinds ?? {})), args.plan.from);
  return {
    outcome: 'applied',
    month: writeKindOverrides({
      ...current, draft: args.result.calls, lastGeneration: { at: args.now, seed: args.plan.seed, status: args.result.status, stages: args.result.stages },
    }, kinds),
  };
}
