// @vitest-environment node
/**
 * Plan 018c finding 9: an "avoid a weekday" Preference, as the Preferences
 * tab stores it, reaches the engine through monthInput and generation
 * respects it. Runs the real HiGHS solver in Node (no worker), so it lives
 * apart from the jsdom suites.
 */
import { describe, expect, it } from 'vitest';
import { generate, weekdayOf } from '@rota/engine';
import { newDepartmentRecord } from '../../state/factory';
import { monthInput } from '../../state/selectors';
import type { DepartmentRecord, PreferenceRecord } from '../../state/types';

const FRIDAY = 5;

function department(preferences: PreferenceRecord[]): DepartmentRecord {
  const r = newDepartmentRecord('Preference Test Department', 'generic');
  const juniors = Array.from({ length: 5 }, (_, i) => ({ id: `j${i + 1}`, name: `Junior ${i + 1}`, gradeId: 'junior' }));
  return {
    ...r,
    department: {
      ...r.department,
      doctors: juniors,
      slots: [{ id: 'jr', name: 'Junior', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } } }],
    },
    preferences,
  };
}

describe('"avoid a weekday" through generation', () => {
  it('keeps the doctor off that weekday when others can cover', async () => {
    // Whoever the engine puts on a Friday without any Preference…
    const before = await generate({ ...monthInput(department([]), '2026-04'), options: { seed: 7 } });
    const doctorId = before.calls.find((c) => weekdayOf(c.date) === FRIDAY)!.doctorId;

    // …asks to avoid Fridays, exactly as the Preferences tab saves it (Normal strength).
    const avoid: PreferenceRecord = { id: 'p1', doctorId, kind: 'avoid-weekday', weekday: FRIDAY, weight: 2 };
    const after = await generate({ ...monthInput(department([avoid]), '2026-04'), options: { seed: 7 } });
    expect(after.status).toBe('optimal');
    expect(after.empty).toEqual([]);
    const own = after.calls.filter((c) => c.doctorId === doctorId);
    expect(own.length).toBeGreaterThan(0);
    expect(own.filter((c) => weekdayOf(c.date) === FRIDAY)).toEqual([]);
    expect(after.breaks.filter((b) => b.ruleId === 'preferences')).toEqual([]);
  }, 60_000);
});
