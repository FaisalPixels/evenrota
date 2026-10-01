/**
 * Attachments from several months' Units tables (finding 17). Each file's
 * Units table describes ITS OWN month: a resident→consultant pairing read
 * from month M covers the first to the last day of M. The same pairing in
 * consecutive months is one continuous Attachment, and a pairing in the
 * latest imported month runs on to the chosen end date. Residents who
 * rotate between consultants from month to month therefore get one
 * Attachment per run, with no overlaps between them.
 */
import type { ISODate, MonthKey } from '@rota/engine';
import { monthDates } from '@rota/engine';

/** One resident→consultant pairing read from one month's Units table, in table order. */
export interface MonthPairing {
  month: MonthKey;
  unit: string;
  residentKey: string;
  consultantKey: string;
}

/** A pairing over a run of consecutive months. */
export interface AttachmentRange {
  /** The Unit of the run's last month. */
  unit: string;
  residentKey: string;
  consultantKey: string;
  from: ISODate;
  to: ISODate;
  /** The run includes the latest imported month, so it ends on the chosen end date. */
  reachesLatest: boolean;
}

function nextMonth(month: MonthKey): MonthKey {
  const year = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return m === 12 ? `${year + 1}-01` : `${year}-${String(m + 1).padStart(2, '0')}`;
}

/**
 * Turns per-month pairings into Attachment ranges.
 *
 * Within one month's table a resident belongs to the first consultant
 * listed; a second, different consultant for the same resident in the same
 * month is a genuine conflict. Such a pairing is still returned — as a
 * one-month range AFTER all the others — so the import's overlap check
 * skips it with its usual warning instead of it being lost silently.
 */
export function attachmentRanges(pairings: MonthPairing[], latestMonth: MonthKey, latestEnd: ISODate): AttachmentRange[] {
  const ordered = pairings.map((pairing, order) => ({ ...pairing, order })).sort((a, b) => a.month.localeCompare(b.month) || a.order - b.order);

  // Per month and resident: the first consultant is the pairing; other
  // consultants that month are conflicts; repeats of the pairing are not.
  const primary = new Map<string, (typeof ordered)[number]>();
  const conflicts: (typeof ordered)[number][] = [];
  for (const pairing of ordered) {
    const slot = `${pairing.month}|${pairing.residentKey}`;
    const first = primary.get(slot);
    if (!first) primary.set(slot, pairing);
    else if (first.consultantKey !== pairing.consultantKey && !conflicts.some((c) => c.month === pairing.month && c.residentKey === pairing.residentKey && c.consultantKey === pairing.consultantKey)) {
      conflicts.push(pairing);
    }
  }

  // Runs of consecutive months per resident→consultant pair.
  const byPair = new Map<string, (typeof ordered)[number][]>();
  for (const pairing of primary.values()) {
    const pair = `${pairing.residentKey}|${pairing.consultantKey}`;
    byPair.set(pair, [...(byPair.get(pair) ?? []), pairing]);
  }
  const range = (first: MonthPairing, last: MonthPairing): AttachmentRange => {
    const reachesLatest = last.month === latestMonth;
    return {
      unit: last.unit,
      residentKey: first.residentKey,
      consultantKey: first.consultantKey,
      from: monthDates(first.month)[0]!,
      to: reachesLatest ? latestEnd : monthDates(last.month).at(-1)!,
      reachesLatest,
    };
  };
  const ranges: (AttachmentRange & { order: number })[] = [];
  for (const months of byPair.values()) {
    let first = months[0]!;
    let last = first;
    for (const pairing of months.slice(1)) {
      if (pairing.month === nextMonth(last.month)) {
        last = pairing;
        continue;
      }
      ranges.push({ ...range(first, last), order: first.order });
      first = pairing;
      last = pairing;
    }
    ranges.push({ ...range(first, last), order: first.order });
  }
  ranges.sort((a, b) => a.from.localeCompare(b.from) || a.order - b.order);

  const conflictRanges = conflicts.map((conflict) => {
    const dates = monthDates(conflict.month);
    return { unit: conflict.unit, residentKey: conflict.residentKey, consultantKey: conflict.consultantKey, from: dates[0]!, to: dates.at(-1)!, reachesLatest: false };
  });
  return [...ranges.map(({ order: _order, ...rest }) => rest), ...conflictRanges];
}
