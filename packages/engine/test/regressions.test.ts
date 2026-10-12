/**
 * Behaviours found while testing against DMC General Surgery's real rotas.
 * Each one was a real mistake once; these keep it from coming back.
 */
import { describe, expect, it } from 'vitest';
import { generate } from '../src/generate';
import { validateRota } from '../src/validate';
import type { Call } from '../src/types';
import { dmcGeneralSurgery, realCalls } from './fixtures/dmc-gs';
import { department, doctor, juniors, slot } from './helpers';

const T = 60_000;

describe('fairness groups', () => {
  it('leaves out doctors who can fill no Slot, so they do not drag everyone’s fair share down', async () => {
    const dept = department({
      doctors: [...juniors(4), doctor('jx', 'junior', { exception: { excludedSlotIds: ['jr'] } })],
      slots: [slot('jr', ['junior'])],
    });
    const r = await generate({ department: dept, month: '2026-04' });
    expect(r.fairness.map((f) => f.doctorId)).not.toContain('jx');
    for (const f of r.fairness) expect(f.targetTotal).toBeCloseTo(7.5, 5);
  }, T);

  it('counts weekends worked, so a Friday–Saturday Weekend Block is one weekend', () => {
    const dept = department({
      doctors: [doctor('c1', 'consultant'), doctor('c2', 'consultant')],
      slots: [slot('cons', ['consultant'], { weekendBlock: true })],
    });
    const calls: Call[] = [
      { date: '2026-04-03', slotId: 'cons', doctorId: 'c1' },
      { date: '2026-04-04', slotId: 'cons', doctorId: 'c1' },
    ];
    const r = validateRota({ department: dept, month: '2026-04', calls });
    expect(r.fairness.find((f) => f.doctorId === 'c1')!.weekend).toBe(1);
    // …and the two days of the Block are one stretch, not a Call Gap or rest break.
    expect(r.breaks.filter((b) => b.ruleId === 'callGap' || b.ruleId === 'minRest')).toEqual([]);
  });

  it('bases each Grade’s fair total on the Slots it is first choice for, not on fallback use', async () => {
    const dept = department({
      doctors: [doctor('c1', 'consultant'), doctor('c2', 'consultant'), doctor('c3', 'consultant'), ...juniors(4)],
      slots: [slot('cons', ['consultant']), slot('jr', ['junior', 'consultant'])],
    });
    const r = await generate({ department: dept, month: '2026-04' });
    expect(r.breaks.filter((b) => b.ruleId === 'fallbackGrade')).toEqual([]);
    expect(r.stages.at(-1)!.objective).toBe(0);
  }, T);
});

describe('Night Float', () => {
  it('is not held to OR Days or clinics, because night floaters do no day work', async () => {
    const dept = department({
      doctors: [
        doctor('c1', 'consultant', { sessions: { orWeekdays: [1, 2, 3], clinics: [{ weekday: 4, part: 'pm' }] } }),
        ...juniors(6),
      ],
      attachments: Array.from({ length: 6 }, (_, i) => ({ residentId: `j${i + 1}`, consultantId: 'c1', from: '2026-04-01', to: '2026-04-30' })),
      slots: [
        slot('nf', ['junior'], { weekdays: [0, 1, 2, 3, 4], hours: { weekday: { start: '21:00', hours: 10 } }, nightFloat: {} }),
      ],
    });
    const r = await generate({ department: dept, month: '2026-04' });
    expect(r.breaks.filter((b) => b.strength === 'strict')).toEqual([]);
  }, T);
});

describe('DMC General Surgery fixture', () => {
  it('keeps its structure under the identity substitution (plan 017 F2)', () => {
    const dept = dmcGeneralSurgery();
    expect(dept.doctors).toHaveLength(43);
    expect(dept.attachments).toHaveLength(20);
    expect(dept.slots).toHaveLength(5);
    const calls = Object.entries(realCalls).flatMap(([month, monthCalls]) =>
      monthCalls!.map((call) => ({ month, ...call })),
    );
    expect(calls).toHaveLength(455);
    expect(calls.filter((c) => c.month === '2026-04')).toHaveLength(150);
    expect(calls.filter((c) => c.month === '2026-05')).toHaveLength(155);
    expect(calls.filter((c) => c.month === '2026-06')).toHaveLength(150);
    // Every Call names a real doctor and slot of the fixture.
    const doctorIds = new Set(dept.doctors.map((d) => d.id));
    const slotIds = new Set(dept.slots.map((s) => s.id));
    expect(calls.every((c) => doctorIds.has(c.doctorId) && slotIds.has(c.slotId))).toBe(true);
    // Every Attachment names a real resident and consultant.
    expect(dept.attachments.every((a) => doctorIds.has(a.residentId) && doctorIds.has(a.consultantId))).toBe(true);
  });

  it('fills April 2026 with no OR-Day or clinic breaks, fairly, in seconds', async () => {
    const t0 = performance.now();
    const r = await generate({ department: dmcGeneralSurgery(), month: '2026-04' });
    expect((performance.now() - t0) / 1000).toBeLessThan(30);
    expect(r.status).toBe('optimal');
    expect(r.empty).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.breaks.filter((b) => b.ruleId === 'orDay' || b.ruleId === 'clinicPostCall')).toEqual([]);
    const seniors = r.fairness.filter((f) => f.gradeId === 'senior').map((f) => f.total);
    expect(Math.max(...seniors) - Math.min(...seniors)).toBeLessThanOrEqual(1);
  }, T);

  it('checks the real published rota with the same rules', () => {
    const r = validateRota({ department: dmcGeneralSurgery(), month: '2026-05', calls: realCalls['2026-05']!, history: realCalls['2026-04'] });
    expect(r.breaks.filter((b) => b.strength === 'hard')).toEqual([]);
    expect(r.empty).toEqual([]);
    expect(r.breaks.length).toBeGreaterThan(0); // the real rota breaks OR-Day rules under the placeholder sessions
  });
});


it('217a codes alone preserve complete April-June published validation bytes', () => {
  const dept = dmcGeneralSurgery();
  for (const [month, calls] of Object.entries(realCalls)) {
    const before = JSON.stringify(validateRota({ department: dept, month, calls: calls! }));
    const coded = { ...dept, slots: dept.slots.map((s, i) => ({ ...s, code: `C${i + 1}` })) };
    expect(JSON.stringify(validateRota({ department: coded, month, calls: calls! }))).toBe(before);
  }
});
