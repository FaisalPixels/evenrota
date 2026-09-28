import { describe, expect, it } from 'vitest';
import { addDays, type MonthKey } from '../src/dates';
import { indexForMonth } from '../src/calendar';
import { evaluatePersonOnDate } from '../src/rules';
import { validateMonth } from '../src/validator';
import { createSampleState } from '../src/sampleData';
import { emptyState, type AppState, type AssignmentMap } from '../src/types';

const MONTH: MonthKey = '2026-09';
// 1 Sep 2026 is a Tuesday. Weekday anchors for readability below:
// Sun 6, Mon 7, Tue 8, Wed 9, Thu 10, Fri 11, Sat 12 September 2026.

function baseState(): AppState {
  return emptyState();
}

function withTeam(overrides: Partial<AppState> = {}): AppState {
  const state = baseState();
  state.teams = [
    {
      id: 't1',
      name: 'Upper GI',
      consultantIds: ['c1'],
      residentIds: ['r1'],
      orDays: [3], // Wednesdays
      orExceptions: [],
      opdDays: [4], // Thursday afternoons
      opdExceptions: [],
    },
  ];
  state.consultants = [{ id: 'c1', name: 'Dr. Consultant', teamId: 't1' }];
  state.residents = [{ id: 'r1', name: 'Dr. Resident', teamId: 't1' }];
  return { ...state, ...overrides };
}

function check(
  state: AppState,
  date: string,
  personId: string,
  role: 'resident' | 'consultant',
  assignments: AssignmentMap = {},
  options: { relaxMinGap?: boolean } = {},
) {
  return evaluatePersonOnDate({
    state,
    index: indexForMonth(state, MONTH),
    assignments,
    personId,
    date,
    role,
    options,
  });
}

describe('rule: LEAVE', () => {
  it('blocks a resident who is on leave', () => {
    const state = withTeam({
      leaves: [{ id: 'l1', personId: 'r1', start: '2026-09-10', end: '2026-09-12', type: 'annual' }],
    });
    const violations = check(state, '2026-09-11', 'r1', 'resident');
    expect(violations.map((v) => v.ruleId)).toContain('LEAVE');
    expect(violations.find((v) => v.ruleId === 'LEAVE')?.severity).toBe('hard');
  });

  it('allows the day after leave ends', () => {
    const state = withTeam({
      leaves: [{ id: 'l1', personId: 'r1', start: '2026-09-10', end: '2026-09-12', type: 'annual' }],
    });
    expect(check(state, '2026-09-13', 'r1', 'resident').map((v) => v.ruleId)).not.toContain('LEAVE');
  });
});

function baseTeamState(): AppState {
  return withTeam();
}

describe('rule: OR_DAY', () => {
  it('blocks a call on the team’s operating day', () => {
    // 9 September 2026 is a Wednesday.
    const violations = check(baseTeamState(), '2026-09-09', 'r1', 'resident');
    expect(violations.map((v) => v.ruleId)).toContain('OR_DAY');
  });

  it('does not block another weekday', () => {
    expect(check(baseTeamState(), '2026-09-10', 'r1', 'resident').map((v) => v.ruleId)).not.toContain(
      'OR_DAY',
    );
  });

  it('applies to consultants only while the setting is on', () => {
    const state = baseTeamState();
    expect(check(state, '2026-09-09', 'c1', 'consultant').map((v) => v.ruleId)).toContain('OR_DAY');
    const off = { ...state, settings: { ...state.settings, applyOrRulesToConsultants: false } };
    expect(check(off, '2026-09-09', 'c1', 'consultant').map((v) => v.ruleId)).not.toContain('OR_DAY');
  });
});

describe('rule: OR_PREV_DAY (post-call landing on an operating day)', () => {
  it('blocks a call the night before the team’s list', () => {
    const state = baseTeamState();
    // Called Tuesday night ⇒ post-call Wednesday, which is the OR day.
    const assignments: AssignmentMap = { '2026-09-08': { residentId: 'r1' } };
    const violations = evaluatePersonOnDate({
      state,
      index: indexForMonth(state, MONTH),
      assignments,
      personId: 'r1',
      date: '2026-09-09',
      role: 'resident',
    });
    // The person is post-call on the 9th: this is checked when validating the 9th.
    expect(violations.map((v) => v.ruleId)).toContain('OR_PREV_DAY');
  });

  it('does not fire when the OR day is the one after next', () => {
    const state = baseTeamState();
    const assignments: AssignmentMap = { '2026-09-07': { residentId: 'r1' } };
    const violations = evaluatePersonOnDate({
      state,
      index: indexForMonth(state, MONTH),
      assignments,
      personId: 'r1',
      date: '2026-09-08',
      role: 'resident',
    });
    expect(violations.map((v) => v.ruleId)).not.toContain('OR_PREV_DAY');
  });
});

describe('rule: POSTCALL_OPD (soft)', () => {
  it('warns when a call makes the next day a post-call clinic day', () => {
    const state = withTeam(); // OPD Thursdays ⇒ 10 September 2026
    const assignments: AssignmentMap = { '2026-09-09': { residentId: 'r1' } };
    const violations = check(state, '2026-09-10', 'r1', 'resident', assignments);
    const soft = violations.find((v) => v.ruleId === 'POSTCALL_OPD');
    expect(soft).toBeDefined();
    expect(soft?.severity).toBe('soft');
  });

  it('stays quiet on an ordinary post-call day', () => {
    const state = withTeam();
    const assignments: AssignmentMap = { '2026-09-07': { residentId: 'r1' } };
    const violations = check(state, '2026-09-08', 'r1', 'resident', assignments);
    expect(violations.map((v) => v.ruleId)).not.toContain('POSTCALL_OPD');
  });
});

describe('rule: MIN_GAP', () => {
  it('blocks back-to-back calls', () => {
    const state = baseTeamState();
    const assignments: AssignmentMap = { '2026-09-07': { residentId: 'r1' } };
    const violations = check(state, '2026-09-08', 'r1', 'resident', assignments);
    expect(violations.map((v) => v.ruleId)).toContain('MIN_GAP');
  });

  it('allows the configured gap', () => {
    const state = { ...baseTeamState(), settings: { ...baseTeamState().settings, minGapDays: 2 } };
    const assignments: AssignmentMap = { '2026-09-07': { residentId: 'r1' } };
    const violations = check(state, '2026-09-09', 'r1', 'resident', assignments);
    expect(violations.map((v) => v.ruleId)).not.toContain('MIN_GAP');
  });

  it('allows the default q4 gap of three clear nights', () => {
    const state = baseTeamState();
    const assignments: AssignmentMap = { '2026-09-04': { residentId: 'r1' } };
    const violations = check(state, '2026-09-08', 'r1', 'resident', assignments);
    expect(violations.map((v) => v.ruleId)).not.toContain('MIN_GAP');
  });

  it('counts calls from previous months, not just this one', () => {
    const state = {
      ...baseTeamState(),
      history: [{ date: '2026-08-31', residentId: 'r1' }],
    };
    // 1 September is exactly the default gap after 31 August.
    expect(check(state, '2026-09-03', 'r1', 'resident').map((v) => v.ruleId)).not.toContain('MIN_GAP');
    const tighter = check(state, '2026-09-02', 'r1', 'resident').map((v) => v.ruleId);
    expect(tighter).toContain('MIN_GAP');
  });

  it('downgrades to soft in relaxed mode', () => {
    const state = baseTeamState();
    const assignments: AssignmentMap = { '2026-09-07': { residentId: 'r1' } };
    const violations = check(state, '2026-09-08', 'r1', 'resident', assignments, {
      relaxMinGap: true,
    });
    expect(violations.find((v) => v.ruleId === 'MIN_GAP')?.severity).toBe('soft');
  });

  it('is not enforced after a rotation ends', () => {
    const state = withTeam();
    state.residents = [
      { id: 'r1', name: 'Dr. Resident', teamId: 't1', rotationEnd: '2026-09-08' },
    ];
    const assignments: AssignmentMap = { '2026-09-07': { residentId: 'r1' } };
    // Checking the day after the rotation ends: they are off the rota, so the
    // gap rule has nobody left to protect.
    const violations = check(state, addDays('2026-09-08', 1), 'r1', 'resident', assignments);
    expect(violations.map((v) => v.ruleId)).not.toContain('MIN_GAP');
    // But inside the rotation it still applies.
    const inside = check(state, '2026-09-08', 'r1', 'resident', assignments);
    expect(inside.map((v) => v.ruleId)).toContain('MIN_GAP');
  });
});

describe('rule: NOT_IN_ROTATION', () => {
  it('blocks a resident before their rotation starts', () => {
    const state = withTeam();
    state.residents = [
      { id: 'r1', name: 'Dr. Resident', teamId: 't1', rotationStart: '2026-09-10' },
    ];
    const violations = check(state, '2026-09-09', 'r1', 'resident');
    expect(violations.map((v) => v.ruleId)).toContain('NOT_IN_ROTATION');
  });
});

describe('validateMonth', () => {
  it('flags uncovered dates', () => {
    const state = baseTeamState();
    const result = validateMonth(state, MONTH, { assignments: {} });
    // 30 days × (missing resident + missing consultant).
    expect(result.hardCount).toBe(60);
    expect(result.violations.every((v) => v.ruleId === 'UNCOVERED')).toBe(true);
  });

  it('flags a missing consultant only', () => {
    const state = baseTeamState();
    const assignments: AssignmentMap = { '2026-09-01': { residentId: 'r1', consultantId: 'c1' } };
    const result = validateMonth(state, MONTH, { assignments });
    // 1 September is fully covered, so only the other 29 dates are uncovered —
    // each of those missing both roles, hence 58 violations.
    expect(result.violations.filter((v) => v.ruleId === 'UNCOVERED')).toHaveLength(58);
    expect(result.byDate['2026-09-01']).toBeUndefined();
  });

  it('warns on a consultant from another team', () => {
    const state = baseTeamState();
    state.teams.push({
      id: 't2',
      name: 'Colorectal',
      consultantIds: ['c2'],
      residentIds: [],
      orDays: [],
      orExceptions: [],
      opdDays: [],
      opdExceptions: [],
    });
    state.consultants.push({ id: 'c2', name: 'Dr. Other', teamId: 't2' });
    const assignments: AssignmentMap = { '2026-09-01': { residentId: 'r1', consultantId: 'c2' } };
    const result = validateMonth(state, MONTH, { assignments });
    expect(result.byDate['2026-09-01']?.map((v) => v.ruleId)).toContain('TEAM_MISMATCH');
  });

  it('sorts violations by date', () => {
    const state = baseTeamState();
    const assignments: AssignmentMap = {
      '2026-09-20': { residentId: 'r1', consultantId: 'c1' },
      '2026-09-05': { residentId: 'r1', consultantId: 'c1' },
    };
    const result = validateMonth(state, MONTH, { assignments });
    const dates = result.violations.map((v) => v.date);
    expect([...dates].sort()).toEqual(dates);
  });
});

describe('sample department', () => {
  it('is internally consistent enough to generate from', () => {
    const state = createSampleState(MONTH);
    expect(state.residents).toHaveLength(9);
    expect(state.consultants).toHaveLength(6);
    const ids = new Set(state.residents.map((r) => r.id));
    for (const team of state.teams) {
      for (const id of team.residentIds) expect(ids.has(id)).toBe(true);
    }
  });
});
