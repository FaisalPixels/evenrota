import {
  addDays,
  datesInMonth,
  diffDays,
  isWithin,
  monthOf,
  weekdayOf,
  type ISODate,
  type MonthKey,
} from './dates';
import type {
  AppState,
  AssignmentMap,
  Consultant,
  DayAssignment,
  Leave,
  MonthRota,
  PersonId,
  Resident,
  Settings,
  Team,
  TeamId,
} from './types';

export interface DateRange {
  start: ISODate;
  end: ISODate;
}

/**
 * Pre-resolved lookups for one date range. Every rule check goes through this
 * so the generator and the validator resolve OR lists, OPD clinics, leaves and
 * rotations exactly the same way.
 */
export interface RotaIndex {
  settings: Settings;
  teams: Map<TeamId, Team>;
  residents: Map<PersonId, Resident>;
  consultants: Map<PersonId, Consultant>;
  teamOfResident: Map<PersonId, TeamId>;
  teamOfConsultant: Map<PersonId, TeamId>;
  orDates: Map<TeamId, Set<ISODate>>;
  opdDates: Map<TeamId, Set<ISODate>>;
  leavesByPerson: Map<PersonId, Leave[]>;
  holidays: Set<ISODate>;
  range: DateRange;
}

function expandWeekly(
  days: number[],
  exceptions: ISODate[],
  range: DateRange,
): Set<ISODate> {
  const out = new Set<ISODate>();
  let cursor = range.start;
  // Guard against a pathological range; a rota never spans more than a few years.
  for (let guard = 0; guard < 4000 && cursor <= range.end; guard += 1) {
    if (days.includes(weekdayOf(cursor))) out.add(cursor);
    cursor = addDays(cursor, 1);
  }
  for (const date of exceptions) {
    if (date >= range.start && date <= range.end) out.add(date);
  }
  return out;
}

export function buildIndex(state: AppState, range: DateRange): RotaIndex {
  const teams = new Map<TeamId, Team>(state.teams.map((t) => [t.id, t]));
  const residents = new Map<PersonId, Resident>(state.residents.map((r) => [r.id, r]));
  const consultants = new Map<PersonId, Consultant>(state.consultants.map((c) => [c.id, c]));

  const orDates = new Map<TeamId, Set<ISODate>>();
  const opdDates = new Map<TeamId, Set<ISODate>>();
  for (const team of state.teams) {
    orDates.set(team.id, expandWeekly(team.orDays, team.orExceptions, range));
    opdDates.set(team.id, expandWeekly(team.opdDays, team.opdExceptions, range));
  }

  const leavesByPerson = new Map<PersonId, Leave[]>();
  for (const leave of state.leaves) {
    if (leave.end < range.start || leave.start > range.end) continue;
    const bucket = leavesByPerson.get(leave.personId);
    if (bucket) bucket.push(leave);
    else leavesByPerson.set(leave.personId, [leave]);
  }

  return {
    settings: state.settings,
    teams,
    residents,
    consultants,
    teamOfResident: new Map(state.residents.map((r) => [r.id, r.teamId])),
    teamOfConsultant: new Map(state.consultants.map((c) => [c.id, c.teamId])),
    orDates,
    opdDates,
    leavesByPerson,
    holidays: new Set(state.holidays),
    range,
  };
}

export function indexForMonth(state: AppState, month: MonthKey): RotaIndex {
  const dates = datesInMonth(month);
  return buildIndex(state, {
    start: dates[0] ?? `${month}-01`,
    end: dates[dates.length - 1] ?? `${month}-28`,
  });
}

export function leaveOn(index: RotaIndex, personId: PersonId, date: ISODate): Leave | undefined {
  return index.leavesByPerson
    .get(personId)
    ?.find((leave) => isWithin(date, leave.start, leave.end));
}

export function isOnLeave(index: RotaIndex, personId: PersonId, date: ISODate): boolean {
  return leaveOn(index, personId, date) !== undefined;
}

export function teamOfPerson(index: RotaIndex, personId: PersonId): TeamId | undefined {
  return index.teamOfResident.get(personId) ?? index.teamOfConsultant.get(personId);
}

export function isOrDay(index: RotaIndex, teamId: TeamId | undefined, date: ISODate): boolean {
  if (!teamId) return false;
  return index.orDates.get(teamId)?.has(date) ?? false;
}

export function isOpdDay(index: RotaIndex, teamId: TeamId | undefined, date: ISODate): boolean {
  if (!teamId) return false;
  return index.opdDates.get(teamId)?.has(date) ?? false;
}

export function isHoliday(index: RotaIndex, date: ISODate): boolean {
  return index.holidays.has(date);
}

export function isWeekendDay(index: RotaIndex, date: ISODate): boolean {
  return index.settings.weekendDays.includes(weekdayOf(date));
}

/** A resident is only schedulable inside their rotation window. */
export function isInRotation(resident: Resident, date: ISODate): boolean {
  return isWithin(date, resident.rotationStart, resident.rotationEnd);
}

export function isActiveResidentOn(index: RotaIndex, residentId: PersonId, date: ISODate): boolean {
  const resident = index.residents.get(residentId);
  if (!resident) return false;
  return isInRotation(resident, date);
}

export function personName(
  index: RotaIndex,
  personId: PersonId | undefined,
): string | undefined {
  if (!personId) return undefined;
  return index.residents.get(personId)?.name ?? index.consultants.get(personId)?.name;
}

export function displayName(
  index: RotaIndex,
  personId: PersonId | undefined,
  fallback = 'Unassigned',
): string {
  return personName(index, personId) ?? fallback;
}

export function assignmentFor(assignments: AssignmentMap, date: ISODate): DayAssignment {
  return assignments[date] ?? {};
}

/**
 * A 24h call means the holder is post-call for the whole next calendar day.
 * This is always derived, never stored.
 */
export function postCallDate(date: ISODate): ISODate {
  return addDays(date, 1);
}

/** Who was on call the night before `date` — i.e. who is post-call that day. */
export function postCallHolders(
  assignments: AssignmentMap,
  date: ISODate,
): { residentId?: PersonId; consultantId?: PersonId } {
  return assignmentFor(assignments, addDays(date, -1));
}

export function rotaForMonth(state: AppState, month: MonthKey): MonthRota {
  return state.months[month] ?? { month, assignments: {}, publishedAt: null, isRevised: false };
}

export function callDatesFor(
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

/** Every call this person has ever held, newest first. */
export function allCallsFor(state: AppState, personId: PersonId): ISODate[] {
  const seen = new Set<ISODate>();
  for (const record of state.history) {
    if (record.residentId === personId || record.consultantId === personId) seen.add(record.date);
  }
  for (const rota of Object.values(state.months)) {
    for (const [date, day] of Object.entries(rota.assignments)) {
      if (day.residentId === personId || day.consultantId === personId) seen.add(date);
    }
  }
  return [...seen].sort((a, b) => (a < b ? 1 : -1));
}

/**
 * Most recent call strictly before `date`, considering the whole history.
 * Used for the rest-gap rule so a call last month still counts.
 */
export function lastCallBefore(state: AppState, personId: PersonId, date: ISODate): ISODate | undefined {
  let latest: ISODate | undefined;
  const consider = (d: ISODate) => {
    if (d >= date) return;
    if (!latest || d > latest) latest = d;
  };
  for (const record of state.history) {
    if (record.residentId === personId || record.consultantId === personId) consider(record.date);
  }
  for (const [d, day] of Object.entries(rotaForMonth(state, monthOf(date)).assignments)) {
    if (day.residentId === personId || day.consultantId === personId) consider(d);
  }
  return latest;
}

/**
 * The rest-gap rule is not enforced past a rotation end or the end of a leave:
 * once someone is off the rota there is nobody left to protect.
 */
export function restGapApplies(index: RotaIndex, personId: PersonId, date: ISODate): boolean {
  const resident = index.residents.get(personId);
  if (resident?.rotationEnd && date > resident.rotationEnd) return false;
  const leave = leaveOn(index, personId, date);
  if (leave && date > leave.end) return false;
  return true;
}

export function daysSincePreviousCall(
  state: AppState,
  personId: PersonId,
  date: ISODate,
): number | undefined {
  const previous = lastCallBefore(state, personId, date);
  return previous ? diffDays(previous, date) : undefined;
}
