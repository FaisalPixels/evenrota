/**
 * Row extraction for the directory import (plan 230b): turns a grid plus a
 * column mapping into the review model. Marker cells are counted and
 * skipped, in-file duplicates unticked, digit-family changes noted, and
 * same-number rows from two language columns merge into one bilingual
 * entry. Nothing is saved here — Confirm goes through
 * `applyDirectoryImport`, which writes hospitals only.
 */
import { t } from '../../i18n';
import { asciiDigits, isMarkerWord, normalisePhone, unitNameKey } from '../names';
import type { Grid } from '../table';
import type { ContactType, DirectoryEntry } from '../../features/directory/types';
import { contactTypeFromValue, type DetectedDirectoryColumns } from './detect';

export interface DirectoryImportRow {
  include: boolean;
  service: string;
  serviceAr?: string;
  aliases?: string[];
  contactType: ContactType;
  number: string;
  hours?: string;
  notes?: string;
  problems: string[];
}

export interface DirectoryRowExtraction {
  rows: DirectoryImportRow[];
  /** (Row, pair) cells skipped because the service or number held a marker. */
  markerSkips: number;
}

const ARABIC_SCRIPT = /[\u0600-\u06FF]/;

function serviceIdentity(name: string): string {
  return unitNameKey(name);
}

function hasAnyDigit(text: string): boolean {
  return /\d/.test(asciiDigits(text));
}

/**
 * A blank, dash-only or marker-word service cell. Short real names — ward
 * "5A", "B2", "ER" — are services, so the doctor rule (two letters) is not used.
 */
function isServiceMarker(raw: string): boolean {
  const text = asciiDigits(raw).trim();
  if (text === '' || isMarkerWord(text)) return true;
  if (/^[xX]{1,2}$/.test(text)) return true;
  return !/[\p{L}\d]/u.test(text);
}

/**
 * The numbers one cell holds. "2345 / 2346", "2345, 2346", "0114670000 ext
 * 210" are two numbers, never glued into one; spaces and dashes inside one
 * number ("011-467 0000") stay part of it.
 */
function numbersInCell(raw: string): string[] {
  const parts = asciiDigits(raw)
    .split(/\s*(?:[/,;&|،]|\bor\b|\bext\b\.?|\bx\b|\s-\s|\sو\s)\s*/i)
    .map((part) => normalisePhone(part))
    .filter((part) => /\d/.test(part));
  return parts.length > 0 ? parts : [normalisePhone(asciiDigits(raw))];
}

interface Candidate {
  service: string;
  contactType: ContactType;
  number: string;
  numberWasArabic: boolean;
  /** Set when the cell held more numbers than this one. */
  splitFrom?: string;
  /** Set when a blank (merged) service cell took the name from the row above. */
  carried?: boolean;
  hours?: string;
  notes?: string;
}

/**
 * Extracts every reviewable row. Rows already in the passed directory are
 * unticked with a note (re-import is a reviewed diff, never a second
 * copy); the same service with a different number stays ticked for the
 * user's decision.
 */
export function buildDirectoryRows(grid: Grid, columns: DetectedDirectoryColumns, existing?: readonly DirectoryEntry[]): DirectoryRowExtraction {
  let markerSkips = 0;
  const rows: DirectoryImportRow[] = [];
  const rowNumberOfKey = new Map<string, number>();
  const numbersOfService = new Map<string, Set<string>>();
  const headerRowIndex = columns.headerRow ? (columns.headerRowIndex ?? 0) : -1;

  // A service can hold several entries (main line, pager): keep them all.
  const existingByIdentity = new Map<string, DirectoryEntry[]>();
  const addExisting = (name: string, entry: DirectoryEntry) => {
    const list = existingByIdentity.get(serviceIdentity(name)) ?? [];
    if (!list.includes(entry)) list.push(entry);
    existingByIdentity.set(serviceIdentity(name), list);
  };
  for (const entry of existing ?? []) {
    addExisting(entry.service, entry);
    if (entry.serviceAr !== undefined) addExisting(entry.serviceAr, entry);
    for (const alias of entry.aliases ?? []) addExisting(alias, entry);
  }

  // The service of the row just above, per pair column, for merged cells:
  // Excel keeps a merged block's text in its first cell only. Only an
  // unbroken run of imported rows carries it; a skipped row ends the run.
  const lastService = new Map<number, string>();

  grid.forEach((cells, index) => {
    if (index <= headerRowIndex) return; // the header and any title rows above it
    if (cells.every((cell) => cell.trim() === '')) {
      lastService.clear(); // a blank row ends a merged block
      return; // a blank row is no data and no problem
    }

    const candidates: Candidate[] = [];
    for (const pair of columns.pairs) {
      let serviceRaw = (cells[pair.service] ?? '').trim();
      const numberRaw = (cells[pair.number] ?? '').trim();
      // A marker in either cell — blank, dash, "n/a" — is counted and
      // skipped, never imported as an entry.
      if (!hasAnyDigit(numberRaw)) {
        markerSkips += 1;
        lastService.delete(pair.service);
        continue;
      }
      let carried = false;
      if (serviceRaw === '' && lastService.has(pair.service)) {
        serviceRaw = lastService.get(pair.service)!;
        carried = true;
      }
      if (isServiceMarker(serviceRaw)) {
        markerSkips += 1;
        lastService.delete(pair.service);
        continue;
      }
      lastService.set(pair.service, serviceRaw);
      const typeValue = columns.type !== undefined ? contactTypeFromValue(cells[columns.type] ?? '') : undefined;
      const numbers = numbersInCell(numberRaw);
      for (const number of numbers) {
        candidates.push({
          service: serviceRaw,
          contactType: typeValue ?? pair.contactType,
          number,
          numberWasArabic: asciiDigits(numberRaw) !== numberRaw,
          ...(numbers.length > 1 ? { splitFrom: numberRaw } : {}),
          ...(carried ? { carried } : {}),
          ...(columns.hours !== undefined && (cells[columns.hours] ?? '').trim() !== '' ? { hours: (cells[columns.hours] ?? '').trim() } : {}),
          ...(columns.notes !== undefined && (cells[columns.notes] ?? '').trim() !== '' ? { notes: (cells[columns.notes] ?? '').trim() } : {}),
        });
      }
    }

    // Two language columns pairing the same numbers are one entry: the
    // Latin-script name is the service, the Arabic one its Arabic name,
    // any further names aliases.
    const byNumber = new Map<string, Candidate[]>();
    for (const candidate of candidates) {
      const group = byNumber.get(candidate.number) ?? [];
      group.push(candidate);
      byNumber.set(candidate.number, group);
    }

    for (const group of byNumber.values()) {
      const latin = group.filter((c) => !ARABIC_SCRIPT.test(c.service));
      const arabic = group.filter((c) => ARABIC_SCRIPT.test(c.service));
      const base = latin[0] ?? group[0]!;
      const serviceAr = arabic[0]?.service;
      const own = new Set([serviceIdentity(base.service), ...(serviceAr !== undefined ? [serviceIdentity(serviceAr)] : [])]);
      const aliases: string[] = [];
      for (const name of [...latin.slice(1), ...arabic.slice(1)].map((c) => c.service)) {
        const key = serviceIdentity(name);
        if (own.has(key)) continue;
        own.add(key);
        aliases.push(name);
      }

      const identity = serviceIdentity(base.service);
      const problems: string[] = [];
      if (group.some((c) => c.numberWasArabic)) problems.push(t('dirImport.problem.arabicDigits'));
      // Two different services sharing a number become one entry; say so,
      // so a "CT Scan" folded into "Radiology" is never silent.
      if (aliases.length > 0) problems.push(t('dirImport.problem.sharedNumber', { names: aliases.join(', ') }));
      const split = group.find((c) => c.splitFrom !== undefined);
      if (split !== undefined) problems.push(t('dirImport.problem.severalNumbers', { cell: split.splitFrom! }));
      if (group.some((c) => c.carried)) problems.push(t('dirImport.problem.carriedService'));

      const numbersSeen = numbersOfService.get(identity);
      if (numbersSeen !== undefined && !numbersSeen.has(base.number)) {
        problems.push(t('dirImport.problem.sameServiceDifferentNumber'));
      }
      numbersSeen ?? numbersOfService.set(identity, new Set());
      numbersOfService.get(identity)!.add(base.number);

      const key = `${identity}\u0000${base.number}`;
      const duplicateInFile = rowNumberOfKey.get(key);
      if (duplicateInFile !== undefined) problems.push(t('dirImport.problem.duplicateInFile', { n: duplicateInFile }));

      const existingEntries = [...(existingByIdentity.get(identity) ?? []), ...(serviceAr !== undefined ? existingByIdentity.get(serviceIdentity(serviceAr)) ?? [] : [])];
      // A cell holding two numbers is unticked: "line ext 210" may be one
      // number and its extension, which only a person can tell.
      let include = duplicateInFile === undefined && split === undefined;
      if (existingEntries.length > 0) {
        const same = existingEntries.find((entry) => entry.number === base.number);
        if (same !== undefined) {
          include = false;
          problems.push(t(same.status === 'retired' ? 'dirImport.problem.matchesRetired' : 'dirImport.problem.alreadyExists'));
        } else {
          const numbers = [...new Set(existingEntries.filter((entry) => entry.status !== 'retired').map((entry) => entry.number))];
          if (numbers.length > 0) problems.push(t('dirImport.problem.existingNumber', { number: numbers.join(', ') }));
        }
      }

      if (duplicateInFile === undefined) rowNumberOfKey.set(key, rows.length + 1);
      rows.push({
        include,
        service: base.service,
        ...(serviceAr !== undefined ? { serviceAr } : {}),
        ...(aliases.length > 0 ? { aliases } : {}),
        contactType: base.contactType,
        number: base.number,
        ...(base.hours !== undefined ? { hours: base.hours } : {}),
        ...(base.notes !== undefined ? { notes: base.notes } : {}),
        problems,
      });
    }
  });
  return { rows, markerSkips };
}
