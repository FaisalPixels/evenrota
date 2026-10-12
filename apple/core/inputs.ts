/**
 * The monthly-inputs operations in the Evenrota core (plan 209, DECISIONS
 * §44). Swift collects input and shows results; every edit to a department's
 * Leave, Day-off Requests, Preferences, Holidays or deadlines is made here,
 * by the web's own shared operations
 * (apps/web/src/features/inputs/ops.ts, holidays.ts, months.ts), unchanged.
 *
 * This file only adapts them to the core's JSON protocol:
 *   - `deps` arrives as data: `ids`, the new ids Swift made; `today`, the
 *     device's local date; `now`, the current instant as an ISO timestamp
 *     (a Day-off Request's `createdAt`). Every reply says how many ids it
 *     used (`idsUsed`).
 *   - Record operations take the whole AppState and a department id, and
 *     return the new AppState, as apple/core/setup.ts does.
 *   - Read-only helpers return the web functions' own results, structured —
 *     never finished words, which stay in the String Catalogue (the 206b
 *     `callHoursEnd` split). Holiday *names* are the one exception: the
 *     engine's holiday equity compares them across years, so they come from
 *     the core verbatim.
 *
 * Hijri conversion stays here, in TypeScript: the Umm al-Qura calendar read
 * through Intl, never a second implementation in Foundation (plan 209's
 * first rule). apple/scripts/make-inputs-goldens.mts calls these same
 * functions in Node, which is how the parity goldens prove Apple and the web
 * write the same bytes.
 */
import type { ISODate } from '@rota/engine';
import { hijriParts as webHijriParts, saudiHolidays as webSaudiHolidays } from '../../apps/web/src/features/inputs/holidays';
import type { DatedHoliday } from '../../apps/web/src/features/inputs/holidays';

/** `deps` as Swift sends it. */
export interface InputsDepsInput {
  /** New ids, used in order; a request that needs more than it was given fails. */
  ids?: string[];
  /** Today on the device's own clock, YYYY-MM-DD. */
  today?: ISODate;
  /** The current instant as an ISO timestamp (a Day-off Request's `createdAt`). */
  now?: string;
}

/** Every inputs reply: the operation's own result, and how many of the given ids it used. */
export interface InputsReply {
  value: unknown;
  idsUsed: number;
}

/** The kinds apple/core/inputs.ts serves, by request kind. */
export const INPUTS_KINDS = ['hijriParts', 'saudiHolidays'] as const;

export type InputsKind = (typeof INPUTS_KINDS)[number];

export function isInputsKind(kind: string): kind is InputsKind {
  return (INPUTS_KINDS as readonly string[]).includes(kind);
}

/** Runs one inputs request. `payload` is the parsed JSON Swift sent. */
export async function runInputs(kind: InputsKind, payload: unknown): Promise<InputsReply> {
  const p = (payload ?? {}) as Record<string, unknown>;
  switch (kind) {
    case 'hijriParts': {
      const { date } = p as { date: ISODate };
      const parts = webHijriParts(date);
      // The formatter's own calendar, so a silent fallback names itself:
      // Intl never throws for a calendar it cannot honour, it resolves to
      // another, and the oracle parts then disagree.
      const calendar = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { timeZone: 'UTC' }).resolvedOptions().calendar;
      return { value: { ...parts, calendar }, idsUsed: 0 };
    }
    case 'saudiHolidays': {
      const { year } = p as { year: number };
      return { value: webSaudiHolidays(year) satisfies DatedHoliday[], idsUsed: 0 };
    }
  }
}
