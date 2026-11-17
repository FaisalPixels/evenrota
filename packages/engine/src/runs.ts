/** Duty classification and sliding whole-date windows, shared without solver dependencies. */
import { addDays, datesBetween, formatDate, type ISODate } from './dates';
import type { MonthContext } from './context';
import { sessionHoursBetween } from './dutyHours';
import { ruleSetting } from './rules';
import type { Call, RuleId } from './types';

export interface DutyWindow {
  ruleId: RuleId;
  start: ISODate;
  end: ISODate;
  cap: number;
  kind: 'night' | 'long' | 'worked' | 'occupied' | 'hours';
  slotId?: string;
  threshold?: number;
}

/** Windows end on every month date, so supplied history participates at the boundary. */
export function dutyWindows(ctx: MonthContext): DutyWindow[] {
  const out: DutyWindow[] = [];
  const add = (ruleId: RuleId, length: number, cap: number, kind: DutyWindow['kind'], extra: Partial<DutyWindow> = {}) => {
    if (!Number.isInteger(length) || length < 1 || !Number.isFinite(cap) || cap < 0) return;
    for (const end of ctx.dates) out.push({ ruleId, start: addDays(end, 1 - length), end, cap, kind, ...extra });
  };
  const nights = ruleSetting(ctx.dept.rules, 'maxConsecutiveNights');
  if (nights.strength !== 'off') {
    add('maxConsecutiveNights', nights.max + 1, nights.max, 'night');
    for (const slot of ctx.slots) {
      const cap = slot.maxConsecutiveNights === undefined ? nights.max : Math.min(nights.max, slot.maxConsecutiveNights);
      if (cap < nights.max) add('maxConsecutiveNights', cap + 1, cap, 'night', { slotId: slot.id });
    }
  }
  const long = ruleSetting(ctx.dept.rules, 'maxConsecutiveLongShifts');
  if (long.strength !== 'off') add('maxConsecutiveLongShifts', long.max + 1, long.max, 'long', { threshold: long.longShiftHours });
  const days = ruleSetting(ctx.dept.rules, 'maxConsecutiveDays');
  if (days.strength !== 'off') add('maxConsecutiveDays', days.max + 1, days.max, 'worked');
  const off = ruleSetting(ctx.dept.rules, 'dayOffPer7');
  if (off.strength !== 'off') add('dayOffPer7', off.mode === 'each-7' ? 7 : 28, off.mode === 'each-7' ? 6 : 24, 'occupied');
  const hours = ruleSetting(ctx.dept.rules, 'rollingHours');
  if (hours.strength !== 'off') add('rollingHours', hours.windowHours / 24, hours.max, 'hours');
  return out;
}

export function inDutyWindow(ctx: MonthContext, c: Call, w: DutyWindow): boolean {
  if (c.date < w.start || c.date > w.end || (w.slotId !== undefined && c.slotId !== w.slotId)) return false;
  const slot = ctx.slotById.get(c.slotId);
  if (!slot) return false;
  return w.kind === 'night' ? ctx.isOvernight(slot, c.date) : w.kind === 'long' ? ctx.isLongShift(slot, c.date, w.threshold!) : true;
}

/** F: Call on d OR overnight Call on d-1, never their sum. */
export function occupiedDates(ctx: MonthContext, own: Call[]): Set<ISODate> {
  const occupied = new Set(own.map(c => c.date));
  for (const c of own) {
    const slot = ctx.slotById.get(c.slotId);
    if (slot && ctx.isOvernight(slot, c.date)) occupied.add(addDays(c.date, 1));
  }
  return occupied;
}

export interface WindowCost {
  ruleId: RuleId;
  key: string;
  units: number;
  message: string;
  calls: Call[];
}

export function windowCosts(
  ctx: MonthContext,
  own: Call[],
  windows = dutyWindows(ctx),
  doctorId = own[0]?.doctorId,
): WindowCost[] {
  const out: WindowCost[] = [];
  if (doctorId === undefined) return out;
  const activeOnly = ctx.input.boundary !== undefined && ruleSetting(ctx.dept.rules, 'rollingHours').strength === 'hard';
  let occupied: Set<ISODate> | undefined;
  for (const w of windows) {
    let calls = own.filter(c => inDutyWindow(ctx, c, w));
    let value: number;
    if (w.kind === 'occupied') {
      occupied ??= occupiedDates(ctx, own);
      value = datesBetween(w.start, w.end).filter(d => occupied!.has(d)).length;
      calls = own.filter(c => c.date >= addDays(w.start, -1) && c.date <= w.end);
    } else if (w.kind === 'hours') value = calls.reduce((n, c) => n + ctx.callHours(ctx.slotById.get(c.slotId)!, c.date, ruleSetting(ctx.dept.rules, 'rollingHours')), 0) + sessionHoursBetween(ctx, doctorId, w.start, w.end, activeOnly);
    else value = calls.length;
    const units = value - w.cap;
    if (units <= 1e-9) continue;
    const name = ctx.doctorName(doctorId);
    const range = `${formatDate(w.start)} to ${formatDate(w.end)}`;
    const message = w.kind === 'hours'
      ? `${name} has ${value} h of duty (Call plus sessions) from ${range} (maximum ${w.cap} h)`
      : w.kind === 'occupied'
        ? `${name} has ${w.cap === 6 ? 7 : 28} dates from ${range} with ${value} occupied by Calls or Post-call recovery (minimum ${w.cap === 6 ? 1 : 4} free ${w.cap === 6 ? 'day in each 7' : 'days in each 28'})`
        : `${name} has ${value} ${w.kind === 'night' ? 'nights' : w.kind === 'long' ? 'long shifts' : 'working days'} in a row${w.slotId ? ` on ${ctx.slotName(w.slotId)}` : ''} from ${range} (maximum ${w.cap})`;
    out.push({ ruleId: w.ruleId, key: `${w.ruleId}|${w.end}|${w.slotId ?? ''}`, units, message, calls });
  }
  return out;
}

/** Ruling E's class membership, used for both potential and selected continuations. */
export const RECOVERY_RULES = ['maxConsecutiveNights', 'maxConsecutiveLongShifts', 'maxConsecutiveDays'] as const;
export type RecoveryRuleId = typeof RECOVERY_RULES[number];
export function recoveryMember(ctx: MonthContext, call: Call, id: RecoveryRuleId): boolean {
  const slot = ctx.slotById.get(call.slotId);
  if (!slot) return false;
  if (id === 'maxConsecutiveNights') return ctx.isOvernight(slot, call.date);
  if (id === 'maxConsecutiveLongShifts') return ctx.isLongShift(slot, call.date, ruleSetting(ctx.dept.rules, id).longShiftHours);
  return true;
}
export function runContinues(ctx: MonthContext, a: Call, own: Call[], id: RecoveryRuleId): boolean {
  return own.some(c => c.doctorId === a.doctorId && c.date === addDays(a.date, 1) && recoveryMember(ctx, c, id));
}

/** R4 preceding dates; nights alone owe recovery after a run of any length. */
export function recoveryRunDates(ctx: MonthContext, a: Call, id: RecoveryRuleId): ISODate[] {
  if (id === 'maxConsecutiveNights') return [];
  return Array.from({ length: ruleSetting(ctx.dept.rules, id).max - 1 }, (_, k) => addDays(a.date, -k - 1));
}
/** Shared by model feasibility, validator and candidate explanations. */
export function runReachedMax(ctx: MonthContext, a: Call, own: Call[], id: RecoveryRuleId): boolean {
  return recoveryRunDates(ctx, a, id).every(date => own.some(c => c.doctorId === a.doctorId && c.date === date && recoveryMember(ctx, c, id)));
}
