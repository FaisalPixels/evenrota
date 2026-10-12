/**
 * Pure bilingual directory search (plan 230a step 3): no locale, no DOM.
 * One search box matches the English name, the Arabic name, every alias and
 * the number — in both Arabic digit families, so "123" finds "١٢٣".
 */
import { asciiDigits } from '../../import/names';
import type { DirectoryEntry } from './types';

/** Case/space-normalised key with both Arabic digit families folded to ASCII. */
export function searchKey(text: string): string {
  return asciiDigits(text).toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Digits only (a kept leading `+` aside): "01-23" and "٠١٢٣" both become "0123". */
export function numberKey(text: string): string {
  const digits = asciiDigits(text).replace(/[^+\d]/g, '');
  return digits.startsWith('+') ? `+${digits.slice(1).replaceAll('+', '')}` : digits.replaceAll('+', '');
}

/** The name shown in the requested language: Arabic when asked and present, else English. */
export function displayName(entry: DirectoryEntry, lang: 'en' | 'ar'): string {
  if (lang === 'ar') return entry.serviceAr ?? entry.service;
  return entry.service;
}

export function entryMatches(entry: DirectoryEntry, query: string): boolean {
  const key = searchKey(query);
  if (key === '') return true;
  if (searchKey(entry.service).includes(key)) return true;
  if (entry.serviceAr !== undefined && searchKey(entry.serviceAr).includes(key)) return true;
  if (entry.aliases?.some((alias) => searchKey(alias).includes(key)) === true) return true;
  const digits = numberKey(query);
  if (digits !== '' && digits !== '+' && numberKey(entry.number).includes(digits)) return true;
  return false;
}

/** Retired entries are excluded by default but stay searchable behind the history filter. */
export function searchEntries(entries: DirectoryEntry[], query: string, includeRetired = false): DirectoryEntry[] {
  return entries.filter(
    (entry) => (includeRetired || entry.status !== 'retired') && entryMatches(entry, query),
  );
}
