/**
 * Name and phone clean-up shared by the doctor import (plan 005) and the
 * rota import (plan 007). No UI or store code: these run on raw strings.
 */

/** Header words that mark a table row as a header, not a doctor. */
const HEADER_WORDS = new Set([
  'name',
  'mobile',
  'phone',
  'consultant',
  'specialists',
  'senior resident',
  'junior resident',
  'units',
]);

/** Strips a "Dr." prefix and collapses whitespace; keeps the rest as written. */
export function cleanName(raw: string): string {
  return raw
    // \b keeps names that merely start with "Dr" (Drew, Dragan) untouched.
    .replace(/^\s*dr\b\.?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Lowercased cleaned name, letters only: "A. Kareem", "A.Kareem" and "A Kareem" all give "akareem". */
export function nameKey(raw: string): string {
  return cleanName(raw)
    .toLowerCase()
    .replace(/[^\p{L}]/gu, '');
}

/** Converts Arabic-Indic (٠–٩) and Eastern Arabic-Indic (۰–۹) digits to 0–9. */
export function asciiDigits(text: string): string {
  return text.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (digit) => String(digit.charCodeAt(0) & 0x0f));
}

/**
 * A Unit name's identity in both imports (DECISIONS §46, plan 207 R2):
 * spacing, case and digit form ignored; letters, digits and punctuation
 * kept, so "Unit 1" and "Unit 2" stay two Units.
 */
export function unitNameKey(name: string): string {
  return asciiDigits(name).trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Keeps a leading + and the digits. A missing leading zero is not guessed. */
export function normalisePhone(raw: string): string {
  const digits = asciiDigits(String(raw).trim()).replace(/[^\d+]/g, '');
  const plus = digits.startsWith('+');
  return (plus ? '+' : '') + digits.replaceAll('+', '');
}

/**
 * The marker words that mean "nobody holds this Call" (plan 206i), never a
 * Doctor. Arabic "لا يوجد" belongs here beside the English set.
 */
const MARKER_WORDS = new Set([
  'off', 'n/a', 'na', 'nil', 'none', 'tbd', 'tba', 'vacant', 'empty', 'leave', 'holiday', 'standby', 'لا يوجد',
]);

/** Whether a cell is one of the marker words ("OFF", "n/a", "لا يوجد"), whatever its case. */
export function isMarkerWord(raw: string): boolean {
  return MARKER_WORDS.has(asciiDigits(cleanName(raw)).toLowerCase());
}

/**
 * Whether a Slot cell holds a marker ("OFF", "-", "لا يوجد", a stray digit
 * run) instead of a person: read as empty, counted in a warning, never a
 * Doctor. Names — Arabic included — stay false.
 */
export function isMarkerCell(raw: string): boolean {
  const text = asciiDigits(cleanName(raw)).toLowerCase();
  if (text === '') return true;
  if (MARKER_WORDS.has(text)) return true;
  // Only punctuation, dashes, slashes or crossed-out x's.
  if (/^[-–—/?.,;:!\s xX]+$/.test(text)) return true;
  return (text.match(/\p{L}/gu) ?? []).length < 2;
}

/** At least 2 letters, at most 5 words, and not a header word. */
export function looksLikeName(raw: string): boolean {
  const cleaned = cleanName(raw);
  const letters = cleaned.match(/\p{L}/gu)?.length ?? 0;
  if (letters < 2) return false;
  const words = cleaned.split(' ').filter(Boolean);
  if (words.length > 5) return false;
  return !HEADER_WORDS.has(cleaned.toLowerCase());
}
