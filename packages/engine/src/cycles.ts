/** Pure calendar grid and segment units. No solver, context, clock or UI imports. */
import { addDays, datesBetween, diffDays, isISODate, type ISODate } from './dates';
import type { Call, CycleSettings, Id, Slot } from './types';

export interface CycleSegment {
  repetition: number;
  line: number;
  start: ISODate;
  end: ISODate;
  /** Full calendar segment; context filters dates on which the Slot runs. */
  dates: ISODate[];
}

/** Refuse malformed setup rather than clamping or guessing a template. */
export function cycleProblem(value: unknown, doctorIds: ReadonlySet<Id>): string | undefined {
  if (value === undefined) return;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return 'cycle settings must be an object';
  const c = value as Record<string, unknown>;
  if (typeof c.anchorDate !== 'string' || !isISODate(c.anchorDate)) return 'anchorDate must be an ISO calendar date';
  if (!Number.isSafeInteger(c.onDays) || (c.onDays as number) < 1) return 'onDays must be a whole number of at least 1';
  if (!Number.isSafeInteger(c.offDays) || (c.offDays as number) < 1) return 'offDays must be a whole number of at least 1';
  const length = (c.onDays as number) + (c.offDays as number);
  if (!Number.isSafeInteger(length) || length % (c.onDays as number) !== 0) return 'onDays plus offDays must tile into whole lines';
  if (c.fairnessUnit !== undefined && c.fairnessUnit !== 'calls' && c.fairnessUnit !== 'blocks') return 'cycle fairnessUnit must be calls or blocks';
  if (c.phases !== undefined) {
    if (!Array.isArray(c.phases)) return 'cycle phases must be a list';
    const seen = new Set<Id>();
    for (const phase of c.phases) {
      if (!phase || typeof phase !== 'object' || Array.isArray(phase)) return 'each phase must name a doctor and line';
      if (typeof phase.doctorId !== 'string' || !doctorIds.has(phase.doctorId)) return 'phase names an unknown doctor';
      if (seen.has(phase.doctorId)) return 'duplicate doctor in phases';
      seen.add(phase.doctorId);
      if (!Number.isSafeInteger(phase.line) || phase.line < 0 || phase.line >= length / (c.onDays as number)) return 'phase line must be a whole number within the template';
    }
  }
}

export function cycleSegmentAt(cycle: CycleSettings, date: ISODate): CycleSegment {
  const lines = (cycle.onDays + cycle.offDays) / cycle.onDays;
  const index = Math.floor(diffDays(cycle.anchorDate, date) / cycle.onDays);
  const start = addDays(cycle.anchorDate, index * cycle.onDays);
  const end = addDays(start, cycle.onDays - 1);
  return { repetition: Math.floor(index / lines), line: ((index % lines) + lines) % lines, start, end, dates: datesBetween(start, end) };
}

/** Whole anchored segments intersecting this inclusive span. */
export function cycleGrid(cycle: CycleSettings, from: ISODate, to: ISODate): CycleSegment[] {
  const segments: CycleSegment[] = [];
  if (to < from) return segments;
  for (let start = cycleSegmentAt(cycle, from).start; start <= to; start = addDays(start, cycle.onDays)) {
    segments.push(cycleSegmentAt(cycle, start));
  }
  return segments;
}

/** Binding planner decision 2: configured start lines are Hard pins. */
export function cyclePhaseAllows(slot: Slot, doctorId: Id, date: ISODate): boolean {
  const cycle = slot.cycle;
  const phase = cycle?.phases?.find(p => p.doctorId === doctorId);
  return !cycle || !phase || cycleSegmentAt(cycle, date).line === phase.line;
}

/** Total only: one unit per holder/Slot/segment; ordinary counting Calls stay individual. */
export function cycleTotalUnits(slots: readonly Slot[], calls: readonly Call[]): number {
  const byId = new Map(slots.map(s => [s.id, s]));
  const segments = new Set<string>();
  let total = 0;
  for (const call of calls) {
    const slot = byId.get(call.slotId);
    if (!slot || !(slot.countsAsCall ?? !slot.nightFloat)) continue;
    const cycle = slot.cycle;
    if (cycle?.fairnessUnit !== 'blocks') { total++; continue; }
    const key = `${slot.id}|${call.doctorId}|${cycleSegmentAt(cycle, call.date).start}`;
    if (!segments.has(key)) { segments.add(key); total++; }
  }
  return total;
}
