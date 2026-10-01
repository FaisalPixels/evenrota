/// <reference types="node" />
/**
 * Builds the privacy dictionary at runtime from the owner's real files and
 * the git-ignored fixture mapping (plan 017 F2). Nothing is committed, and
 * no owner value ever leaves this module except as opaque dictionary keys.
 * Unsupported or empty extraction throws — it never yields a "clean"
 * dictionary that would report a false pass.
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readTableFile } from '../../src/import/table';
import { parseRotaGrid } from '../../src/import/rota/parse';
import { asciiDigits, cleanName, looksLikeName, nameKey, normalisePhone } from '../../src/import/names';
import type { Dictionary } from './matcher';
import { buildIdEntries, buildNameEntries, buildPhoneEntries } from './matcher';

/** The only files ever read under ~/Downloads — exact names, nothing else. */
export const OWNER_FILES = [
  '4- DMC-GS-APRIL 2026 3.xlsx',
  '5- DMC-GS-MAY 2026#1st revise-1.pdf',
  '6- DMC-GS-JUNE 2026#1st revise.pdf',
];

export const MAPPING_RELATIVE = 'packages/engine/test/fixtures/dmc-gs.names.local.ts';

export class MissingInputsError extends Error {
  constructor(readonly missing: string[]) {
    super(`missing owner inputs: ${missing.length} file(s)`);
  }
}

/**
 * The owner's real files are on this machine but the git-ignored fixture
 * mapping is not (plan 018c finding 4). Every name only the mapping knows
 * would be missed, so the scan must not run — never a silent pass.
 */
export class MissingMappingError extends Error {
  constructor(readonly path: string) {
    super(`the private fixture mapping is missing: ${MAPPING_RELATIVE}`);
  }
}

/** Where the owner's files live: ~/Downloads (ROTA_PRIVACY_DOWNLOADS overrides it for the gate's own tests). */
export function defaultDownloadsDir(): string {
  return process.env.ROTA_PRIVACY_DOWNLOADS ?? join(homedir(), 'Downloads');
}

/** The git-ignored mapping in this checkout (ROTA_PRIVACY_MAPPING overrides it for the gate's own tests). */
export function defaultMappingPath(): string {
  // sources.ts sits four levels below the repo root (apps/web/scripts/privacy).
  return process.env.ROTA_PRIVACY_MAPPING ?? fileURLToPath(new URL(`../../../../${MAPPING_RELATIVE}`, import.meta.url));
}

/** Counts for the one-line provenance note; never values. */
export interface DictionaryProvenance {
  xlsxNames: number;
  pdfNames: number;
  /** PDF-derived entries the XLSX and mapping do not already cover. */
  pdfOnlyNames: number;
  mappingNames: number;
  phones: number;
  ids: number;
  mappingPresent: boolean;
}

const STOPWORDS = new Set(
  [
    // weekdays and months the rota tables repeat on every row
    ...['mon', 'tue', 'tues', 'wed', 'thu', 'thur', 'thurs', 'fri', 'sat', 'sun'],
    ...['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec'],
    'january', 'february', 'march', 'april', 'june', 'july', 'august', 'september', 'october', 'november', 'december',
    // table and header words the name heuristics can otherwise let through
    'rota', 'rota', 'unit', 'units', 'dr', 'dr.', 'revision', 'revise', 'page', 'of', 'the',
  ].map((word) => nameKey(word)),
);

function isAllCaps(line: string): boolean {
  const text = line.trim();
  return text.length >= 4 && text === text.toUpperCase() && /\p{L}/u.test(text);
}

/**
 * A Saudi mobile as the owner's files store it: 05xxxxxxxx, 5xxxxxxxx
 * (Excel ate the leading zero) or +9665xxxxxxxx, in either Arabic digit
 * family. Dates and serials never match this shape.
 */
function phoneLike(text: string): boolean {
  return /^(\+?966|0)?5\d{8}$/.test(asciiDigits(text).replace(/[\s-]/g, ''));
}

/** Phones are precise enough to harvest from any cell; names are not. */
function collectPhonesFromGrid(grid: string[][]): string[] {
  const phones: string[] = [];
  for (const row of grid) {
    for (const cell of row) {
      const text = cell.trim();
      if (text && phoneLike(text)) phones.push(normalisePhone(text));
    }
  }
  return phones;
}

async function extractXlsx(path: string): Promise<{ names: string[]; phones: string[] }> {
  // Node ≥ 20 provides the File constructor readTableFile expects.
  const file = new File([readFileSync(path)], path.split('/').pop() ?? 'owner.xlsx');
  const sheets = await readTableFile(file);
  const names: string[] = [];
  const phones: string[] = [];
  for (const sheet of sheets) {
    // Names come from the parser's structured tables only — rota cells,
    // contacts, the Units table and signatures — never from arbitrary
    // cells, so header words and unit labels cannot enter the dictionary.
    const parsed = parseRotaGrid(sheet.grid);
    for (const row of parsed.rows) names.push(...row.names.filter((name): name is string => name !== null));
    names.push(...parsed.contacts.map((c) => c.name), ...parsed.signatures.map((s) => s.name));
    for (const unit of parsed.units) {
      if (unit.consultant) names.push(unit.consultant);
      names.push(...unit.assistant, ...unit.seniors, ...unit.juniors);
    }
    phones.push(...collectPhonesFromGrid(sheet.grid), ...parsed.contacts.flatMap((c) => (c.phone ? [c.phone] : [])));
  }
  return { names, phones };
}

/** BSD Foxit standard-font data vendored from Mozilla's archived pdfjs-dist set (see checksums.txt). */
const STANDARD_FONTS_DIR = fileURLToPath(new URL('./standard_fonts/', import.meta.url));

/** Minimal text capture for the dictionary: phones, contact names and signature names. */
async function extractPdf(path: string): Promise<{ names: string[]; phones: string[] }> {
  // The legacy build is confined to this Node-only script (never bundled).
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(readFileSync(path)),
    useSystemFonts: false,
    // Never a network URL: only the vendored BSD Foxit files (never Liberation).
    standardFontDataUrl: STANDARD_FONTS_DIR,
  }).promise;
  const items: string[] = [];
  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
    const page = await doc.getPage(pageNumber);
    const content = await page.getTextContent();
    for (const item of content.items) {
      if ('str' in item && item.str) items.push(item.str);
    }
  }
  if (items.length === 0) throw new Error(`no extractable text in ${path.split('/').pop()} (scanned PDF?)`);
  const names: string[] = [];
  const phones: string[] = [];
  for (let i = 0; i < items.length; i++) {
    const text = items[i]!.trim();
    if (phoneLike(text)) phones.push(normalisePhone(text));
    const nearPhone = phoneLike(items[i - 1] ?? '') || phoneLike(items[i + 1] ?? '');
    if (nearPhone && looksLikeName(text) && !isAllCaps(text) && !STOPWORDS.has(nameKey(text))) names.push(cleanName(text));
    // Signature pairs: the app's own reader takes lines that start with "Dr"
    // and are followed by a title; harvest the name the same way.
    if (/^dr\b/i.test(text) && looksLikeName(text) && !isAllCaps(text) && !STOPWORDS.has(nameKey(text))) names.push(cleanName(text));
  }
  return { names, phones };
}

interface MappingModule {
  realNameByDoctorId: Record<string, string>;
  idSubstitutions: Record<string, string>;
  aliasBySpelling?: Record<string, string>;
}

async function loadMapping(mappingPath: string): Promise<MappingModule> {
  // Runtime-selected module: the git-ignored mapping exists only on the
  // owner's machine, so a static import would break portable runs.
  return (await import(mappingPath)) as MappingModule;
}

export type DictionaryWithProvenance = Dictionary & { provenance: DictionaryProvenance };

class ExtractionError extends Error {}

/**
 * Without the owner's files (any machine but the owner's) this throws
 * MissingInputsError — the gate cannot run there, as before. With them, the
 * fixture mapping is required too: MissingMappingError, checked before any
 * file is read.
 */
export async function buildDictionary(downloadsDir = defaultDownloadsDir(), mappingPath = defaultMappingPath()): Promise<DictionaryWithProvenance> {
  const paths = OWNER_FILES.map((name) => join(downloadsDir, name));
  const missing = paths.filter((path) => !existsSync(path));
  if (missing.length > 0) throw new MissingInputsError(missing);
  if (!existsSync(mappingPath)) throw new MissingMappingError(mappingPath);

  const rawNames: string[] = [];
  const rawPhones: string[] = [];
  const xlsxNames: string[] = [];
  const pdfNames: string[] = [];
  for (const [index, path] of paths.entries()) {
    const extracted = path.endsWith('.xlsx') ? await extractXlsx(path) : await extractPdf(path);
    // A present owner file that yields nothing is a scan failure, never a
    // silent "clean" (F2/plan-008 rule).
    if (extracted.names.length === 0 && extracted.phones.length === 0) {
      throw new ExtractionError(`no names or phones could be extracted from ${path.split('/').pop()}`);
    }
    if (index === 0) xlsxNames.push(...extracted.names);
    else pdfNames.push(...extracted.names);
    rawNames.push(...extracted.names);
    rawPhones.push(...extracted.phones);
  }

  const mapping = await loadMapping(mappingPath);
  const mappingNames = Object.values(mapping.realNameByDoctorId);
  rawNames.push(...mappingNames, ...Object.keys(mapping.aliasBySpelling ?? {}));
  const oldIds = Object.keys(mapping.idSubstitutions);

  const names = buildNameEntries(rawNames);
  const phones = buildPhoneEntries(rawPhones);
  const ids = buildIdEntries(oldIds);

  // How much the PDF sources add that the XLSX and the mapping do not have
  // (expected: signatures and similar). Counts only, never values.
  // Real names only: the derived surname and "Surname, Given" forms are not extra people.
  const keysOf = (raw: string[]): Set<string> => new Set(buildNameEntries(raw).filter((entry) => !entry.derived).map((entry) => entry.key));
  const xlsxKeys = keysOf(xlsxNames);
  const mappingKeys = keysOf(mappingNames);
  const pdfOnlyNames = [...keysOf(pdfNames)].filter((key) => !xlsxKeys.has(key) && !mappingKeys.has(key)).length;

  return {
    names,
    phones,
    ids,
    provenance: {
      xlsxNames: xlsxNames.length,
      pdfNames: pdfNames.length,
      pdfOnlyNames,
      mappingNames: mappingNames.length,
      phones: phones.length,
      ids: ids.length,
      mappingPresent: true,
    },
  };
}
