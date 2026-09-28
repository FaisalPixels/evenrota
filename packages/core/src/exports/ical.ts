import { addDays, formatHour, monthLabel, type ISODate, type MonthKey } from '../dates';
import { displayName, indexForMonth, rotaForMonth, teamOfPerson } from '../calendar';
import type { AppState, PersonId } from '../types';

/** 20260105T080000 — floating local time, no timezone conversion. */
function stamp(date: ISODate, hour: number): string {
  return `${date.replace(/-/g, '')}T${formatHour(hour).replace(':', '')}00`;
}

function escapeText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** RFC 5545 line folding keeps lines under 75 octets. */
function fold(line: string): string {
  if (line.length <= 73) return line;
  const parts: string[] = [];
  let rest = line;
  parts.push(rest.slice(0, 73));
  rest = rest.slice(73);
  while (rest.length > 72) {
    parts.push(` ${rest.slice(0, 72)}`);
    rest = rest.slice(72);
  }
  if (rest.length) parts.push(` ${rest}`);
  return parts.join('\r\n');
}

function teamName(state: AppState, personId: PersonId | undefined): string | undefined {
  if (!personId) return undefined;
  return state.teams.find((team) => team.id === teamOfPerson(indexForMonth(state, '1970-01'), personId))
    ?.name;
}

export interface IcsOptions {
  /** Limit the file to one person's calls. */
  personId?: PersonId;
  /** Reminders are only added to a personal file, never the whole-department one. */
  withReminders?: boolean;
  name?: string;
}

/**
 * Builds an .ics the doctor's phone calendar can subscribe to.
 *
 * A 24h call is written as a real 24-hour event starting at the configured call
 * start hour, which is also how the post-call day shows up on their calendar
 * for free. Times are floating (no timezone) so the event stays on the right
 * calendar day wherever the file is opened.
 */
export function buildRotaIcs(state: AppState, month: MonthKey, options: IcsOptions = {}): string {
  const index = indexForMonth(state, month);
  const rota = rotaForMonth(state, month);
  const hour = state.settings.callStartHour;
  const personal = options.personId !== undefined;
  const title = options.name ?? (personal ? `On call — ${monthLabel(month)}` : `On-call rota ${monthLabel(month)}`);

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Rota//On-call rota//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(title)}`,
  ];

  const dates = Object.keys(rota.assignments).sort();
  for (const date of dates) {
    const day = rota.assignments[date];
    if (!day) continue;
    const isForPerson = (id: PersonId | undefined) => (personal ? id === options.personId : id !== undefined);
    if (!isForPerson(day.residentId) && !isForPerson(day.consultantId)) continue;

    const who = personal
      ? `On call: ${displayName(index, day.residentId)} / ${displayName(index, day.consultantId)}`
      : `${displayName(index, day.residentId)} — consultant ${displayName(index, day.consultantId)}`;

    const details = [
      who,
      day.residentId ? `Resident team: ${teamName(state, day.residentId) ?? '—'}` : '',
      day.consultantId ? `Consultant team: ${teamName(state, day.consultantId) ?? '—'}` : '',
      '24-hour call. You are post-call the following day.',
    ]
      .filter(Boolean)
      .join('\n');

    const event: string[] = [
      'BEGIN:VEVENT',
      `UID:rota-${month}-${date}-${day.residentId ?? 'none'}@rota.local`,
      `DTSTAMP:${stamp(date, hour)}`,
      `DTSTART:${stamp(date, hour)}`,
      `DTEND:${stamp(addDays(date, 1), hour)}`,
      `SUMMARY:${escapeText(personal ? 'On call (24h)' : `On call: ${displayName(index, day.residentId)}`)}`,
      `DESCRIPTION:${escapeText(details)}`,
    ];

    if (options.withReminders) {
      event.push(
        'BEGIN:VALARM',
        'TRIGGER:-P1D',
        'ACTION:DISPLAY',
        `DESCRIPTION:${escapeText('On call tomorrow')}`,
        'END:VALARM',
        'BEGIN:VALARM',
        'TRIGGER:PT0M',
        'ACTION:DISPLAY',
        `DESCRIPTION:${escapeText('You are on call today')}`,
        'END:VALARM',
      );
    }
    event.push('END:VEVENT');
    lines.push(...event.map(fold));
  }

  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}
