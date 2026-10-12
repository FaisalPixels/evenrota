/**
 * Identity and matching for the rota import (plan 007). A person is
 * name + Grade hint — two people may share a name across Grades — and the
 * Units table's columns give the hint where the rota cells do not.
 */
import { cellNames } from './cellNames';
import type { GradeHint, ParsedRota } from './parse';
import { nameKey, looksLikeName } from '../names';
import { t } from '../../i18n';

export function personKey(name: string, hint: GradeHint): string {
  return `${hint}:${nameKey(name)}`;
}

/** Plain Levenshtein distance, small strings only. */
export function levenshtein(a: string, b: string): number {
  const previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = previous[0]!;
    previous[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = previous[j]!;
      previous[j] = Math.min(previous[j]! + 1, previous[j - 1]! + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return previous[b.length]!;
}

export interface Person {
  key: string;
  name: string;
  hint: GradeHint;
  phone?: string;
  unit?: string;
  appearances: number;
  /**
   * A spelling that survived the marker filter but is not a name (a stray
   * note under a Slot column). Kept for review — never dropped — and shown
   * with the Check badge (plan 206i).
   */
  suspect?: boolean;
}

export interface MergeSuggestion {
  keep: string;
  merge: string;
  reason: string;
}

/**
 * The spelling rule shared by merge suggestions and Units-table matching:
 * two name keys are close when 1 edit apart, or 2 when both are 6+ letters.
 * Returns the distance when close, otherwise null (identical keys too).
 */
function closeDistance(keyA: string, keyB: string): number | null {
  const distance = levenshtein(keyA, keyB);
  const allowed = keyA.length >= 6 && keyB.length >= 6 ? 2 : 1;
  return distance >= 1 && distance <= allowed ? distance : null;
}

/** Same hint, and the name keys are 1 edit apart (2 when both are 6+ letters). */
export function suggestMerges(people: { key: string; name: string; hint: GradeHint; appearances?: number }[]): MergeSuggestion[] {
  const suggestions: MergeSuggestion[] = [];
  for (let i = 0; i < people.length; i++) {
    for (let j = i + 1; j < people.length; j++) {
      const a = people[i]!;
      const b = people[j]!;
      if (a.key === b.key) continue;
      const nameA = a.key.slice(a.hint.length + 1);
      const nameB = b.key.slice(b.hint.length + 1);
      if (a.hint === b.hint) {
        const distance = closeDistance(nameA, nameB);
        if (distance !== null) {
          suggestions.push({ keep: a.key, merge: b.key, reason: `"${a.name}" and "${b.name}" are ${distance} edit${distance > 1 ? 's' : ''} apart` });
        }
        continue;
      }
      // The same name under two different Grade hints — a Consultant column
      // and a "Specialist" contact naming one person (206i). Suggested only,
      // never automatic; the person with more Calls keeps the identity.
      if (nameA === nameB) {
        const keep = (a.appearances ?? 0) >= (b.appearances ?? 0) ? a : b;
        const merge = keep === a ? b : a;
        suggestions.push({ keep: keep.key, merge: merge.key, reason: t('importRota.merges.crossHint', { a: a.name, b: b.name }) });
      }
    }
  }
  return suggestions;
}

/**
 * The imported person a differently spelt name most likely means: the
 * closest person of the SAME hint under the merge rule above, or nobody.
 * Used for Units-table names that match no imported person exactly.
 */
export function suggestPerson<P extends { key: string; hint: GradeHint }>(name: string, hint: GradeHint, people: P[]): P | undefined {
  const wanted = nameKey(name);
  let best: P | undefined;
  let bestDistance = Infinity;
  for (const person of people) {
    if (person.hint !== hint) continue;
    const distance = closeDistance(wanted, person.key.slice(person.hint.length + 1));
    if (distance !== null && distance < bestDistance) {
      best = person;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * Merges people across all parsed files. Rota cells give appearances and the
 * most frequent spelling; contacts attach by key (the contact section gives
 * the hint, Specialists means assistant) and can introduce people who never
 * take Calls (appearances: 0).
 */
export function collectPeople(parsed: ParsedRota[]): Person[] {
  const people = new Map<string, Person>();
  const spellings = new Map<string, Map<string, number>>();

  const touch = (key: string, name: string, hint: GradeHint): Person => {
    let person = people.get(key);
    if (!person) {
      person = { key, name, hint, appearances: 0 };
      people.set(key, person);
      spellings.set(key, new Map());
    }
    if (!looksLikeName(name)) person.suspect = true;
    const counts = spellings.get(key)!;
    counts.set(name, (counts.get(name) ?? 0) + 1);
    return person;
  };

  for (const file of parsed) {
    for (const row of file.rows) {
      file.slotColumns.forEach((slot, i) => {
        const hint = slot.gradeHint === 'unknown' ? 'unknown' : slot.gradeHint;
        const seen = new Set<string>();
        for (const name of cellNames(row.names[i], file.nameModes?.[i])) {
          const key = personKey(name, hint);
          if (seen.has(key)) continue;
          seen.add(key);
          const person = touch(key, name, hint);
          person.appearances += 1;
        }
      });
    }
    for (const contact of file.contacts) {
      const hint = contact.section ?? 'unknown';
      const person = touch(personKey(contact.name, hint), contact.name, hint);
      if (contact.phone && !person.phone) person.phone = contact.phone;
    }
  }

  // The most frequent spelling wins as the display name.
  for (const [key, counts] of spellings) {
    const person = people.get(key)!;
    person.name = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0];
  }
  return [...people.values()];
}
