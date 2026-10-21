import { describe, expect, it } from 'vitest';
import type { Call, Department, EmptySlot, FairnessRow, RuleBreak, ValidationResult } from '@rota/engine';
import { defaultRuleSettings, validateRota } from '@rota/engine';
import { liveSlotCalls, rotaMetrics } from './metrics';

const GRADES = [
  { id: 'consultant', name: 'Consultant', isResident: false },
  { id: 'junior', name: 'Junior', isResident: true },
];

const SLOTS = [
  { id: 'cons', name: 'Consultant', gradeIds: ['consultant'], hours: { weekday: { start: '07:00', hours: 24 } } },
  { id: 'ward', name: 'Junior Ward', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } }, balanceGroup: 'jr' },
  { id: 'er', name: 'Junior ER', gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } }, balanceGroup: 'jr' },
  { id: 'nf', name: 'Night Float', gradeIds: ['junior'], hours: { weekday: { start: '21:00', hours: 12 } }, nightFloat: { blockLength: 7 } },
  { id: 'helper', name: 'Day helper', gradeIds: ['junior'], hours: { weekday: { start: '08:00', hours: 4 } }, countsAsCall: false },
];

function dept(overrides: Partial<Department> = {}): Department {
  return {
    id: 'dept',
    name: 'Metrics Test Department',
    weekendDays: [5, 6],
    trainingYearStartMonth: 10,
    grades: GRADES,
    units: [],
    doctors: [],
    attachments: [],
    slots: SLOTS,
    holidays: [],
    rules: defaultRuleSettings(),
    ...overrides,
  };
}

function row(partial: Partial<FairnessRow> & { doctorId: string }): FairnessRow {
  return {
    doctorName: partial.doctorId,
    gradeId: 'junior',
    total: 0,
    weekend: 0,
    holiday: 0,
    priorTotal: 0,
    priorWeekend: 0,
    priorHoliday: 0,
    targetTotal: 7.5,
    bySlot: {},
    availableDays: 30,
    ...partial,
  };
}

function result(partial: Partial<ValidationResult> = {}): ValidationResult {
  return { breaks: [], empty: [], fairness: [], strictCost: 0, softCost: 0, ...partial };
}

function breakOf(ruleId: RuleBreak['ruleId'], strength: RuleBreak['strength']): RuleBreak {
  return { ruleId, strength, cost: 1, dates: ['2026-04-01'], slotIds: ['ward'], message: 'break' };
}

function emptySlot(date: string, slotId: string): EmptySlot {
  return { date, slotId, message: 'empty', candidates: [] };
}

const call = (doctorId: string, date: string, slotId: string): Call => ({ doctorId, date, slotId });

describe('rotaMetrics', () => {
  it('gives one min–max range per Grade over eligible Doctors only (availableDays > 0)', () => {
    const v = result({
      fairness: [
        row({ doctorId: 'c1', gradeId: 'consultant', total: 9, weekend: 2, availableDays: 26 }),
        row({ doctorId: 'c2', gradeId: 'consultant', total: 4, weekend: 1, availableDays: 30 }),
        // Junior Zero is not eligible: their counts must not enter the range.
        row({ doctorId: 'j3', gradeId: 'junior', total: 12, weekend: 4, availableDays: 0 }),
        row({ doctorId: 'j1', total: 8, weekend: 1 }),
        row({ doctorId: 'j2', total: 7, weekend: 1 }),
      ],
    });
    const m = rotaMetrics(dept(), v, []);
    expect(m.callsRange.consultant).toEqual([4, 9]);
    expect(m.callsRange.junior).toEqual([7, 8]);
    expect(m.weekendsRange.consultant).toEqual([1, 2]);
    expect(m.weekendsRange.junior).toEqual([1, 1]);
  });

  it('gives an empty eligible Grade no entry at all — a dash at presentation, never an invented 0–0', () => {
    const v = result({
      fairness: [
        row({ doctorId: 'c1', gradeId: 'consultant', total: 5, weekend: 1 }),
        // Every junior is out this month (Leave): no eligible doctor remains.
        row({ doctorId: 'j1', total: 0, weekend: 0, availableDays: 0 }),
      ],
    });
    const m = rotaMetrics(dept(), v, []);
    expect(m.callsRange.consultant).toEqual([5, 5]);
    expect(m.callsRange.junior).toBeUndefined();
    expect(m.weekendsRange.junior).toBeUndefined();
  });

  it('computes each balance-group gap as the widest per-Doctor spread across the group’s Slots (5 vs 2 → 3)', () => {
    const v = result({
      fairness: [
        // Junior Joe: Ward 5 vs ER 2 → spread 3, the widest.
        row({ doctorId: 'j2', bySlot: { ward: 5, er: 2 } }),
        // Junior Jade is even: 1 vs 1 → 0.
        row({ doctorId: 'j1', bySlot: { ward: 1, er: 1 } }),
        // A Slot the engine omitted from bySlot counts 0: Ward 2, ER 0 → 2.
        row({ doctorId: 'j3', bySlot: { ward: 2 } }),
      ],
    });
    const m = rotaMetrics(dept(), v, []);
    expect(m.balanceGap.jr).toBe(3);
  });

  it('counts Hard and Strict breaks per rule and never Soft', () => {
    const v = result({
      breaks: [breakOf('orDay', 'hard'), breakOf('orDay', 'hard'), breakOf('callGap', 'strict'), breakOf('balance', 'soft')],
      strictCost: 12.5,
      empty: [emptySlot('2026-04-02', 'ward'), emptySlot('2026-04-03', 'ward')],
    });
    const m = rotaMetrics(dept(), v, []);
    expect(m.breaksByRule).toEqual({ 'hard:orDay': 2, 'strict:callGap': 1 });
    expect(m.empty).toBe(2);
    // strictCost is the engine's authoritative value, passed through untouched.
    expect(m.strictCost).toBe(12.5);
  });

  it('ignores Night Float and countsAsCall:false Slots when finding the shortest gap', () => {
    const v = result();
    const calls = [
      call('d1', '2026-04-01', 'nf'),
      call('d1', '2026-04-02', 'nf'), // would give a 1-day gap if Night Float counted
      call('d1', '2026-04-10', 'helper'), // countsAsCall: false — ignored
      call('d1', '2026-04-14', 'ward'),
      call('d1', '2026-04-18', 'ward'),
    ];
    expect(rotaMetrics(dept(), v, calls).shortestGapDays).toBe(4);
  });

  it('counts Night Float Calls when the Slot opts in with countsAsCall: true', () => {
    const d = dept({
      slots: SLOTS.map((s) => (s.id === 'nf' ? { ...s, countsAsCall: true } : s)),
    });
    const calls = [call('d1', '2026-04-01', 'nf'), call('d1', '2026-04-02', 'nf'), call('d1', '2026-04-14', 'ward')];
    expect(rotaMetrics(d, result(), calls).shortestGapDays).toBe(1);
  });

  it('ignores Calls whose Slot no longer exists: no crash, and they never count as gaps (plan 206y step 4)', () => {
    const v = result({ fairness: [row({ doctorId: 'd1', total: 2 })] });
    const calls = [
      call('d1', '2026-04-01', 'ward'),
      call('d1', '2026-04-02', 's-gone'), // dangling: would give a 1-day gap if it counted
      call('d1', '2026-04-11', 'ward'),
      call('d1', '2026-04-15', 'ward'),
    ];
    expect(rotaMetrics(dept(), v, calls).shortestGapDays).toBe(4);
  });

  it('liveSlotCalls drops exactly the Calls of removed Slots, keeping the rest in order', () => {
    const calls = [call('d1', '2026-04-01', 'ward'), call('d1', '2026-04-02', 's-gone'), call('d2', '2026-04-03', 'er')];
    expect(liveSlotCalls(dept(), calls)).toEqual([calls[0], calls[2]]);
    expect(liveSlotCalls(dept(), [])).toEqual([]);
  });

  it('never lets a gap cross a month boundary', () => {
    const calls = [
      // 31 March → 1 April is one day apart but in different months: not a gap.
      call('d1', '2026-03-31', 'ward'),
      call('d1', '2026-04-01', 'ward'),
      // The shortest within-April gap of this doctor is 3 days.
      call('d1', '2026-04-04', 'ward'),
      // Another doctor with one single Call adds no gap.
      call('d2', '2026-04-20', 'er'),
    ];
    expect(rotaMetrics(dept(), result(), calls).shortestGapDays).toBe(3);
  });

  it('returns null for the shortest gap when no Doctor has two counted Calls in a month', () => {
    const calls = [call('d1', '2026-04-01', 'ward'), call('d2', '2026-04-02', 'ward'), call('d1', '2026-03-31', 'er')];
    expect(rotaMetrics(dept(), result(), calls).shortestGapDays).toBeNull();
    expect(rotaMetrics(dept(), result(), []).shortestGapDays).toBeNull();
  });

  it('exempts the Calls of one Weekend Block, exactly as the engine\u2019s Call Gap does (plan 018c finding 8)', () => {
    // 3–4 April 2026 is one Friday–Saturday weekend; Consultant keeps Weekend Blocks.
    const d = dept({
      slots: SLOTS.map((s) => (s.id === 'cons' ? { ...s, weekendBlock: true } : s)),
      doctors: [
        { id: 'c1', name: 'Consultant One', gradeId: 'consultant' },
        { id: 'j1', name: 'Junior One', gradeId: 'junior' },
      ],
    });
    const calls = [
      call('c1', '2026-04-03', 'cons'),
      call('c1', '2026-04-04', 'cons'), // the same Weekend Block: one stretch, not a 1-day gap
      call('c1', '2026-04-10', 'cons'),
      // A Friday then Saturday in different Slots is not a Block: a real 1-day gap.
      call('j1', '2026-04-17', 'ward'),
      call('j1', '2026-04-24', 'ward'),
    ];
    expect(rotaMetrics(d, result(), calls).shortestGapDays).toBe(6);

    // The engine agrees: no Call Gap break for the Block, one for a split pair.
    const engine = validateRota({ department: d, month: '2026-04', calls });
    expect(engine.breaks.filter((b) => b.ruleId === 'callGap')).toEqual([]);
    const split = [...calls, call('j1', '2026-04-18', 'er')];
    expect(validateRota({ department: d, month: '2026-04', calls: split }).breaks.filter((b) => b.ruleId === 'callGap')).toHaveLength(1);
    expect(rotaMetrics(d, result(), split).shortestGapDays).toBe(1);
  });
});

describe('rotaMetrics 221 measure ranges', () => {
  it('gives night, late-finish, home and backup ranges per Grade over eligible extended rows only', () => {
    const v = result({
      fairness: [
        row({ doctorId: 'c1', gradeId: 'consultant', night: 3, lateFinish: 5, home: 0, backup: 2 }),
        // Chris is on leave all month: his counts never enter any range.
        row({ doctorId: 'c2', gradeId: 'consultant', night: 9, lateFinish: 9, home: 9, backup: 9, availableDays: 0 }),
        row({ doctorId: 'j1', night: 6, lateFinish: 0, home: 2, backup: 0 }),
      ],
    });
    const m = rotaMetrics(dept(), v, []);
    expect(m.nightsRange).toEqual({ consultant: [3, 3], junior: [6, 6] });
    expect(m.lateFinishRange).toEqual({ consultant: [5, 5], junior: [0, 0] });
    expect(m.homeRange).toEqual({ consultant: [0, 0], junior: [2, 2] });
    expect(m.backupRange).toEqual({ consultant: [2, 2], junior: [0, 0] });
  });

  it('legacy rows without the extended fields get no measure ranges at all: a dash, never an invented 0–0', () => {
    const m = rotaMetrics(dept(), result({ fairness: [row({ doctorId: 'j1', total: 5, weekend: 1 })] }), []);
    expect(m.nightsRange).toEqual({});
    expect(m.lateFinishRange).toEqual({});
    expect(m.homeRange).toEqual({});
    expect(m.backupRange).toEqual({});
    expect(m.burdenRanges).toEqual({});
  });

  it('gives one min–max range per burden class across eligible rows carrying byBurden', () => {
    const tagged = dept({ slots: [...SLOTS, { id: 'ir', name: 'IR', gradeIds: ['junior'], hours: { weekday: { start: '08:00', hours: 10 } }, burdenClass: 'IR' }] });
    const v = result({
      fairness: [
        row({ doctorId: 'c1', gradeId: 'consultant', byBurden: { hot: 1 } }),
        row({ doctorId: 'j1', byBurden: { hot: 4, take: 2 } }),
        row({ doctorId: 'j2', byBurden: {} }), // worked no tagged Slot: 0 everywhere
        row({ doctorId: 'j3', byBurden: { hot: 9 }, availableDays: 0 }), // ineligible
      ],
    });
    const m = rotaMetrics(tagged, v, []);
    expect(m.burdenRanges).toEqual({ IR: [0, 0], hot: [0, 4], take: [0, 2] });
  });

  it('ranges a burden class only over Grades that can fill its Slots, so another Grade never pins the minimum at 0', () => {
    const tagged = dept({ slots: [...SLOTS, { id: 'take', name: 'Take', gradeIds: ['junior'], hours: { weekday: { start: '08:00', hours: 10 } }, burdenClass: 'take' }] });
    const v = result({
      fairness: [
        row({ doctorId: 'c1', gradeId: 'consultant', byBurden: {} }),
        row({ doctorId: 'j1', byBurden: { take: 2 } }),
        row({ doctorId: 'j2', byBurden: { take: 2 } }),
      ],
    });
    expect(rotaMetrics(tagged, v, []).burdenRanges).toEqual({ take: [2, 2] });
  });

  it('leaves out a Doctor the engine gives zero eligible exposure for a measure', () => {
    const v = result({
      fairness: [
        row({ doctorId: 'j1', night: 4, eligibleExposure: { night: 20 } }),
        row({ doctorId: 'j2', night: 0, eligibleExposure: { night: 0 } }), // cannot do nights
      ],
    });
    expect(rotaMetrics(dept(), v, []).nightsRange).toEqual({ junior: [4, 4] });
  });
});
