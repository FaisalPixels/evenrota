import { callsForSlotDate } from '@rota/engine';
import type { Call, ISODate, RuleBreak } from '@rota/engine';
import type { CellIdentity } from './ops';
import { callKey, sourceCall, transitionKey } from './ops';
import { sameCells, type ChangeKind } from '../publish/revisions';
import type { MonthRecord } from '../../state/types';

export interface EditorSnapshot {
  draft: Call[];
  pinned: Call[];
  kinds: Map<string, ChangeKind>;
}

export function snapshotEditorState(m: MonthRecord, kinds: ReadonlyMap<string, ChangeKind>): EditorSnapshot {
  return { draft: m.draft, pinned: m.pinned, kinds: new Map(kinds) };
}

export function writeKindOverrides(m: MonthRecord, kinds: ReadonlyMap<string, ChangeKind>): MonthRecord {
  const pending = Object.fromEntries([...kinds].filter(([, kind]) => kind !== 'assign')) as MonthRecord['pendingKinds'];
  if (!pending || Object.keys(pending).length === 0) {
    if (m.pendingKinds === undefined) return m;
    const next = { ...m };
    delete next.pendingKinds;
    return next;
  }
  return { ...m, pendingKinds: pending };
}

export function restoreEditorSnapshot(m: MonthRecord, snapshot: EditorSnapshot): MonthRecord {
  return writeKindOverrides({ ...m, draft: snapshot.draft, pinned: snapshot.pinned }, snapshot.kinds);
}

function keyForCell(cell: Pick<CellIdentity, 'date' | 'slotId'>): string {
  return `${cell.date}|${cell.slotId}`;
}

function transitionTouches(key: string, cell: Pick<CellIdentity, 'date' | 'slotId'>, source?: string, to?: string): boolean {
  if (!key.startsWith('[')) return key === keyForCell(cell);
  try {
    const [date, slotId, from, next] = JSON.parse(key) as (string | null)[];
    return date === cell.date && slotId === cell.slotId && (source === undefined && to === undefined || from === source || next === source || from === to || next === to);
  } catch {
    return false;
  }
}

export function clearEditorKinds(kinds: ReadonlyMap<string, ChangeKind>, cell: Pick<CellIdentity, 'date' | 'slotId'>, source?: string, to?: string): Map<string, ChangeKind> {
  return new Map([...kinds].filter(([key]) => !transitionTouches(key, cell, source, to)));
}

export function clearGeneratedKinds(kinds: ReadonlyMap<string, ChangeKind>, from?: ISODate): Map<string, ChangeKind> {
  if (!from) return new Map();
  return new Map([...kinds].filter(([key]) => {
    const date = key.startsWith('[') ? (() => {
      try { return (JSON.parse(key) as (string | null)[])[0] ?? undefined; } catch { return undefined; }
    })() : key.split('|')[0];
    return !date || date < from;
  }));
}

export function sameEditorCells(a: Call[], b: Call[]): boolean {
  return sameCells(a, b);
}

export function proposalIsCurrent(args: {
  checked: Call[];
  current: Call[];
  checkedInput?: string;
  currentInput?: string;
}): boolean {
  return sameEditorCells(args.checked, args.current) && (args.checkedInput === undefined || args.checkedInput === args.currentInput);
}

function ordinaryBreakKey(breakItem: RuleBreak): string {
  return [breakItem.ruleId, breakItem.strength, breakItem.cost, breakItem.doctorId ?? '', breakItem.dates.join(','), breakItem.slotIds.join(','), breakItem.message].join('|');
}

/** Ordinary editor policy: strength, cost, Doctor, dates, Slots and message all matter. */
export function ordinaryNewBreaks(before: RuleBreak[], after: RuleBreak[]): RuleBreak[] {
  const counts = new Map<string, number>();
  for (const item of before) counts.set(ordinaryBreakKey(item), (counts.get(ordinaryBreakKey(item)) ?? 0) + 1);
  return after.filter((item) => {
    const key = ordinaryBreakKey(item);
    const count = counts.get(key) ?? 0;
    counts.set(key, count - 1);
    return count <= 0;
  });
}

function swapBreakKey(breakItem: RuleBreak): string {
  return [breakItem.ruleId, breakItem.doctorId ?? '', breakItem.dates.join(','), breakItem.message].join('|');
}

/** Publish Swap policy intentionally ignores strength, cost and Slots. */
export function swapNewBreaks(before: RuleBreak[], after: RuleBreak[]): RuleBreak[] {
  const counts = new Map<string, number>();
  for (const item of before) counts.set(swapBreakKey(item), (counts.get(swapBreakKey(item)) ?? 0) + 1);
  return after.filter((item) => {
    const key = swapBreakKey(item);
    const count = counts.get(key) ?? 0;
    counts.set(key, count - 1);
    return count <= 0;
  });
}

export interface CoverCandidate {
  doctorId: string;
  doctorName: string;
  status: string;
  fairnessTotal?: number;
}

export function sortForCover<T extends CoverCandidate>(candidates: T[]): T[] {
  return [...candidates].sort((a, b) => {
    const fairness = (a.fairnessTotal ?? 0) - (b.fairnessTotal ?? 0);
    return fairness || a.doctorName.localeCompare(b.doctorName) || a.doctorId.localeCompare(b.doctorId);
  });
}

export interface SwapCommit {
  month: MonthRecord;
  kinds: Map<string, ChangeKind>;
}

/**
 * Applies the already-validated Swap result. The count-one and team paths
 * deliberately retain their existing Pin and transition semantics.
 */
export function commitSwapEditor(
  m: MonthRecord,
  calls: Call[],
  cells: CellIdentity[],
  kinds: ReadonlyMap<string, ChangeKind>,
  requiredOn: (date: ISODate, slotId: string) => number,
): SwapCommit | null {
  if (cells.length !== 2 || cells[0]!.date === cells[1]!.date && cells[0]!.slotId === cells[1]!.slotId) return null;
  const countOne = cells.every((cell) => cell.doctorId === undefined && requiredOn(cell.date, cell.slotId) <= 1 && callsForSlotDate(m.draft, cell.date, cell.slotId).length <= 1);
  if (countOne) {
    const affected = new Set(cells.map((cell) => `${cell.date}|${cell.slotId}`));
    const pinned = m.pinned.filter((pin) => !affected.has(`${pin.date}|${pin.slotId}`));
    const resulting = calls.filter((call) => affected.has(`${call.date}|${call.slotId}`));
    const nextKinds = new Map(kinds);
    for (const cell of cells) nextKinds.set(`${cell.date}|${cell.slotId}`, 'swap');
    return {
      month: { ...m, draft: calls, pinned: [...pinned, ...resulting] },
      kinds: nextKinds,
    };
  }

  const sources = cells.map((cell) => sourceCall(m.draft, cell)).filter((call): call is Call => !!call);
  if (sources.length !== cells.length) return null;
  const changed = sources.map((source, index) => ({ ...source, doctorId: sources[1 - index]!.doctorId }));
  const sourceKeys = new Set(sources.map(callKey));
  const pinnedPeers = m.pinned.filter((pin) => !sourceKeys.has(callKey(pin)));
  const nextKinds = new Map(kinds);
  for (let i = 0; i < cells.length; i++) {
    const source = sources[i]!;
    const next = changed[i]!;
    for (const [key] of [...nextKinds]) if (transitionTouches(key, source, source.doctorId, next.doctorId)) nextKinds.delete(key);
    const team = requiredOn(source.date, source.slotId) > 1 || callsForSlotDate(m.draft, source.date, source.slotId).length > 1;
    nextKinds.set(team ? transitionKey({ ...source, from: source.doctorId, to: next.doctorId }) : `${source.date}|${source.slotId}`, 'swap');
  }
  return { month: { ...m, draft: calls, pinned: [...pinnedPeers, ...changed] }, kinds: nextKinds };
}
