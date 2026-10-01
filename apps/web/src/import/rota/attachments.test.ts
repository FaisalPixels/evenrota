import { describe, expect, it } from 'vitest';
import { attachmentRanges, type MonthPairing } from './attachments';

const pairing = (month: MonthPairing['month'], consultantKey: string, residentKey = 'junior:fawwaz', unit = 'Unit 1'): MonthPairing => ({
  month,
  unit,
  residentKey,
  consultantKey,
});

const shape = (ranges: ReturnType<typeof attachmentRanges>) => ranges.map((r) => `${r.residentKey} → ${r.consultantKey} ${r.from}..${r.to}`);

describe('attachmentRanges', () => {
  it('gives a resident who moves consultant two Attachments: the first month, and the latest month onwards', () => {
    const ranges = attachmentRanges([pairing('2026-04', 'consultant:hamdi'), pairing('2026-05', 'consultant:qabbas')], '2026-05', '2026-08-31');
    expect(shape(ranges)).toEqual([
      'junior:fawwaz → consultant:hamdi 2026-04-01..2026-04-30',
      'junior:fawwaz → consultant:qabbas 2026-05-01..2026-08-31',
    ]);
    expect(ranges.map((r) => r.reachesLatest)).toEqual([false, true]);
  });

  it('merges the same pairing over consecutive months into one Attachment to the chosen end', () => {
    const ranges = attachmentRanges([pairing('2026-04', 'consultant:hamdi'), pairing('2026-05', 'consultant:hamdi')], '2026-05', '2026-08-31');
    expect(shape(ranges)).toEqual(['junior:fawwaz → consultant:hamdi 2026-04-01..2026-08-31']);
  });

  it('keeps a gap month apart and ends a pairing missing from the latest month at its own month end', () => {
    const ranges = attachmentRanges(
      [
        pairing('2026-04', 'consultant:hamdi'),
        pairing('2026-06', 'consultant:hamdi'),
        pairing('2026-04', 'consultant:hamdi', 'senior:hatal'),
      ],
      '2026-06',
      '2026-09-30',
    );
    expect(shape(ranges)).toEqual([
      'junior:fawwaz → consultant:hamdi 2026-04-01..2026-04-30',
      'senior:hatal → consultant:hamdi 2026-04-01..2026-04-30',
      'junior:fawwaz → consultant:hamdi 2026-06-01..2026-09-30',
    ]);
  });

  it('keeps the first consultant of a month and lists a conflicting one of the same month last, for the overlap check', () => {
    const ranges = attachmentRanges(
      [
        pairing('2026-04', 'consultant:qabbas'),
        pairing('2026-04', 'consultant:hamdi'),
        pairing('2026-05', 'consultant:hamdi'),
        // A repeat of the same pairing in one month is no conflict.
        pairing('2026-05', 'consultant:hamdi', 'junior:fawwaz', 'Unit 2'),
      ],
      '2026-05',
      '2026-08-31',
    );
    expect(shape(ranges)).toEqual([
      'junior:fawwaz → consultant:qabbas 2026-04-01..2026-04-30',
      'junior:fawwaz → consultant:hamdi 2026-05-01..2026-08-31',
      'junior:fawwaz → consultant:hamdi 2026-04-01..2026-04-30',
    ]);
  });
});
