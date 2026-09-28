import { addDays, diffDays, type ISODate } from './dates';
import {
  displayName,
  isOnLeave,
  isOrDay,
  isOpdDay,
  lastCallBefore,
  leaveOn,
  restGapApplies,
  teamOfPerson,
  type RotaIndex,
} from './calendar';
import {
  LEAVE_LABELS,
  type AppState,
  type AssignmentMap,
  type PersonId,
  type RuleId,
  type Severity,
  type Violation,
} from './types';

export type Role = 'resident' | 'consultant';

export interface RuleMeta {
  id: RuleId;
  severity: Severity;
  title: string;
  /** What the rule means, shown in the app's help text. */
  explanation: string;
}

export const RULES: Record<RuleId, RuleMeta> = {
  LEAVE: {
    id: 'LEAVE',
    severity: 'hard',
    title: 'On leave',
    explanation: 'A person on leave cannot be on call on those dates.',
  },
  OR_DAY: {
    id: 'OR_DAY',
    severity: 'hard',
    title: 'Operating day',
    explanation: 'A resident cannot be on call on their own team’s operating day.',
  },
  OR_PREV_DAY: {
    id: 'OR_PREV_DAY',
    severity: 'hard',
    title: 'Post-call on an operating day',
    explanation:
      'A 24h call the night before an operating day makes the resident post-call on the day they are due in theatre. Never allowed.',
  },
  MIN_GAP: {
    id: 'MIN_GAP',
    severity: 'hard',
    title: 'Too little rest between calls',
    explanation:
      'A minimum number of clear nights must fall between two calls. Configure it in Settings.',
  },
  DOUBLE_BOOK: {
    id: 'DOUBLE_BOOK',
    severity: 'hard',
    title: 'Double booked',
    explanation: 'A person cannot hold both the resident and the consultant call on the same date.',
  },
  UNCOVERED: {
    id: 'UNCOVERED',
    severity: 'hard',
    title: 'Not covered',
    explanation: 'Every date needs both an on-call resident and an on-call consultant.',
  },
  POSTCALL_OPD: {
    id: 'POSTCALL_OPD',
    severity: 'soft',
    title: 'Post-call clash with clinic',
    explanation:
      'A resident coming off a 24h call is post-call the next day. We try to avoid clashing that with their team’s OPD afternoon.',
  },
  TEAM_MISMATCH: {
    id: 'TEAM_MISMATCH',
    severity: 'soft',
    title: 'Consultant from another team',
    explanation: 'The on-call consultant does not supervise the on-call resident’s team.',
  },
  NOT_IN_ROTATION: {
    id: 'NOT_IN_ROTATION',
    severity: 'hard',
    title: 'Outside rotation',
    explanation: 'A resident can only take calls during their rotation dates.',
  },
  INACTIVE_PERSON: {
    id: 'INACTIVE_PERSON',
    severity: 'soft',
    title: 'Person not in the list',
    explanation: 'This rota still assigns someone who has been removed from the setup.',
  },
};

export interface CheckOptions {
  /**
   * When true, MIN_GAP is reported as soft instead of hard. This is the single
   * lever the "relaxed" generation mode pulls, because a small pool of
   * residents is the usual reason a month cannot be covered cleanly.
   */
  relaxMinGap?: boolean;
}

function violation(
  ruleId: RuleId,
  date: ISODate,
  personId: PersonId | undefined,
  index: RotaIndex,
  message: string,
): Violation {
  return {
    ruleId,
    severity: RULES[ruleId].severity,
    date,
    personId,
    personName: personId ? displayName(index, personId) : undefined,
    message,
  };
}

export interface PersonCheckInput {
  state: AppState;
  index: RotaIndex;
  assignments: AssignmentMap;
  personId: PersonId;
  date: ISODate;
  role: Role;
  options?: CheckOptions;
}

/**
 * Every rule that concerns one person holding one call on one date. The
 * generator uses this to filter and score candidates; the validator uses it to
 * explain a finished month; the UI uses it to preview a swap. One
 * implementation means all three can never disagree.
 */
export function evaluatePersonOnDate(input: PersonCheckInput): Violation[] {
  const { state, index, assignments, personId, date, role, options = {} } = input;
  const out: Violation[] = [];
  const name = displayName(index, personId);
  const teamId = teamOfPerson(index, personId);

  const known =
    role === 'resident' ? index.residents.has(personId) : index.consultants.has(personId);
  if (!known) {
    out.push(
      violation(
        'INACTIVE_PERSON',
        date,
        personId,
        index,
        `${name} is on call but is not in the current list of ${role}s.`,
      ),
    );
  }

  const leave = leaveOn(index, personId, date);
  if (leave) {
    out.push(
      violation(
        'LEAVE',
        date,
        personId,
        index,
        `${name} is on ${LEAVE_LABELS[leave.type].toLowerCase()} from ${leave.start} to ${leave.end}.`,
      ),
    );
  }

  if (role === 'resident') {
    const resident = index.residents.get(personId);
    if (resident) {
      const inRotation =
        (!resident.rotationStart || date >= resident.rotationStart) &&
        (!resident.rotationEnd || date <= resident.rotationEnd);
      if (!inRotation) {
        const window = [
          resident.rotationStart ?? 'start',
          resident.rotationEnd ?? 'end of block',
        ].join(' – ');
        out.push(
          violation(
            'NOT_IN_ROTATION',
            date,
            personId,
            index,
            `${name} is not on rotation on this date (rotation: ${window}).`,
          ),
        );
      }
    }
  }

  const orRulesActive = role === 'resident' || index.settings.applyOrRulesToConsultants;
  if (orRulesActive && isOrDay(index, teamId, date)) {
    out.push(
      violation(
        'OR_DAY',
        date,
        personId,
        index,
        `${name}’s team has an operating list on this date.`,
      ),
    );
  }

  const previousDate = addDays(date, -1);
  const calledPreviousNight = assignments[previousDate]?.[
    role === 'resident' ? 'residentId' : 'consultantId'
  ];
  if (calledPreviousNight === personId) {
    if (orRulesActive && isOrDay(index, teamId, date)) {
      out.push(
        violation(
          'OR_PREV_DAY',
          date,
          personId,
          index,
          `${name} would be post-call on their team’s operating day.`,
        ),
      );
    }
    if (isOpdDay(index, teamId, date)) {
      out.push(
        violation(
          'POSTCALL_OPD',
          date,
          personId,
          index,
          `${name} would be post-call on their team’s OPD afternoon.`,
        ),
      );
    }
  }

  const severityOverride: Severity = options.relaxMinGap ? 'soft' : 'hard';
  if (restGapApplies(index, personId, date)) {
    const previousInHistory = lastCallBefore(
      // The current month may be mid-edit; the in-progress assignments are the
      // truth, so fold them over the durable history before looking backwards.
      { ...state, history: mergeHistoryWithAssignments(state, assignments) },
      personId,
      date,
    );
    if (previousInHistory) {
      const gap = diffDays(previousInHistory, date);
      if (gap < index.settings.minGapDays) {
        out.push({
          ruleId: 'MIN_GAP',
          severity: severityOverride,
          date,
          personId,
          personName: name,
          message: `${name} called on ${previousInHistory} — only ${Math.max(
            gap,
            0,
          )} clear night(s) before this call (minimum ${index.settings.minGapDays}).`,
        });
      }
    }
  }

  return out;
}

/**
 * History is the durable record of past calls, but while editing a month the
 * in-progress assignments are the truth. Merge them so the gap check sees the
 * freshly assigned dates instead of stale history.
 */
function mergeHistoryWithAssignments(
  state: AppState,
  assignments: AssignmentMap,
): AppState['history'] {
  const assignedDates = new Set(Object.keys(assignments));
  const history = state.history.filter((record) => !assignedDates.has(record.date));
  const extra = Object.entries(assignments)
    .filter(([, day]) => day.residentId || day.consultantId)
    .map(([date, day]) => ({ date, residentId: day.residentId, consultantId: day.consultantId }));
  return [...history, ...extra];
}

/** Date-level rules: the day must have both roles covered. */
export function evaluateDateCoverage(
  index: RotaIndex,
  assignments: AssignmentMap,
  date: ISODate,
): Violation[] {
  const out: Violation[] = [];
  const day = assignments[date];
  if (!day?.residentId) {
    out.push(violation('UNCOVERED', date, undefined, index, 'No on-call resident for this date.'));
  }
  if (!day?.consultantId) {
    out.push(
      violation('UNCOVERED', date, undefined, index, 'No on-call consultant for this date.'),
    );
  }
  if (day?.residentId && day.consultantId && day.residentId === day.consultantId) {
    out.push(
      violation(
        'DOUBLE_BOOK',
        date,
        day.residentId,
        index,
        `${displayName(index, day.residentId)} is listed as both the resident and the consultant on call.`,
      ),
    );
  }
  return out;
}

/** Consultant-specific soft rule: back up your own team's resident. */
export function evaluateTeamMatch(
  index: RotaIndex,
  assignments: AssignmentMap,
  date: ISODate,
): Violation[] {
  if (!index.settings.preferSameTeamConsultant) return [];
  const day = assignments[date];
  if (!day?.residentId || !day.consultantId) return [];
  const residentTeam = teamOfPerson(index, day.residentId);
  const consultantTeam = teamOfPerson(index, day.consultantId);
  if (!residentTeam || !consultantTeam || residentTeam === consultantTeam) return [];
  return [
    violation(
      'TEAM_MISMATCH',
      date,
      day.consultantId,
      index,
      `${displayName(index, day.consultantId)} does not supervise ${displayName(
        index,
        day.residentId,
      )}’s team.`,
    ),
  ];
}

/** Hard-rule predicate used by the generator to filter candidates. */
export function hasHardViolation(violations: Violation[]): boolean {
  return violations.some((v) => v.severity === 'hard');
}

export { isOnLeave };
