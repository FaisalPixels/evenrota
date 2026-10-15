import { describe, expect, it } from 'vitest';
import type { FairnessRow, Slot } from '@rota/engine';
import {
  band,
  bandColour,
  bandStatus,
  balanceGaps,
  currentCounts,
  trainingYearMonths,
  ytdWithCarryOver,
  ytdWithoutCarryOver,
} from './bands';

function row(partial: Partial<FairnessRow> & { doctorId: string }): FairnessRow {
  return {
    doctorName: `Doctor ${partial.doctorId}`,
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

function slot(id: string, balanceGroup?: string): Slot {
  return { id, name: id, gradeIds: ['junior'], hours: { weekday: { start: '07:00', hours: 24 } }, ...(balanceGroup ? { balanceGroup } : {}) };
}

describe('band', () => {
  it('a fractional share of 7.5 makes 7 and 8 equally fair', () => {
    expect(band(7.5)).toEqual({ lo: 7, hi: 8 });
  });

  it('an integer share is its own band', () => {
    expect(band(7)).toEqual({ lo: 7, hi: 7 });
  });

  it('a small fraction bands from zero', () => {
    expect(band(0.3)).toEqual({ lo: 0, hi: 1 });
  });

  it('negative and near-boundary targets clamp into range', () => {
    expect(band(-2)).toEqual({ lo: 0, hi: 0 });
    expect(band(-0.3)).toEqual({ lo: 0, hi: 0 });
    expect(band(0)).toEqual({ lo: 0, hi: 0 });
    // A float one tick under an integer is that integer, not one below.
    expect(band(7.999999999)).toEqual({ lo: 8, hi: 8 });
    expect(band(0.0000000001)).toEqual({ lo: 0, hi: 0 });
  });
});

describe('bandStatus', () => {
  it('classifies against the band, not the raw target', () => {
    expect(bandStatus(7, 7.5)).toBe('within');
    expect(bandStatus(8, 7.5)).toBe('within');
    expect(bandStatus(9, 7.5)).toBe('above');
    expect(bandStatus(6, 7.5)).toBe('below');
    expect(bandStatus(0, 7.5)).toBe('below');
  });
});

describe('bandColour', () => {
  it('is distance-based: within, one out, two or more out', () => {
    expect(bandColour(8, 7.5)).toBe('ok');
    expect(bandColour(9, 7.5)).toBe('strict');
    expect(bandColour(10, 7.5)).toBe('hard');
    expect(bandColour(6, 7.5)).toBe('strict');
    expect(bandColour(5, 7.5)).toBe('hard');
  });
});

describe('balanceGaps', () => {
  const slots = [slot('ward', 'junior'), slot('er', 'junior'), slot('clinic')];

  it('flags Ward 5 vs ER 2 as uneven and 4 vs 3 as even (half a Call either side is perfect)', () => {
    expect(balanceGaps(row({ doctorId: 'd1', bySlot: { ward: 5, er: 2 } }), slots)[0]!.uneven).toBe(true);
    expect(balanceGaps(row({ doctorId: 'd1', bySlot: { ward: 4, er: 3 } }), slots)[0]!.uneven).toBe(false);
  });

  it('a Slot absent from bySlot counts 0', () => {
    const gaps = balanceGaps(row({ doctorId: 'd1', bySlot: { ward: 4 } }), slots);
    expect(gaps[0]!.counts.er).toBe(0);
    expect(gaps[0]!.uneven).toBe(true);
  });

  it('Slots without a balanceGroup form no group', () => {
    const gaps = balanceGaps(row({ doctorId: 'd1', bySlot: { ward: 1, er: 1, clinic: 9 } }), slots);
    expect(gaps.map((g) => g.group)).toEqual(['junior']);
  });

  it('a doctor with no bySlot entries at all counts every Slot as 0 (even group)', () => {
    const gaps = balanceGaps(row({ doctorId: 'd1' }), slots);
    expect(gaps[0]!.counts).toEqual({ ward: 0, er: 0 });
    expect(gaps[0]!.uneven).toBe(false);
  });
});

describe('trainingYearMonths', () => {
  it('runs from the Training Year start to the shown month inclusive', () => {
    expect(trainingYearMonths(10, '2026-04')).toEqual(['2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04']);
  });

  it('rolls over: the month before the start month belongs to the previous year', () => {
    const year = trainingYearMonths(10, '2026-09');
    expect(year).toHaveLength(12);
    expect(year[0]).toBe('2025-10');
    expect(year[11]).toBe('2026-09');
    // And the start month itself opens a fresh year.
    expect(trainingYearMonths(10, '2026-10')).toEqual(['2026-10']);
  });

  it('handles a January Training Year', () => {
    expect(trainingYearMonths(1, '2026-04')).toEqual(['2026-01', '2026-02', '2026-03', '2026-04']);
  });
});

describe('ytd with carry-over on', () => {
  it('uses the latest available row only: prior* is never summed across months', () => {
    const rows = [
      row({ doctorId: 'd1', total: 1, weekend: 1, holiday: 0, priorTotal: 10, priorWeekend: 2, priorHoliday: 1 }),
      row({ doctorId: 'd1', total: 2, weekend: 0, holiday: 1, priorTotal: 20, priorWeekend: 4, priorHoliday: 2 }),
      row({ doctorId: 'd1', total: 4, weekend: 1, holiday: 2, priorTotal: 40, priorWeekend: 5, priorHoliday: 3 }),
    ];
    // 40 + 4, not 10 + 20 + 40 + 1 + 2 + 4: each month's prior* already
    // contains every earlier month and the Opening Balance.
    expect(ytdWithCarryOver(rows)).toEqual({ total: 44, weekend: 6, holiday: 5 });
  });

  it('counts the Opening Balance exactly once — it is inside the latest row\u2019s prior*', () => {
    // Months March and April, where prior* = Opening Balance + history so far.
    const march = row({ doctorId: 'd1', total: 3, priorTotal: 5 });
    const april = row({ doctorId: 'd1', total: 2, priorTotal: 8 });
    expect(ytdWithCarryOver([march])).toEqual({ total: 8, weekend: 0, holiday: 0 });
    expect(ytdWithCarryOver([march, april])).toEqual({ total: 10, weekend: 0, holiday: 0 });
  });

  it('a departed doctor\u2019s YTD comes from their own latest row', () => {
    const january = row({ doctorId: 'd1', total: 2, weekend: 1, holiday: 1, priorTotal: 6, priorWeekend: 1, priorHoliday: 0 });
    const february = row({ doctorId: 'd1', total: 1, weekend: 0, holiday: 1, priorTotal: 9, priorWeekend: 2, priorHoliday: 1 });
    // They left after February: no rows afterwards, and the YTD stops there.
    expect(ytdWithCarryOver([january, february, undefined, undefined])).toEqual({ total: 10, weekend: 2, holiday: 2 });
  });

  it('a doctor with no rows at all has no YTD', () => {
    expect(ytdWithCarryOver([undefined, undefined])).toBeNull();
  });
});

describe('ytd with carry-over off', () => {
  it('sums the current counts of the months that have rows', () => {
    expect(
      ytdWithoutCarryOver([{ total: 3, weekend: 1, holiday: 0 }, { total: 2, weekend: 0, holiday: 1 }, { total: 0, weekend: 0, holiday: 0 }]),
    ).toEqual({ total: 5, weekend: 1, holiday: 1 });
  });

  it('months without a row contribute nothing', () => {
    expect(ytdWithoutCarryOver([{ total: 3, weekend: 1, holiday: 0 }, null, { total: 2, weekend: 0, holiday: 1 }])).toEqual({
      total: 5,
      weekend: 1,
      holiday: 1,
    });
    expect(ytdWithoutCarryOver([null, null])).toEqual({ total: 0, weekend: 0, holiday: 0 });
  });
});

describe('currentCounts', () => {
  it('reads only the current month, ignoring prior*', () => {
    expect(currentCounts(row({ doctorId: 'd1', total: 4, weekend: 1, holiday: 2, priorTotal: 40, priorWeekend: 5, priorHoliday: 3 }))).toEqual({
      total: 4,
      weekend: 1,
      holiday: 2,
    });
    expect(currentCounts(undefined)).toBeNull();
  });
});

describe('221 measure counts in YTD', () => {
  const extended = (partial: Partial<FairnessRow> & { doctorId: string }): FairnessRow =>
    row({
      night: 2, lateFinish: 1, home: 0, backup: 3, byBurden: { hot: 2 },
      priorNight: 5, priorLateFinish: 2, priorHome: 1, priorBackup: 4, priorByBurden: { hot: 3 },
      ...partial,
    });

  it('currentCounts carries an extended row\'s measures and byBurden, and adds nothing to a legacy row', () => {
    expect(currentCounts(extended({ doctorId: 'd1', total: 4 }))).toEqual({
      total: 4, weekend: 0, holiday: 0, night: 2, lateFinish: 1, home: 0, backup: 3, byBurden: { hot: 2 },
    });
    expect(currentCounts(row({ doctorId: 'd2', total: 4 }))).toEqual({ total: 4, weekend: 0, holiday: 0 });
  });

  it('carry-over YTD is the latest row\'s prior* + current per measure and per class', () => {
    expect(ytdWithCarryOver([extended({ doctorId: 'd1', total: 4 })])).toEqual({
      total: 4, weekend: 0, holiday: 0, night: 7, lateFinish: 3, home: 1, backup: 7, byBurden: { hot: 5 },
    });
  });

  it('carry-over-off YTD sums the months; legacy months contribute no measure counts', () => {
    const sum = ytdWithoutCarryOver([currentCounts(extended({ doctorId: 'd1' })), currentCounts(row({ doctorId: 'd2', total: 6 }))]);
    expect(sum).toEqual({ total: 6, weekend: 0, holiday: 0, night: 2, lateFinish: 1, home: 0, backup: 3, byBurden: { hot: 2 } });
  });
});
