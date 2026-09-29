/// <reference types="node" />
/**
 * Matching core for the privacy gate (plan 017 F2). Pure string logic: no
 * git, no filesystem, no owner values — synthetic tests drive it. It reuses
 * the app's own name/phone normalisation so the gate matches exactly what
 * the import pipeline accepts. Nothing here ever prints a matched term.
 */
import { asciiDigits, nameKey } from '../../src/import/names';

export type HitCategory = 'name' | 'phone' | 'id';

export interface NameEntry {
  kind: 'name';
  /** nameKey of the canonical real name. */
  key: string;
  /** How many whitespace-separated words the raw name had. */
  words: number;
}

export interface PhoneEntry {
  kind: 'phone';
  /** Digits only, as the owner's files write them (leading zero optional). */
  digits: string;
}

export interface IdEntry {
  kind: 'id';
  /** The slug as written (case-insensitively matched). */
  key: string;
}

export interface Hit {
  category: HitCategory;
  path: string;
  count: number;
}

/** The in-memory dictionary the gate matches against. Never persisted. */
export interface Dictionary {
  names: NameEntry[];
  phones: PhoneEntry[];
  ids: IdEntry[];
}

export function buildNameEntries(rawNames: Iterable<string>): NameEntry[] {
  const out: NameEntry[] = [];
  const indexByKey = new Map<string, number>();
  for (const raw of rawNames) {
    const key = nameKey(raw);
    // Single letters and empty keys match too much to ever be evidence.
    if (key.length < 2) continue;
    const words = raw.trim().split(/\s+/).filter(Boolean).length || 1;
    const existing = indexByKey.get(key);
    if (existing !== undefined) {
      // The same identity spells with different word splits ("A.X" vs
      // "A. X"): the entry must match over the most-split spelling, or the
      // split spelling escapes the gate entirely (plan 017y).
      out[existing]!.words = Math.max(out[existing]!.words, words);
      continue;
    }
    indexByKey.set(key, out.length);
    out.push({ kind: 'name', key, words });
  }
  return out;
}

export function buildIdEntries(rawIds: Iterable<string>): IdEntry[] {
  const seen = new Set<string>();
  const out: IdEntry[] = [];
  for (const raw of rawIds) {
    const key = raw.trim().toLowerCase();
    if (key.length < 2 || seen.has(key)) continue;
    seen.add(key);
    out.push({ kind: 'id', key });
  }
  return out;
}

export function buildPhoneEntries(rawPhones: Iterable<string>): PhoneEntry[] {
  const seen = new Set<string>();
  const out: PhoneEntry[] = [];
  for (const raw of rawPhones) {
    const digits = asciiDigits(String(raw)).replace(/\D/g, '');
    if (digits.length < 7 || seen.has(digits)) continue;
    seen.add(digits);
    out.push({ kind: 'phone', digits });
  }
  return out;
}

/** A word plus its character offset, so matches can be attributed in the line. */
interface Word {
  text: string;
  start: number;
}

function words(line: string): Word[] {
  const out: Word[] = [];
  for (const m of line.matchAll(/[\p{L}\p{N}.'\-]+/gu)) out.push({ text: m[0], start: m.index ?? 0 });
  return out;
}

/**
 * True when the word sits in a local home-directory segment (`/Users/<name>/…`).
 * The machine's own user name is not rota personal data; tracked plans quote
 * those paths deliberately.
 */
export function inHomePath(line: string, start: number): boolean {
  return line.slice(Math.max(0, start - 7), start) === '/Users/';
}

/**
 * A name matches only over exactly its own words: single-word names need one
 * whole word, multi-word names (initials, "A. Kareem") concatenate exactly
 * their word count — so "has an" can never synthesise a name. Content is
 * classified without any name-based carve-out: the owner-name/roster-name
 * collision is handled by stream location and the single ownership row
 * (plan 017x; see DECISIONS.md).
 */
export function matchNames(line: string, entries: NameEntry[]): number[] {
  const single = new Map<string, number>();
  const multi = new Map<number, { key: string; index: number }[]>();
  entries.forEach((entry, index) => {
    if (entry.words <= 1) single.set(entry.key, index);
    else {
      const group = multi.get(entry.words) ?? [];
      group.push({ key: entry.key, index });
      multi.set(entry.words, group);
    }
  });
  const ws = words(line);
  const keys = ws.map((w) => nameKey(w.text));
  const hits = new Set<number>();
  for (let i = 0; i < ws.length; i++) {
    if (inHomePath(line, ws[i]!.start)) continue;
    const one = single.get(keys[i]!);
    if (one !== undefined) hits.add(one);
    for (const [count, group] of multi) {
      if (i + count > ws.length) continue;
      let acc = '';
      for (let j = i; j < i + count; j++) acc += keys[j];
      for (const entry of group) if (acc === entry.key) hits.add(entry.index);
    }
  }
  return [...hits].sort((a, b) => a - b);
}

function withoutLeadingZeros(digits: string): string {
  return digits.replace(/^0+/, '');
}

/** Phone formats are equivalent with or without the leading zero or the 966 country code. */
function phoneKey(digits: string): string {
  return withoutLeadingZeros(digits.replace(/^966(?=\d{9})/, ''));
}

export function matchPhones(line: string, entries: PhoneEntry[]): number[] {
  const byDigits = new Map(entries.map((e, i) => [phoneKey(e.digits), i] as const));
  // Separators inside a number ("+966 51 234 5678") must not split the run.
  const text = asciiDigits(line).replace(/(?<=\d)[\s-]+(?=\d)/g, '');
  const hits = new Set<number>();
  for (const m of text.matchAll(/\d{7,15}/g)) {
    const index = byDigits.get(phoneKey(m[0]));
    if (index !== undefined) hits.add(index);
  }
  return [...hits].sort((a, b) => a - b);
}

export function matchIds(line: string, entries: IdEntry[]): number[] {
  const byKey = new Map(entries.map((e, i) => [e.key, i] as const));
  const hits = new Set<number>();
  for (const w of words(line)) {
    if (inHomePath(line, w.start)) continue;
    const index = byKey.get(w.text.toLowerCase());
    if (index !== undefined) hits.add(index);
  }
  return [...hits].sort((a, b) => a - b);
}

/** One aggregate line per hit: counts, category and path — never the term. */
export function formatReport(hits: Hit[], scannedLabel: string): string {
  const lines = hits.map((hit) => `${hit.category}\t${hit.count}\t${hit.path}`);
  const total = hits.reduce((sum, hit) => sum + hit.count, 0);
  lines.push(`scanned ${scannedLabel}`);
  lines.push(total === 0 ? '0 hits' : `${total} hits in ${hits.length} paths`);
  return lines.join('\n');
}
