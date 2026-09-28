import {
  addDays,
  datesInMonth,
  monthGrid,
  monthOf,
  todayISO,
  weekdayOf,
  type ISODate,
  type MonthKey,
  type Weekday,
} from './dates';
import {
  allCallsFor,
  displayName,
  indexForMonth,
  isHoliday,
  isOnLeave,
  isOpdDay,
  isOrDay,
  isWeekendDay,
  rotaForMonth,
} from './calendar';
import { validateMonth } from './validator';
import type { AppState, DayAssignment, PersonId, Violation } from './types';

export interface DayView {
  date: ISODate;
  inMonth: boolean;
  isToday: boolean;
  isWeekend: boolean;
  isHoliday: boolean;
  weekday: Weekday;
  assignment: DayAssignment;
  residentName?: string;
  consultantName?: string;
  /** Who is post-call that day (they held the call the previous night). */
  postCallResidentName?: string;
  postCallConsultantName?: string;
  /** Teams with an operating list that day. */
  orTeams: string[];
  /** Teams with an OPD clinic that afternoon. */
  opdTeams: string[];
  /** Names of everyone on leave that day. */
  onLeave: string[];
  violations: Violation[];
}

export interface MonthView {
  month: MonthKey;
  weekStartsOn: Weekday;
  /** 6 rows × 7 days, ready to render. */
  rows: DayView[][];
  byDate: Record<ISODate, DayView>;
  violations: Violation[];
  hardCount: number;
  softCount: number;
  summary: {
    daysInMonth: number;
    /** Dates with both a resident and a consultant assigned. */
    assigned: number;
    uncovered: number;
  };
}

/**
 * Everything a calendar cell needs, computed once. Both apps render from this,
 * so the web grid and the iOS grid can never show different facts.
 */
export function monthView(state: AppState, month: MonthKey, today: ISODate = todayISO()): MonthView {
  const index = indexForMonth(state, month);
  const validation = validateMonth(state, month);
  const rota = rotaForMonth(state, month);
  const cells = monthGrid(month, state.settings.weekStartsOn);
  const day = today;

  const byDate: Record<ISODate, DayView> = {};
  for (const date of cells) {
    const assignment = rota.assignments[date] ?? {};
    const previous = rota.assignments[addDays(date, -1)] ?? {};
    const postResident = previous.residentId;
    const postConsultant = previous.consultantId;

    const view: DayView = {
      date,
      inMonth: monthOf(date) === month,
      isToday: date === day,
      isWeekend: isWeekendDay(index, date),
      isHoliday: isHoliday(index, date),
      weekday: weekdayOf(date),
      assignment,
      residentName: assignment.residentId ? displayName(index, assignment.residentId) : undefined,
      consultantName: assignment.consultantId
        ? displayName(index, assignment.consultantId)
        : undefined,
      postCallResidentName: postResident ? displayName(index, postResident) : undefined,
      postCallConsultantName: postConsultant ? displayName(index, postConsultant) : undefined,
      orTeams: state.teams.filter((team) => isOrDay(index, team.id, date)).map((team) => team.name),
      opdTeams: state.teams
        .filter((team) => isOpdDay(index, team.id, date))
        .map((team) => team.name),
      onLeave: state.leaves
        .filter((leave) => isOnLeave(index, leave.personId, date))
        .map((leave) => displayName(index, leave.personId)),
      violations: validation.byDate[date] ?? [],
    };
    byDate[date] = view;
  }

  const rows: DayView[][] = [];
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7).map((d) => byDate[d]!));

  // Coverage is counted over the real dates of the month, not the padded grid,
  // so the "18/30 covered" figure always refers to days a doctor would be called.
  const monthDates = datesInMonth(month);
  const assignedDates = monthDates.filter((date) => {
    const day = rota.assignments[date];
    return Boolean(day?.residentId && day?.consultantId);
  });

  return {
    month,
    weekStartsOn: state.settings.weekStartsOn,
    rows,
    byDate,
    violations: validation.violations,
    hardCount: validation.hardCount,
    softCount: validation.softCount,
    summary: {
      daysInMonth: monthDates.length,
      assigned: assignedDates.length,
      uncovered: monthDates.length - assignedDates.length,
    },
  };
}

export interface TodayInfo {
  today: ISODate;
  residentName?: string;
  consultantName?: string;
  postCallResidentName?: string;
  postCallConsultantName?: string;
  onLeave: string[];
  orTeams: string[];
  opdTeams: string[];
  /** Next call date for the person this device belongs to, if set. */
  myNextCall?: { date: ISODate; daysAway: number };
  myPostCall?: boolean;
}

/** The "who is on now" panel on the iOS home screen and the web header. */
export function todayInfo(state: AppState, date: ISODate = todayISO()): TodayInfo {
  const index = indexForMonth(state, monthOf(date));
  const rota = rotaForMonth(state, monthOf(date));
  const previous = rota.assignments[addDays(date, -1)] ?? {};
  const assignment = rota.assignments[date] ?? {};

  const info: TodayInfo = {
    today: date,
    residentName: assignment.residentId ? displayName(index, assignment.residentId) : undefined,
    consultantName: assignment.consultantId
      ? displayName(index, assignment.consultantId)
      : undefined,
    postCallResidentName: previous.residentId
      ? displayName(index, previous.residentId)
      : undefined,
    postCallConsultantName: previous.consultantId
      ? displayName(index, previous.consultantId)
      : undefined,
    onLeave: state.leaves
      .filter((leave) => isOnLeave(index, leave.personId, date))
      .map((leave) => displayName(index, leave.personId)),
    orTeams: state.teams.filter((team) => isOrDay(index, team.id, date)).map((t) => t.name),
    opdTeams: state.teams.filter((team) => isOpdDay(index, team.id, date)).map((t) => t.name),
  };

  const me = state.settings.currentUserId;
  if (me) {
    const upcoming = allCallsFor(state, me)
      .filter((callDate) => callDate >= date)
      .sort();
    const next = upcoming[0];
    if (next) {
      info.myNextCall = { date: next, daysAway: Math.round((Date.parse(next) - Date.parse(date)) / 86_400_000) };
    }
    info.myPostCall = previous.residentId === me || previous.consultantId === me;
  }
  return info;
}

/** Every call for one person in a month, for the person drawer in the UI. */
export function personMonthCalls(
  state: AppState,
  personId: PersonId,
  month: MonthKey,
): ISODate[] {
  const rota = rotaForMonth(state, month);
  return datesInMonth(month).filter((date) => {
    const day = rota.assignments[date];
    return day?.residentId === personId || day?.consultantId === personId;
  });
}

export interface CoverageGap {
  date: ISODate;
  missing: ('resident' | 'consultant')[];
  reason?: string;
}

/** Dates in the month with nobody on call, with the reason. */
export function coverageGaps(state: AppState, month: MonthKey): CoverageGap[] {
  const index = indexForMonth(state, month);
  const rota = rotaForMonth(state, month);
  const gaps: CoverageGap[] = [];

  for (const date of datesInMonth(month)) {
    const day = rota.assignments[date] ?? {};
    const missing: ('resident' | 'consultant')[] = [];
    if (!day.residentId) missing.push('resident');
    if (!day.consultantId) missing.push('consultant');
    if (missing.length === 0) continue;

    const available = state.residents.filter(
      (r) => !isOnLeave(index, r.id, date) && !isOrDay(index, r.teamId, date),
    );
    const gap: CoverageGap = { date, missing };
    if (available.length === 0) {
      gap.reason = 'Everyone is on leave or in theatre — add staff or move the leave.';
    }
    gaps.push(gap);
  }
  return gaps;
}
