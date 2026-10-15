/**
 * Column detection and the review model for the doctor import (plan 005).
 * Pure functions over grids and the department; the dialog wires them to UI.
 */
import { contractedFractionProblem, type Department, type Grade } from '@rota/engine';
import { t } from '../../i18n';
import { asciiDigits, cleanName, nameKey, normalisePhone } from '../../import/names';
import type { Grid } from '../../import/table';
import { unitNameKey } from './apply';
import { dutyNumber } from '../setup/ops';

export type GradeConfidence = 'high' | 'low';

export interface DetectedColumns {
  name?: number;
  grade?: number;
  level?: number;
  phone?: number;
  unit?: number;
  fte?: number;
  /** True when row 1 carried a Name header, so row 1 is not a doctor. */
  headerRow: boolean;
}

const SYNONYMS: Record<'name' | 'grade' | 'level' | 'phone' | 'unit' | 'fte', string[]> = {
  name: ['name', 'doctor', 'full name'],
  grade: ['grade', 'rank', 'position', 'title'],
  level: ['level', 'r level', 'training level', 'pgy', 'year'],
  phone: ['phone', 'mobile', 'mobile no', 'contact', 'tel'],
  unit: ['unit', 'team', 'subspecialty', 'firm'],
  fte: ['fte', 'contractedfraction'],
};

export function detectColumns(header: string[]): DetectedColumns {
  const found: DetectedColumns = { headerRow: false };
  header.forEach((cell, index) => {
    const label = cell.trim().toLowerCase();
    for (const field of ['name', 'grade', 'level', 'phone', 'unit', 'fte'] as const) {
      if (found[field] === undefined && SYNONYMS[field].includes(label)) found[field] = index;
    }
  });
  // No Name header in row 1: column 0 is names and there is no header row.
  if (found.name === undefined) {
    found.name = 0;
    found.headerRow = false;
  } else {
    found.headerRow = true;
  }
  return found;
}

const firstWord = (text: string): string => text.trim().toLowerCase().split(/\s+/)[0] ?? '';

export function matchGrade(text: string, grades: Grade[]): { gradeId?: string; confidence?: GradeConfidence } {
  const cleaned = asciiDigits(text).trim().toLowerCase();
  if (!cleaned) return {};
  const exact = grades.find((g) => g.name.toLowerCase() === cleaned);
  if (exact) return { gradeId: exact.id, confidence: 'high' };
  const byFirstWord = grades.find((g) => firstWord(g.name) === firstWord(cleaned));
  if (byFirstWord) return { gradeId: byFirstWord.id, confidence: 'high' };
  // R1–R3 are juniors and R4–R5 seniors in the SCFHS General Surgery scheme.
  const pattern = cleaned.match(/^(?:r|pgy)\s*([1-5])$/);
  if (pattern) {
    const word = Number(pattern[1]) <= 3 ? 'junior' : 'senior';
    const guess = grades.find((g) => g.name.toLowerCase().includes(word));
    if (guess) return { gradeId: guess.id, confidence: 'low' };
  }
  return {};
}

export function matchLevel(text: string): number | undefined {
  const matched = asciiDigits(text)
    .trim()
    .toLowerCase()
    .match(/^(?:r|pgy)?\s*([1-5])$/);
  return matched ? Number(matched[1]) : undefined;
}

export interface ImportRow {
  include: boolean;
  /** Raw optional-column draft, retained for correction in review. */
  fte?: string;
  contractedFraction?: number;
  name: string;
  gradeId?: string;
  gradeConfidence?: GradeConfidence;
  trainingLevel?: number;
  phone?: string;
  unitName?: string;
  unitId?: string;
  /** The existing doctor with the same nameKey, when the row is a duplicate. */
  duplicateOf?: string;
  problems: string[];
}

export function buildRows(grid: Grid, columns: DetectedColumns, dept: Department): ImportRow[] {
  const existingByKey = new Map(dept.doctors.map((doc) => [nameKey(doc.name), doc.id]));
  const unitIdsByKey = new Map(dept.units.map((unit) => [unitNameKey(unit.name), unit.id]));
  const rows: ImportRow[] = [];
  // The rows already built, by nameKey: a later row naming the same person
  // as an earlier row of this file is unticked, not saved twice (plan 206y
  // step 2). The number is the row's position in this review list.
  const rowNumberOfKey = new Map<string, number>();

  grid.forEach((cells, index) => {
    if (index === 0 && columns.headerRow) return;
    const name = cleanName((columns.name !== undefined ? (cells[columns.name] ?? '') : '').trim());
    if (!name) return; // blank rows carry no doctor

    const gradeCell = columns.grade !== undefined ? (cells[columns.grade] ?? '') : '';
    const { gradeId, confidence } = matchGrade(gradeCell, dept.grades);
    const levelCell = columns.level !== undefined ? (cells[columns.level] ?? '') : '';
    // Resident lists often carry a single "R2" column: fall back to it.
    const trainingLevel = matchLevel(levelCell) ?? matchLevel(gradeCell);
    const phoneCell = columns.phone !== undefined ? (cells[columns.phone] ?? '') : '';
    const unitName = columns.unit !== undefined ? (cells[columns.unit] ?? '').trim() || undefined : undefined;

    const key = nameKey(name);
    const duplicateOf = existingByKey.get(key);
    const duplicateInFile = rowNumberOfKey.get(key);
    const problems: string[] = [];
    if (duplicateOf) problems.push(t('importDoctors.problem.duplicate'));
    if (duplicateInFile !== undefined) problems.push(t('importDoctors.problem.duplicateInFile', { n: duplicateInFile }));
    const fte = columns.fte === undefined ? undefined : cells[columns.fte] ?? '';
    const fraction = fte?.trim() ? dutyNumber(fte) : undefined;
    if (contractedFractionProblem(fraction)) problems.push(t('setup.doctor.fte.error'));
    if (!gradeId) problems.push(t('importDoctors.problem.noGrade'));
    if (duplicateInFile === undefined) rowNumberOfKey.set(key, rows.length + 1);

    rows.push({
      ...(fte === undefined ? {} : { fte }),
      ...(fraction !== undefined && fraction !== 1 && !contractedFractionProblem(fraction) ? { contractedFraction: fraction } : {}),
      include: !duplicateOf && duplicateInFile === undefined,
      name,
      gradeId,
      gradeConfidence: gradeId ? confidence : undefined,
      trainingLevel,
      phone: normalisePhone(phoneCell) || undefined,
      unitName,
      unitId: unitName ? unitIdsByKey.get(unitNameKey(unitName)) : undefined,
      duplicateOf,
      problems,
    });
  });
  return rows;
}

/** Also guards programmatic/core Confirm callers against malformed numeric fields. */
export function importFteProblem(row: Pick<ImportRow, 'fte' | 'contractedFraction'>): boolean {
  return !!contractedFractionProblem(row.contractedFraction) || (row.fte !== undefined && row.fte.trim() !== '' && !!contractedFractionProblem(dutyNumber(row.fte)));
}
