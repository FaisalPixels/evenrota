/**
 * Row extraction for the directory import (plan 230b): turns a grid plus a
 * column mapping into the review model. Marker cells are counted and
 * skipped, in-file duplicates unticked, digit-family changes noted, and
 * same-number rows from two language columns merge into one bilingual
 * entry. Nothing is saved here — Confirm goes through
 * `applyDirectoryImport`, which writes hospitals only.
 */
import { t } from '../../i18n';
import { asciiDigits, isMarkerCell, normalisePhone, unitNameKey } from '../names';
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

interface Candidate {
  service: string;
  contactType: ContactType;
  number: string;
  numberWasArabic: boolean;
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

  const existingByIdentity = new Map<string, DirectoryEntry>();
  for (const entry of existing ?? []) {
    existingByIdentity.set(serviceIdentity(entry.service), entry);
    if (entry.serviceAr !== undefined) existingByIdentity.set(serviceIdentity(entry.serviceAr), entry);
    for (const alias of entry.aliases ?? []) existingByIdentity.set(serviceIdentity(alias), entry);
  }

  grid.forEach((cells, index) => {
    if (index === 0 && columns.headerRow) return;
    if (cells.every((cell) => cell.trim() === '')) return; // a blank row is no data and no problem

    const candidates: Candidate[] = [];
    for (const pair of columns.pairs) {
      const serviceRaw = (cells[pair.service] ?? '').trim();
      const numberRaw = (cells[pair.number] ?? '').trim();
      // A marker in either cell — blank, dash, "n/a" — is counted and
      // skipped, never imported as an entry.
      if (isMarkerCell(serviceRaw) || !hasAnyDigit(numberRaw)) {
        markerSkips += 1;
        continue;
      }
      const typeValue = columns.type !== undefined ? contactTypeFromValue(cells[columns.type] ?? '') : undefined;
      candidates.push({
        service: serviceRaw,
        contactType: typeValue ?? pair.contactType,
        number: normalisePhone(asciiDigits(numberRaw)),
        numberWasArabic: asciiDigits(numberRaw) !== numberRaw,
        ...(columns.hours !== undefined && (cells[columns.hours] ?? '').trim() !== '' ? { hours: (cells[columns.hours] ?? '').trim() } : {}),
        ...(columns.notes !== undefined && (cells[columns.notes] ?? '').trim() !== '' ? { notes: (cells[columns.notes] ?? '').trim() } : {}),
      });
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
      const aliasNames = [...latin.slice(1).map((c) => c.service), ...arabic.slice(1).map((c) => c.service)]
        .filter((name) => serviceIdentity(name) !== serviceIdentity(base.service));
      const aliases = [...new Set(aliasNames)];

      const identity = serviceIdentity(base.service);
      const problems: string[] = [];
      if (group.some((c) => c.numberWasArabic)) problems.push(t('dirImport.problem.arabicDigits'));

      const numbersSeen = numbersOfService.get(identity);
      if (numbersSeen !== undefined && !numbersSeen.has(base.number)) {
        problems.push(t('dirImport.problem.sameServiceDifferentNumber'));
      }
      numbersSeen ?? numbersOfService.set(identity, new Set());
      numbersOfService.get(identity)!.add(base.number);

      const key = `${identity}\u0000${base.number}`;
      const duplicateInFile = rowNumberOfKey.get(key);
      if (duplicateInFile !== undefined) problems.push(t('dirImport.problem.duplicateInFile', { n: duplicateInFile }));

      const existingEntry = existingByIdentity.get(identity) ?? (serviceAr !== undefined ? existingByIdentity.get(serviceIdentity(serviceAr)) : undefined);
      let include = duplicateInFile === undefined;
      if (existingEntry !== undefined) {
        if (existingEntry.number === base.number) {
          include = false;
          problems.push(t('dirImport.problem.alreadyExists'));
        } else {
          problems.push(t('dirImport.problem.existingNumber', { number: existingEntry.number }));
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
