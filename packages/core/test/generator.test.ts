import { describe, expect, it } from 'vitest';
import { datesInMonth, type MonthKey } from '../src/dates';
import { indexForMonth, isOnLeave, isOrDay } from '../src/calendar';
import { generateMonth } from '../src/generator';
import { fairnessReport } from '../src/fairness';
import { coverageGaps } from '../src/selectors';
import { createSampleState } from '../src/sampleData';
import { emptyState, type AppState } from '../src/types';

const MONTH: MonthKey = '2026-09';

function minimalState(residentCount: number, consultantCount: number): AppState {
  const state = emptyState();
  state.teams = [
    {
      id: 't1',
      name: 'Surgery',
      consultantIds: Array.from({ length: consultantCount }, (_, i) => `c${i}`),
      residentIds: Array.from({ length: residentCount }, (_, i) => `r${i}`),
      orDays: [3],
      orExceptions: [],
      opdDays: [4],
      opdExceptions: [],
    },
  ];
  state.consultants = Array.from({ length: consultantCount }, (_, i) => ({
    id: `c${i}`,
    name: `Dr. C${i}`,
    teamId: 't1',
  }));
  state.residents = Array.from({ length: residentCount }, (_, i) => ({
    id: `r${i}`,
    name: `Dr. R${i}`,
    teamId: 't1',
  }));
  return state;
}

describe('generateMonth', () => {
  it('covers every date with both roles in a normal department', () => {
    const state = createSampleState(MONTH);
    const result = generateMonth(state, MONTH, { seed: 42 });
    expect(result.complete).toBe(true);
    expect(result.uncovered).toEqual([]);
    for (const date of datesInMonth(MONTH)) {
      expect(result.assignments[date]?.residentId, `resident on ${date}`).toBeTruthy();
      expect(result.assignments[date]?.consultantId, `consultant on ${date}`).toBeTruthy();
    }
  });

  it('never breaks a hard rule', () => {
    const state = createSampleState(MONTH);
    const result = generateMonth(state, MONTH, { seed: 7 });
    const hard = result.violations.filter((v) => v.severity === 'hard');
    expect(hard).toEqual([]);
  });

  it('respects leave', () => {
    const state = createSampleState(MONTH);
    const result = generateMonth(state, MONTH, { seed: 11 });
    const index = indexForMonth(state, MONTH);
    for (const [date, day] of Object.entries(result.assignments)) {
      if (!day?.residentId) continue;
      expect(isOnLeave(index, day.residentId, date)).toBe(false);
    }
  });

  it('keeps residents off their own team’s operating days', () => {
    const state = createSampleState(MONTH);
    const result = generateMonth(state, MONTH, { seed: 3 });
    const index = indexForMonth(state, MONTH);
    for (const [date, day] of Object.entries(result.assignments)) {
      if (!day?.residentId) continue;
      const resident = state.residents.find((r) => r.id === day.residentId)!;
      expect(isOrDay(index, resident.teamId, date), `${resident.name} on OR day ${date}`).toBe(false);
    }
  });

  it('keeps the rest gap between calls', () => {
    const state = minimalState(8, 4);
    const result = generateMonth(state, MONTH, { seed: 5 });
    const byPerson = new Map<string, string[]>();
    for (const [date, day] of Object.entries(result.assignments)) {
      if (!day?.residentId) continue;
      byPerson.set(day.residentId, [...(byPerson.get(day.residentId) ?? []), date]);
    }
    for (const dates of byPerson.values()) {
      dates.sort();
      for (let i = 1; i < dates.length; i += 1) {
        const gap =
          (Date.parse(dates[i]!) - Date.parse(dates[i - 1]!)) / 86_400_000;
        expect(gap).toBeGreaterThanOrEqual(state.settings.minGapDays);
      }
    }
  });

  it('keeps consultant calls even when the month is fully coverable', () => {
    // Six consultants over 30 days is exactly five calls each. An earlier
    // version ranked restarts by legality alone, so every legal schedule tied
    // and one consultant could end up with seven calls while another had four.
    const state = createSampleState(MONTH);
    const result = generateMonth(state, MONTH, { seed: 5 });
    const counts = new Map<string, number>();
    for (const day of Object.values(result.assignments)) {
      if (day.consultantId) counts.set(day.consultantId, (counts.get(day.consultantId) ?? 0) + 1);
    }
    const values = [...counts.values()];
    expect(Math.max(...values) - Math.min(...values)).toBeLessThanOrEqual(1);
  });

  it('can regenerate over a month that already has a rota', () => {
    // Regression: history used to include the month being rebuilt, so every
    // resident looked like they had just worked and the second run came back
    // almost empty.
    const state = createSampleState(MONTH);
    const first = generateMonth(state, MONTH, { seed: 21 });
    const withRota: AppState = {
      ...state,
      history: Object.entries(first.assignments).map(([date, day]) => ({
        date,
        residentId: day.residentId,
        consultantId: day.consultantId,
      })),
      months: {
        [MONTH]: { month: MONTH, assignments: first.assignments, publishedAt: null, isRevised: false },
      },
    };
    const second = generateMonth(withRota, MONTH, { seed: 22 });
    expect(second.complete).toBe(true);
    expect(second.uncovered).toEqual([]);
    expect(second.violations.filter((v) => v.severity === 'hard')).toEqual([]);
  });

  it('still keeps last month’s calls as a rest', () => {
    const state = createSampleState(MONTH);
    const first = generateMonth(state, MONTH, { seed: 21 });
    const withLastMonth: AppState = {
      ...state,
      history: [
        ...Object.entries(first.assignments).map(([date, day]) => ({
          date,
          residentId: day.residentId,
          consultantId: day.consultantId,
        })),
        // Dr. Huda worked on the 31st, so 1 September must not be given to her.
        { date: '2026-08-31', residentId: 'r-huda' },
      ],
    };
    const result = generateMonth(withLastMonth, MONTH, { seed: 22 });
    expect(result.assignments['2026-09-01']?.residentId).not.toBe('r-huda');
    expect(result.complete).toBe(true);
  });

  it('is reproducible for a given seed', () => {
    const state = createSampleState(MONTH);
    const a = generateMonth(state, MONTH, { seed: 1234 });
    const b = generateMonth(state, MONTH, { seed: 1234 });
    expect(a.assignments).toEqual(b.assignments);
  });

  it('produces a different schedule for a different seed', () => {
    const state = createSampleState(MONTH);
    const a = generateMonth(state, MONTH, { seed: 1 });
    const b = generateMonth(state, MONTH, { seed: 2 });
    expect(a.assignments).not.toEqual(b.assignments);
  });

  it('spreads calls fairly between residents', () => {
    const state = createSampleState(MONTH);
    const result = generateMonth(state, MONTH, { seed: 9 });
    const withRota: AppState = {
      ...state,
      months: {
        [MONTH]: { month: MONTH, assignments: result.assignments, publishedAt: null, isRevised: false },
      },
    };
    const report = fairnessReport(withRota, MONTH);

    // Every call is accounted for.
    const total = report.residents.reduce((sum, r) => sum + r.total, 0);
    expect(total).toBe(datesInMonth(MONTH).length);

    // Residents who are here for the whole month get an even share. Dr. Tarek's
    // rotation ends on the 19th, so he is excluded: he cannot take later calls.
    const presentAllMonth = report.residents.filter((r) => {
      const resident = state.residents.find((x) => x.id === r.personId)!;
      return !resident.rotationEnd || resident.rotationEnd >= `${MONTH}-28`;
    });
    const counts = presentAllMonth.map((r) => r.total);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
  });

  it('carries fairness across months via history', () => {
    const state = createSampleState(MONTH);
    // Give one resident a heavy load last month.
    const history = ['2026-08-01', '2026-08-04', '2026-08-07', '2026-08-10'].map((date) => ({
      date,
      residentId: 'r-huda',
    }));
    const withHistory: AppState = { ...state, history };
    const result = generateMonth(withHistory, MONTH, { seed: 4 });
    const hudaCalls = datesInMonth(MONTH).filter(
      (date) => result.assignments[date]?.residentId === 'r-huda',
    );
    const others = state.residents.filter((r) => r.id !== 'r-huda');
    const averageOthers =
      datesInMonth(MONTH).filter((date) => {
        const id = result.assignments[date]?.residentId;
        return id && others.some((o) => o.id === id);
      }).length / others.length;
    expect(hudaCalls.length).toBeLessThanOrEqual(averageOthers + 1);
  });

  describe('infeasible input', () => {
    it('leaves dates uncovered rather than breaking a rule', () => {
      // One resident can hold at most every other night at a 2-night minimum
      // gap, so 30 days cannot be covered.
      const tight = minimalState(1, 2);
      tight.teams[0]!.orDays = [];
      const result = generateMonth(tight, MONTH, { seed: 1 });
      expect(result.complete).toBe(false);
      expect(result.uncovered.length).toBeGreaterThan(0);
      // The important part: the only hard problems are the gaps themselves,
      // never an illegal assignment.
      const hard = result.violations.filter((v) => v.severity === 'hard');
      expect(hard.every((v) => v.ruleId === 'UNCOVERED')).toBe(true);
    });

    it('reports uncovered dates when the whole team is on leave', () => {
      const state = minimalState(4, 2);
      state.leaves = state.residents.map((r) => ({
        id: `leave-${r.id}`,
        personId: r.id,
        start: '2026-09-15',
        end: '2026-09-17',
        type: 'annual' as const,
      }));
      const result = generateMonth(state, MONTH, { seed: 2 });

      // Nobody is available on the 15th–17th.
      expect(result.uncovered).toContain('2026-09-15');
      expect(result.uncovered).toContain('2026-09-16');
      expect(result.uncovered).toContain('2026-09-17');
      expect(
        result.violations.filter((v) => v.severity === 'hard' && v.ruleId === 'UNCOVERED').length,
      ).toBeGreaterThanOrEqual(6); // 3 leave days × 2 roles

      // The team's Wednesday operating list also leaves the rota without a
      // consultant, because both consultants belong to that team.
      expect(result.uncovered).toContain('2026-09-02');
    });

    it('fills an impossible month once the gap rule is relaxed', () => {
      // One resident cannot cover 30 nights legally, but relaxing the rest
      // gap lets them take consecutive nights and close every gap.
      const tight = minimalState(1, 2);
      tight.teams[0]!.orDays = [];
      const strict = generateMonth(tight, MONTH, { seed: 1 });
      const relaxed = generateMonth(tight, MONTH, { seed: 1, relaxMinGap: true });
      expect(strict.uncovered.length).toBeGreaterThan(relaxed.uncovered.length);
      expect(relaxed.complete).toBe(true);
      // Relaxation is visible, not hidden: the broken gaps are reported as soft.
      expect(relaxed.violations.some((v) => v.ruleId === 'MIN_GAP' && v.severity === 'soft')).toBe(
        true,
      );
    });

    it('surfaces the gap in the coverage report', () => {
      const tight = minimalState(2, 2);
      const result = generateMonth(tight, MONTH, { seed: 1 });
      const withRota: AppState = {
        ...tight,
        months: { [MONTH]: { month: MONTH, assignments: result.assignments, publishedAt: null, isRevised: false } },
      };
      const gaps = coverageGaps(withRota, MONTH);
      expect(gaps.length).toBe(result.uncovered.length);
    });
  });
});
