/**
 * Each rule fires on the smallest Rota that breaks it, and stays quiet on the
 * nearest Rota that does not. April 2026 starts on a Wednesday.
 */
import { describe, expect, it } from 'vitest';
import { MonthContext } from '../src/context';
import { checkDepartment } from '../src/check';
import { buildModel } from '../src/model';
import { validateRota, slotCandidates } from '../src/validate';
import type { Call, ValidateInput } from '../src/types';
import { pairCosts, pairWindowDays, nightRecoveryCost, callCosts, wantedSlots } from '../src/evaluate';
import { department, doctor, juniors, slot } from './helpers';

const month = '2026-04';
const call = (doctorId: string, date: string, slotId = 'jr'): Call => ({ doctorId, date, slotId });
const of = (r: ReturnType<typeof validateRota>, ruleId: string) => r.breaks.filter((b) => b.ruleId === ruleId);

function check(input: Partial<ValidateInput> & Pick<ValidateInput, 'department' | 'calls'>) {
  return validateRota({ month, ...input });
}

describe('Post-call Days', () => {
  const dept = department({
    slots: [
      slot('d24', ['junior']),
      slot('night', ['junior'], { hours: { weekday: { start: '18:00', hours: 14 } } }),
      slot('day', ['junior'], { hours: { weekday: { start: '07:00', hours: 10 } } }),
      slot('late', ['junior'], { hours: { weekday: { start: '14:00', hours: 10 } } }),
    ],
  });
  const ctx = new MonthContext({ department: dept, month });
  it('an overnight Call creates a Post-call Day; a same-day shift does not', () => {
    expect(ctx.shift(dept.slots[0]!, '2026-04-01').postCallDate).toBe('2026-04-02');
    expect(ctx.shift(dept.slots[1]!, '2026-04-01').postCallDate).toBe('2026-04-02');
    expect(ctx.shift(dept.slots[2]!, '2026-04-01').postCallDate).toBeUndefined();
    expect(ctx.shift(dept.slots[3]!, '2026-04-01').postCallDate).toBeUndefined(); // ends exactly at midnight
  });
});

describe('OR Day', () => {
  const dept = department({
    doctors: [doctor('c1', 'consultant', { sessions: { orWeekdays: [0] } }), doctor('j1', 'junior')],
    attachments: [{ residentId: 'j1', consultantId: 'c1', from: '2026-04-01', to: '2026-04-30' }],
    slots: [slot('jr', ['junior']), slot('cons', ['consultant'])],
  });

  it('flags a resident on call, or Post-call, on their consultant’s OR Day', () => {
    const r = check({ department: dept, calls: [call('j1', '2026-04-05'), call('j1', '2026-04-11')] });
    const hits = of(r, 'orDay');
    expect(hits).toHaveLength(2);
    expect(hits[0]!.message).toBe('J1 is on call on C1\'s OR Day (Sun 5 Apr)');
    expect(hits[1]!.message).toContain('Post-call on C1\'s OR Day (Sun 12 Apr)');
    expect(hits.every((h) => h.strength === 'strict')).toBe(true);
  });

  it('leaves consultants alone by default, and respects cancelled OR Days', () => {
    expect(of(check({ department: dept, calls: [call('c1', '2026-04-05', 'cons')] }), 'orDay')).toHaveLength(0);
    const cancelled = department({
      ...dept,
      doctors: [doctor('c1', 'consultant', { sessions: { orWeekdays: [0], orCancelled: ['2026-04-05'] } }), doctor('j1', 'junior')],
    });
    expect(of(check({ department: cancelled, calls: [call('j1', '2026-04-05')] }), 'orDay')).toHaveLength(0);
  });

  it('ignores Attachments outside their dates', () => {
    const later = department({ ...dept, attachments: [{ residentId: 'j1', consultantId: 'c1', from: '2026-04-15', to: '2026-06-30' }] });
    expect(of(check({ department: later, calls: [call('j1', '2026-04-05')] }), 'orDay')).toHaveLength(0);
    expect(of(check({ department: later, calls: [call('j1', '2026-04-19')] }), 'orDay')).toHaveLength(1);
  });
});

describe('Post-call into clinic', () => {
  const dept = department({
    doctors: [
      doctor('c1', 'consultant', { sessions: { clinics: [{ weekday: 1, part: 'pm' }, { weekday: 2, part: 'am' }] } }),
      doctor('j1', 'junior'),
    ],
    attachments: [{ residentId: 'j1', consultantId: 'c1', from: '2026-04-01', to: '2026-04-30' }],
    slots: [slot('jr', ['junior'])],
  });

  it('flags Post-call into an afternoon OPD Session only', () => {
    const r = check({ department: dept, calls: [call('j1', '2026-04-05'), call('j1', '2026-04-13'), call('j1', '2026-04-20')] });
    const hits = of(r, 'clinicPostCall');
    expect(hits).toHaveLength(1);
    expect(hits[0]!.dates).toEqual(['2026-04-05']);
    expect(hits[0]!.message).toContain('afternoon OPD Session (Mon 6 Apr)');
  });
});

describe('Academic Day', () => {
  const evening = { weekday: { start: '16:00', hours: 15 }, weekend: { start: '07:00', hours: 24 } };
  const base = {
    doctors: [doctor('j1', 'junior'), doctor('j2', 'junior'), doctor('j3', 'junior'), doctor('c1', 'consultant')],
    slots: [
      slot('jr', ['junior'], { hours: evening }),
      slot('day', ['junior'], { hours: { weekday: { start: '07:00', hours: 10 } } }),
      slot('cons', ['consultant']),
    ],
  };

  it('flags Post-call on the Academic Day and Calls overlapping its session, but not an evening Call that day', () => {
    const dept = department({ ...base, academicDay: { weekday: 4, start: '12:00', end: '15:00' } });
    const r = check({
      department: dept,
      calls: [call('j1', '2026-04-01'), call('j2', '2026-04-09'), call('j3', '2026-04-16', 'day'), call('c1', '2026-04-01', 'cons')],
    });
    expect(of(r, 'academicPostCall').map((b) => b.doctorId)).toEqual(['j1']);
    expect(of(r, 'academicDay').map((b) => b.doctorId)).toEqual(['j3']);
  });

  it('Family Medicine style forbids the day and the day before', () => {
    const dept = department({ ...base, academicDay: { weekday: 4, start: '12:00', end: '15:00', noCallDayBefore: true } });
    const r = check({ department: dept, calls: [call('j1', '2026-04-01'), call('j2', '2026-04-09')] });
    expect(of(r, 'academicDay').map((b) => b.doctorId).sort()).toEqual(['j1', 'j2']);
  });

  it('has no session on a Holiday', () => {
    const dept = department({
      ...base,
      academicDay: { weekday: 4, start: '12:00', end: '15:00' },
      holidays: [{ name: 'Test holiday', from: '2026-04-02', to: '2026-04-02' }],
    });
    expect(of(check({ department: dept, calls: [call('j1', '2026-04-01')] }), 'academicPostCall')).toHaveLength(0);
  });
});

describe('Call Gap, spacing, rest and overlap', () => {
  it('flags Calls closer than the minimum, including against last month', () => {
    const dept = department({ doctors: [doctor('j1', 'junior')], slots: [slot('jr', ['junior'])] });
    const r = check({
      department: dept,
      history: [call('j1', '2026-03-31')],
      calls: [call('j1', '2026-04-01'), call('j1', '2026-04-03'), call('j1', '2026-04-06')],
    });
    const gaps = of(r, 'callGap');
    expect(gaps.map((g) => g.dates)).toEqual([
      ['2026-03-31', '2026-04-01'],
      ['2026-04-01', '2026-04-03'],
    ]);
    expect(gaps[1]!.message).toBe('J1 has Calls on Wed 1 Apr and Fri 3 Apr, 2 days apart (minimum 3)');
  });

  it('prefers Calls spread out beyond the Call Gap when spacing is on', () => {
    const dept = department({
      doctors: [doctor('j1', 'junior')],
      slots: [slot('jr', ['junior'])],
      rules: { spacing: { strength: 'soft', weight: 2, preferredGapDays: 4 } },
    });
    const r = check({ department: dept, calls: [call('j1', '2026-04-06'), call('j1', '2026-04-09'), call('j1', '2026-04-13')] });
    expect(of(r, 'spacing').map((b) => b.dates)).toEqual([['2026-04-06', '2026-04-09']]);
  });

  it('treats overlapping shifts as Hard and short rest as Strict', () => {
    const dept = department({
      doctors: [doctor('j1', 'junior'), doctor('j4', 'junior')],
      slots: [
        slot('night', ['junior'], { hours: { weekday: { start: '20:00', hours: 12 } }, countsAsCall: false }),
        slot('day', ['junior'], { hours: { weekday: { start: '07:00', hours: 10 } }, countsAsCall: false }),
        slot('late', ['junior'], { hours: { weekday: { start: '14:00', hours: 10 } }, countsAsCall: false }),
      ],
    });
    const r = check({
      department: dept,
      calls: [call('j1', '2026-04-01', 'night'), call('j1', '2026-04-02', 'day'), call('j4', '2026-04-13', 'late'), call('j4', '2026-04-14', 'day')],
    });
    expect(of(r, 'overlap')).toHaveLength(1);
    expect(of(r, 'overlap')[0]!.strength).toBe('hard');
    expect(of(r, 'minRest').map((b) => b.doctorId)).toEqual(['j4']);
    expect(of(r, 'minRest')[0]!.message).toContain('7 h rest');
  });
});

describe('monthly limits', () => {
  it('counts Calls and weekends against the limits', () => {
    const dept = department({
      doctors: [doctor('j1', 'junior'), doctor('j2', 'junior'), doctor('j3', 'junior')],
      slots: [slot('jr', ['junior']), slot('jr2', ['junior'])],
      rules: {
        maxCallsPerMonth: { strength: 'strict', weight: 150, default: 2 },
        maxWeekendsPerMonth: { strength: 'strict', weight: 150, default: 1 },
      },
    });
    const r = check({
      department: dept,
      calls: [
        call('j1', '2026-04-01'),
        call('j1', '2026-04-14'),
        call('j1', '2026-04-20'),
        call('j2', '2026-04-03'),
        call('j2', '2026-04-10'),
        call('j3', '2026-04-03', 'jr2'),
        call('j3', '2026-04-24', 'jr2'),
      ],
    });
    expect(of(r, 'maxCallsPerMonth').map((b) => [b.doctorId, b.cost])).toEqual([['j1', 150]]);
    expect(of(r, 'maxWeekendsPerMonth').map((b) => [b.doctorId, b.cost])).toEqual([
      ['j2', 150],
      ['j3', 150],
    ]);
  });

  it('uses Training Level limits before Grade limits, and Exceptions before both', () => {
    const dept = department({
      doctors: [
        doctor('j1', 'junior', { trainingLevel: 1 }),
        doctor('j2', 'junior', { trainingLevel: 1, exception: { maxCallsPerMonth: 1 } }),
      ],
      slots: [slot('jr', ['junior'])],
      rules: { maxCallsPerMonth: { strength: 'strict', weight: 150, byGrade: { junior: 1 }, byTrainingLevel: { '1': 2 } } },
    });
    const r = check({
      department: dept,
      calls: [call('j1', '2026-04-01'), call('j1', '2026-04-10'), call('j2', '2026-04-05'), call('j2', '2026-04-15')],
    });
    expect(of(r, 'maxCallsPerMonth').map((b) => b.doctorId)).toEqual(['j2']);
  });
});

describe('Hard rules', () => {
  const dept = department({
    doctors: [
      doctor('j1', 'junior'),
      doctor('j2', 'junior', { exception: { excludedSlotIds: ['er'], blockedWeekdays: [1] } }),
      doctor('j3', 'junior', { activeFrom: '2026-04-15' }),
      doctor('s1', 'senior'),
    ],
    slots: [slot('jr', ['junior']), slot('er', ['junior'], { weekdays: [0, 1, 2, 3, 4] })],
  });

  it('reports every Hard break, and ignores pending Day-off Requests', () => {
    const r = check({
      department: dept,
      leaves: [{ doctorId: 'j1', from: '2026-04-01', to: '2026-04-03', type: 'annual' }],
      dayOffRequests: [
        { doctorId: 'j1', date: '2026-04-10', status: 'approved' },
        { doctorId: 'j1', date: '2026-04-20', status: 'pending' },
      ],
      calls: [
        call('j1', '2026-04-02'),
        call('j1', '2026-04-10'),
        call('j1', '2026-04-20'),
        call('j2', '2026-04-06', 'er'),
        call('j3', '2026-04-07'),
        call('s1', '2026-04-24'),
        call('j2', '2026-04-24', 'er'),
        call('j2', '2026-04-28'),
        call('j3', '2026-04-28'),
      ],
    });
    const hard = r.breaks.filter((b) => b.strength === 'hard').map((b) => b.ruleId).sort();
    expect(hard).toEqual(
      ['leave', 'dayOff', 'excludedSlot', 'blockedWeekday', 'inactive', 'grade', 'excludedSlot', 'slotNotRunning', 'doubleBooked'].sort(),
    );
    expect(r.breaks.find((b) => b.ruleId === 'leave')!.message).toBe('J1 is on call as Jr on Thu 2 Apr but on annual leave');
    expect(r.strictCost).toBe(0);
  });
});

describe('Night Float', () => {
  const dept = department({
    doctors: [doctor('j1', 'junior'), doctor('j2', 'junior'), doctor('j3', 'junior')],
    slots: [
      slot('nf', ['junior'], { weekdays: [0, 1, 2, 3, 4], hours: { weekday: { start: '21:00', hours: 10 } }, nightFloat: { restDaysAfter: 2 } }),
      slot('jr', ['junior']),
    ],
  });

  it('flags a Block split between doctors and a Call in the rest days after it', () => {
    const nights = (d: string, dates: string[]) => dates.map((x) => call(d, x, 'nf'));
    const r = check({
      department: dept,
      calls: [
        ...nights('j1', ['2026-04-05', '2026-04-06', '2026-04-07']),
        ...nights('j2', ['2026-04-08', '2026-04-09']),
        call('j2', '2026-04-10'),
        ...nights('j3', ['2026-04-12', '2026-04-13', '2026-04-14', '2026-04-15', '2026-04-16']),
      ],
    });
    const split = of(r, 'nightFloatBlock');
    expect(split).toHaveLength(1);
    expect(split[0]!.cost).toBe(2 * 300);
    expect(split[0]!.message).toContain('Nf Night Float Block 5 Apr–9 Apr is split');
    expect(of(r, 'nightFloatRest').map((b) => b.doctorId)).toEqual(['j2']);
    expect(of(r, 'callGap')).toHaveLength(0); // Night Float nights do not count toward the Call Gap
  });

  it('an every-day Night Float block crossing a month boundary is checked differently each month (plan 206e)', () => {
    const everyDay = department({
      doctors: [doctor('j1', 'junior'), doctor('j2', 'junior'), doctor('j3', 'junior')],
      slots: [slot('nf', ['junior'], { nightFloat: { restDaysAfter: 0, blockLength: 7 } })],
    });
    const march = ['2026-03-29', '2026-03-30', '2026-03-31'].map((date) => call('j1', date, 'nf'));
    const april = [
      ...['2026-04-01', '2026-04-02', '2026-04-03', '2026-04-04'].map((date) => call('j1', date, 'nf')),
      ...['2026-04-05', '2026-04-06', '2026-04-07'].map((date) => call('j2', date, 'nf')),
    ];
    // March sees its block Mar 29–Apr 4 whole in its month's nights; April
    // cuts its own blocks from Apr 1 and flags Apr 1–7 split. Same nights,
    // different verdicts: the model is left unchanged, and the set-up check
    // warns instead.
    expect(of(validateRota({ month: '2026-03', department: everyDay, calls: march }), 'nightFloatBlock')).toEqual([]);
    const inApril = validateRota({ month: '2026-04', department: everyDay, history: march, calls: april });
    expect(of(inApril, 'nightFloatBlock')).toHaveLength(1);
    expect(checkDepartment(everyDay)).toContain(
      'Nf: Night Float runs every day, so a block that crosses a month boundary may not be checked the same way in each month.',
    );
  });
});

describe('Soft rules', () => {
  it('Weekend Block, fallback Grade and Preferences', () => {
    const dept = department({
      doctors: [doctor('c1', 'consultant'), doctor('c2', 'consultant'), doctor('j1', 'junior'), doctor('j2', 'junior')],
      slots: [slot('cons', ['consultant'], { weekendBlock: true }), slot('sen', ['senior', 'junior'])],
    });
    const r = check({
      department: dept,
      preferences: [
        { doctorId: 'j1', kind: 'want-date', date: '2026-04-07' },
        { doctorId: 'j2', kind: 'avoid-date', date: '2026-04-08' },
        { doctorId: 'j2', kind: 'avoid-weekday', weekday: 0 },
      ],
      calls: [call('c1', '2026-04-03', 'cons'), call('c2', '2026-04-04', 'cons'), call('j1', '2026-04-14', 'sen'), call('j2', '2026-04-08', 'sen'), call('j2', '2026-04-19', 'sen')],
    });
    expect(of(r, 'weekendBlock')[0]!.cost).toBe(2 * 6);
    expect(of(r, 'fallbackGrade')).toHaveLength(3);
    expect(of(r, 'preferences').map((b) => b.message)).toEqual([
      'J2 asked not to be on call on Wed 8 Apr',
      'J2 prefers not to be on call on Sundays (Sun 19 Apr)',
      'J1 asked to be on call on Tue 7 Apr',
    ]);
    expect(r.breaks.every((b) => b.strength === 'soft')).toBe(true);
  });

  it('Holiday equity uses last year’s named Holiday, from records or history', () => {
    const dept = department({
      doctors: [doctor('j1', 'junior'), doctor('j2', 'junior'), doctor('j3', 'junior')],
      slots: [slot('jr', ['junior'])],
      holidays: [
        { name: 'Eid al-Adha', from: '2025-06-06', to: '2025-06-09' },
        { name: 'Eid al-Adha', from: '2026-05-26', to: '2026-05-29' },
      ],
    });
    const r = validateRota({
      department: dept,
      month: '2026-05',
      holidayHistory: [{ doctorId: 'j1', holidayName: 'Eid al-Adha', year: 2025 }],
      history: [call('j2', '2025-06-07')],
      calls: [call('j1', '2026-05-26'), call('j2', '2026-05-29'), call('j3', '2026-05-27')],
    });
    expect(of(r, 'holidayEquity').map((b) => b.doctorId)).toEqual(['j1', 'j2']);
  });

  it('weekly hours over the window', () => {
    const dept = department({
      doctors: [doctor('j1', 'junior')],
      slots: [slot('jr', ['junior'])],
      rules: { weeklyHours: { strength: 'soft', weight: 1, maxAverage: 20, windowDays: 7 } },
    });
    const r = check({ department: dept, calls: [call('j1', '2026-04-01'), call('j1', '2026-04-04')] });
    const w = of(r, 'weeklyHours');
    expect(w).toHaveLength(1);
    // Windows ending 4–7 Apr hold both Calls (48 h, 28 over); those ending 1–3 and 8–10 Apr hold one (24 h, 4 over).
    expect(w[0]!.cost).toBe(28 * 4 + 4 * 6);
  });
});

describe('empty Slots', () => {
  it('lists each candidate and what stopped them', () => {
    const dept = department({ doctors: [doctor('j1', 'junior'), doctor('j2', 'junior')], slots: [slot('jr', ['junior'])] });
    const r = check({
      department: dept,
      leaves: [{ doctorId: 'j1', from: '2026-04-01', to: '2026-04-30' }],
      calls: [call('j2', '2026-04-01')],
    });
    const second = r.empty.find((e) => e.date === '2026-04-02')!;
    expect(second.candidates.map((c) => [c.doctorName, c.status])).toEqual([
      ['J2', 'would-break'],
      ['J1', 'blocked'],
    ]);
    expect(second.message).toContain('J1 — on leave');
    expect(second.message).toContain('has Calls on Wed 1 Apr and Thu 2 Apr, 1 day apart (minimum 3)');
    expect(second.message).toMatch(/^Jr on Thu 2 Apr is empty\. J2 — /);
    expect(r.empty).toHaveLength(29);
  });
});

describe('slotCandidates', () => {
  it('omits the holder and forbidden Grades, and lists the rest free, would-break, blocked — in that order', () => {
    const dept = department({
      doctors: [doctor('c1', 'consultant'), doctor('j1', 'junior'), doctor('j2', 'junior'), doctor('j3', 'junior'), doctor('j4', 'junior')],
      slots: [slot('jr', ['junior'])],
    });
    const input: ValidateInput = {
      department: dept,
      month,
      leaves: [{ doctorId: 'j3', from: '2026-04-01', to: '2026-04-30', type: 'annual' }],
      calls: [call('j1', '2026-04-05'), call('j4', '2026-04-03')],
    };
    const notes = slotCandidates(input, '2026-04-05', 'jr');
    // The holder (j1) and the consultant, whose Grade cannot fill the Slot, are omitted entirely.
    expect(notes.map((n) => n.doctorId)).not.toContain('j1');
    expect(notes.map((n) => n.doctorId)).not.toContain('c1');
    expect(notes.map((n) => [n.doctorName, n.status])).toEqual([
      ['J2', 'free'],
      ['J4', 'would-break'],
      ['J3', 'blocked'],
    ]);
    expect(notes[0]!.reasons).toEqual([]);
    expect(notes[1]!.reasons).toEqual(['has Calls on Fri 3 Apr and Sun 5 Apr, 2 days apart (minimum 3)']);
    expect(notes[2]!.reasons).toEqual(['on annual leave']);
  });

  it('answers for a cell whether it is filled or not, without touching Calls outside the month', () => {
    const dept = department({ doctors: [doctor('j1', 'junior'), doctor('j2', 'junior')], slots: [slot('jr', ['junior'])] });
    const input: ValidateInput = {
      department: dept,
      month,
      calls: [call('j2', '2026-03-31'), call('j2', '2026-04-05')],
    };
    // An empty cell: the holder check finds nobody, so every eligible doctor is listed.
    const notes = slotCandidates(input, '2026-04-06', 'jr');
    expect(notes.map((n) => [n.doctorName, n.status])).toEqual([['J1', 'free'], ['J2', 'would-break']]);
  });
});

describe('shift-duty pair predicates (216a)', () => {
  const day = slot('day', ['junior'], { hours: { weekday: { start: '08:00', hours: 8 } } });
  const night = slot('night', ['junior'], { hours: { weekday: { start: '20:00', hours: 12 } } });
  const c = (date: string, slotId: string) => ({ doctorId: 'j1', date, slotId });
  function context() {
    const dept = department({ doctors: juniors(1), slots: [day, night] });
    dept.rules.callGap.strength = 'off';
    return new MonthContext({ department: dept, month: '2026-03' });
  }
  it('post-call off is independent of minRest and applies to any duty on the post-call date', () => {
    const ctx = context();
    ctx.dept.rules.postCallOff.strength = 'strict';
    ctx.dept.slots[0]!.hours.weekday.start = '16:00'; // eight hours after the night ends
    const costs = pairCosts(ctx, c('2026-03-01', 'night'), c('2026-03-02', 'day'));
    expect(costs.filter(x => x.ruleId === 'postCallOff')).toHaveLength(1);
    expect(costs.filter(x => x.ruleId === 'minRest')).toEqual([]);
    expect(costs.find(x => x.ruleId === 'postCallOff')!.message).toContain('Post-call');
  });
  it('quick return is directional, with next-night exemption and off inertness', () => {
    const ctx = context();
    ctx.dept.rules.noQuickReturn = { strength: 'strict', weight: 300, hours: 30 };
    ctx.dept.slots[0]!.hours.weekday.start = '12:00';
    expect(pairCosts(ctx, c('2026-03-01', 'night'), c('2026-03-03', 'day')).filter(x => x.ruleId === 'noQuickReturn')).toHaveLength(1); // 28 hours
    expect(pairCosts(ctx, c('2026-03-01', 'day'), c('2026-03-03', 'night')).filter(x => x.ruleId === 'noQuickReturn')).toEqual([]);
    expect(pairCosts(ctx, c('2026-03-01', 'night'), c('2026-03-02', 'night')).filter(x => x.ruleId === 'noQuickReturn')).toEqual([]);
    ctx.dept.rules.noQuickReturn.strength = 'off';
    expect(pairCosts(ctx, c('2026-03-01', 'night'), c('2026-03-02', 'day')).filter(x => x.ruleId === 'noQuickReturn')).toEqual([]);
  });
  it('per-Slot gaps use the looser pair and revert to inherited global when removed', () => {
    const ctx = context();
    ctx.dept.rules.callGap = { strength: 'strict', weight: 200, minDays: 1 };
    ctx.dept.slots[1]!.callGapMinDays = 3;
    expect(pairCosts(ctx, c('2026-03-01', 'night'), c('2026-03-03', 'night')).find(x => x.ruleId === 'callGap')!.message).toContain('Night');
    expect(pairCosts(ctx, c('2026-03-01', 'night'), c('2026-03-04', 'night')).filter(x => x.ruleId === 'callGap')).toEqual([]);
    expect(pairCosts(ctx, c('2026-03-01', 'night'), c('2026-03-02', 'day')).filter(x => x.ruleId === 'callGap')).toEqual([]);
    delete ctx.dept.slots[1]!.callGapMinDays;
    expect(pairCosts(ctx, c('2026-03-01', 'night'), c('2026-03-03', 'night')).filter(x => x.ruleId === 'callGap')).toEqual([]);
  });
});

  it('recovery starts only at the last night, includes a single night and reaches far pairs', () => {
    const night = slot('night', ['junior'], { hours: { weekday: { start: '20:00', hours: 12 } } });
    const day = slot('day', ['junior'], { hours: { weekday: { start: '06:00', hours: 8 } } });
    const dept = department({ doctors: juniors(1), slots: [night, day] });
    dept.rules.maxConsecutiveNights = { strength: 'strict', weight: 300, max: 4, restHoursAfter: 46 };
    const ctx = new MonthContext({ department: dept, month: '2026-03' });
    const c = (date: string, slotId = 'night') => ({ doctorId: 'j1', date, slotId });
    expect(nightRecoveryCost(ctx, c('2026-03-01'), c('2026-03-03', 'day'), [c('2026-03-01')])?.units).toBe(1); // 22 h
    dept.slots[1]!.hours.weekday.start = '07:00';
    const far = new MonthContext({ department: dept, month: '2026-03' });
    expect(nightRecoveryCost(far, c('2026-03-01'), c('2026-03-04', 'day'), [c('2026-03-01')])).toBeUndefined(); // 47 h
    expect(nightRecoveryCost(ctx, c('2026-03-01'), c('2026-03-02'), [c('2026-03-01'), c('2026-03-02')])).toBeUndefined();
    expect(nightRecoveryCost(ctx, c('2026-03-01'), c('2026-03-03'), [c('2026-03-01'), c('2026-03-02'), c('2026-03-03')])).toBeUndefined();
    dept.rules.maxConsecutiveNights.restHoursAfter = 100;
    const reach = new MonthContext({ department: dept, month: '2026-03' });
    expect(pairWindowDays(reach)).toBeGreaterThanOrEqual(5);
    const rota = [c('2026-03-01'), c('2026-03-05', 'day')];
    expect(validateRota({ department: dept, month: '2026-03', calls: rota }).breaks.some(b => b.ruleId === 'maxConsecutiveNights')).toBe(true);
  });

describe('216a longest shift and parameter checks', () => {
  it('prices one maxShiftLength unit and keeps the setup warning independent', () => {
    const dept=department({doctors:[doctor('j1','junior')],slots:[slot('long',['junior'],{hours:{weekday:{start:'07:00',hours:26}}})]});
    dept.rules.maxContinuousHours.hours=24;dept.rules.maxShiftLength.strength='strict';
    const result=validateRota({department:dept,month:'2026-04',calls:[call('j1','2026-04-01','long')]});
    expect(of(result,'maxShiftLength')).toHaveLength(1);expect(of(result,'maxShiftLength')[0]!.cost).toBe(300);
    expect(checkDepartment(dept).join()).toContain('longer than the 24 h');
    expect(slotCandidates({department:dept,month:'2026-04',calls:[]},'2026-04-01','long')[0]!.reasons.join()).toContain('maximum shift length');
    dept.rules.maxShiftLength.strength='off';expect(of(validateRota({department:dept,month:'2026-04',calls:[call('j1','2026-04-01','long')]}),'maxShiftLength')).toEqual([]);
  });
  it('rejects invalid enabled caps/hours/windows/overrides while off values stay inert', () => {
    const dept=department({slots:[slot('jr',['junior'])]});
    dept.rules.maxConsecutiveNights.max=0;dept.rules.noQuickReturn.hours=0;dept.rules.rollingHours.windowHours=25;dept.rules.rollingHours.max=0;
    const off=checkDepartment(dept);expect(off).toEqual([]);
    dept.rules.maxConsecutiveNights.strength='strict';dept.rules.noQuickReturn.strength='strict';dept.rules.rollingHours.strength='strict';
    const on=checkDepartment(dept).join();expect(on).toContain('Maximum consecutive nights');expect(on).toContain('No quick return');expect(on).toContain('Rolling Call hours');
    dept.slots[0]!.callGapMinDays=0;dept.slots[0]!.maxConsecutiveNights=0;
    expect(checkDepartment(dept).join()).toContain('Call Gap override');expect(checkDepartment(dept).join()).toContain('night-run override');
  });
});

it('216a overrides stay inert while their parent rule is Off, including spacing and setup checks',()=>{
  const dept=department({doctors:juniors(1),slots:[slot('day',['junior'],{hours:{weekday:{start:'08:00',hours:8}},callGapMinDays:1,maxConsecutiveNights:0})]});
  dept.rules.callGap={strength:'off',weight:200,minDays:3};dept.rules.spacing={strength:'soft',weight:2,preferredGapDays:4};
  const ctx=new MonthContext({department:dept,month:'2026-03'});
  expect(pairCosts(ctx,{doctorId:'j1',slotId:'day',date:'2026-03-01'},{doctorId:'j1',slotId:'day',date:'2026-03-03'})).toEqual([]);
  expect(checkDepartment(dept)).toEqual([]);
});


it('217a preference predicates tolerate absence and are inert when Off', () => {
  const dept = department({ doctors: juniors(1), slots: [slot('jr', ['junior'])] });
  const absent = new MonthContext({ department: dept, month });
  expect(wantedSlots(absent, 'j1')).toEqual([]);
  expect(callCosts(absent, dept.doctors[0]!, '2026-04-01', dept.slots[0]!)).toEqual([]);
  dept.rules.preferences.strength = 'off';
  const off = new MonthContext({ department: dept, month, preferences: [
    { kind: 'want-slot', doctorId: 'j1', slotId: 'jr' },
    { kind: 'avoid-slot', doctorId: 'j1', slotId: 'jr' },
  ] });
  expect(wantedSlots(off, 'j1')).toEqual([]);
  expect(callCosts(off, dept.doctors[0]!, '2026-04-01', dept.slots[0]!)).toEqual([]);
});

it('216b Slot overrides inherit their parent rules Off', () => {
  const dept = department({ doctors: [doctor('a', 'junior')], slots: [slot('jr', ['junior'], { callGapMinDays: 3, maxConsecutiveNights: 1 })] });
  dept.rules.callGap.strength = 'off';
  dept.rules.maxConsecutiveNights.strength = 'off';
  const ctx = new MonthContext({ department: dept, month });
  expect(pairCosts(ctx, call('a', '2026-04-01'), call('a', '2026-04-02')).filter(c => c.ruleId === 'callGap')).toEqual([]);
  const result = check({ department: dept, calls: [call('a', '2026-04-01'), call('a', '2026-04-02')] });
  expect(of(result, 'callGap')).toEqual([]);
  expect(of(result, 'maxConsecutiveNights')).toEqual([]);
});


describe('220a home rest thresholds (ruling V)', () => {
  function homePair(aHome: boolean, bHome: boolean, factor: number, dayStart = '12:00') {
    const d = department({ doctors: [doctor('j1', 'junior', { name: 'Doctor A' })], slots: [
      slot('night', ['junior'], { presence: aHome ? 'home' : 'inHouse', hours: { weekday: { start: '20:00', hours: 12 } } }),
      slot('day', ['junior'], { presence: bHome ? 'home' : 'inHouse', hours: { weekday: { start: dayStart, hours: 8 } } }),
    ] });
    d.rules.minRest = { strength: 'strict', weight: 200, hours: 10, homeFactor: factor };
    d.rules.noQuickReturn = { strength: 'strict', weight: 300, hours: 10, homeFactor: factor };
    d.rules.maxConsecutiveNights = { strength: 'strict', weight: 300, max: 4, restHoursAfter: 10, homeFactor: factor };
    return new MonthContext({ department: d, month });
  }
  const a = call('j1', '2026-04-01', 'night');
  const b = call('j1', '2026-04-02', 'day');
  it.each([[true, false], [false, true], [true, true], [false, false]])('scales either-side home thresholds, not one-unit breaks: %s/%s', (aHome, bHome) => {
    for (const factor of [0, 0.5, 1]) {
      const ctx = homePair(aHome, bHome, factor);
      const expected = (aHome || bHome) && factor === 0 ? [] : ['minRest', 'noQuickReturn'];
      const costs = pairCosts(ctx, a, b).filter(c => c.ruleId === 'minRest' || c.ruleId === 'noQuickReturn');
      expect(costs.map(c => c.ruleId)).toEqual(expected);
      expect(costs.every(c => c.units === 1)).toBe(true);
      expect(!!nightRecoveryCost(ctx, a, b, [a, b])).toBe(expected.length > 0);
    }
  });
  it('half-threshold allows six hours and refuses four, including at Hard strength', () => {
    for (const strength of ['hard', 'strict', 'soft'] as const) {
      for (const start of ['12:00', '14:00']) {
        const ctx = homePair(true, false, 0.5, start);
        ctx.dept.rules.minRest.strength = strength;
        const costs = pairCosts(ctx, a, b).filter(c => c.ruleId === 'minRest');
        expect(costs).toHaveLength(start === '14:00' ? 0 : 1);
        if (costs.length) expect(costs[0]!.message).toContain('minimum 5 h');
      }
    }
  });
  it('quick return remains overnight-to-day only for every home combination', () => {
    for (const aHome of [false, true]) for (const bHome of [false, true]) {
      const ctx = homePair(aHome, bHome, 1);
      const reverse = pairCosts(ctx, { ...a, slotId: 'day' }, { ...b, slotId: 'night' });
      expect(reverse.filter(c => c.ruleId === 'noQuickReturn')).toEqual([]);
    }
  });
  it('keeps reach unchanged at factor zero and one; far pairs remain silent', () => {
    const zero = homePair(true, false, 0);
    const one = homePair(true, false, 1);
    expect(pairWindowDays(zero)).toBe(pairWindowDays(one));
    for (const ctx of [zero, one]) {
      expect(pairCosts(ctx, a, { ...b, date: '2026-04-20' })).toEqual([]);
      expect(nightRecoveryCost(ctx, a, { ...b, date: '2026-04-20' }, [a, b])).toBeUndefined();
    }
  });
  it('never removes full post-call protection, Call Gap or night membership', () => {
    const ctx = homePair(true, true, 0);
    ctx.dept.rules.postCallOff.strength = 'strict';
    expect(pairCosts(ctx, a, b).map(c => c.ruleId)).toEqual(['postCallOff', 'callGap']);
    expect(ctx.isOvernight(ctx.slots[0]!, a.date)).toBe(true);
  });
});

it('220a factor zero suppresses rest rules during an overlap, preserving the overlap itself', () => {
  const d = department({ doctors: [doctor('j1', 'junior', { name: 'Doctor A' })], slots: [
    slot('night', ['junior'], { presence: 'home', hours: { weekday: { start: '20:00', hours: 14 } } }),
    slot('day', ['junior'], { hours: { weekday: { start: '08:00', hours: 8 } } }),
  ] });
  d.rules.minRest.homeFactor = 0;
  d.rules.noQuickReturn = { strength: 'strict', weight: 300, hours: 11, homeFactor: 0 };
  d.rules.maxConsecutiveNights = { strength: 'strict', weight: 300, max: 4, restHoursAfter: 46, homeFactor: 0 };
  const ctx = new MonthContext({ department: d, month });
  const a = call('j1', '2026-04-01', 'night'); const b = call('j1', '2026-04-02', 'day');
  expect(pairCosts(ctx, a, b).map(c => c.ruleId)).toEqual(['overlap', 'callGap']);
  expect(nightRecoveryCost(ctx, a, b, [a, b])).toBeUndefined();
});

it('220a fractional recovery explains home backup identity and still exempts continuing nights', () => {
  const d = department({ doctors: [doctor('j1', 'junior', { name: 'Doctor A' })], slots: [
    slot('night', ['junior'], { presence: 'home', tier: 'backup', primarySlotId: 'day', hours: { weekday: { start: '20:00', hours: 12 } } }),
    slot('day', ['junior'], { hours: { weekday: { start: '12:00', hours: 8 } } }),
  ] });
  d.rules.maxConsecutiveNights = { strength: 'strict', weight: 300, max: 4, restHoursAfter: 100, homeFactor: 0.5 };
  const ctx = new MonthContext({ department: d, month });
  const a = call('j1', '2026-04-01', 'night'); const b = call('j1', '2026-04-03', 'day');
  expect(nightRecoveryCost(ctx, a, b, [a, b])!.message).toContain('home, backup for Day');
  expect(nightRecoveryCost(ctx, a, b, [a, call('j1', '2026-04-02', 'night'), b])).toBeUndefined();
});

describe('222a optional recovery reach and tolerant absence', () => {
  it('absence, removal and Off keep complete LP bytes and pair reach inert', () => {
    const d = department({ doctors: juniors(1), slots: [slot('day', ['junior'], { hours: { weekday: { start: '07:00', hours: 11 } } })] });
    for (const r of Object.values(d.rules)) if ('strength' in r) r.strength = 'off';
    const ctx = () => new MonthContext({ department: d, month: '2026-03' });
    const originalReach = pairWindowDays(ctx());
    const original = JSON.stringify(buildModel(ctx(), [], new Set(['2026-03-01','2026-03-03'])).lm);
    for (const id of ['maxConsecutiveLongShifts', 'maxConsecutiveDays'] as const) {
      d.rules[id].restHoursAfter = 200;
      expect(pairWindowDays(ctx())).toBe(originalReach);
      expect(JSON.stringify(buildModel(ctx(), [], new Set(['2026-03-01','2026-03-03'])).lm)).toBe(original);
      d.rules[id].strength = 'strict';
      d.rules[id].max = 1; // R4: recovery can bind after the single-date run in this fixture.
      expect(pairWindowDays(ctx())).toBeGreaterThanOrEqual(10);
      expect(JSON.stringify(buildModel(ctx(), [], new Set(['2026-03-01','2026-03-03'])).lm)).not.toBe(original);
      delete d.rules[id].restHoursAfter;
      d.rules[id].max = 100; // cap cannot bind: isolate recovery removal.
      expect(pairWindowDays(ctx())).toBe(originalReach);
      expect(JSON.stringify(buildModel(ctx(), [], new Set(['2026-03-01','2026-03-03'])).lm)).toBe(original);
      d.rules[id].strength = 'off';
    }
    delete (d.rules as Partial<typeof d.rules>).maxConsecutiveLongShifts;
    delete (d.rules as Partial<typeof d.rules>).maxConsecutiveDays;
    expect(pairWindowDays(ctx())).toBe(originalReach);
    expect(JSON.stringify(buildModel(ctx(), [], new Set(['2026-03-01','2026-03-03'])).lm)).toBe(original);
  });
  it.each(['maxConsecutiveLongShifts', 'maxConsecutiveDays'] as const)('%s absent recovery remains LP-inert with full potential runs', id => {
    const d = department({ doctors: juniors(1), slots: [slot('day', ['junior'], { hours: { weekday: { start: '07:00', hours: 11 } } })] });
    for (const rule of Object.values(d.rules)) if ('strength' in rule) rule.strength = 'off';
    d.rules[id].strength = 'strict';
    const dates = new Set(Array.from({ length: d.rules[id].max }, (_, i) => `2026-03-${String(i + 1).padStart(2, '0')}`).concat(`2026-03-${String(d.rules[id].max + 2).padStart(2, '0')}`));
    const model = () => JSON.stringify(buildModel(new MonthContext({ department: d, month: '2026-03' }), [], dates).lm);
    // One hour cannot conflict in this 07:00 + 11 h fixture; only the cap rows remain.
    d.rules[id].restHoursAfter = 1;
    const capOnly = model();
    delete d.rules[id].restHoursAfter;
    expect(model()).toBe(capOnly);
    d.rules[id].restHoursAfter = 48;
    expect(model()).not.toBe(capOnly);
  });
  it.each(['maxConsecutiveLongShifts', 'maxConsecutiveDays'] as const)('%s accepts only whole recovery hours at least 1 when enabled', id => {
    const d = department({ doctors: juniors(1), slots: [slot('day', ['junior'], { hours: { weekday: { start: '07:00', hours: 8 } } })] });
    for (const value of [0, -1, 1.5, NaN, Infinity]) {
      Object.assign(d.rules[id], { strength: 'strict', restHoursAfter: value });
      expect(checkDepartment(d).some(s => s.includes('recovery hours'))).toBe(true);
    }
    d.rules[id].restHoursAfter = 48;
    expect(checkDepartment(d)).toEqual([]);
    delete d.rules[id].restHoursAfter;
    expect(checkDepartment(d)).toEqual([]);
    d.rules[id].strength = 'off'; d.rules[id].restHoursAfter = 0;
    expect(checkDepartment(d)).toEqual([]);
  });
});
