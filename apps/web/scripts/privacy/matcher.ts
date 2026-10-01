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
  /**
   * Set on entries derived from a real multi-word name (plan 018c finding 5):
   * its surname alone (5+ letters and distinctive), or "Surname, Given".
   * A derived surname never counts again inside a span a full (or reversed) name matched.
   */
  derived?: 'surname' | 'reversed';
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

/** Surname particles that belong with the surname: "Al Harbi", "Bin Saad". */
const PARTICLES = new Set(['al', 'el', 'bin', 'ibn', 'bint', 'abu', 'ben', 'van', 'von', 'de', 'da', 'del']);

/**
 * Words that are never evidence on their own, even if a real surname is
 * spelled the same: rota and table vocabulary the repository uses freely.
 */
const COMMON_WORDS = new Set(
  [
    'consultant', 'consultants', 'assistant', 'specialist', 'specialists', 'senior', 'junior', 'resident', 'residents',
    'doctor', 'doctors', 'surgery', 'surgical', 'general', 'medical', 'medicine', 'hospital', 'health', 'network',
    'clinic', 'clinics', 'rotation', 'saudi', 'arabia', 'arabic', 'english', 'department', 'section', 'friday',
    'saturday', 'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'january', 'february', 'march', 'april',
    'august', 'september', 'october', 'november', 'december', 'weekend', 'holiday', 'leave', 'month', 'rotas',
    'signature', 'chairman', 'director', 'program', 'programme', 'training', 'emergency', 'ward', 'night', 'float',
  ].map((w) => nameKey(w)),
);

/** The minimum length of a surname matched on its own. */
const SURNAME_MIN_LETTERS = 5;

export function buildNameEntries(rawNames: Iterable<string>): NameEntry[] {
  const out: NameEntry[] = [];
  const indexByKey = new Map<string, number>();
  const multiWord: string[][] = [];
  const add = (key: string, words: number, derived?: NameEntry['derived']): void => {
    // Single letters and empty keys match too much to ever be evidence.
    if (key.length < 2) return;
    const existing = indexByKey.get(key);
    if (existing !== undefined) {
      // The same identity spells with different word splits ("A.X" vs
      // "A. X"): the entry must match over the most-split spelling, or the
      // split spelling escapes the gate entirely (plan 017y). A real name
      // always outranks a derived form with the same letters.
      const entry = out[existing]!;
      entry.words = Math.max(entry.words, words);
      if (!derived) delete entry.derived;
      return;
    }
    indexByKey.set(key, out.length);
    out.push(derived ? { kind: 'name', key, words, derived } : { kind: 'name', key, words });
  };
  for (const raw of rawNames) {
    const tokens = raw.trim().split(/\s+/).filter(Boolean);
    add(nameKey(raw), tokens.length || 1);
    const keys = tokens.map((t) => nameKey(t)).filter((k) => k.length > 0);
    if (keys.length >= 2) multiWord.push(keys);
  }

  // Derived forms (plan 018c finding 5). A surname is the last word, with a
  // particle before it kept ("Al Harbi"). It is matched alone only when it
  // has 5+ letters and is distinctive: never a given or middle name of any
  // dictionary name, and never common rota vocabulary.
  const givenWords = new Set(multiWord.flatMap((keys) => keys.slice(0, -1).filter((k) => !PARTICLES.has(k))));
  for (const keys of multiWord) {
    const last = keys[keys.length - 1]!;
    const particle = keys.length >= 3 && PARTICLES.has(keys[keys.length - 2]!);
    const surnameKeys = particle ? keys.slice(-2) : [last];
    const givenKeys = keys.slice(0, keys.length - surnameKeys.length);
    // "Surname, Given" (and "Surname Given"): the same words, surname first.
    add([...surnameKeys, ...givenKeys].join(''), keys.length, 'reversed');
    if (last.length < SURNAME_MIN_LETTERS || givenWords.has(last) || COMMON_WORDS.has(last)) continue;
    add(last, 1, 'surname');
    if (particle) add(surnameKeys.join(''), 2, 'surname');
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

interface NameIndex {
  byKey: Map<string, number>;
  longest: number;
}

const indexCache = new WeakMap<NameEntry[], NameIndex>();

function nameIndex(entries: NameEntry[]): NameIndex {
  let index = indexCache.get(entries);
  if (!index) {
    index = { byKey: new Map(entries.map((e, i) => [e.key, i] as const)), longest: Math.max(1, ...entries.map((e) => e.words)) };
    indexCache.set(entries, index);
  }
  return index;
}

/** One name found in a text: which entry, and on which line its first word sits. */
export interface NameMatch {
  entry: number;
  line: number;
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
 * Every name in a text, line-aware. A name of N words matches over 1 to N
 * consecutive words whose letters, joined, are its letters: its own split
 * ("A. Kareem"), a joined spelling ("AKareem", "a.kareem") — never MORE
 * words than it has, so "has an" can never synthesise a one-word name. A
 * match may run over one line break ("Hisham" at the end of a line,
 * "Albalawi" at the start of the next) but never over a blank line. A
 * derived surname is not counted again inside a full name's span. Words in a
 * /Users/<name>/ home path and on `skipLine` lines are never matched.
 * Content is classified without any name-based carve-out otherwise: the
 * owner-name/roster-name collision is handled by location and the single
 * ownership row (plan 017x; see DECISIONS.md).
 */
export function matchNameSpans(text: string, entries: NameEntry[], skipLine: (line: number) => boolean = () => false): NameMatch[] {
  const { byKey, longest } = nameIndex(entries);
  const tokens: { key: string; line: number }[] = [];
  text.split('\n').forEach((line, lineNo) => {
    if (skipLine(lineNo)) {
      // A skipped line also breaks any span across it.
      tokens.push({ key: '', line: -1 });
      return;
    }
    for (const w of words(line)) {
      if (inHomePath(line, w.start)) continue;
      const key = nameKey(w.text);
      if (key) tokens.push({ key, line: lineNo });
    }
  });
  const found: { entry: number; from: number; to: number; line: number }[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i]!.line < 0) continue;
    let acc = '';
    for (let n = 1; n <= longest && i + n <= tokens.length; n++) {
      const token = tokens[i + n - 1]!;
      // Stay within one line break: the next line, never past a blank or skipped line.
      if (token.line < 0 || token.line - tokens[i]!.line > 1) break;
      acc += token.key;
      const entry = byKey.get(acc);
      if (entry !== undefined && entries[entry]!.words >= n) found.push({ entry, from: i, to: i + n, line: tokens[i]!.line });
    }
  }
  // Longest first: a full name claims its words, so its surname is not counted twice.
  found.sort((a, b) => b.to - b.from - (a.to - a.from));
  const claimed = new Set<number>();
  const out: NameMatch[] = [];
  const seen = new Set<string>();
  for (const m of found) {
    const span = Array.from({ length: m.to - m.from }, (_, k) => m.from + k);
    if (entries[m.entry]!.derived === 'surname' && span.some((k) => claimed.has(k))) continue;
    if (entries[m.entry]!.derived !== 'surname') for (const k of span) claimed.add(k);
    const id = `${m.entry}:${m.line}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ entry: m.entry, line: m.line });
  }
  return out;
}

/** The entries found on one line (see matchNameSpans), each once, in index order. */
export function matchNames(line: string, entries: NameEntry[]): number[] {
  return [...new Set(matchNameSpans(line, entries).map((m) => m.entry))].sort((a, b) => a - b);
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
