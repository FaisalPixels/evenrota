import { datesInMonth, diffDays, type ISODate, type MonthKey } from './dates';
import { indexForMonth, isHoliday, isWeekendDay, rotaForMonth } from './calendar';
import type { AppState, Consultant, Resident } from './types';

export interface PersonStats {
  personId: string;
  name: string;
  teamId: string;
  total: number;
  weekend: number;
  holiday: number;
  dates: ISODate[];
  /** Mean clear nights between this person's calls inside the month. */
  avgGapDays?: number;
}

/** Max − min. The headline number people argue about. */
export function spread(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.max(...values) - Math.min(...values);
}

function averageGap(dates: ISODate[]): number | undefined {
  if (dates.length < 2) return undefined;
  const sorted = [...dates].sort();
  let total = 0;
  for (let i = 1; i < sorted.length; i += 1) {
    total += diffDays(sorted[i - 1]!, sorted[i]!);
  }
  return Math.round((total / (sorted.length - 1)) * 10) / 10;
}

function statsForPerson(
  state: AppState,
  index: ReturnType<typeof indexForMonth>,
  person: Resident | Consultant,
  month: MonthKey,
): PersonStats {
  const rota = rotaForMonth(state, month);
  const dates = datesInMonth(month).filter((date) => {
    const day = rota.assignments[date];
    return day?.residentId === person.id || day?.consultantId === person.id;
  });
  return {
    personId: person.id,
    name: person.name,
    teamId: person.teamId,
    total: dates.length,
    weekend: dates.filter((date) => isWeekendDay(index, date)).length,
    holiday: dates.filter((date) => isHoliday(index, date)).length,
    dates,
    avgGapDays: averageGap(dates),
  };
}

export interface FairnessReport {
  month: MonthKey;
  residents: PersonStats[];
  consultants: PersonStats[];
  summary: {
    daysInMonth: number;
    callsAssigned: number;
    residentSpread: number;
    consultantSpread: number;
    busiestResident?: PersonStats;
    quietestResident?: PersonStats;
  };
}

/**
 * Per-person call counts for a month. Shown as a table in both apps: rota
 * complaints are overwhelmingly fairness complaints, and publishing the counts
 * settles them faster than arguing about the order of the list.
 */
export function fairnessReport(state: AppState, month: MonthKey): FairnessReport {
  const index = indexForMonth(state, month);
  const rota = rotaForMonth(state, month);

  const residents = state.residents
    .map((r) => statsForPerson(state, index, r, month))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  const consultants = state.consultants
    .map((c) => statsForPerson(state, index, c, month))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));

  const assigned = datesInMonth(month).filter((date) => rota.assignments[date]?.residentId).length;
  const residentTotals = residents.map((r) => r.total);
  const consultantTotals = consultants.map((c) => c.total);

  return {
    month,
    residents,
    consultants,
    summary: {
      daysInMonth: datesInMonth(month).length,
      callsAssigned: assigned,
      residentSpread: spread(residentTotals),
      consultantSpread: spread(consultantTotals),
      busiestResident: residents[0],
      quietestResident: residents.length ? residents[residents.length - 1] : undefined,
    },
  };
}
