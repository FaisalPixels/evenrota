/** File-scoped, reviewed conventions. No built-in D/E/N/OFF/leave interpretation. */
import type { Call, ISODate, Slot } from '@rota/engine';
import { asciiDigits } from '../names';
import type { ParsedPersonGrid } from './personGrid';

export type CodeMeaning =
  | { kind: 'slot'; slotId: string }
  | { kind: 'slot'; newSlot: Pick<Slot, 'name' | 'code' | 'hours' | 'count'> }
  | { kind: 'leave'; type: string }
  | { kind: 'off' }
  | { kind: 'unknown' };
export type BlankMeaning = Extract<CodeMeaning, { kind: 'leave' | 'off' | 'unknown' }>;
export interface CodeConventions {
  tokens: { token: string; meaning: CodeMeaning }[];
  /** Must be reviewed afresh for each file, even when token mappings are remembered. */
  blank: BlankMeaning;
}
/** What a confirmed review remembers for a token: a Slot by its id, a Leave type, or off. */
export type RememberedCodeMeaning = Extract<CodeMeaning, { kind: 'leave' | 'off' }> | { kind: 'slot'; slotId: string };
export interface TokenSplitConvention { plus?: boolean; comma?: boolean }

export function codeTokenKey(token: string): string {
  return asciiDigits(token.trim()).toLowerCase();
}

/** 215b transport grammar: spaced slash or newline. Extra delimiters require a reviewed opt-in (T). */
export function splitCodeCell(value: string, split: TokenSplitConvention = {}): string[] {
  let parts = value.split(/\s+\/\s+|\r?\n/);
  if (split.plus) parts = parts.flatMap(p => p.split('+'));
  if (split.comma) parts = parts.flatMap(p => p.split(','));
  const tokens = parts.map(p => p.trim()).filter(Boolean);
  return tokens.length ? tokens : [''];
}

function sameMeaning(a: CodeMeaning, b: CodeMeaning): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'slot' && b.kind === 'slot') {
    if ('slotId' in a && 'slotId' in b) return a.slotId === b.slotId;
    if ('newSlot' in a && 'newSlot' in b) {
      // Reviewed new-Slot choices are structured values; property insertion order is immaterial.
      const sorted = (x: unknown): unknown => Array.isArray(x) ? x.map(sorted) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).sort(([k],[l]) => k.localeCompare(l)).map(([k,v]) => [k,sorted(v)])) : x;
      return JSON.stringify(sorted(a.newSlot)) === JSON.stringify(sorted(b.newSlot));
    }
    return false;
  }
  return a.kind !== 'leave' || (b.kind === 'leave' && a.type === b.type);
}

export function resolveCodeMeaning(token: string, conventions: CodeConventions): CodeMeaning {
  if (!token.trim()) return conventions.blank.kind === 'leave' && !conventions.blank.type.trim() ? { kind: 'unknown' } : conventions.blank;
  const matches = conventions.tokens.filter(t => codeTokenKey(t.token) === codeTokenKey(token));
  const first = matches[0]?.meaning;
  if (!first || matches.some(t => !sameMeaning(first, t.meaning))) return { kind: 'unknown' };
  if (first.kind === 'leave' && !first.type.trim()) return { kind: 'unknown' };
  return first;
}

/** New object per file; ambiguous saved entries are not resolved by insertion order. */
export function prefillCodeConventions(parsed: ParsedPersonGrid, saved?: CodeConventions): CodeConventions {
  const seen = new Set<string>();
  return {
    tokens: parsed.tokens.flatMap(({token}) => {
      const key = codeTokenKey(token);
      if (!key || seen.has(key)) return [];
      seen.add(key);
      return [{ token, meaning: saved ? structuredClone(resolveCodeMeaning(token, saved)) : { kind: 'unknown' as const } }];
    }),
    blank: { kind: 'unknown' },
  };
}

/** The future Confirm control must refuse while this list is non-empty. */
export function unresolvedCodeTokens(parsed: ParsedPersonGrid, conventions: CodeConventions): string[] {
  return parsed.tokens.filter(t => resolveCodeMeaning(t.token, conventions).kind === 'unknown').map(t => t.token);
}

export interface CodesImportDiff {
  cells: { date: ISODate; slotId: string; added: Call[]; removed: Call[]; kept: Call[] }[];
  counts: { added: number; removed: number; kept: number };
}

/** Calls are identities (including every distinct doctor), never a scalar Slot-date holder. */
export function diffCodesImport(existing: readonly Call[], proposed: readonly Call[]): CodesImportDiff {
  const key = (c: Call) => JSON.stringify([c.date,c.slotId,c.doctorId]);
  const before = new Map(existing.map(c => [key(c),c]));
  const after = new Map(proposed.map(c => [key(c),c]));
  const cells = new Map<string, CodesImportDiff['cells'][number]>();
  const counts = { added: 0, removed: 0, kept: 0 };
  const add = (c: Call, kind: keyof typeof counts) => {
    const k = JSON.stringify([c.date,c.slotId]);
    let cell = cells.get(k);
    if (!cell) { cell = { date:c.date,slotId:c.slotId,added:[],removed:[],kept:[] }; cells.set(k,cell); }
    cell[kind].push({ ...c }); counts[kind]++;
  };
  for (const [k,c] of before) add(c, after.has(k) ? 'kept' : 'removed');
  for (const [k,c] of after) if (!before.has(k)) add(c,'added');
  const ordered = [...cells.values()].sort((a,b) => a.date.localeCompare(b.date) || a.slotId.localeCompare(b.slotId));
  for (const cell of ordered) for (const kind of ['added','removed','kept'] as const) cell[kind].sort((a,b) => a.doctorId.localeCompare(b.doctorId));
  return { cells: ordered, counts };
}
