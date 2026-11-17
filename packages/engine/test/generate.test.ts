/**
 * End-to-end generation through the real HiGHS solver. Every result is also
 * re-validated from scratch: the optimiser and the validator must agree.
 */
import { describe, expect, it } from 'vitest';
import { generate, whatWouldItTake } from '../src/generate';
import { slotCandidates, validateRota } from '../src/validate';
import { defaultSolver, type Solver } from '../src/solver';
import type { Call, Department, GenerateInput, GenerateResult } from '../src/types';
import { dmcGeneralSurgery } from './fixtures/dmc-gs';
import { datesBetween, weekdayOf } from '../src/dates';
import { T, department, doctor, juniors, seniors, slot } from './helpers';

const month = '2026-04';

async function run(input: Omit<GenerateInput, 'month'> & { month?: string }): Promise<GenerateResult> {
  const full: GenerateInput = { month, ...input };
  const r = await generate(full);
  expect(r.warnings.filter((w) => w.startsWith('Internal check failed'))).toEqual([]);
  const again = validateRota({ ...full, calls: r.calls });
  expect(again.strictCost).toBeCloseTo(r.strictCost, 6);
  expect(again.breaks.filter((b) => b.strength === 'hard')).toEqual([]);
  return r;
}

const count = (calls: Call[], doctorId: string, slotId?: string) =>
  calls.filter((c) => c.doctorId === doctorId && (!slotId || c.slotId === slotId)).length;

function standardDepartment(extra: Partial<Department> = {}): Department {
  return department({
    doctors: [
      ...Array.from({ length: 4 }, (_, i) => doctor(`c${i + 1}`, 'consultant')),
      ...seniors(4),
      ...juniors(8),
    ],
    slots: [
      slot('cons', ['consultant'], { weekendBlock: true }),
      slot('senior', ['senior']),
      slot('ward', ['junior'], { balanceGroup: 'junior' }),
      slot('er', ['junior'], { balanceGroup: 'junior' }),
    ],
    ...extra,
  });
}

describe('a well-staffed month', () => {
  it('fills every Slot with no Strict breaks, shares Calls fairly and keeps Weekend Blocks', async () => {
    const r = await run({ department: standardDepartment() });
    expect(r.status).toBe('optimal');
    expect(r.empty).toEqual([]);
    expect(r.strictCost).toBe(0);
    expect(r.calls).toHaveLength(30 * 4);

    const spread = (ids: string[]) => {
      const n = ids.map((id) => count(r.calls, id));
      return Math.max(...n) - Math.min(...n);
    };
    expect(spread(['s1', 's2', 's3', 's4'])).toBeLessThanOrEqual(1);
    expect(spread(['j1', 'j2', 'j3', 'j4', 'j5', 'j6', 'j7', 'j8'])).toBeLessThanOrEqual(1);
    for (let i = 1; i <= 8; i++) {
      expect(Math.abs(count(r.calls, `j${i}`, 'ward') - count(r.calls, `j${i}`, 'er'))).toBeLessThanOrEqual(1);
    }
    // Every weekend (Fri–Sat) has one consultant for both days.
    for (const [fri, sat] of [['03', '04'], ['10', '11'], ['17', '18'], ['24', '25']]) {
      const a = r.calls.find((c) => c.slotId === 'cons' && c.date === `2026-04-${fri}`)!.doctorId;
      const b = r.calls.find((c) => c.slotId === 'cons' && c.date === `2026-04-${sat}`)!.doctorId;
      expect(a).toBe(b);
    }
    expect(r.stages.map((s) => s.stage)).toEqual(['cover', 'strict', 'soft']);
  }, T);

  it('gives a different but equally good Rota for a different seed', async () => {
    const a = await run({ department: standardDepartment(), options: { seed: 1 } });
    const b = await run({ department: standardDepartment(), options: { seed: 2 } });
    expect(a.strictCost).toBe(b.strictCost);
    expect(JSON.stringify(a.calls)).not.toBe(JSON.stringify(b.calls));
  }, T);

  it('respects Exceptions, Leave and approved Day-off Requests, and ignores pending ones', async () => {
    const dept = standardDepartment();
    dept.doctors = dept.doctors.map((d) =>
      d.id === 'j1'
        ? { ...d, exception: { maxCallsPerMonth: 2 } }
        : d.id === 'j2'
          ? { ...d, exception: { excludedSlotIds: ['er'] } }
          : d.id === 'j3'
            ? { ...d, exception: { blockedWeekdays: [5 as const] } }
            : d,
    );
    dept.rules.maxCallsPerMonth = { strength: 'strict', weight: 150, default: 10 };
    const r = await run({
      department: dept,
      leaves: [{ doctorId: 'j4', from: '2026-04-10', to: '2026-04-20' }],
      dayOffRequests: [
        { doctorId: 'j5', date: '2026-04-07', status: 'approved' },
        { doctorId: 'j5', date: '2026-04-08', status: 'pending' },
      ],
    });
    expect(r.strictCost).toBe(0);
    expect(count(r.calls, 'j1')).toBeLessThanOrEqual(2);
    expect(count(r.calls, 'j2', 'er')).toBe(0);
    expect(r.calls.filter((c) => c.doctorId === 'j3' && new Date(c.date).getUTCDay() === 5)).toEqual([]);
    expect(r.calls.filter((c) => c.doctorId === 'j4' && c.date >= '2026-04-10' && c.date <= '2026-04-20')).toEqual([]);
    expect(r.calls.filter((c) => c.doctorId === 'j5' && c.date === '2026-04-07')).toEqual([]);
    // j1's lower limit shrinks their fair share rather than being made up by others' unfairness.
    const row = r.fairness.find((f) => f.doctorId === 'j1')!;
    expect(row.targetTotal).toBeLessThan(r.fairness.find((f) => f.doctorId === 'j6')!.targetTotal);
  }, T);

  it('keeps everyone within the weekend limit when it can', async () => {
    const dept = standardDepartment();
    dept.rules.maxWeekendsPerMonth = { strength: 'strict', weight: 150, byGrade: { junior: 2, senior: 3 } };
    const r = await run({ department: dept });
    expect(r.breaks.filter((b) => b.ruleId === 'maxWeekendsPerMonth')).toEqual([]);
  }, T);
});

describe('priorities', () => {
  it('breaks the clinic rule before the OR-Day rule, and says why', async () => {
    // 30 Apr is a Thursday; 1 May a Friday. Only two juniors can cover 30 Apr.
    const dept = department({
      doctors: [
        doctor('c1', 'consultant', { sessions: { orWeekdays: [4] } }),
        doctor('c2', 'consultant', { sessions: { clinics: [{ weekday: 5, part: 'pm' }] } }),
        doctor('ja', 'junior'),
        doctor('jb', 'junior'),
      ],
      attachments: [
        { residentId: 'ja', consultantId: 'c1', from: '2026-04-01', to: '2026-05-31' },
        { residentId: 'jb', consultantId: 'c2', from: '2026-04-01', to: '2026-05-31' },
      ],
      slots: [slot('jr', ['junior'])],
    });
    const r = await run({ department: dept, regenerateFrom: '2026-04-30' });
    expect(r.calls).toEqual([{ date: '2026-04-30', slotId: 'jr', doctorId: 'jb' }]);
    const b = r.breaks.find((x) => x.ruleId === 'clinicPostCall')!;
    expect(b.message).toBe('Jb is Post-call into an afternoon OPD Session (Fri 1 May)');
    expect(b.candidates).toEqual([
      { doctorId: 'ja', doctorName: 'Ja', status: 'would-break', reasons: ['is on call on C1\'s OR Day (Thu 30 Apr)'] },
    ]);
  }, T);

  it('breaks Strict rules only as much as filling every Slot needs', async () => {
    // Two juniors cannot keep a 3-day Call Gap on a daily Slot. The least damage is
    // alternating days: every Call is 2 days after that doctor's previous one.
    const dept = department({ doctors: juniors(2), slots: [slot('jr', ['junior'])] });
    const r = await run({ department: dept });
    expect(r.empty).toEqual([]);
    const gaps = r.breaks.filter((b) => b.ruleId === 'callGap');
    expect(gaps).toHaveLength(28);
    expect(r.breaks.filter((b) => b.ruleId === 'minRest')).toEqual([]);
    expect(r.strictCost).toBe(28 * 200);
    expect(gaps.every((g) => g.candidates && g.candidates.length === 1)).toBe(true);
  }, T);

  it('never breaks a Hard rule: a Slot nobody may fill stays empty, with the reason', async () => {
    const dept = department({ doctors: juniors(1), slots: [slot('jr', ['junior'])] });
    const r = await run({
      department: dept,
      leaves: [{ doctorId: 'j1', from: '2026-04-01', to: '2026-04-30', type: 'annual' }],
    });
    expect(r.calls).toEqual([]);
    expect(r.empty).toHaveLength(30);
    expect(r.empty[0]!.message).toBe(
      'Jr on Wed 1 Apr is empty: every doctor who could fill it is blocked by a Hard rule. J1 — on annual leave.',
    );
  }, T);
});

describe('Pinned Calls and partial regeneration', () => {
  it('keeps a Pinned Call even when it breaks a Strict rule, and builds around it', async () => {
    const dept = standardDepartment({
      attachments: [{ residentId: 'j1', consultantId: 'c1', from: '2026-04-01', to: '2026-04-30' }],
    });
    dept.doctors = dept.doctors.map((d) => (d.id === 'c1' ? { ...d, sessions: { orWeekdays: [0] } } : d));
    const pinned: Call[] = [{ date: '2026-04-05', slotId: 'ward', doctorId: 'j1' }];
    const r = await run({ department: dept, pinned });
    expect(r.calls).toContainEqual(pinned[0]);
    expect(r.breaks.filter((b) => b.ruleId === 'orDay').map((b) => b.dates)).toEqual([['2026-04-05']]);
    expect(r.empty).toEqual([]);
  }, T);

  it('regenerates only from a date, keeping the Draft before it', async () => {
    const dept = standardDepartment();
    const first = await run({ department: dept });
    const r = await run({
      department: dept,
      keep: first.calls,
      regenerateFrom: '2026-04-15',
      leaves: [{ doctorId: 'j1', from: '2026-04-15', to: '2026-04-30' }],
    });
    const before = (cs: Call[]) => cs.filter((c) => c.date < '2026-04-15');
    expect(before(r.calls)).toEqual(before(first.calls));
    expect(r.calls.filter((c) => c.doctorId === 'j1' && c.date >= '2026-04-15')).toEqual([]);
    expect(r.empty).toEqual([]);
  }, T);
});

describe('Night Float', () => {
  it('gives each Block to one doctor and keeps the rest days after it free', async () => {
    const dept = department({
      doctors: juniors(7),
      slots: [
        slot('nf', ['junior'], {
          weekdays: [0, 1, 2, 3, 4],
          hours: { weekday: { start: '21:00', hours: 10 } },
          nightFloat: { restDaysAfter: 2 },
        }),
        slot('jr', ['junior']),
      ],
    });
    const r = await run({ department: dept });
    expect(r.empty).toEqual([]);
    expect(r.breaks.filter((b) => b.ruleId === 'nightFloatBlock' || b.ruleId === 'nightFloatRest')).toEqual([]);
    for (const block of [['05', '09'], ['12', '16'], ['19', '23'], ['26', '30']]) {
      const holders = new Set(
        r.calls.filter((c) => c.slotId === 'nf' && c.date >= `2026-04-${block[0]}` && c.date <= `2026-04-${block[1]}`).map((c) => c.doctorId),
      );
      expect(holders.size).toBe(1);
    }
  }, T);
});

describe('fairness carry-over', () => {
  it('gives fewer Calls to whoever did more earlier in the Training Year', async () => {
    const dept = department({ doctors: juniors(4), slots: [slot('jr', ['junior'])] });
    dept.rules.fairness.carryOver = true;
    const march = (doctorId: string, days: number[]) => days.map((d) => ({ doctorId, slotId: 'jr', date: `2026-03-${String(d).padStart(2, '0')}` }));
    const r = await run({
      department: dept,
      history: [...march('j1', [1, 4, 7, 10, 13, 16, 19, 22]), ...march('j2', [2, 8, 14, 20]), ...march('j3', [3, 9, 15, 21]), ...march('j4', [5, 11, 17, 23])],
    });
    const n = (id: string) => count(r.calls, id);
    expect(n('j1')).toBeLessThan(Math.min(n('j2'), n('j3'), n('j4')));
    expect(r.fairness.find((f) => f.doctorId === 'j1')!.priorTotal).toBe(8);
  }, T);
});

describe('what would it take', () => {
  it('says when a Slot cannot be filled without breaking a Hard rule', async () => {
    const dept = department({ doctors: juniors(2), slots: [slot('jr', ['junior'])] });
    const input: GenerateInput = {
      month,
      department: dept,
      regenerateFrom: '2026-04-29',
      leaves: [
        { doctorId: 'j1', from: '2026-04-29', to: '2026-04-30' },
        { doctorId: 'j2', from: '2026-04-30', to: '2026-04-30' },
      ],
    };
    const r = await generate(input);
    // Days before regenerateFrom had no Draft to keep, so they are empty too; look at the regenerated days.
    expect(r.empty.filter((e) => e.date >= '2026-04-29').map((e) => e.date)).toEqual(['2026-04-30']);
    const w = await whatWouldItTake(input, r.calls, '2026-04-30', 'jr');
    expect(w.possible).toBe(false);
    expect(w.message).toBe('Nobody can take Jr on Thu 30 Apr without breaking a Hard rule: J1 — on leave; J2 — on leave.');
  }, T);

  it('uses the seed, so the same seed replays and a different seed may vary', async () => {
    const withOptimalStages = async <Result>(label: string, operation: (solver: Solver) => Promise<Result>) => {
      const stages: { stage: string; status: string; detail: string; objective: number | null; seconds: number }[] = [];
      const result = await operation({
        async solve(model, objective, extraRows, options) {
          const outcome = await defaultSolver().solve(model, objective, extraRows, options);
          stages.push({
            stage: ['cover', 'strict', 'soft'][stages.length] ?? 'unexpected',
            status: outcome.status,
            detail: outcome.detail,
            objective: outcome.values ? model.evaluate(objective, outcome.values) : null,
            seconds: outcome.seconds,
          });
          return outcome;
        },
      });
      expect(
        stages.map(({ stage, status }) => ({ stage, status })),
        `${label}: replay parity is inconclusive unless all stages are optimal. ${JSON.stringify(stages)}`,
      ).toEqual([
        { stage: 'cover', status: 'optimal' },
        { stage: 'strict', status: 'optimal' },
        { stage: 'soft', status: 'optimal' },
      ]);
      return result;
    };
    const dept = standardDepartment();
    const input: GenerateInput = { month, department: dept, options: { seed: 1 } };
    const r = await withOptimalStages('initial generation', solver => generate(input, solver));
    // Force an empty Slot by pinning-free regeneration of one cell: drop one
    // Call and ask what filling it would take.
    const dropped = r.calls.find((c) => c.slotId === 'ward')!;
    const current = r.calls.filter((c) => !(c.date === dropped.date && c.slotId === dropped.slotId));
    const a = await withOptimalStages('seed 1 first explanation', solver => whatWouldItTake(input, current, dropped.date, dropped.slotId, solver));
    const b = await withOptimalStages('seed 1 replay', solver => whatWouldItTake(input, current, dropped.date, dropped.slotId, solver));
    expect(a.possible).toBe(true);
    expect(JSON.stringify(a.calls)).toBe(JSON.stringify(b.calls));
    const other = await withOptimalStages('seed 2 explanation', solver => whatWouldItTake({ ...input, options: { seed: 2 } }, current, dropped.date, dropped.slotId, solver));
    expect(other.possible).toBe(true);
    expect(JSON.stringify(other.calls)).not.toBe(JSON.stringify(a.calls));
    // The suggestion is a whole Draft: validating it breaks no Hard rule.
    const check = validateRota({ month, department: dept, calls: a.calls! });
    expect(check.breaks.filter((x) => x.strength === 'hard')).toEqual([]);
  }, T);

  it('reports failed (not time-limit) when the Strict stage errors', async () => {
    const dept = department({ doctors: juniors(2), slots: [slot('jr', ['junior'])] });
    const input: GenerateInput = { month, department: dept };
    let calls = 0;
    const fake: Solver = {
      async solve(model) {
        calls++;
        if (calls === 1) return { status: 'optimal', values: new Array(model.size).fill(0), detail: 'Optimal', seconds: 0 };
        return { status: 'error', values: null, detail: 'boom', seconds: 0 };
      },
    };
    const r = await generate(input, fake);
    expect(r.status).toBe('failed');
    expect(r.stages.map((s) => s.stage)).toEqual(['cover', 'strict']);
    expect(r.stages[1]!.status).toBe('error');
  }, T);

  it('replays the same Rota for the same seed', async () => {
    const input = { department: standardDepartment(), options: { seed: 7 } };
    const a = await run(input);
    const b = await run(input);
    expect(JSON.stringify(a.calls)).toBe(JSON.stringify(b.calls));
  }, T);

  it('a tiny stage time limit falls back to time-limit with a whole Rota', async () => {
    const r = await run({ department: dmcGeneralSurgery(), options: { stageTimeLimitSeconds: 1 } });
    expect(r.status).toBe('time-limit');
    expect(r.calls.length).toBeGreaterThan(0);
  }, T);

  it('degenerate inputs give a clear result, not a crash', async () => {
    const none = await run({ department: department({ doctors: [], slots: [slot('jr', ['junior'])] }) });
    expect(none.calls).toEqual([]);
    expect(none.empty).toHaveLength(30);
    const one = await run({ department: department({ doctors: juniors(1), slots: [slot('jr', ['junior'])] }) });
    expect(one.empty).toEqual([]);
    const noWeekends = await run({
      department: department({ doctors: juniors(2), slots: [slot('jr', ['junior'])], weekendDays: [] }),
    });
    expect(noWeekends.empty).toEqual([]);
  }, T);

  it('whatWouldItTake on a Pinned slot-date explains instead of crashing', async () => {
    const dept = department({ doctors: juniors(2), slots: [slot('jr', ['junior'])] });
    const input: GenerateInput = {
      month,
      department: dept,
      pinned: [{ doctorId: 'j1', date: '2026-04-07', slotId: 'jr' }],
    };
    const r = await generate(input);
    const w = await whatWouldItTake(input, r.calls, '2026-04-07', 'jr');
    expect(w.possible).toBe(false);
    expect(w.message).toContain('Nobody can take Jr on Tue 7 Apr');
  }, T);

  it('says which other Slot would be left empty instead', async () => {
    const dept = department({ doctors: juniors(1), slots: [slot('ward', ['junior']), slot('er', ['junior'])] });
    const input: GenerateInput = { month, department: dept, regenerateFrom: '2026-04-30' };
    const r = await generate(input);
    const regenerated = r.empty.filter((x) => x.date === '2026-04-30');
    expect(regenerated).toHaveLength(1);
    const e = regenerated[0]!;
    const w = await whatWouldItTake(input, r.calls, e.date, e.slotId);
    expect(w.possible).toBe(true);
    expect(w.newlyEmpty.map((x) => x.slotId)).toEqual([e.slotId === 'ward' ? 'er' : 'ward']);
    expect(w.message).toMatch(/^Filling (Ward|Er) on Thu 30 Apr would leave (Er|Ward) on Thu 30 Apr empty instead\.$/);
  }, T);
});

describe('216a cap priority and longest-shift generation', () => {
  const nights = () => {
    const d=department({doctors:juniors(1,{activeTo:'2026-03-05'}),slots:[slot('night',['junior'],{hours:{weekday:{start:'20:00',hours:12}}})]});
    for(const rule of Object.values(d.rules)) if('strength' in rule) rule.strength='off';
    d.rules.maxConsecutiveNights={strength:'hard',weight:300,max:4};return d;
  };
  it('a Hard fifth-night cap leaves one of five nights empty and explains the run',async()=>{
    const r=await run({department:nights(),month:'2026-03'});
    expect(r.calls).toHaveLength(4);const empty=r.empty.filter(e=>e.date<='2026-03-05');expect(empty).toHaveLength(1);
    expect(empty[0]!.candidates[0]!.reasons.join()).toContain('nights in a row');expect(empty[0]!.message).toContain('nights');
  });
  it('Soft weekend-block dominance cannot buy a fifth Strict night when another doctor can take it',async()=>{
    const d=nights();d.doctors=juniors(2,{activeTo:'2026-03-05'});d.rules.maxConsecutiveNights.strength='strict';d.rules.weekendBlock={strength:'soft',weight:1000000};d.slots[0]!.weekendBlock=true;d.weekendDays=[0,1,2,3,4];
    const r=await run({department:d,month:'2026-03'});expect(r.calls).toHaveLength(5);expect(new Set(r.calls.map(c=>c.doctorId)).size).toBe(2);expect(r.strictCost).toBe(0);expect(r.breaks.filter(b=>b.ruleId==='maxConsecutiveNights')).toEqual([]);
  });
  it('Hard longest shift empties only the offending Slot-dates, with candidate reasons',async()=>{
    const d=department({doctors:juniors(2,{activeTo:'2026-04-01'}),slots:[slot('long',['junior'],{hours:{weekday:{start:'07:00',hours:26}}}),slot('short',['junior'],{hours:{weekday:{start:'07:00',hours:8}}})]});
    d.rules.maxShiftLength.strength='hard';d.rules.maxContinuousHours.hours=24;
    const r=await run({department:d});expect(r.calls).toEqual([expect.objectContaining({slotId:'short',date:'2026-04-01'})]);
    const empty=r.empty.find(e=>e.slotId==='long'&&e.date==='2026-04-01')!;expect(empty.candidates.map(c=>c.status)).toEqual(['busy','blocked']);expect(empty.candidates.find(c=>c.status==='blocked')!.reasons.join()).toContain('maximum shift length');expect(empty.message).toContain('maximum shift length');
  });
});


describe('217a optional code default bytes', () => {
  it('code alone preserves complete result, validation and every stage LP byte', async () => {
    const { createHighsSolver } = await import('../src/solver');
    const { writeLP } = await import('../src/lp');
    const capture = async (code?: string) => {
      const dept = department({ doctors: juniors(2), slots: [slot('jr', ['junior'], code === undefined ? {} : { code } as Partial<import('../src/types').Slot>)] });
      const solver = createHighsSolver();
      const lp: string[] = [];
      const result = await generate({ department: dept, month: '2026-04', regenerateFrom: '2026-04-29', options: { seed: 1 } }, {
        async solve(model, objective, rows, options) {
          lp.push(writeLP(model, objective, rows));
          return { ...await solver.solve(model, objective, rows, options), seconds: 0 };
        },
      });
      expect(result.status).toBe('optimal');
      expect(result.stages.every(s => s.status === 'optimal')).toBe(true);
      return { result: JSON.stringify(result), lp, validation: JSON.stringify(validateRota({ department: dept, month: '2026-04', calls: result.calls })) };
    };
    expect(await capture('و۱')).toEqual(await capture());
  });
});

describe('218a duty hours flow through the optimiser', () => {
  const parity = async (d: Department, leaves: GenerateInput['leaves']) => {
    const full: GenerateInput = { department: d, month, leaves };
    const r = await generate(full);
    expect(r.warnings.filter((w) => w.startsWith('Internal check failed'))).toEqual([]);
    const again = validateRota({ ...full, calls: r.calls });
    expect(again.strictCost).toBeCloseTo(r.strictCost, 6);
    expect(again.softCost).toBeCloseTo(r.softCost, 6);
    return r;
  };
  const duty = (parts: { rolling?: boolean } = {}) => {
    const d = department({
      doctors: juniors(3, { sessions: { orWeekdays: [0, 1, 2, 3, 4] } }),
      slots: [slot('jr', ['junior'], ...(parts.rolling ? [] : [{ hours: { weekday: { start: '08:00', hours: 12 } } }]))],
    });
    d.sessionHours = { orDay: 8 }; // five OR days: 40 h of sessions in every 7-day window
    return d;
  };

  it('weeklyHours prices Call plus session hours in the Soft stage with validator parity', async () => {
    const d = duty();
    d.rules.weeklyHours = { strength: 'soft', weight: 5, maxAverage: 40, windowDays: 7 };
    const bare = structuredClone(d);
    delete bare.sessionHours;
    const callOnly = await parity(bare, undefined); // 3 Calls a window at most (Call Gap 3): 36 h ≤ 40 h
    expect(callOnly.breaks.filter((b) => b.ruleId === 'weeklyHours')).toEqual([]);
    const r = await parity(d, undefined); // sessions add 40 h: any Call breaks the window
    expect(r.breaks.some((b) => b.ruleId === 'weeklyHours')).toBe(true);
    expect(r.softCost).toBeGreaterThan(callOnly.softCost);
  }, T);

  it('weeklyHours Strict parity survives session hours', async () => {
    const d = department({
      doctors: juniors(2, { sessions: { orWeekdays: [0, 1, 2, 3, 4] } }),
      slots: [slot('jr', ['junior'], { hours: { weekday: { start: '08:00', hours: 12 } } })],
    });
    d.rules.weeklyHours = { strength: 'strict', weight: 200, maxAverage: 13, windowDays: 7 };
    d.sessionHours = { orDay: 8 };
    const full: GenerateInput = { department: d, month };
    const r = await generate(full);
    expect(r.warnings.filter((w) => w.startsWith('Internal check failed'))).toEqual([]);
    expect(r.breaks.some((b) => b.ruleId === 'weeklyHours' && b.strength === 'strict')).toBe(true);
  }, T);

  it('rollingHours prices Call plus session hours in the Strict stage with validator parity', async () => {
    const d = duty({ rolling: true }); // 24 h Calls
    d.rules.rollingHours = { strength: 'strict', weight: 300, max: 72, windowHours: 168 };
    const bare = structuredClone(d);
    delete bare.sessionHours;
    const callOnly = await parity(bare, undefined); // ≤ 3 Calls a window (Call Gap 3): 72 h ≤ 72 h
    expect(callOnly.breaks.filter((b) => b.ruleId === 'rollingHours')).toEqual([]);
    const r = await parity(d, undefined); // sessions leave room for at most one 24 h Call per window
    expect(r.calls).toHaveLength(30);
    expect(r.breaks.some((b) => b.ruleId === 'rollingHours')).toBe(true);
    expect(r.strictCost).toBeGreaterThan(callOnly.strictCost);
  }, T);

  it('session-only overload is charged exactly when the doctor holds a Call, keeping parity', async () => {
    const d = duty();
    d.rules.weeklyHours = { strength: 'soft', weight: 5, maxAverage: 2, windowDays: 7 };
    const r = await parity(d, undefined);
    const byDoctor = new Set(r.breaks.filter((b) => b.ruleId === 'weeklyHours').map((b) => b.doctorId));
    expect(byDoctor).toEqual(new Set(['j1', 'j2', 'j3']));
    const bare = structuredClone(d);
    delete bare.sessionHours;
    const withoutSessions = await parity(bare, undefined); // Call-only: 12 h > 2 h, but once per window
    expect(r.softCost).toBeGreaterThan(withoutSessions.softCost);
  }, T);

  it('a doctor whose OR days all fall inside Leave accrues no session hours (ruling G1)', async () => {
    const d = duty();
    d.rules.weeklyHours = { strength: 'soft', weight: 5, maxAverage: 40, windowDays: 7 };
    // Weekdays Sun–Thu are Leave; Friday and Saturday stay available for Calls.
    const leaves = [0, 1, 2, 3, 4].map((wd) => datesBetween('2026-03-25', '2026-04-30').filter((x) => weekdayOf(x) === wd)).flat()
      .filter((x) => x >= '2026-04-01').map((x) => ({ doctorId: 'j1', from: x, to: x }));
    const r = await parity(d, leaves);
    expect(r.calls.some((c) => c.doctorId === 'j1')).toBe(true);
    expect(r.breaks.filter((b) => b.ruleId === 'weeklyHours' && b.doctorId === 'j1')).toEqual([]);
    expect(r.breaks.some((b) => b.ruleId === 'weeklyHours' && b.doctorId === 'j2')).toBe(true);
  }, T);
});

describe('220a optimiser home rest parity', () => {
  function homeRest(strength: 'hard' | 'strict', factor: number, start: string) {
    const d = department({ doctors: [doctor('j1', 'junior', { name: 'Doctor A', activeFrom: '2026-04-01', activeTo: '2026-04-02' })], slots: [
      slot('night', ['junior'], { presence: 'home', weekdays: [3], hours: { weekday: { start: '20:00', hours: 12 } } }),
      slot('day', ['junior'], { weekdays: [4], hours: { weekday: { start, hours: 8 } } }),
    ] });
    for (const rule of Object.values(d.rules)) if ('strength' in rule) rule.strength = 'off';
    d.rules.minRest = { strength, weight: 200, hours: 10, homeFactor: factor };
    return d;
  }
  it('factor zero preserves both holders and Strict parity', async () => {
    const d = homeRest('strict', 0, '12:00');
    const r = await run({ department: d });
    expect(r.calls).toHaveLength(2);
    expect(r.strictCost).toBe(0);
    expect(r.stages.find(s => s.stage === 'strict')!.objective).toBe(0);
  });
  it('fractional rest retains one-unit Strict cost and stage-2 equality', async () => {
    const r = await run({ department: homeRest('strict', 0.5, '12:00') });
    expect(r.calls).toHaveLength(2);
    expect(r.strictCost).toBe(200);
    expect(r.stages.find(s => s.stage === 'strict')!.objective).toBe(200);
  });
  it('Hard half-threshold allows 0.6 of full rest and forbids 0.4', async () => {
    const allowed = await run({ department: homeRest('hard', 0.5, '14:00') });
    const forbidden = await run({ department: homeRest('hard', 0.5, '12:00') });
    expect(allowed.calls).toHaveLength(2);
    expect(forbidden.calls).toHaveLength(1);
  });
});

it.each(['noQuickReturn', 'maxConsecutiveNights'] as const)('220a %s home factors retain Strict stage-2 equality', async id => {
  for (const factor of [0, 0.5, 1]) {
    const d = department({ doctors: [doctor('j1', 'junior', { name: 'Doctor A', activeFrom: '2026-04-01', activeTo: '2026-04-02' })], slots: [
      slot('night', ['junior'], { presence: 'home', weekdays: [3], hours: { weekday: { start: '20:00', hours: 12 } } }),
      slot('day', ['junior'], { weekdays: [4], hours: { weekday: { start: '14:00', hours: 8 } } }),
    ] });
    for (const rule of Object.values(d.rules)) if ('strength' in rule) rule.strength = 'off';
    if (id === 'noQuickReturn') d.rules.noQuickReturn = { strength: 'strict', weight: 300, hours: 10, homeFactor: factor };
    else d.rules.maxConsecutiveNights = { strength: 'strict', weight: 300, max: 4, restHoursAfter: 10, homeFactor: factor };
    const r = await run({ department: d });
    expect(r.calls).toHaveLength(2);
    expect(r.strictCost).toBe(factor === 1 ? 300 : 0);
    expect(r.stages.find(s => s.stage === 'strict')!.objective).toBe(r.strictCost);
  }
});

describe('222a run-end recovery generation and explanations', () => {
  it('moves a fifth long shift after a gap, or leaves it empty with named recovery reasons', async () => {
    const d = department({ doctors: juniors(2, { activeTo: '2026-04-06' }), slots: [slot('long', ['junior'], { weekdays: [1,2,3,4,5,6], hours: { weekday: { start: '07:00', hours: 11 } } })] });
    for (const rule of Object.values(d.rules)) if ('strength' in rule) rule.strength = 'off';
    d.rules.maxConsecutiveLongShifts = { strength: 'hard', weight: 300, max: 4, longShiftHours: 10, restHoursAfter: 48 };
    const fixed: Call[] = [1,2,3,4].map(n => ({ date: `2026-04-0${n}`, slotId: 'long', doctorId: 'j1' }));
    const moved = await run({ department: d, pinned: fixed, regenerateFrom: '2026-04-06' });
    expect(moved.calls.find(c => c.date === '2026-04-06')!.doctorId).toBe('j2');
    expect(moved.strictCost).toBe(0);
    expect(moved.stages.find(s => s.stage === 'strict')!.objective).toBe(0);
    d.doctors = [d.doctors[0]!];
    const short = await run({ department: d, pinned: fixed, regenerateFrom: '2026-04-06' });
    const missing = short.empty.find(e => e.date === '2026-04-06')!;
    expect(missing.candidates.some(c => c.reasons.some(r => r.includes('last long shift')))).toBe(true);
    expect(missing.candidates.map(c => c.reasons.join()).join()).toContain('last long shift');
    const impossible = await whatWouldItTake({ department: d, month, pinned: fixed }, short.calls, '2026-04-06', 'long');
    expect(impossible.possible).toBe(false);
    expect(impossible.message).toContain('Hard');
    d.rules.maxConsecutiveLongShifts.strength = 'strict';
    const possible = await whatWouldItTake({ department: d, month, pinned: fixed }, short.calls, '2026-04-06', 'long');
    expect(possible.possible).toBe(true);
    expect(possible.addedBreaks.some(b => b.ruleId === 'maxConsecutiveLongShifts' && b.message.includes('last long shift'))).toBe(true);
  });
});


describe('222a mixed-strength recovery explanations', () => {
  it.each(['soft', 'strict'] as const)('keeps Hard long recovery visible behind %s night recovery', nightStrength => {
    const d = department({ doctors: juniors(1, { name: 'Doctor A' }), slots: [slot('night-long', ['junior'], { hours: { weekday: { start: '20:00', hours: 11 } } })] });
    for (const rule of Object.values(d.rules)) if ('strength' in rule) rule.strength = 'off';
    d.rules.maxConsecutiveNights = { strength: nightStrength, weight: 300, max: 100, restHoursAfter: 48 };
    d.rules.maxConsecutiveLongShifts = { strength: 'hard', weight: 300, max: 1, longShiftHours: 10, restHoursAfter: 48 };
    d.rules.maxConsecutiveDays = { strength: nightStrength === 'soft' ? 'strict' : 'soft', weight: 300, max: 1, restHoursAfter: 48 };
    const calls: Call[] = [{ date: '2026-04-01', doctorId: 'j1', slotId: 'night-long' }];
    const [candidate] = slotCandidates({ department: d, month, calls }, '2026-04-03', 'night-long');
    expect(candidate!.status).toBe('blocked');
    expect(candidate!.reasons.map(reason => /last (night|long shift|working day)/.exec(reason)?.[1])).toEqual(
      nightStrength === 'strict' ? ['night', 'long shift'] : ['long shift', 'working day'],
    );
    const hypothetical = validateRota({ department: d, month, calls: [...calls, { date: '2026-04-03', doctorId: 'j1', slotId: 'night-long' }] });
    expect(hypothetical.breaks.filter(b => b.strength === 'hard').map(b => b.ruleId)).toEqual(['maxConsecutiveLongShifts']);
  });
});


describe('R4 reached-max candidate explanations', () => {
  it.each(['maxConsecutiveLongShifts', 'maxConsecutiveDays'] as const)('%s leaves isolated Calls free and explains completed runs', id => {
    const d = department({ doctors: juniors(1, { name: 'Doctor A' }), slots: [slot('long', ['junior'], { hours: { weekday: { start: '07:00', hours: 11 } } })] });
    for (const rule of Object.values(d.rules)) if ('strength' in rule) rule.strength = 'off';
    Object.assign(d.rules[id], { strength: 'hard', restHoursAfter: 48 });
    const call = (n: number): Call => ({ date: `2026-04-${String(n).padStart(2, '0')}`, doctorId: 'j1', slotId: 'long' });
    const [isolated] = slotCandidates({ department: d, month, calls: [call(1)] }, call(3).date, 'long');
    expect(isolated!.status).toBe('free'); expect(isolated!.reasons).toEqual([]);
    const max = d.rules[id].max;
    const calls = Array.from({ length: max }, (_, i) => call(i + 1));
    const [blocked] = slotCandidates({ department: d, month, calls }, call(max + 2).date, 'long');
    expect(blocked!.status).toBe('blocked'); expect(blocked!.reasons.join()).toContain(id === 'maxConsecutiveDays' ? 'last working day' : 'last long shift');
  });
});
