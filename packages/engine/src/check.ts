/**
 * Set-up checks: problems in a department's configuration that would make
 * generation fail or mislead, reported in plain language before any solving.
 */
import { burdenClassOf, lateFinishThreshold } from './exposure';
import { cycleProblem } from './cycles';
import { slotTier } from './context';
import { datesBetween, isISODate, parseTime, weekdayOf } from './dates';
import { contractedFractionProblem, sessionHoursProblem } from './dutyHours';
import { RULES, ruleSetting } from './rules';
import { staffingCountProblem } from './staffing';
import type { Department } from './types';

export function weekendDaysProblem(weekendDays: unknown): string | undefined {
  if (!Array.isArray(weekendDays)) return undefined;
  const days = new Set<number>();
  for (const day of weekendDays) {
    if (typeof day === 'number' && Number.isInteger(day) && day >= 0 && day <= 6) days.add(day);
  }
  return days.size === 7 ? 'Weekend days must leave at least one non-weekend day.' : undefined;
}

export function checkDepartment(dept: Department): string[] {
  const out: string[] = [];
  const weekendProblem = weekendDaysProblem(dept.weekendDays);
  if (weekendProblem) out.push(weekendProblem);
  const gradeIds = new Set(dept.grades.map((g) => g.id));
  const doctorIds = new Set<string>();
  const slotIds = new Set<string>();
  const codes = new Set<string>();

  for (const d of dept.doctors) {
    if (doctorIds.has(d.id)) out.push(`Two doctors share the id "${d.id}".`);
    doctorIds.add(d.id);
    if (!gradeIds.has(d.gradeId)) out.push(`${d.name} has an unknown Grade "${d.gradeId}".`);
    if (d.activeFrom && !isISODate(d.activeFrom)) out.push(`${d.name}'s start date "${d.activeFrom}" is not a date.`);
    if (d.activeTo && !isISODate(d.activeTo)) out.push(`${d.name}'s end date "${d.activeTo}" is not a date.`);
    const fractionProblem = contractedFractionProblem(d.contractedFraction);
    if (fractionProblem) out.push(`${d.name}'s contracted fraction ${fractionProblem}.`);
  }

  for (const [label, value] of [
    ['OR Day', dept.sessionHours?.orDay],
    ['OPD morning', dept.sessionHours?.opdAm],
    ['OPD afternoon', dept.sessionHours?.opdPm],
    ['Academic Day', dept.sessionHours?.academicDay],
  ] as const) {
    const problem = sessionHoursProblem(value);
    if (problem) out.push(`${dept.name}'s ${label} session length ${problem}.`);
  }

  for (const id of ['minRest', 'noQuickReturn', 'maxConsecutiveNights', 'maxConsecutiveLongShifts', 'maxConsecutiveDays', 'rollingHours', 'weeklyHours'] as const) {
    const factor = ruleSetting(dept.rules, id).homeFactor;
    if (factor !== undefined && (typeof factor !== 'number' || !Number.isFinite(factor) || factor < 0 || factor > 1)) out.push(`${RULES[id].title}: home factor must be a finite number from 0 to 1.`);
  }
  const fairness = dept.rules.fairness;
  if (dept.lateFinishAfter !== undefined && lateFinishThreshold(dept.lateFinishAfter) === undefined) out.push('Late finish threshold must be HH:MM in the 24-hour clock.');
  if ((fairness.lateFinish ?? 0) > 0 && dept.lateFinishAfter === undefined) out.push('Late finish weight has no threshold; it prices nothing.');
  for (const key of ['night', 'lateFinish', 'home', 'backup'] as const) {
    const value = fairness[key];
    if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value) || value < 0)) out.push(`Fairness ${key} weight must be a finite non-negative number.`);
  }
  if (fairness.weekendUnit !== undefined && !['episodes', 'days', 'hours'].includes(fairness.weekendUnit)) out.push('Weekend fairness unit must be episodes, days or hours.');
  if (fairness.burdenWeights !== undefined) {
    const weights = fairness.burdenWeights;
    if (!weights || typeof weights !== 'object' || Array.isArray(weights)) out.push('Burden weights must be a class-to-weight object.');
    else for (const [key, value] of Object.entries(weights)) {
      if (!key.trim() || typeof value !== 'number' || !Number.isFinite(value) || value < 0) out.push(`Burden weight "${key}" must name a class and be a finite non-negative number.`);
      else if (value > 0 && !dept.slots.some(slot => burdenClassOf(slot) === key)) out.push(`Burden weight "${key}" names no Slot class; it prices nothing.`);
    }
  }
  const limit = dept.rules.maxContinuousHours.hours;
  for (const s of dept.slots) {
    if (slotIds.has(s.id)) out.push(`Two Slots share the id "${s.id}".`);
    slotIds.add(s.id);
    if (s.burdenClass !== undefined && typeof s.burdenClass !== 'string') out.push(`${s.name}'s burden class must be text.`);
    if (s.code !== undefined) {
      if (typeof s.code !== 'string' || s.code !== s.code.trim() || !/^[\p{L}\p{Nd}]{1,4}$/u.test(s.code)) {
        out.push(`${s.name}'s code must be trimmed and contain 1-4 letters or digits.`);
      } else {
        const key = s.code.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, d => String(d.charCodeAt(0) & 0x0f)).toLowerCase();
        if (codes.has(key)) out.push(`${s.name}'s code "${s.code}" is used by another Slot.`);
        codes.add(key);
      }
    }
    if (s.presence !== undefined && s.presence !== 'inHouse' && s.presence !== 'home') out.push(`${s.name}'s presence must be inHouse or home.`);
    if (s.tier !== undefined && !['primary', 'backup', 'escalation'].includes(s.tier)) out.push(`${s.name}'s tier must be primary, backup or escalation.`);
    if (s.primarySlotId !== undefined) {
      const primary = dept.slots.find(p => p.id === s.primarySlotId);
      if (!primary) out.push(`${s.name}'s primary Slot is unknown.`);
      else if (primary.id === s.id) out.push(`${s.name} cannot name itself as its primary Slot.`);
      else if (slotTier(primary) !== 'primary') out.push(`${s.name}'s link must name a primary-tier Slot.`);
      if (slotTier(s) === 'primary') out.push(`${s.name} is primary and cannot name a primary Slot.`);
    }
    if (!s.gradeIds.length) out.push(`${s.name} has no Grades allowed to fill it.`);
    for (const g of s.gradeIds) if (!gradeIds.has(g)) out.push(`${s.name} lists an unknown Grade "${g}".`);
    for (const [label, h] of Object.entries(s.hours)) {
      if (!h) continue;
      try {
        parseTime(h.start);
      } catch {
        out.push(`${s.name}'s ${label} start time "${h.start}" is not a time.`);
      }
      if (!(h.hours > 0)) out.push(`${s.name}'s ${label} Call Hours must be more than zero.`);
      if (h.hours > limit) {
        out.push(`${s.name}'s ${label} Call lasts ${h.hours} h, longer than the ${limit} h continuous-duty limit.`);
      }
    }
    const countProblem = staffingCountProblem(s.count);
    if (countProblem) out.push(`${s.name}: ${countProblem}.`);
    else if (s.count) {
      const pool = new Set(dept.doctors.filter(d => s.gradeIds.includes(d.gradeId)).map(d => d.id)).size;
      for (const [label, count] of Object.entries(s.count)) {
        if (count !== undefined && count > 1 && count > pool) out.push(`${s.name}'s ${label} staffing count requires ${count} doctors but only ${pool} distinct doctors have an allowed Grade.`);
      }
    }
    if (dept.rules.callGap.strength !== 'off' && s.callGapMinDays !== undefined && (!Number.isInteger(s.callGapMinDays) || s.callGapMinDays < 1)) out.push(`${s.name}'s Call Gap override must be a whole number of at least 1.`);
    if (ruleSetting(dept.rules, 'maxConsecutiveNights').strength !== 'off' && s.maxConsecutiveNights !== undefined && (!Number.isInteger(s.maxConsecutiveNights) || s.maxConsecutiveNights < 1)) out.push(`${s.name}'s night-run override must be a whole number of at least 1.`);
    const cycleIssue = cycleProblem(s.cycle, doctorIds);
    if (cycleIssue) out.push(`${s.name}'s cycle: ${cycleIssue}.`);
    if (s.cycle && !cycleIssue) {
      const cycle = s.cycle;
      // Check actual calendar runs, including weekday gaps and every hours variant.
      const dates = datesBetween('2026-01-01', '2026-01-14');
      const runs = (test: (date: string) => boolean): number => {
        let run = 0, max = 0;
        for (const date of dates) { run = (!s.weekdays || s.weekdays.includes(weekdayOf(date))) && test(date) ? run + 1 : 0; max = Math.max(max, run); }
        return Math.min(cycle.onDays, !s.weekdays || s.weekdays.length === 7 ? (dates.every(test) ? cycle.onDays : max) : max);
      };
      const hours = Object.values(s.hours).filter(h => h !== undefined);
      const conflict = (id: 'maxConsecutiveDays' | 'maxConsecutiveNights' | 'maxConsecutiveLongShifts' | 'rollingHours', exceeds: boolean): void => {
        const strength = ruleSetting(dept.rules, id).strength;
        if ((strength === 'strict' || strength === 'hard') && exceeds) out.push(`${s.name}'s cycle conflicts with ${RULES[id].title}: shorten onDays, raise or switch off the cap, or accept the named Strict breaks.`);
      };
      conflict('maxConsecutiveDays', runs(() => true) > ruleSetting(dept.rules, 'maxConsecutiveDays').max);
      conflict('maxConsecutiveNights', runs(() => hours.some(h => { try { return parseTime(h.start) + h.hours * 60 > 1440; } catch { return false; } })) > (s.maxConsecutiveNights ?? ruleSetting(dept.rules, 'maxConsecutiveNights').max));
      const long = ruleSetting(dept.rules, 'maxConsecutiveLongShifts');
      conflict('maxConsecutiveLongShifts', runs(() => hours.some(h => h.hours > long.longShiftHours)) > long.max);
      const rolling = ruleSetting(dept.rules, 'rollingHours');
      conflict('rollingHours', Math.min(runs(() => true), rolling.windowHours / 24) * Math.max(...hours.map(h => h.hours)) > rolling.max);
    }
    if (s.cycle !== undefined && s.nightFloat !== undefined) out.push(`${s.name}: choose either a repeating cycle or Night Float, never both.`);
    if (s.weekdays && !s.weekdays.length) out.push(`${s.name} runs on no weekdays.`);
    if (s.nightFloat?.blockLength !== undefined && s.nightFloat.blockLength < 1) {
      out.push(`${s.name}'s Night Float Block length must be at least 1.`);
    }
    if (s.nightFloat?.blockLength && !s.weekdays) {
      out.push(
        `${s.name}: Night Float runs every day, so a block that crosses a month boundary may not be checked the same way in each month.`,
      );
    }
  }
  if (!dept.slots.length) out.push('The department has no Slots.');

  for (const a of dept.attachments) {
    if (!doctorIds.has(a.residentId)) out.push(`An Attachment names an unknown resident "${a.residentId}".`);
    if (!doctorIds.has(a.consultantId)) out.push(`An Attachment names an unknown consultant "${a.consultantId}".`);
    if (a.from > a.to) out.push(`An Attachment for "${a.residentId}" ends before it starts.`);
  }
  const byResident = new Map<string, Department['attachments']>();
  for (const a of dept.attachments) byResident.set(a.residentId, [...(byResident.get(a.residentId) ?? []), a]);
  for (const [id, list] of byResident) {
    const sorted = [...list].sort((x, y) => (x.from < y.from ? -1 : 1));
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i]!.from <= sorted[i - 1]!.to) out.push(`Resident "${id}" has overlapping Attachments.`);
    }
  }

  for (const id of ['maxConsecutiveNights', 'maxConsecutiveLongShifts', 'maxConsecutiveDays'] as const) {
    const rule = ruleSetting(dept.rules, id);
    if (rule.strength !== 'off' && (!Number.isInteger(rule.max) || rule.max < 1)) out.push(`${RULES[id].title}: maximum must be a whole number of at least 1.`);
    if (id !== 'maxConsecutiveNights' && rule.strength !== 'off' && rule.restHoursAfter !== undefined && (!Number.isInteger(rule.restHoursAfter) || rule.restHoursAfter < 1)) out.push(`${RULES[id].title}: recovery hours must be a whole number of at least 1.`);
  }
  const nights = ruleSetting(dept.rules, 'maxConsecutiveNights');
  if (nights.strength !== 'off' && nights.restHoursAfter !== undefined && !(Number.isFinite(nights.restHoursAfter) && nights.restHoursAfter > 0)) out.push('Maximum consecutive nights: recovery hours must be more than zero.');
  const long = ruleSetting(dept.rules, 'maxConsecutiveLongShifts');
  if (long.strength !== 'off' && !(Number.isFinite(long.longShiftHours) && long.longShiftHours > 0)) out.push('Maximum consecutive long shifts: long-shift hours must be more than zero.');
  const quick = ruleSetting(dept.rules, 'noQuickReturn');
  if (quick.strength !== 'off' && !(Number.isFinite(quick.hours) && quick.hours > 0)) out.push('No quick return: hours must be more than zero.');
  const rolling = ruleSetting(dept.rules, 'rollingHours');
  if (rolling.strength !== 'off') {
    if (!(Number.isFinite(rolling.max) && rolling.max > 0)) out.push('Rolling Call hours: maximum hours must be more than zero.');
    if (!Number.isInteger(rolling.windowHours) || rolling.windowHours < 24 || rolling.windowHours % 24 !== 0) out.push('Rolling Call hours: window must be at least 24 hours and a whole number of days.');
  }
  const off = ruleSetting(dept.rules, 'dayOffPer7');
  if (off.strength !== 'off' && off.mode !== 'each-7' && off.mode !== 'average-28') out.push('Free days: choose each 7 or average 28.');

  const a = dept.academicDay;
  if (a) {
    try {
      if (parseTime(a.start) >= parseTime(a.end)) out.push('The Academic Day session ends before it starts.');
    } catch {
      out.push('The Academic Day session times are not valid.');
    }
  }
  if (dept.trainingYearStartMonth < 1 || dept.trainingYearStartMonth > 12) {
    out.push('The Training Year start month must be between 1 and 12.');
  }
  return out;
}

/** Shape validation only: recorded call-back work never changes duty accounting. */
export function callBackHoursProblem(value: number | undefined, shiftHours?: number): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 'Call-back hours must be a finite non-negative number.';
  if (shiftHours !== undefined && value > shiftHours) return 'Call-back hours cannot exceed the Slot availability hours.';
  return undefined;
}
