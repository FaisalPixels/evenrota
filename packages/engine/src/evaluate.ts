/**
 * The rule definitions. The optimiser uses these to price each possible Call,
 * and the validator uses the same functions to check a finished Rota, so the
 * two can never disagree about what a rule means.
 */
import { addDays, formatDate, weekdayOf, WEEKDAY_NAMES, type ISODate } from './dates';
import { homeFactor, isHome, slotTier, type MonthContext } from './context';
import { ruleSetting, ruleStrength, ruleWeight } from './rules';
import { recoveryMember, runContinues, runReachedMax, type RecoveryRuleId } from './runs';
import type { Call, Doctor, Id, RuleId, Slot, Strength } from './types';

export interface Cost {
  ruleId: RuleId;
  /** Units of breakage; the rule's weight multiplies this. */
  units: number;
  message: string;
}

/** Rules priced on a single Call: OR Day, Academic Day, clinic, fallback Grade, Preferences, Holiday equity. */
export function callCosts(ctx: MonthContext, doctor: Doctor, date: ISODate, slot: Slot): Cost[] {
  const rules = ctx.dept.rules;
  const out: Cost[] = [];
  const shift = ctx.shift(slot, date);
  const name = doctor.name;
  const residentGrades = [...ctx.residentGradeIds];
  const dayWork = !(slot.nightFloat && (slot.nightFloat.releasedFromDayWork ?? true));

  if (ruleSetting(rules, 'maxShiftLength').strength !== 'off' && shift.hours > rules.maxContinuousHours.hours) {
    out.push({ ruleId: 'maxShiftLength', units: 1, message: `${name}'s ${slot.name} Call on ${formatDate(date)} lasts ${shift.hours} h (maximum shift length ${rules.maxContinuousHours.hours} h)` });
  }

  if (dayWork && rules.orDay.strength !== 'off' && (rules.orDay.gradeIds ?? residentGrades).includes(doctor.gradeId)) {
    const owner = ctx.orDayOwner(doctor, date);
    if (owner) {
      out.push({
        ruleId: 'orDay',
        units: 1,
        message: `${name} is on call on ${ownerPhrase(owner, doctor)} OR Day (${formatDate(date)})`,
      });
    }
    if (shift.postCallDate) {
      const postOwner = ctx.orDayOwner(doctor, shift.postCallDate);
      if (postOwner) {
        out.push({
          ruleId: 'orDay',
          units: 1,
          message: `${name} is Post-call on ${ownerPhrase(postOwner, doctor)} OR Day (${formatDate(shift.postCallDate)}) after ${slot.name} on ${formatDate(date)}`,
        });
      }
    }
  }

  if (ctx.dept.academicDay && ctx.releasedForAcademicDay(doctor)) {
    const a = ctx.dept.academicDay;
    const session = ctx.academicSession(date);
    if (a.noCallDayBefore) {
      if (rules.academicDay.strength !== 'off') {
        if (session) {
          out.push({ ruleId: 'academicDay', units: 1, message: `${name} is on call on the Academic Day (${formatDate(date)})` });
        }
        if (ctx.academicSession(addDays(date, 1))) {
          out.push({
            ruleId: 'academicDay',
            units: 1,
            message: `${name} is on call the day before the Academic Day (${formatDate(addDays(date, 1))})`,
          });
        }
      }
    } else {
      if (rules.academicDay.strength !== 'off' && session && shift.start < session.end && shift.end > session.start) {
        out.push({
          ruleId: 'academicDay',
          units: 1,
          message: `${name}'s ${slot.name} Call overlaps the Academic Day session (${formatDate(date)})`,
        });
      }
      if (rules.academicPostCall.strength !== 'off' && shift.postCallDate && ctx.academicSession(shift.postCallDate)) {
        out.push({
          ruleId: 'academicPostCall',
          units: 1,
          message: `${name} is Post-call on the Academic Day (${formatDate(shift.postCallDate)})`,
        });
      }
    }
  }

  const clinic = rules.clinicPostCall;
  if (dayWork && clinic.strength !== 'off' && shift.postCallDate && (clinic.gradeIds ?? residentGrades).includes(doctor.gradeId)) {
    const parts = ctx.clinicParts(doctor, shift.postCallDate);
    const hit = clinic.parts.filter((p) => parts.has(p));
    if (hit.length) {
      out.push({
        ruleId: 'clinicPostCall',
        units: 1,
        message: `${name} is Post-call into ${hit.includes('pm') ? 'an afternoon' : 'a morning'} OPD Session (${formatDate(shift.postCallDate)})`,
      });
    }
  }

  const rank = ctx.gradeRank(doctor, slot);
  if (rules.fallbackGrade.strength !== 'off' && rank > 0) {
    const grade = ctx.gradeById.get(doctor.gradeId)?.name ?? doctor.gradeId;
    out.push({
      ruleId: 'fallbackGrade',
      units: rank,
      message: `${slot.name} on ${formatDate(date)} is filled by a ${grade} (${name}), a fallback Grade`,
    });
  }

  if (rules.preferences.strength !== 'off') {
    for (const p of ctx.preferences) {
      if (p.doctorId !== doctor.id) continue;
      if (p.kind === 'avoid-date' && p.date === date) {
        out.push({ ruleId: 'preferences', units: p.weight ?? 1, message: `${name} asked not to be on call on ${formatDate(date)}` });
      } else if (p.kind === 'avoid-slot' && p.slotId === slot.id) {
        out.push({ ruleId: 'preferences', units: p.weight ?? 1, message: `${name} prefers not to be on call as ${preferenceSlotName(slot)} (${formatDate(date)})` });
      } else if (p.kind === 'avoid-weekday' && p.weekday === weekdayOf(date)) {
        out.push({
          ruleId: 'preferences',
          units: p.weight ?? 1,
          message: `${name} prefers not to be on call on ${WEEKDAY_NAMES[p.weekday]}s (${formatDate(date)})`,
        });
      }
    }
  }

  const holiday = ctx.holidayOn(date);
  if (rules.holidayEquity.strength !== 'off' && holiday && ctx.countsAsCall(slot) && ctx.workedHolidayLastYear(doctor.id, holiday)) {
    out.push({
      ruleId: 'holidayEquity',
      units: 1,
      message: `${name} worked ${holiday.name} last year and is on call over it again (${formatDate(date)})`,
    });
  }

  return out;
}

/** "Wanted to be on call" Preferences are met by being on call in any Slot that day. */
export function wantedDates(ctx: MonthContext, doctorId: Id): { date: ISODate; units: number }[] {
  if (ctx.dept.rules.preferences.strength === 'off') return [];
  return ctx.preferences
    .filter((p): p is Extract<typeof p, { kind: 'want-date' }> => p.doctorId === doctorId && p.kind === 'want-date')
    .filter((p) => ctx.inMonth(p.date))
    .map((p) => ({ date: p.date, units: p.weight ?? 1 }));
}

/** Code is display identity only; absent on old departments. */
export function preferenceSlotName(slot: Slot): string {
  return slot.code ? `${slot.name} (${slot.code})` : slot.name;
}

/** No history or date-specific interpretation: one shortage per month-wide request. */
export function wantedSlots(ctx: MonthContext, doctorId: Id): { slotId: Id; units: number }[] {
  if (ctx.dept.rules.preferences.strength === 'off') return [];
  return ctx.preferences
    .filter((p): p is Extract<typeof p, { kind: 'want-slot' }> => p.doctorId === doctorId && p.kind === 'want-slot')
    .map(p => ({ slotId: p.slotId, units: p.weight ?? 1 }));
}

/** Rules priced on two Calls by the same doctor, `a` starting no later than `b`. */
export function pairCosts(ctx: MonthContext, a: Call, b: Call): Cost[] {
  const rules = ctx.dept.rules;
  const slotA = ctx.slotById.get(a.slotId);
  const slotB = ctx.slotById.get(b.slotId);
  if (!slotA || !slotB) return [];
  const out: Cost[] = [];
  const name = ctx.doctorName(a.doctorId);
  const days = ctx.daysSince(a.date, b.date);
  const sa = ctx.shift(slotA, a.date);
  const sb = ctx.shift(slotB, b.date);
  const rest = sb.start - sa.end;
  const home = isHome(slotA) || isHome(slotB);
  const minRestHours = rules.minRest.hours * (home ? homeFactor(rules.minRest) : 1);

  // Calls inside one Weekend Block are meant to be back to back: they form one stretch.
  const sameBlock = a.slotId === b.slotId && !!slotA.weekendBlock && ctx.sameWeekend(a.date, b.date);

  if (days > 0 && sb.start < sa.end && sa.start < sb.end) {
    out.push({
      ruleId: 'overlap',
      units: 1,
      message: `${name}'s ${slotA.name} Call on ${formatDate(a.date)} overlaps the ${slotB.name} Call on ${formatDate(b.date)}`,
    });
  } else if (days > 0 && !sameBlock && rules.minRest.strength !== 'off' && minRestHours > 0 && rest < minRestHours * 60) {
    out.push({
      ruleId: 'minRest',
      units: 1,
      message: `${name} has ${formatHours(rest)} rest between ${slotA.name} on ${formatDate(a.date)} and ${slotB.name} on ${formatDate(b.date)} (minimum ${minRestHours} h${minRestHours !== rules.minRest.hours ? homeRestNote(ctx, slotA, slotB) : ''})`,
    });
  }

  const quick = ruleSetting(rules, 'noQuickReturn');
  const quickHours = quick.hours * (home ? homeFactor(quick) : 1);
  if (days > 0 && quick.strength !== 'off' && sa.postCallDate && !sb.postCallDate && quickHours > 0 && rest < quickHours * 60) {
    out.push({ ruleId: 'noQuickReturn', units: 1, message: `${name} has ${formatHours(rest)} rest between ${slotA.name} on ${formatDate(a.date)} and ${slotB.name} on ${formatDate(b.date)} (minimum ${quickHours} h after an overnight Call${quickHours !== quick.hours ? homeRestNote(ctx, slotA, slotB) : ''})` });
  }
  const post = ruleSetting(rules, 'postCallOff');
  if (days > 0 && post.strength !== 'off' && sa.postCallDate === b.date) {
    out.push({ ruleId: 'postCallOff', units: 1, message: `${name} is on call as ${slotB.name} on ${formatDate(b.date)}, the Post-call Day after their ${slotA.name} Call on ${formatDate(a.date)} (Post-call off)` });
  }
  const gap = ctx.effectiveGapDays(slotA, slotB);
  const bothCount = ctx.countsAsCall(slotA) && ctx.countsAsCall(slotB) && !sameBlock;
  if (bothCount && days > 0 && rules.callGap.strength !== 'off' && days < gap) {
    out.push({
      ruleId: 'callGap',
      units: 1,
      message: `${name} has Calls on ${formatDate(a.date)} and ${formatDate(b.date)}, ${days} ${days === 1 ? 'day' : 'days'} apart (minimum ${gap}${slotA.callGapMinDays !== undefined || slotB.callGapMinDays !== undefined ? ` for ${slotA.name} / ${slotB.name}` : ''})`,
    });
  } else if (
    bothCount &&
    days > 0 &&
    rules.spacing.strength !== 'off' &&
    days >= gap &&
    days < rules.spacing.preferredGapDays
  ) {
    out.push({
      ruleId: 'spacing',
      units: 1,
      message: `${name} has Calls ${days} days apart (${formatDate(a.date)} and ${formatDate(b.date)}); ${rules.spacing.preferredGapDays} or more is preferred`,
    });
  }
  return out;
}

/** Potential recovery pair; the model subtracts next-date class members (ruling E). */
export function runRecoveryConflict(ctx: MonthContext, a: Call, b: Call, id: RecoveryRuleId): Cost | undefined {
  const rule = ruleSetting(ctx.dept.rules, id);
  if (rule.strength === 'off' || rule.restHoursAfter === undefined || b.date <= a.date) return undefined;
  const slotA = ctx.slotById.get(a.slotId);
  const slotB = ctx.slotById.get(b.slotId);
  if (!slotA || !slotB || !recoveryMember(ctx, a, id)) return undefined;
  if (b.date === addDays(a.date, 1) && recoveryMember(ctx, b, id)) return undefined;
  const rest = ctx.shift(slotB, b.date).start - ctx.shift(slotA, a.date).end;
  const required = rule.restHoursAfter * (id === 'maxConsecutiveNights' && (isHome(slotA) || isHome(slotB)) ? homeFactor(ruleSetting(ctx.dept.rules, 'maxConsecutiveNights')) : 1);
  if (required === 0 || rest >= required * 60) return undefined;
  const last = id === 'maxConsecutiveNights' ? 'night' : id === 'maxConsecutiveLongShifts' ? 'long shift' : 'working day';
  return { ruleId: id, units: 1, message: `${ctx.doctorName(a.doctorId)} has ${formatHours(rest)} rest between the last ${last} of a run (${slotA.name} on ${formatDate(a.date)}) and ${slotB.name} on ${formatDate(b.date)} (minimum ${required} h${required !== rule.restHoursAfter ? homeRestNote(ctx, slotA, slotB) : ''})` };
}

/** R4: long/day recovery needs max consecutive dates; E nights need only a run end. */
export function runRecoveryCost(ctx: MonthContext, a: Call, b: Call, own: Call[], id: RecoveryRuleId): Cost | undefined {
  const conflict = runRecoveryConflict(ctx, a, b, id);
  return conflict && runReachedMax(ctx, a, own, id) && !runContinues(ctx, a, own, id) ? conflict : undefined;
}
// Preserve the existing night predicate API and exact message/ordering.
export function nightRecoveryConflict(ctx: MonthContext, a: Call, b: Call): Cost | undefined {
  return runRecoveryConflict(ctx, a, b, 'maxConsecutiveNights');
}
export function nightRecoveryCost(ctx: MonthContext, a: Call, b: Call, own: Call[]): Cost | undefined {
  return runRecoveryCost(ctx, a, b, own, 'maxConsecutiveNights');
}

/** How many days apart two Calls can be and still interact through a pair rule. */
export function pairWindowDays(ctx: MonthContext): number {
  const rules = ctx.dept.rules;
  const longest = Math.max(1, ...ctx.slots.flatMap((s) => [s.hours.weekday, s.hours.weekend, s.hours.holiday].filter(Boolean).map((h) => h!.hours)));
  const nights = ruleSetting(rules, 'maxConsecutiveNights');
  const quick = ruleSetting(rules, 'noQuickReturn');
  const long = ruleSetting(rules, 'maxConsecutiveLongShifts');
  const days = ruleSetting(rules, 'maxConsecutiveDays');
  const restHours = Math.max(rules.minRest.strength === 'off' ? 0 : rules.minRest.hours, nights.strength === 'off' ? 0 : nights.restHoursAfter ?? 0, quick.strength === 'off' ? 0 : quick.hours, long.strength === 'off' ? 0 : long.restHoursAfter ?? 0, days.strength === 'off' ? 0 : days.restHoursAfter ?? 0);
  const restReach = Math.ceil((longest + restHours) / 24) + 1;
  const gapReach = rules.callGap.strength === 'off' ? 0 : Math.max(rules.callGap.minDays, ...ctx.slots.map(s => s.callGapMinDays ?? rules.callGap.minDays)) - 1;
  const spacingReach = rules.spacing.strength === 'off' ? 0 : rules.spacing.preferredGapDays - 1;
  return Math.max(restReach, gapReach, spacingReach, 1);
}

export function strengthOf(ctx: MonthContext, ruleId: RuleId): Strength {
  return ruleStrength(ctx.dept.rules, ruleId);
}

export function weightOf(ctx: MonthContext, ruleId: RuleId): number {
  return ruleWeight(ctx.dept.rules, ruleId);
}

function ownerPhrase(owner: Doctor, doctor: Doctor): string {
  return owner.id === doctor.id ? 'their own' : `${owner.name}'s`;
}

function formatHours(minutes: number): string {
  const h = minutes / 60;
  return `${Number.isInteger(h) ? h : h.toFixed(1)} h`;
}

/** Explain the non-default threshold, while default-factor messages stay frozen. */
function homeRestNote(ctx: MonthContext, a: Slot, b: Slot): string {
  const names = [a, b].filter(isHome).map(s => {
    const tier = slotTier(s);
    return `${s.name}: home${tier === 'primary' ? '' : `, ${tier}${s.primarySlotId ? ` for ${ctx.slotName(s.primarySlotId)}` : ''}`}`;
  });
  return `; ${[...new Set(names)].join(' / ')}`;
}
