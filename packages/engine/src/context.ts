/**
 * Facts about one department-month, resolved once and shared by the optimiser,
 * the validator and the explanations: who is available, whose OR Day it is,
 * when each Call starts and ends, and which dates form weekends and Blocks.
 */
import {
  addDays,
  datesBetween,
  diffDays,
  formatDate,
  fromDayNumber,
  monthDates,
  monthOf,
  parseTime,
  toDayNumber,
  weekdayOf,
  WEEKDAY_NAMES,
  yearOf,
  type ISODate,
} from './dates';
import { ruleSetting } from './rules';
import { cycleGrid, cyclePhaseAllows, cycleSegmentAt, type CycleSegment } from './cycles';
import { slotStaffingCount } from './staffing';
import type {
  Call,
  ClinicPart,
  Department,
  Doctor,
  Grade,
  Holiday,
  Id,
  Leave,
  MonthInput,
  Preference,
  RuleId,
  Slot,
} from './types';

export interface Shift {
  /** Minutes since 1970-01-01 00:00. */
  start: number;
  end: number;
  hours: number;
  /** Set when the Call runs overnight: the date on which it ends. */
  postCallDate?: ISODate;
}

export interface HardReason {
  ruleId: RuleId;
  message: string;
}

/** How far back history matters: Call Gap, rest, Night Float rest, weekly-hours window. */
const HISTORY_LOOKBACK_DAYS = 42;

export class MonthContext {
  readonly dept: Department;
  readonly month: string;
  readonly dates: ISODate[];
  readonly firstDate: ISODate;
  readonly lastDate: ISODate;
  readonly doctors: Doctor[];
  readonly slots: Slot[];
  readonly doctorById = new Map<Id, Doctor>();
  readonly slotById = new Map<Id, Slot>();
  readonly gradeById = new Map<Id, Grade>();
  readonly residentGradeIds: Set<Id>;
  /** Calls before this month, oldest first, within the look-back window. */
  readonly recentHistory: Call[];
  /** Every Call supplied as history, for carry-over counts. */
  readonly history: Call[];
  readonly preferences: Preference[];
  readonly input: MonthInput;

  private readonly weekendDays: Set<number>;
  private readonly holidayByDate = new Map<ISODate, Holiday>();
  private readonly leavesByDoctor = new Map<Id, Leave[]>();
  private readonly approvedOff = new Set<string>();
  private readonly shiftCache = new Map<string, Shift>();

  constructor(input: MonthInput) {
    this.input = input;
    this.dept = input.department;
    this.month = input.month;
    this.dates = monthDates(input.month);
    this.firstDate = this.dates[0]!;
    this.lastDate = this.dates[this.dates.length - 1]!;
    this.doctors = this.dept.doctors;
    this.slots = this.dept.slots;
    for (const d of this.doctors) this.doctorById.set(d.id, d);
    for (const s of this.slots) this.slotById.set(s.id, s);
    for (const g of this.dept.grades) this.gradeById.set(g.id, g);
    this.residentGradeIds = new Set(this.dept.grades.filter((g) => g.isResident).map((g) => g.id));
    this.weekendDays = new Set(this.dept.weekendDays);
    for (const h of this.dept.holidays) for (const d of datesBetween(h.from, h.to)) this.holidayByDate.set(d, h);
    for (const l of input.leaves ?? []) {
      const list = this.leavesByDoctor.get(l.doctorId) ?? [];
      list.push(l);
      this.leavesByDoctor.set(l.doctorId, list);
    }
    for (const r of input.dayOffRequests ?? []) if (r.status === 'approved') this.approvedOff.add(`${r.doctorId}|${r.date}`);
    this.preferences = input.preferences ?? [];
    // Off (including absent legacy entries) preserves the frozen 42-day path.
    // Enabled user-configured windows may need older supplied Calls.
    const finite = (n: number | undefined): number => n !== undefined && Number.isFinite(n) && n > 0 ? n : 0;
    const nights = ruleSetting(this.dept.rules, 'maxConsecutiveNights');
    const long = ruleSetting(this.dept.rules, 'maxConsecutiveLongShifts');
    const days = ruleSetting(this.dept.rules, 'maxConsecutiveDays');
    const rolling = ruleSetting(this.dept.rules, 'rollingHours');
    const quick = ruleSetting(this.dept.rules, 'noQuickReturn');
    const longest = Math.max(1, ...this.slots.flatMap(s => Object.values(s.hours).map(h => finite(h?.hours))));
    const restHours = Math.max(nights.strength === 'off' ? 0 : finite(nights.restHoursAfter), quick.strength === 'off' ? 0 : finite(quick.hours));
    const lookback = Math.ceil(Math.max(
      HISTORY_LOOKBACK_DAYS,
      ...this.slots.map(s => s.cycle ? finite(s.cycle.onDays) + finite(s.cycle.offDays) : 0),
      nights.strength === 'off' ? 0 : finite(nights.max) + 1,
      long.strength === 'off' ? 0 : finite(long.max) + 1,
      days.strength === 'off' ? 0 : finite(days.max) + 1,
      rolling.strength === 'off' ? 0 : finite(rolling.windowHours) / 24,
      restHours > 0 ? (longest + restHours) / 24 + 1 : 0,
    ));
    const lookbackStart = addDays(this.firstDate, -lookback);
    this.history = [...(input.history ?? [])].filter((c) => c.date < this.firstDate).sort(byDate);
    this.recentHistory = this.history.filter((c) => c.date >= lookbackStart);
  }

  // ── Calendar ───────────────────────────────────────────────────────────────

  inMonth(date: ISODate): boolean {
    return monthOf(date) === this.month;
  }

  isWeekend(date: ISODate): boolean {
    return this.weekendDays.has(weekdayOf(date));
  }

  holidayOn(date: ISODate): Holiday | undefined {
    return this.holidayByDate.get(date);
  }

  slotRuns(slot: Slot, date: ISODate): boolean {
    return !slot.weekdays || slot.weekdays.includes(weekdayOf(date));
  }

  staffingCount(slot: Slot, date: ISODate): number {
    return slotStaffingCount(slot, date, this.dept.weekendDays, !!this.holidayOn(date));
  }

  countsAsCall(slot: Slot): boolean {
    return slot.countsAsCall ?? !slot.nightFloat;
  }

  shift(slot: Slot, date: ISODate): Shift {
    const key = `${slot.id}|${date}`;
    const cached = this.shiftCache.get(key);
    if (cached) return cached;
    const hours = this.holidayOn(date)
      ? slot.hours.holiday ?? slot.hours.weekend ?? slot.hours.weekday
      : this.isWeekend(date)
        ? slot.hours.weekend ?? slot.hours.weekday
        : slot.hours.weekday;
    const day = toDayNumber(date);
    const start = day * 1440 + parseTime(hours.start);
    const end = start + Math.round(hours.hours * 60);
    const shift: Shift = { start, end, hours: hours.hours };
    if (end > (day + 1) * 1440) shift.postCallDate = fromDayNumber(Math.floor((end - 1) / 1440));
    this.shiftCache.set(key, shift);
    return shift;
  }

  /** Per-date Call contribution for an hours rule; sessions remain separate. */
  callHours(slot: Slot, date: ISODate, setting: { homeFactor?: number }): number {
    const hours = this.shift(slot, date).hours;
    const factor = isHome(slot) ? homeFactor(setting) : 1;
    return factor === 1 ? hours : hours * factor;
  }

  isOvernight(slot: Slot, date: ISODate): boolean {
    return this.shift(slot, date).postCallDate !== undefined;
  }

  isLongShift(slot: Slot, date: ISODate, threshold: number): boolean {
    return this.shift(slot, date).hours > threshold;
  }

  effectiveGapDays(a: Slot, b: Slot): number {
    if (this.dept.rules.callGap.strength === 'off') return this.dept.rules.callGap.minDays;
    return Math.min(a.callGapMinDays ?? this.dept.rules.callGap.minDays, b.callGapMinDays ?? this.dept.rules.callGap.minDays);
  }

  /** Both dates fall in one unbroken run of weekend days. */
  sameWeekend(a: ISODate, b: ISODate): boolean {
    const [from, to] = a <= b ? [a, b] : [b, a];
    return datesBetween(from, to).every((d) => this.isWeekend(d));
  }

  /** Runs of consecutive weekend days that touch this month, including days just outside it. */
  weekendRuns(): ISODate[][] {
    return runs(
      datesBetween(addDays(this.firstDate, -6), addDays(this.lastDate, 6)).filter((d) => this.isWeekend(d)),
    ).filter((run) => run.some((d) => this.inMonth(d)));
  }

  /**
   * Night Float Blocks for a Slot: runs of consecutive nights the Slot runs,
   * split into `blockLength` pieces counted from the start of each run. Runs
   * that began last month are traced back so Blocks line up across months.
   */
  nightFloatBlocks(slot: Slot): ISODate[][] {
    const len = slot.nightFloat?.blockLength;
    const span = datesBetween(addDays(this.firstDate, -35), addDays(this.lastDate, 35)).filter((d) =>
      this.slotRuns(slot, d),
    );
    const blocks: ISODate[][] = [];
    for (const run of runs(span)) {
      if (!len || len >= run.length) blocks.push(run);
      else for (let i = 0; i < run.length; i += len) blocks.push(run.slice(i, i + len));
    }
    return blocks.filter((b) => b.some((d) => this.inMonth(d)));
  }

  /** Whole calendar segments, including the previous repetition for history edges.
   * Non-running dates contribute no variables, but never move a segment boundary. */
  cycleSegments(slot: Slot): CycleSegment[] {
    if (!slot.cycle) return [];
    const length = slot.cycle.onDays + slot.cycle.offDays;
    return cycleGrid(slot.cycle, addDays(this.firstDate, -length), this.lastDate)
      .map(segment => ({ ...segment, dates: segment.dates.filter(date => this.slotRuns(slot, date)) }));
  }

  // ── People ─────────────────────────────────────────────────────────────────

  doctorName(id: Id): string {
    return this.doctorById.get(id)?.name ?? id;
  }

  slotName(id: Id): string {
    return this.slotById.get(id)?.name ?? id;
  }

  isResident(doctor: Doctor): boolean {
    return this.residentGradeIds.has(doctor.gradeId);
  }

  isActive(doctor: Doctor, date: ISODate): boolean {
    return (!doctor.activeFrom || date >= doctor.activeFrom) && (!doctor.activeTo || date <= doctor.activeTo);
  }

  leaveOn(doctorId: Id, date: ISODate): Leave | undefined {
    return this.leavesByDoctor.get(doctorId)?.find((l) => l.from <= date && date <= l.to);
  }

  hasApprovedDayOff(doctorId: Id, date: ISODate): boolean {
    return this.approvedOff.has(`${doctorId}|${date}`);
  }

  /** Position of the doctor's Grade in the Slot's list, or -1 when not allowed. */
  gradeRank(doctor: Doctor, slot: Slot): number {
    return slot.gradeIds.indexOf(doctor.gradeId);
  }

  /** Grade allowed and not excluded by an Exception. */
  canFill(doctor: Doctor, slot: Slot): boolean {
    return this.gradeRank(doctor, slot) >= 0 && !doctor.exception?.excludedSlotIds?.includes(slot.id);
  }

  /** Everything that makes a Call impossible, regardless of the rest of the Rota. */
  hardReasons(doctor: Doctor, date: ISODate, slot: Slot): HardReason[] {
    const out: HardReason[] = [];
    if (!cyclePhaseAllows(slot, doctor.id, date)) {
      const segment = cycleSegmentAt(slot.cycle!, date);
      out.push({ ruleId: 'excludedSlot', message: `their cycle start line excludes line ${segment.line + 1} (${segment.start} to ${segment.end}) of ${slot.name}` });
    }
    if (!this.slotRuns(slot, date)) {
      out.push({ ruleId: 'slotNotRunning', message: `${slot.name} does not run on ${formatDate(date)}` });
    }
    if (!this.isActive(doctor, date)) out.push({ ruleId: 'inactive', message: 'not in the department on that date' });
    const leave = this.leaveOn(doctor.id, date);
    if (leave) out.push({ ruleId: 'leave', message: leave.type ? `on ${leave.type} leave` : 'on leave' });
    if (this.hasApprovedDayOff(doctor.id, date)) out.push({ ruleId: 'dayOff', message: 'has an approved day off' });
    if (this.gradeRank(doctor, slot) < 0) {
      const grade = this.gradeById.get(doctor.gradeId)?.name ?? doctor.gradeId;
      out.push({ ruleId: 'grade', message: `${grade} cannot fill ${slot.name}` });
    }
    if (doctor.exception?.excludedSlotIds?.includes(slot.id)) {
      out.push({ ruleId: 'excludedSlot', message: `never fills ${slot.name}` });
    }
    if (doctor.exception?.blockedWeekdays?.includes(weekdayOf(date))) {
      out.push({ ruleId: 'blockedWeekday', message: `never on call on ${WEEKDAY_NAMES[weekdayOf(date)]}s` });
    }
    return out;
  }

  /** Dates in `dates` on which the doctor could be on call in at least one Slot. */
  availableDays(doctor: Doctor, dates: ISODate[]): number {
    let n = 0;
    for (const d of dates) {
      if (!this.isActive(doctor, d) || this.leaveOn(doctor.id, d) || this.hasApprovedDayOff(doctor.id, d)) continue;
      if (doctor.exception?.blockedWeekdays?.includes(weekdayOf(d))) continue;
      if (this.slots.some((s) => this.slotRuns(s, d) && this.canFill(doctor, s))) n++;
    }
    return n;
  }

  // ── Sessions ───────────────────────────────────────────────────────────────

  /** The consultant a resident is attached to on a date. */
  attachedConsultant(doctorId: Id, date: ISODate): Doctor | undefined {
    const a = this.dept.attachments.find((x) => x.residentId === doctorId && x.from <= date && date <= x.to);
    return a ? this.doctorById.get(a.consultantId) : undefined;
  }

  /**
   * Whose OR Day it is for this doctor on this date: the doctor themself (own
   * sessions) or their attached consultant. Undefined when it is not an OR Day.
   */
  orDayOwner(doctor: Doctor, date: ISODate): Doctor | undefined {
    if (hasOr(doctor, date)) return doctor;
    const consultant = this.attachedConsultant(doctor.id, date);
    if (consultant && hasOr(consultant, date)) return consultant;
    return undefined;
  }

  clinicParts(doctor: Doctor, date: ISODate): Set<ClinicPart> {
    const parts = new Set<ClinicPart>();
    for (const p of clinicPartsOf(doctor, date)) parts.add(p);
    const consultant = this.attachedConsultant(doctor.id, date);
    if (consultant) for (const p of clinicPartsOf(consultant, date)) parts.add(p);
    return parts;
  }

  /** The Academic Day session on this date, in absolute minutes, if there is one. */
  academicSession(date: ISODate): { start: number; end: number } | undefined {
    const a = this.dept.academicDay;
    if (!a || weekdayOf(date) !== a.weekday || this.holidayOn(date)) return undefined;
    const day = toDayNumber(date) * 1440;
    return { start: day + parseTime(a.start), end: day + parseTime(a.end) };
  }

  releasedForAcademicDay(doctor: Doctor): boolean {
    const a = this.dept.academicDay;
    if (!a) return false;
    if (a.notReleased?.includes(doctor.id)) return false;
    if (a.alsoReleased?.includes(doctor.id)) return true;
    const grades = a.releasedGradeIds ?? [...this.residentGradeIds];
    return grades.includes(doctor.gradeId);
  }

  // ── Limits ─────────────────────────────────────────────────────────────────

  maxCalls(doctor: Doctor): number | undefined {
    if (doctor.exception?.maxCallsPerMonth !== undefined) return doctor.exception.maxCallsPerMonth;
    const r = this.dept.rules.maxCallsPerMonth;
    if (doctor.trainingLevel !== undefined && r.byTrainingLevel?.[String(doctor.trainingLevel)] !== undefined) {
      return r.byTrainingLevel[String(doctor.trainingLevel)];
    }
    return r.byGrade?.[doctor.gradeId] ?? r.default;
  }

  /** The limit that would apply to this doctor without their Exception. */
  usualMaxCalls(doctor: Doctor): number | undefined {
    return this.maxCalls({ ...doctor, exception: { ...doctor.exception, maxCallsPerMonth: undefined } });
  }

  maxWeekends(doctor: Doctor): number | undefined {
    if (doctor.exception?.maxWeekendsPerMonth !== undefined) return doctor.exception.maxWeekendsPerMonth;
    const r = this.dept.rules.maxWeekendsPerMonth;
    return r.byGrade?.[doctor.gradeId] ?? r.default;
  }

  /** Did this doctor work the named Holiday in the previous year? */
  workedHolidayLastYear(doctorId: Id, holiday: Holiday): boolean {
    const lastYear = yearOf(holiday.from) - 1;
    if (this.input.holidayHistory?.some((h) => h.doctorId === doctorId && h.holidayName === holiday.name && h.year === lastYear)) {
      return true;
    }
    return this.history.some((c) => {
      if (c.doctorId !== doctorId) return false;
      const h = this.holidayOn(c.date);
      return h?.name === holiday.name && yearOf(h.from) === lastYear;
    });
  }

  /** The first date of the Training Year this month belongs to. */
  trainingYearStart(): ISODate {
    const startMonth = this.dept.trainingYearStartMonth;
    const year = yearOf(this.firstDate);
    const m = Number(this.month.slice(5, 7));
    const y = m >= startMonth ? year : year - 1;
    return `${y}-${String(startMonth).padStart(2, '0')}-01`;
  }

  daysSince(a: ISODate, b: ISODate): number {
    return diffDays(a, b);
  }
}

/**
 * The doctor's session (day-work) hours on this date: the department's OR-day,
 * OPD and Academic-Day lengths for the sessions the doctor actually has that
 * day — their own or their attached consultant's OR Day, their own or
 * inherited OPD parts, and the Academic Day release. An unconfigured session
 * kind contributes 0 h. Sessions do not accrue on Leave, an approved day off
 * or a Holiday: hours that were not worked never break weekly hours (ruling
 * G1). Call hours are separate: `ctx.shift`.
 */
export function sessionHoursOf(ctx: MonthContext, doctorId: Id, date: ISODate): number {
  const doctor = ctx.doctorById.get(doctorId);
  const config = ctx.dept.sessionHours;
  if (!doctor || !config) return 0;
  if (ctx.leaveOn(doctorId, date) || ctx.hasApprovedDayOff(doctorId, date) || ctx.holidayOn(date)) return 0;
  let hours = 0;
  if (config.orDay && ctx.orDayOwner(doctor, date)) hours += config.orDay;
  if (config.opdAm || config.opdPm) {
    for (const part of ctx.clinicParts(doctor, date)) hours += part === 'am' ? config.opdAm ?? 0 : config.opdPm ?? 0;
  }
  if (config.academicDay && ctx.academicSession(date) && ctx.releasedForAcademicDay(doctor)) hours += config.academicDay;
  return hours;
}

function hasOr(doctor: Doctor, date: ISODate): boolean {
  const s = doctor.sessions;
  if (!s) return false;
  if (s.orDates?.includes(date)) return true;
  return !!s.orWeekdays?.includes(weekdayOf(date)) && !s.orCancelled?.includes(date);
}

function clinicPartsOf(doctor: Doctor, date: ISODate): ClinicPart[] {
  const s = doctor.sessions;
  if (!s) return [];
  const out: ClinicPart[] = [];
  if (!s.clinicCancelled?.includes(date)) {
    for (const c of s.clinics ?? []) if (c.weekday === weekdayOf(date)) out.push(c.part);
  }
  for (const c of s.clinicDates ?? []) if (c.date === date) out.push(c.part);
  return out;
}

/** Splits sorted dates into runs of consecutive days. */
function runs(dates: ISODate[]): ISODate[][] {
  const out: ISODate[][] = [];
  for (const d of dates) {
    const last = out[out.length - 1];
    if (last && diffDays(last[last.length - 1]!, d) === 1) last.push(d);
    else out.push([d]);
  }
  return out;
}

function byDate(a: Call, b: Call): number {
  return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
}

/** Tolerant identity reads never mutate old or future documents. */
export function slotPresence(slot: Slot): 'inHouse' | 'home' {
  return slot.presence === 'home' ? 'home' : 'inHouse';
}
export function slotTier(slot: Slot): 'primary' | 'backup' | 'escalation' {
  return slot.tier === 'backup' || slot.tier === 'escalation' ? slot.tier : 'primary';
}
export function isHome(slot: Slot): boolean {
  return slotPresence(slot) === 'home';
}

/** Absence is full contribution; shape checks report invalid configured values. */
export function homeFactor(setting: { homeFactor?: number }): number {
  return setting.homeFactor ?? 1;
}
