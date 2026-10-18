/**
 * Pure fairness-view helpers (plan 013). The engine's `FairnessRow` is
 * authoritative: these helpers only shape what the engine returned — band
 * arithmetic, Balance Group gaps and Year-to-date figures. They never
 * reconstruct a fair share, never reinsert a doctor the engine left out, and
 * never read a history ledger: worked Calls, weekends and Holidays come from
 * the rows alone.
 *
 * Year-to-date and the double-count trap: with carry-over on, each row's
 * `prior*` already includes everything earlier in the Training Year (the
 * Opening Balance exactly once), so the YTD figure is the **latest
 * available row's** `prior* + current` — never a sum of the months' `prior*`.
 * With carry-over off, `prior*` is zero by definition and the YTD is the sum
 * of the Training Year's monthly current counts.
 */
import type { FairnessRow, Id, MonthKey, Slot } from '@rota/engine';
import { shiftMonth } from '../inputs/months';

/** The integer range of fair shares: band(7.5) is 7–8, so 7 and 8 are equally fair. */
export interface Band {
  lo: number;
  hi: number;
}

/**
 * The epsilon-tolerant integer band around a fractional fair share:
 * 7.5 → 7–8, 7 → 7–7, 0.3 → 0–1. Targets below zero clamp into range.
 */
export function band(target: number): Band {
  const lo = Math.max(0, Math.floor(target + 1e-9));
  const hi = Math.max(0, Math.ceil(target - 1e-9));
  return { lo, hi };
}

export type BandStatus = 'within' | 'above' | 'below';

/** Where a count sits against its fair-share band. */
export function bandStatus(value: number, target: number): BandStatus {
  const { lo, hi } = band(target);
  if (value < lo) return 'below';
  if (value > hi) return 'above';
  return 'within';
}

export type BandColour = 'ok' | 'strict' | 'hard';

/**
 * The colour of a count against its band: `ok` within it, `strict` when one
 * outside, `hard` when two or more outside (either direction).
 */
export function bandColour(value: number, target: number): BandColour {
  const { lo, hi } = band(target);
  if (value < lo) return lo - value >= 2 ? 'hard' : 'strict';
  if (value > hi) return value - hi >= 2 ? 'hard' : 'strict';
  return 'ok';
}

/** One Balance Group's per-Slot counts for one doctor, and whether they are uneven. */
export interface BalanceGap {
  /** The Slots' shared `balanceGroup` name. */
  group: string;
  /** Slot id → the doctor's count there; a Slot missing from `bySlot` counts 0. */
  counts: Record<Id, number>;
  /** True when some Slot's count differs from the group's mean by more than 0.5. */
  uneven: boolean;
}

/**
 * Splits a doctor's `bySlot` counts by the Slots' **actual** `balanceGroup`.
 * Slots without a `balanceGroup` form no group; group order follows the
 * department's Slot order.
 */
export function balanceGaps(row: FairnessRow, slots: readonly Slot[]): BalanceGap[] {
  const members = new Map<string, Slot[]>();
  for (const slot of slots) {
    if (!slot.balanceGroup) continue;
    const list = members.get(slot.balanceGroup) ?? [];
    list.push(slot);
    members.set(slot.balanceGroup, list);
  }
  const gaps: BalanceGap[] = [];
  for (const [group, groupSlots] of members) {
    const counts: Record<Id, number> = {};
    let sum = 0;
    for (const slot of groupSlots) {
      const count = row.bySlot[slot.id] ?? 0;
      counts[slot.id] = count;
      sum += count;
    }
    const mean = sum / groupSlots.length;
    const uneven = groupSlots.some((slot) => Math.abs(counts[slot.id]! - mean) > 0.5);
    gaps.push({ group, counts, uneven });
  }
  return gaps;
}

/** A doctor's worked totals: Calls, weekends worked, Holiday Calls. */
export interface Ytd {
  total: number;
  weekend: number;
  holiday: number;
  hours?: number;
  /** The 221 measures: present only when a month's row carried them. */
  night?: number;
  lateFinish?: number;
  home?: number;
  backup?: number;
  byBurden?: Record<string, number>;
}

/** One month's current counts from that month's row, or null when the doctor has no row that month. */
export function currentCounts(row: FairnessRow | undefined): Ytd | null {
  if (!row) return null;
  return {
    total: row.total,
    weekend: row.weekend,
    holiday: row.holiday,
    ...(row.hours === undefined ? {} : { hours: row.hours }),
    ...(row.night === undefined
      ? {}
      : {
          night: row.night,
          lateFinish: row.lateFinish ?? 0,
          home: row.home ?? 0,
          backup: row.backup ?? 0,
          ...(row.byBurden === undefined ? {} : { byBurden: row.byBurden }),
        }),
  };
}

/** The union of the prior and current per-class counts, never their sum per source. */
function burdensOf(prior: Record<string, number> | undefined, current: Record<string, number> | undefined): Record<string, number> | undefined {
  if (prior === undefined && current === undefined) return undefined;
  const out: Record<string, number> = {};
  for (const [name, count] of Object.entries(prior ?? {})) out[name] = (out[name] ?? 0) + count;
  for (const [name, count] of Object.entries(current ?? {})) out[name] = (out[name] ?? 0) + count;
  return out;
}

/**
 * Year-to-date with carry-over **on**, from one doctor's rows in ascending
 * month order (missing months undefined): the **latest available** row's
 * `prior* + current`. Every earlier month is already inside that `prior*` —
 * including the Opening Balance exactly once — so summing `prior*` across
 * months would double-count. A doctor who departed mid-year keeps their own
 * latest row; their YTD simply stops growing.
 */
export function ytdWithCarryOver(rows: readonly (FairnessRow | undefined)[]): Ytd | null {
  let latest: FairnessRow | undefined;
  for (const row of rows) {
    if (row) latest = row;
  }
  if (!latest) return null;
  return {
    total: latest.priorTotal + latest.total,
    weekend: latest.priorWeekend + latest.weekend,
    holiday: latest.priorHoliday + latest.holiday,
    ...(rows.some((r) => r?.hours !== undefined) ? { hours: rows.reduce((sum, r) => sum + (r?.hours ?? 0), 0) } : {}),
    ...(latest.night === undefined
      ? {}
      : {
          night: (latest.priorNight ?? 0) + latest.night,
          lateFinish: (latest.priorLateFinish ?? 0) + (latest.lateFinish ?? 0),
          home: (latest.priorHome ?? 0) + (latest.home ?? 0),
          backup: (latest.priorBackup ?? 0) + (latest.backup ?? 0),
          ...(burdensOf(latest.priorByBurden, latest.byBurden) === undefined
            ? {}
            : { byBurden: burdensOf(latest.priorByBurden, latest.byBurden) }),
        }),
  };
}

/**
 * Year-to-date with carry-over **off**: the sum of the Training Year's
 * monthly current counts. Missing months contribute nothing, and the Opening
 * Balance does not affect fairness at all (the UI must say so).
 */
export function ytdWithoutCarryOver(months: readonly (Ytd | null)[]): Ytd {
  const sum: Ytd = { total: 0, weekend: 0, holiday: 0 };
  for (const month of months) {
    if (!month) continue;
    sum.total += month.total;
    sum.weekend += month.weekend;
    sum.holiday += month.holiday;
    if (month.hours !== undefined) sum.hours = (sum.hours ?? 0) + month.hours;
    if (month.night !== undefined) {
      sum.night = (sum.night ?? 0) + month.night;
      sum.lateFinish = (sum.lateFinish ?? 0) + (month.lateFinish ?? 0);
      sum.home = (sum.home ?? 0) + (month.home ?? 0);
      sum.backup = (sum.backup ?? 0) + (month.backup ?? 0);
    }
    if (month.byBurden !== undefined) sum.byBurden = burdensOf(sum.byBurden, month.byBurden);
  }
  return sum;
}

/**
 * The Training Year's months up to and including `shown`. The year starts at
 * `startMonth` (1–12), so the month before `startMonth` belongs to the
 * **previous** Training Year: with start 10, shown 2026-09 → 2025-10…2026-09,
 * while shown 2026-10 starts a fresh year at 2026-10.
 */
export function trainingYearMonths(startMonth: number, shown: MonthKey): MonthKey[] {
  const shownYear = Number(shown.slice(0, 4));
  const shownMonth = Number(shown.slice(5, 7));
  const startYear = shownMonth >= startMonth ? shownYear : shownYear - 1;
  const first = `${startYear}-${String(startMonth).padStart(2, '0')}` as MonthKey;
  const months: MonthKey[] = [];
  for (let i = 0; i < 12; i++) {
    const month = shiftMonth(first, i);
    months.push(month);
    if (month === shown) break;
  }
  return months;
}
