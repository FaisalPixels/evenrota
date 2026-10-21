import { datesBetween, diffDays, weekdayOf } from '@rota/engine';
import type { Call, Department, ValidationResult } from '@rota/engine';

/**
 * The numbers the Compare page shows (plan 014) for one validated rota —
 * the real one or the engine's. Nothing here recomputes engine values:
 * strictCost, breaks and fairness rows come straight from the engine's
 * ValidationResult, so both sides of the comparison are judged by exactly
 * the same validator.
 */
export interface RotaMetrics {
  /** Slots the rota left uncovered. */
  empty: number;
  /** The engine's authoritative Strict cost — never recomputed here. */
  strictCost: number;
  /** Keyed `${strength}:${ruleId}`; Hard and Strict breaks only. */
  breaksByRule: Record<string, number>;
  /**
   * Per Grade, the min–max counted Calls among eligible Doctors
   * (availableDays > 0). A Grade with no eligible Doctor has no entry: the
   * page shows a dash, never an invented 0–0 range.
   */
  callsRange: Record<string, [number, number]>;
  /** The same spread over weekend Calls. */
  weekendsRange: Record<string, [number, number]>;
  /**
   * The 221 measures, per Grade: the min–max counted nights, late finishes,
   * home and backup Calls among eligible Doctors whose rows carry them. A
   * department without 221 configuration has no entries: the page shows a
   * dash, never an invented 0–0 range.
   */
  nightsRange: Record<string, [number, number]>;
  lateFinishRange: Record<string, [number, number]>;
  homeRange: Record<string, [number, number]>;
  backupRange: Record<string, [number, number]>;
  /**
   * Per burden class, the min–max counted Calls among eligible Doctors whose
   * rows carry `byBurden` (a Doctor who worked none counts 0). Classes are
   * the department's Slot tags plus any class the rows record, in order.
   */
  burdenRanges: Record<string, [number, number]>;
  /** Per balance-group name, the widest per-Doctor spread across the group's Slots. */
  balanceGap: Record<string, number>;
  /**
   * Shortest gap, in days, between two counted Calls of the same Doctor
   * within one calendar month; null when no Doctor has two. Night Float
   * Slots count only with countsAsCall: true; any Slot with
   * countsAsCall: false never counts. The Calls of one Weekend Block are one
   * stretch, not a gap — the engine's Call Gap rule (evaluate.ts pairCosts).
   */
  shortestGapDays: number | null;
}

/** Whether a Call in this Slot counts toward gaps and fairness totals. */
function slotCounts(dept: Department, slotId: string): boolean {
  const slot = dept.slots.find((s) => s.id === slotId);
  if (!slot) return false;
  if (slot.nightFloat) return slot.countsAsCall === true;
  return slot.countsAsCall !== false;
}

/**
 * Only the Calls whose Slot still exists (plan 206y step 4): a published
 * Revision can still name a removed Slot — Revisions are the record — and
 * judging those by the validator would report "inactive" breaks for a Slot
 * the department deliberately removed. They are ignored instead, exactly as
 * generation and fairness ignore them.
 */
export function liveSlotCalls(dept: Department, calls: Call[]): Call[] {
  return calls.filter((c) => dept.slots.some((s) => s.id === c.slotId));
}

/**
 * The engine's Weekend Block exemption from the Call Gap (evaluate.ts
 * `pairCosts`: `sameBlock`): two Calls in the same Weekend Block Slot whose
 * dates lie in one unbroken run of weekend days are one stretch.
 */
function sameWeekendBlock(dept: Department, a: Call, b: Call): boolean {
  if (a.slotId !== b.slotId) return false;
  if (!dept.slots.find((s) => s.id === a.slotId)?.weekendBlock) return false;
  const [from, to] = a.date <= b.date ? [a.date, b.date] : [b.date, a.date];
  return datesBetween(from, to).every((d) => dept.weekendDays.includes(weekdayOf(d)));
}

/** Summarises one validated rota for the Compare table. */
export function rotaMetrics(dept: Department, v: ValidationResult, calls: Call[]): RotaMetrics {
  const breaksByRule: Record<string, number> = {};
  for (const b of v.breaks) {
    if (b.strength !== 'hard' && b.strength !== 'strict') continue;
    const key = `${b.strength}:${b.ruleId}`;
    breaksByRule[key] = (breaksByRule[key] ?? 0) + 1;
  }

  // One range per Grade in the department's order; a Grade whose Doctors are
  // all ineligible gets no entry, which the page renders as a dash.
  const callsRange: Record<string, [number, number]> = {};
  const weekendsRange: Record<string, [number, number]> = {};
  const measureRange = (measure: 'night' | 'lateFinish' | 'home' | 'backup'): Record<string, [number, number]> => {
    const out: Record<string, [number, number]> = {};
    for (const grade of dept.grades) {
      // A Doctor the engine says cannot do the measure (zero eligible
      // exposure) is not "fairly low": leaving them in pins the minimum at 0.
      const rows = v.fairness.filter((f) => f.gradeId === grade.id && f.availableDays > 0 && f[measure] !== undefined && f.eligibleExposure?.[measure] !== 0);
      if (rows.length === 0) continue;
      out[grade.id] = [Math.min(...rows.map((f) => f[measure]!)), Math.max(...rows.map((f) => f[measure]!))];
    }
    return out;
  };
  const nightsRange = measureRange('night');
  const lateFinishRange = measureRange('lateFinish');
  const homeRange = measureRange('home');
  const backupRange = measureRange('backup');
  for (const grade of dept.grades) {
    const rows = v.fairness.filter((f) => f.gradeId === grade.id && f.availableDays > 0);
    if (rows.length === 0) continue;
    callsRange[grade.id] = [Math.min(...rows.map((f) => f.total)), Math.max(...rows.map((f) => f.total))];
    weekendsRange[grade.id] = [Math.min(...rows.map((f) => f.weekend)), Math.max(...rows.map((f) => f.weekend))];
  }

  // Burden classes: the Slots' tags in department order, then any class the
  // rows record whose Slot is gone. Only rows carrying `byBurden` from a
  // Grade that can fill the class's Slots enter a range (and none the engine
  // gives zero eligible exposure); within it, a Doctor who worked none of
  // the class counts 0. Names match the engine's: exactly as tagged.
  const burdenRanges: Record<string, [number, number]> = {};
  const classes = [
    ...new Set([...dept.slots.map((s) => s.burdenClass).filter((c): c is string => c !== undefined && c.trim() !== ''), ...v.fairness.flatMap((f) => Object.keys(f.byBurden ?? {}))]),
  ];
  for (const name of classes) {
    const classGrades = new Set(dept.slots.filter((s) => s.burdenClass === name).flatMap((s) => s.gradeIds));
    const burdenRows = v.fairness.filter(
      (f) => f.availableDays > 0 && f.byBurden !== undefined && (classGrades.size === 0 || classGrades.has(f.gradeId)) && f.eligibleExposure?.[`burden:${name}`] !== 0,
    );
    if (burdenRows.length === 0) continue;
    burdenRanges[name] = [
      Math.min(...burdenRows.map((f) => f.byBurden![name] ?? 0)),
      Math.max(...burdenRows.map((f) => f.byBurden![name] ?? 0)),
    ];
  }

  // Balance: for each Doctor, the spread between their highest and lowest
  // count across the group's Slots; the group's gap is the widest spread.
  // The engine's FairnessRow list is authoritative — a Doctor it did not
  // return contributes nothing. Slots are visited in department order, so
  // groups appear in first-appearance order.
  const balanceGap: Record<string, number> = {};
  for (const s of dept.slots) {
    const group = s.balanceGroup;
    if (group === undefined || balanceGap[group] !== undefined) continue;
    const groupSlotIds = dept.slots.filter((x) => x.balanceGroup === group).map((x) => x.id);
    let gap = 0;
    for (const f of v.fairness) {
      const counts = groupSlotIds.map((id) => f.bySlot[id] ?? 0);
      gap = Math.max(gap, Math.max(...counts) - Math.min(...counts));
    }
    balanceGap[group] = gap;
  }

  // The shortest within-month gap: per Doctor and calendar month, the
  // closest pair of counted Calls on different days, by the engine's Call
  // Gap rule — the Calls of one Weekend Block are one stretch, not a gap.
  // Dates never bridge two months, so a 31 March → 1 April pair is not a
  // 1-day gap. Day counts come from the engine's UTC day arithmetic, so they
  // are exact in every time zone.
  const byDoctor = new Map<string, Map<string, Call[]>>();
  for (const c of calls) {
    if (!slotCounts(dept, c.slotId)) continue;
    const perMonth = byDoctor.get(c.doctorId) ?? new Map<string, Call[]>();
    const month = c.date.slice(0, 7);
    perMonth.set(month, [...(perMonth.get(month) ?? []), c]);
    byDoctor.set(c.doctorId, perMonth);
  }
  let shortestGapDays: number | null = null;
  for (const perMonth of byDoctor.values()) {
    for (const own of perMonth.values()) {
      for (let i = 0; i < own.length; i++) {
        for (let j = i + 1; j < own.length; j++) {
          const gap = Math.abs(diffDays(own[i]!.date, own[j]!.date));
          if (gap === 0 || sameWeekendBlock(dept, own[i]!, own[j]!)) continue;
          if (shortestGapDays === null || gap < shortestGapDays) shortestGapDays = gap;
        }
      }
    }
  }

  return { empty: v.empty.reduce((n, e) => n + (e.missing ?? 1), 0), strictCost: v.strictCost, breaksByRule, callsRange, weekendsRange, nightsRange, lateFinishRange, homeRange, backupRange, burdenRanges, balanceGap, shortestGapDays };
}
