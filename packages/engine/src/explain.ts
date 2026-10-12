/**
 * Explanations. For any Slot on any date, say what stopped each other doctor
 * from taking it: a Hard rule, another Call that day, or the Strict rules
 * they would have broken. This is what turns "Naji broke the Call Gap" into
 * "Naji broke the Call Gap because Masarra was on leave and Fayez was
 * operating".
 */
import { addDays, formatDate, type ISODate } from './dates';
import type { MonthContext } from './context';
import { callCosts, runRecoveryCost, pairCosts, pairWindowDays, strengthOf, wantedSlots, preferenceSlotName } from './evaluate';
import { dutyWindows, windowCosts, RECOVERY_RULES } from './runs';
import { weekendsOf } from './fairness';
import { callsForSlotDate } from './staffing';
import type { Call, CandidateNote, Doctor, Id } from './types';

const ORDER: Record<CandidateNote['status'], number> = { free: 0, 'would-break': 1, busy: 2, blocked: 3 };

export function candidatesFor(
  ctx: MonthContext,
  calls: Call[],
  date: ISODate,
  slotId: Id,
  exclude?: Id,
): CandidateNote[] {
  const slot = ctx.slotById.get(slotId);
  if (!slot) return [];
  const window = pairWindowDays(ctx);
  const notes: CandidateNote[] = [];
  const cell = callsForSlotDate(calls, date, slotId);
  const holders = new Set((ctx.staffingCount(slot, date) > 1 ? cell : cell.slice(0, 1)).map(c => c.doctorId));

  for (const doctor of ctx.doctors) {
    if (doctor.id === exclude || holders.has(doctor.id)) continue;
    const hard = ctx.hardReasons(doctor, date, slot).filter((r) => r.ruleId !== 'slotNotRunning');
    if (ctx.gradeRank(doctor, slot) < 0) continue; // Not a candidate at all; listing every Grade is noise.
    if (hard.length) {
      notes.push(note(doctor, 'blocked', hard.map((r) => r.message)));
      continue;
    }
    const sameDay = calls.find((c) => c.doctorId === doctor.id && c.date === date);
    if (sameDay) {
      notes.push(note(doctor, 'busy', [`on call as ${ctx.slotName(sameDay.slotId)} that day`]));
      continue;
    }

    const reasons: string[] = [];
    let blocked = false;
    const candidate: Call = { doctorId: doctor.id, date, slotId };
    for (const c of callCosts(ctx, doctor, date, slot)) {
      const s = strengthOf(ctx, c.ruleId);
      if (s === 'hard') blocked = true;
      if (s === 'hard' || s === 'strict') reasons.push(shorten(c.message, doctor));
    }
    const own = [...ctx.recentHistory, ...calls].filter((c) => c.doctorId === doctor.id);
    for (const other of own) {
      const days = ctx.daysSince(other.date, date);
      if (Math.abs(days) > window || days === 0) continue;
      const [a, b] = days > 0 ? [other, candidate] : [candidate, other];
      const recovery = RECOVERY_RULES.flatMap(id => {
        const cost = runRecoveryCost(ctx, a, b, [...own, candidate], id);
        return cost ? [cost] : [];
      });
      for (const c of [...pairCosts(ctx, a, b), ...recovery]) {
        const s = strengthOf(ctx, c.ruleId);
        if (s === 'hard') blocked = true;
        if (s === 'hard' || s === 'strict') reasons.push(shorten(c.message, doctor));
      }
    }
    // Cycle edges span a complete template, beyond ordinary pair-rule reach.
    for (const cycleSlot of ctx.slots) {
      if (!cycleSlot.cycle) continue;
      const rest = strengthOf(ctx, 'cycleRest');
      if (rest !== 'strict' && rest !== 'hard') continue;
      for (const segment of ctx.cycleSegments(cycleSlot)) {
        const held = own.some(c => c.slotId === cycleSlot.id && segment.dates.includes(c.date));
        const candidateHolds = candidate.slotId === cycleSlot.id && segment.dates.includes(candidate.date);
        const offEnd = addDays(segment.end, cycleSlot.cycle.offDays);
        const inOff = (d: ISODate): boolean => d > segment.end && d <= offEnd;
        const clash = held && inOff(date) ? candidate : candidateHolds ? own.find(c => inOff(c.date)) : undefined;
        if (!clash) continue;
        if (rest === 'hard') blocked = true;
        reasons.push(`Cycle rest: line ${segment.line + 1} (${segment.start} to ${segment.end}) requires no Call on ${clash.date}`);
      }
    }
    if (slot.cycle) {
      const segments = ctx.cycleSegments(slot);
      const segment = segments.find(s => s.dates.includes(date));
      if (segment) {
        const membershipReason = (id: 'cycleBlock' | 'cycleRhythm', conflicts: boolean): void => {
          const strength = strengthOf(ctx, id);
          if (!conflicts || (strength !== 'strict' && strength !== 'hard')) return;
          if (strength === 'hard') blocked = true;
          reasons.push(`${id === 'cycleBlock' ? 'Cycle Block' : 'Cycle rhythm'}: changing holders on line ${segment.line + 1} (${segment.start} to ${segment.end})`);
        };
        const adjacent = [segment.dates[segment.dates.indexOf(date) - 1], segment.dates[segment.dates.indexOf(date) + 1]].filter((d): d is ISODate => d !== undefined);
        membershipReason('cycleBlock', adjacent.some(d => {
          const holders = [...ctx.recentHistory, ...calls].filter(c => c.slotId === slotId && c.date === d);
          return holders.length > 0 && !holders.some(c => c.doctorId === doctor.id);
        }));
        const held = own.some(c => c.slotId === slotId && segment.dates.includes(c.date));
        membershipReason('cycleRhythm', !held && segments.some(s => {
          if (s.line !== segment.line || Math.abs(s.repetition - segment.repetition) !== 1) return false;
          const holders = [...ctx.recentHistory, ...calls].filter(c => c.slotId === slotId && s.dates.includes(c.date));
          return holders.length > 0 && !holders.some(c => c.doctorId === doctor.id);
        }));
      }
    }
    const windows = dutyWindows(ctx);
    if (windows.length) {
      const before = new Map(windowCosts(ctx, own, windows).map(c => [c.key, c.units]));
      for (const cost of windowCosts(ctx, [...own, candidate], windows)) {
        const s = strengthOf(ctx, cost.ruleId);
        if (cost.units <= (before.get(cost.key) ?? 0)) continue;
        if (s === 'hard') blocked = true;
        if (s === 'hard' || s === 'strict') reasons.push(shorten(cost.message, doctor));
      }
    }
    if (ctx.countsAsCall(slot) && ctx.inMonth(date)) {
      const counting = calls.filter((c) => c.doctorId === doctor.id && ctx.inMonth(c.date) && countsAsCall(ctx, c));
      const limit = ctx.maxCalls(doctor);
      const s = strengthOf(ctx, 'maxCallsPerMonth');
      if (limit !== undefined && (s === 'strict' || s === 'hard') && counting.length + 1 > limit) {
        if (s === 'hard') blocked = true;
        reasons.push(`would have ${counting.length + 1} Calls this month (maximum ${limit})`);
      }
      const wlimit = ctx.maxWeekends(doctor);
      const ws = strengthOf(ctx, 'maxWeekendsPerMonth');
      if (wlimit !== undefined && (ws === 'strict' || ws === 'hard') && ctx.isWeekend(date)) {
        const worked = weekendsWorked(ctx, [...ctx.recentHistory, ...calls].filter((c) => c.doctorId === doctor.id));
        const run = ctx.weekendRuns().find((r) => r.includes(date));
        if (run && !worked.has(run[0]!) && worked.size + 1 > wlimit) {
          if (ws === 'hard') blocked = true;
          reasons.push(`would work ${worked.size + 1} weekends this month (maximum ${wlimit})`);
        }
      }
    }
    const status = blocked ? 'blocked' : reasons.length ? 'would-break' : 'free';
    if (wantedSlots(ctx, doctor.id).some(w => w.slotId === slot.id) && !calls.some(c => c.doctorId === doctor.id && c.slotId === slot.id && ctx.inMonth(c.date))) reasons.push(`requested ${preferenceSlotName(slot)} this month`);
    notes.push(note(doctor, status, reasons));
  }
  return notes.sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.doctorName.localeCompare(b.doctorName));
}

/** "Fawwaz — on leave; Ziyad — on call as Junior Ward that day; …" */
export function summarise(notes: CandidateNote[], limit = 6): string {
  if (!notes.length) return 'no doctor of an allowed Grade exists';
  const shown = notes.slice(0, limit).map((n) =>
    n.status === 'free' ? `${n.doctorName} — free` : `${n.doctorName} — ${n.reasons.join('; ')}`,
  );
  const more = notes.length > limit ? `; and ${notes.length - limit} more` : '';
  return shown.join('; ') + more;
}

export function emptySlotMessage(
  ctx: MonthContext,
  date: ISODate,
  slotId: Id,
  notes: CandidateNote[],
  generated = false,
  shortage?: { required: number; assigned: number; missing: number },
): string {
  if (shortage) {
    const head = `${ctx.slotName(slotId)} on ${formatDate(date)} has ${shortage.assigned} of ${shortage.required} doctors; ${shortage.missing} more ${shortage.missing === 1 ? 'is' : 'are'} required.`;
    return notes.length ? `${head} ${summarise(notes)}.` : head;
  }
  const head = `${ctx.slotName(slotId)} on ${formatDate(date)} is empty`;
  if (!notes.length) return `${head}: no doctor of an allowed Grade exists.`;
  if (notes.every((n) => n.status === 'blocked')) {
    return `${head}: every doctor who could fill it is blocked by a Hard rule. ${summarise(notes)}.`;
  }
  if (generated) {
    return `${head}: filling it would have left another Slot empty or broken a Hard rule. ${summarise(notes)}.`;
  }
  return `${head}. ${summarise(notes)}.`;
}

/** The weekends touching this month (identified by their first date) on which these Calls fall. */
export function weekendsWorked(ctx: MonthContext, calls: Call[]): Set<ISODate> {
  const touching = new Set(ctx.weekendRuns().map((r) => r[0]!));
  return new Set([...weekendsOf(ctx, calls)].filter((k) => touching.has(k)));
}

function countsAsCall(ctx: MonthContext, c: Call): boolean {
  const slot = ctx.slotById.get(c.slotId);
  return !!slot && ctx.countsAsCall(slot);
}

function note(doctor: Doctor, status: CandidateNote['status'], reasons: string[]): CandidateNote {
  return { doctorId: doctor.id, doctorName: doctor.name, status, reasons };
}

/** "Nawra has Calls on …" → "has Calls on …" when listed under Nawra's name. */
function shorten(message: string, doctor: Doctor): string {
  if (message.startsWith(`${doctor.name}'s `)) return `their ${message.slice(doctor.name.length + 3)}`;
  if (message.startsWith(`${doctor.name} `)) return message.slice(doctor.name.length + 1);
  return message;
}
