import {
  WEEKDAY_LONG,
  addDays,
  datesInMonth,
  monthLabel,
  weekdayOf,
  type MonthKey,
} from '../dates';
import {
  displayName,
  isOnLeave,
  isOpdDay,
  isOrDay,
  isWeekendDay,
  indexForMonth,
  rotaForMonth,
} from '../calendar';
import { validateMonth } from '../validator';
import { GRADE_LABELS, type AppState } from '../types';

function cell(value: string | undefined): string {
  const text = value ?? '';
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * One row per date with everything someone might be asked on the ward: who is
 * on, who is post-call, whose list it is, who is away, and any warning. Opens
 * directly in Excel or Numbers, so it is the export that always works.
 */
export function buildRotaCsv(state: AppState, month: MonthKey): string {
  const index = indexForMonth(state, month);
  const rota = rotaForMonth(state, month);
  const validation = validateMonth(state, month);

  const header = [
    'Date',
    'Weekday',
    'Weekend',
    'Public holiday',
    'On-call resident',
    'Grade',
    'On-call consultant',
    'Post-call resident',
    'Post-call consultant',
    'Operating teams',
    'OPD teams',
    'On leave',
    'Warnings',
  ];

  const rows = datesInMonth(month).map((date) => {
    const day = rota.assignments[date] ?? {};
    const previous = rota.assignments[addDays(date, -1)] ?? {};
    const violations = validation.byDate[date] ?? [];
    const orTeams = state.teams.filter((team) => isOrDay(index, team.id, date)).map((t) => t.name);
    const opdTeams = state.teams.filter((team) => isOpdDay(index, team.id, date)).map((t) => t.name);
    const onLeave = state.leaves
      .filter((leave) => isOnLeave(index, leave.personId, date))
      .map((leave) => displayName(index, leave.personId));
    const resident = day.residentId ? index.residents.get(day.residentId) : undefined;

    return [
      date,
      WEEKDAY_LONG[weekdayOf(date)],
      isWeekendDay(index, date) ? 'Yes' : '',
      index.holidays.has(date) ? 'Yes' : '',
      displayName(index, day.residentId, ''),
      resident?.grade ? GRADE_LABELS[resident.grade] : '',
      displayName(index, day.consultantId, ''),
      displayName(index, previous.residentId, ''),
      displayName(index, previous.consultantId, ''),
      orTeams.join('; '),
      opdTeams.join('; '),
      onLeave.join('; '),
      violations.map((v) => `${v.severity === 'hard' ? 'HARD' : 'soft'}: ${v.message}`).join(' | '),
    ]
      .map(cell)
      .join(',');
  });

  return [header.map(cell).join(','), ...rows].join('\n');
}

export function csvFilename(month: MonthKey): string {
  return `on-call-rota-${monthLabel(month).toLowerCase().replace(/\s+/g, '-')}.csv`;
}
