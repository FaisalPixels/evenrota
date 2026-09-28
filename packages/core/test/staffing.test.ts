import { describe, expect, it } from 'vitest';
import { applyStaffingPlan, staffingShortfall } from '../src/staffing';
import { createSampleState } from '../src/sampleData';
import { emptyState } from '../src/types';
import { generateMonth } from '../src/generator';

const PLAN = { teams: 3, juniorResidents: 4, seniorResidents: 3, consultants: 6 };

describe('applyStaffingPlan', () => {
  it('creates slots up to the planned counts', () => {
    const result = applyStaffingPlan(emptyState(), PLAN);
    expect(result.teams).toHaveLength(3);
    expect(result.residents.filter((r) => r.grade === 'junior')).toHaveLength(4);
    expect(result.residents.filter((r) => r.grade === 'senior')).toHaveLength(3);
    expect(result.consultants).toHaveLength(6);
    expect(result.staffingPlan).toEqual(PLAN);
  });

  it('never deletes or renames existing people', () => {
    const state = createSampleState('2026-09');
    const result = applyStaffingPlan(state, PLAN);
    for (const resident of state.residents) {
      const kept = result.residents.find((r) => r.id === resident.id);
      expect(kept).toBeDefined();
      expect(kept?.name).toBe(resident.name);
    }
    for (const team of state.teams) {
      expect(result.teams.find((t) => t.id === team.id)?.name).toBe(team.name);
    }
  });

  it('is idempotent: applying twice adds nothing new', () => {
    const once = applyStaffingPlan(emptyState(), PLAN);
    const twice = applyStaffingPlan(once, PLAN);
    expect(twice.residents).toHaveLength(once.residents.length);
    expect(twice.consultants).toHaveLength(once.consultants.length);
    expect(twice.teams).toHaveLength(once.teams.length);
  });

  it('reports the shortfall between named and planned', () => {
    const planned = applyStaffingPlan(emptyState(), PLAN);
    // Slots are named only once a real name replaces the placeholder grade count.
    expect(staffingShortfall(planned)).toEqual({
      teams: 0,
      juniorResidents: 0,
      seniorResidents: 0,
      consultants: 0,
    });
    // The placeholders are created juniors-first, so keeping the first three
    // leaves one junior slot and all three senior slots unfilled.
    const partial = { ...planned, residents: planned.residents.slice(0, 3) };
    expect(staffingShortfall(partial).juniorResidents).toBe(1);
    expect(staffingShortfall(partial).seniorResidents).toBe(3);
  });
});

describe('generation under the default q4 gap', () => {
  it('still covers the sample month fully with no hard conflicts', () => {
    const state = createSampleState('2026-09');
    expect(state.settings.minGapDays).toBe(3);
    const result = generateMonth(state, '2026-09', { seed: 21 });
    expect(result.complete).toBe(true);
    expect(result.violations.filter((v) => v.severity === 'hard')).toEqual([]);
  });
});
