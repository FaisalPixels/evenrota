/**
 * Plan 207 step 5: the rota-import parity goldens. The script side runs here,
 * in Node, through the CORE's own kinds (apple/core/setup.ts runSetup,
 * apple/core/import.ts runImport) — the same functions the Apple test calls
 * through Swift — with ids from a counter (id-1, id-2, …), a fixed TODAY and
 * a fixed NOW. The Apple unit test (EvenrotaTests/ImportParityTests) runs
 * the same script through Swift and the core, and the AppState after every
 * step must be byte-identical to the golden, with the same ids used and the
 * same pinned results.
 *
 * The script covers, with invented data:
 * - an Excel month (ExcelJS-built in Node; the Apple side writes the same
 *   table with TestShared/XLSXWriter): April dates with marker cells (one
 *   warning per file), an unreadable date cell, a spill row, a minority May
 *   month (split into its own review), a "Team" caption over the Units table
 *   whose header uses the department's own Grade names (Attending, the 206i
 *   round-trip shape), and a contacts block that fills one linked phone and
 *   keeps another with its warning (206i finding 7);
 * - the makeRotaPdf PDF month with its continuation page (bytes base64 in
 *   the script JSON — text, invented, so the binary policy is untouched),
 *   read with the department's Grades;
 * - a department holding "Unit Old" and "وحدة ١" first (via the doctor
 *   import), imported with "UNIT  old" and "وحدة ۱" — one Unit each, the R2
 *   proof — plus existing doctors linked by name across Grades (the
 *   consultant hint maps to the Attending grade), a close spelling merged,
 *   one Units spelling mapped, one attachment end edited, and the Junior
 *   Ward count raised to its observed two;
 * - applyRotaImport covering months with and without a revisionDate (the
 *   injected clock), then the same plan again: every month kept, the record
 *   unchanged. The goldens pin the warnings arrays and idsUsed.
 *
 * Writes into apple/EvenrotaTests/Fixtures/ (the unit-test target; never the
 * app bundle):
 *
 *   import-pdf-smoke.json   the step 1 smoke fixture (kept)
 *   import-script.json      { today, now, pdf (base64), steps }
 *   import-goldens.json    { today, now, steps: [{ op, idsUsed, state, result? }] }
 *
 *   npx tsx apple/scripts/make-import-goldens.mts           write them
 *   npx tsx apple/scripts/make-import-goldens.mts --check   exit 1, naming each file, if any is stale
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, rgb } from 'pdf-lib';
import ExcelJS from 'exceljs';
import * as legacyPdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { t } from '../../apps/web/src/i18n';
import { readRotaPdf, type PdfjsModule } from '../../apps/web/src/import/rota/pdf';
import { makeRotaPdf } from '../../apps/web/e2e/fixtures/make-rota-pdf';
import { runSetup } from '../core/setup';
import { runImport } from '../core/import';
import type { AppState } from '../../apps/web/src/state/types';
import { emptyState } from '../../apps/web/src/state/factory';

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, '..', 'EvenrotaTests', 'Fixtures');
const TODAY = '2026-05-20';
const NOW = '2026-05-20T09:30:00.000Z';

const legacy = legacyPdfjs as unknown as PdfjsModule;

/** A one-page PDF with no text at all: the scan the core must refuse. */
async function makeScannedPdf(): Promise<Uint8Array<ArrayBuffer>> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([842, 595]);
  page.drawRectangle({ x: 10, y: 10, width: 800, height: 500, color: rgb(0.9, 0.9, 0.9) });
  return new Uint8Array(await doc.save());
}

/**
 * pdf-lib stamps CreationDate/ModDate with the current second, so raw
 * generator bytes differ run to run and `--check` could never pass. The
 * table content is untouched; both dates are pinned to one invented instant
 * and the file is re-saved, which is otherwise byte-stable.
 */
const PINNED_DATE = new Date('2026-02-03T04:05:06Z');

async function pinnedBytes(raw: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const doc = await PDFDocument.load(raw);
  doc.setCreationDate(PINNED_DATE);
  doc.setModificationDate(PINNED_DATE);
  return new Uint8Array(await doc.save());
}

/**
 * April dates with markers, an unreadable cell and a May minority (split
 * into its own review): nine April rows beat eight May rows, so April is
 * the majority month. The consultant column holds one name (linked), the
 * Senior column holds the other (linked with its phone kept), and the
 * contacts block fills the first phone. A close spelling waits to be merged.
 */
function aprilSheet(): string[][] {
  const grid: string[][] = [
    ['Date', 'Day', 'Consultant', 'Senior', 'Jonior ward', '', 'NAME', 'MOBILE'],
    ['1-Apr-26', 'Wednesday', 'Dahban', 'Hatal', 'Fawwaz', '', 'CONSULTANT', ''],
    ['2-Apr-26', 'Thursday', 'Dahban', 'Hatal', 'Zumar', '', 'Dr. Dahban', '0500000002'],
    ['3-Apr-26', 'Friday', 'Dahban', 'OFF', 'Fawwaz', '', 'Senior Resident', ''],
    ['4-Apr-26', 'Saturday', 'Dahban', 'Hatal', 'لا يوجد', '', 'Dr. Qabbas', '0500000099'],
    ['5-Apr-26', 'Sunday', 'Dahban', 'Hatal', '-', '', '', ''],
    ['someday', 'Monday', 'Dahban', 'Hatal', 'Fawwaz', '', '', ''],
    ['7-Apr-26', 'Tuesday', 'Dahban', 'Hatal', 'Fawwaz / Zumar', '', '', ''],
    ['8-Apr-26', 'Wednesday', 'Dahban', 'Qabbas', 'Zumar', '', '', ''],
    ['9-Apr-26', 'Thursday', 'Dahban', 'Hatal', 'Fawaz', '', '', ''],
    ['10-Apr-26', 'Friday', 'Dahban', 'Qabbas', 'Zumar', '', '', ''],
    ['1-May-26', 'Friday', 'Dahban', 'Hatal', 'Fawwaz', '', '', ''],
    ['2-May-26', 'Saturday', 'Dahban', 'Qabbas', 'Zumar', '', '', ''],
    ['3-May-26', 'Sunday', 'Dahban', 'Hatal', 'Fawwaz', '', '', ''],
    ['4-May-26', 'Monday', 'Dahban', 'Qabbas', 'Zumar', '', '', ''],
    ['5-May-26', 'Tuesday', 'Dahban', 'Hatal', 'Fawwaz', '', '', ''],
    ['6-May-26', 'Wednesday', 'Dahban', 'Qabbas', 'Zumar', '', '', ''],
    ['7-May-26', 'Thursday', 'Dahban', 'Hatal', 'Fawwaz', '', '', ''],
    ['8-May-26', 'Friday', 'Dahban', 'Qabbas', 'Zumar', '', '', ''],
    [],
    ['Team', '', '', '', '', '', '', ''],
    ['Units distribution', '', '', '', '', '', '', ''],
    ['Units', 'Attending', 'Senior Resident', 'Junior Resident', '', '', '', '', '', ''],
    ['UNIT  old', 'Dahban', '', 'Fawwaz', '', '', '', '', '', ''],
    ['وحدة ۱', 'Qabbas', 'Hatal', 'Zumar', '', '', '', '', '', ''],
    ['Unit New', 'Dahban', '', 'Talal', '', '', '', '', '', ''],
  ];
  return grid;
}

/** A small August sheet with one September spill row. */
function augustSheet(): string[][] {
  return [
    ['Date', 'Day', 'Consultant', 'Senior', 'Jonior ward'],
    ['1-Aug-26', 'Saturday', 'Dahban', 'Hatal', 'Fawwaz'],
    ['2-Aug-26', 'Sunday', 'Dahban', 'Hatal', 'Zumar'],
    ['3-Aug-26', 'Monday', 'Dahban', 'Hatal', 'Fawwaz'],
    ['1-Sep-26', 'Tuesday', 'Dahban', 'Hatal', 'Zumar'],
  ];
}

type Step =
  | { op: 'createDepartment'; name: string; presetId: 'generic' }
  | { op: 'setUnitLabel'; unitLabel: string }
  | { op: 'addGrade'; name: string }
  | { op: 'importDoctors'; paste: string }
  | { op: 'readExcel'; sheets: { name: string; rows: string[][] }[]; fileName: string }
  | { op: 'readPdf' }
  | { op: 'reviewInit' }
  | { op: 'reviewHelpers' }
  | { op: 'editReview'; edits: ReviewEdits }
  | { op: 'reviewHelpersEdited' }
  | { op: 'buildPlan' }
  | { op: 'applyAll' }
  | { op: 'applyKept' };

/** The Scheduler's review edits, as static JSON both sides apply identically. */
interface ReviewEdits {
  /** Slot headers switched to list mode before the people are recollected. */
  nameModes: { header: string; mode: 'list' }[];
  /** Slot headers given an explicit Grade (the Check badge's fix). */
  slotGrades: { header: string; gradeId: string }[];
  /** Person keys given an explicit Grade. */
  personGrades: { key: string; gradeId: string }[];
  /** A suggested person merged into its keeper. */
  merge: { from: string; into: string };
  /** A Units-table spelling mapped to its person. */
  mapUnit: { key: string; to: string };
  /** An attachment end changed from its default. */
  attachmentEnd: { residentKey: string; consultantKey: string; from: string; end: string };
  /** A Slot's reviewed staffing raised to its observed team. */
  counts: { header: string; weekdayCount: string }[];
}

const EDITS: ReviewEdits = {
  nameModes: [{ header: 'Jonior ward', mode: 'list' }],
  slotGrades: [{ header: 'Consultant', gradeId: 'attending' }],
  personGrades: [
    { key: 'consultant:dahban', gradeId: 'attending' },
    // The June continuation grades Qabbas as a consultant: a separate
    // person from the Senior Resident Qabbas the April sheet links.
    { key: 'consultant:qabbas', gradeId: 'attending' },
    { key: 'consultant:adnan', gradeId: 'attending' },
    { key: 'consultant:bilal', gradeId: 'attending' },
    { key: 'consultant:caron', gradeId: 'attending' },
    { key: 'consultant:dalia', gradeId: 'attending' },
    { key: 'consultant:ehsan', gradeId: 'attending' },
    { key: 'consultant:testar', gradeId: 'attending' },
    { key: 'assistant:ghalib', gradeId: 'assistant-consultant' },
    { key: 'assistant:huda', gradeId: 'assistant-consultant' },
    { key: 'assistant:iqbal', gradeId: 'assistant-consultant' },
    { key: 'assistant:jaleela', gradeId: 'assistant-consultant' },
    { key: 'assistant:kamla', gradeId: 'assistant-consultant' },
    { key: 'assistant:dddd', gradeId: 'assistant-consultant' },
    { key: 'assistant:eeee', gradeId: 'assistant-consultant' },
    { key: 'assistant:ffff', gradeId: 'assistant-consultant' },
    { key: 'assistant:gggg', gradeId: 'assistant-consultant' },
    { key: 'assistant:hhhh', gradeId: 'assistant-consultant' },
  ],
  merge: { from: 'junior:fawaz', into: 'junior:fawwaz' },
  mapUnit: { key: 'junior:talal', to: 'junior:fawwaz' },
  attachmentEnd: { residentKey: 'junior:fawwaz', consultantKey: 'consultant:dahban', from: '2026-04-01', end: '2026-06-30' },
  counts: [{ header: 'Jonior ward', weekdayCount: '2' }],
};

const DOCTORS_PASTE = 'Name\tGrade\tPhone\tTeam\nDahban\tAttending\t\tUnit Old\nQabbas\tSenior Resident\t0500000001\tوحدة ١\n';

async function smokeFiles(pdf: Uint8Array<ArrayBuffer>): Promise<Map<string, string>> {
  const rotas = await readRotaPdf(new File([pdf], 'june-2026.pdf', { type: 'application/pdf' }), legacy);
  const scannedPdf = await pinnedBytes(await makeScannedPdf());
  const smoke = {
    name: 'june-2026.pdf',
    pdf: Buffer.from(pdf).toString('base64'),
    golden: JSON.stringify(rotas),
    scannedName: 'scan.pdf',
    scannedPdf: Buffer.from(scannedPdf).toString('base64'),
    scannedMessage: t('importRota.scannedPdf'),
  };
  return new Map([['import-pdf-smoke.json', JSON.stringify(smoke, null, 1) + '\n']]);
}

const SCRIPT: Step[] = [
  { op: 'createDepartment', name: 'Import Golden Dept', presetId: 'generic' },
  { op: 'setUnitLabel', unitLabel: 'Team' },
  { op: 'addGrade', name: 'Assistant Consultant' },
  { op: 'importDoctors', paste: DOCTORS_PASTE },
  { op: 'readExcel', sheets: [{ name: 'April', rows: aprilSheet() }, { name: 'August', rows: augustSheet() }], fileName: 'april.xlsx' },
  { op: 'readPdf' },
  { op: 'reviewInit' },
  { op: 'reviewHelpers' },
  { op: 'editReview', edits: EDITS },
  { op: 'reviewHelpersEdited' },
  { op: 'buildPlan' },
  { op: 'applyAll' },
  { op: 'applyKept' },
];

/** Counter ids id-1, id-2, … shared by the setup and import kinds, as Swift's SequenceIds are. */
let counter = 0;
const pool = Array.from({ length: 500 }, (_, i) => `id-${i + 1}`);
let offset = 0;

async function setup<T>(kind: string, payload: Record<string, unknown>): Promise<T> {
  const reply = await runSetup(kind as never, { ...payload, deps: { ids: pool.slice(offset, offset + 60), today: TODAY } });
  offset += reply.idsUsed;
  counter += reply.idsUsed;
  return reply.value as T;
}

async function read<T>(kind: string, payload: Record<string, unknown>): Promise<{ value: T; idsUsed: number }> {
  const reply = await runImport(kind as never, { ...payload, deps: { ids: pool.slice(offset, offset + 60), now: NOW } });
  offset += reply.idsUsed;
  counter += reply.idsUsed;
  return { value: reply.value as T, idsUsed: reply.idsUsed };
}

async function xlsxBytes(sheets: { name: string; rows: string[][] }[]): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  for (const sheet of sheets) workbook.addWorksheet(sheet.name).addRows(sheet.rows);
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

interface GoldenStep {
  op: string;
  idsUsed: number;
  state: string;
  result?: unknown;
}

async function scriptFiles(pdfBase64: string): Promise<Map<string, string>> {
  counter = 0;
  offset = 0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  // The same complete initial AppState as DocumentSession.emptyState and
  // make-setup-goldens, including the schema and backup metadata.
  let state: any = emptyState();
  let departmentId = '';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const active = (): any => state.departments.find((r: any) => r.department.id === state.activeDepartmentId);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const department = (): any => active().department;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let excelFiles: any[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let pdfFiles: any[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let review: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let edited: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let plan: any = null;
  const steps: GoldenStep[] = [];

  const snap = (): void => {
    // The core (like the persisted document) holds JSON text: normalise the
    // oracle to the stored form, as make-setup-goldens does.
    state = JSON.parse(JSON.stringify(state)) as AppState;
  };
  const record = (op: string, result?: unknown): void => {
    snap();
    steps.push({ op, idsUsed: counter, state: JSON.stringify(state), ...(result === undefined ? {} : { result }) });
  };

  for (const step of SCRIPT) {
    switch (step.op) {
      case 'createDepartment': {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const made = await setup<any>('newDepartmentRecord', { name: step.name, presetId: step.presetId });
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        state = await setup<any>('addDepartment', { state, record: made });
        departmentId = state.activeDepartmentId;
        record(step.op);
        break;
      }
      case 'setUnitLabel':
        state = await setup<AppState>('setUnitLabel', { state, departmentId, input: { unitLabel: step.unitLabel } });
        record(step.op);
        break;
      case 'addGrade':
        state = await setup<AppState>('addGrade', { state, departmentId, input: { name: step.name } });
        record(step.op);
        break;
      case 'importDoctors': {
        const grid = await setup<string[][]>('readPastedText', { text: step.paste });
        const detected = await setup<{ headerRow: boolean; name?: number; grade?: number; level?: number; phone?: number; unit?: number }>('detectColumns', {
          header: grid[0] ?? [],
        });
        const rows = await setup<unknown[]>('buildRows', {
          state,
          departmentId,
          grid,
          columns: { ...detected, headerRow: true, name: 0, grade: 1, phone: 2, unit: 3 },
        });
        state = await setup<AppState>('applyDoctorImport', { state, departmentId, input: { rows } });
        record(step.op);
        break;
      }
      case 'readExcel': {
        const bytes = await xlsxBytes(step.sheets);
        const sheets = await setup<{ grid: string[][]; sheetName?: string }[]>('readTableFile', {
          name: step.fileName,
          bytes: Buffer.from(bytes).toString('base64'),
        });
        const grids = sheets.map((sheet) => sheet.grid);
        const decided = await read<{ files: unknown[]; errors: unknown[] }>('rotaFilesInit', {
          sources: [
            {
              kind: 'workbook',
              fileName: step.fileName,
              sheets: step.sheets.map((sheet, i) => ({ sheetName: sheet.name, grid: grids[i]! })),
            },
          ],
          department: department(),
          existingMonths: [],
        });
        excelFiles = decided.value.files;
        record(step.op, { grids, files: decided.value.files, errors: decided.value.errors });
        break;
      }
      case 'readPdf': {
        const grades = department().grades;
        const rotas = await read<unknown>('readRotaPdf', { name: 'june-2026.pdf', bytes: pdfBase64, grades });
        const decided = await read<{ files: unknown[]; errors: unknown[] }>('rotaFilesInit', {
          sources: [{ kind: 'pdf', fileName: 'june-2026.pdf', rotas: rotas.value }],
          department: department(),
          existingMonths: ['2026-04', '2026-05', '2026-08'],
        });
        pdfFiles = decided.value.files;
        record(step.op, { rotas: rotas.value, files: decided.value.files, errors: decided.value.errors });
        break;
      }
      case 'reviewInit': {
        review = await read<unknown>('reviewInit', {
          files: [...excelFiles, ...pdfFiles],
          department: department(),
          presetId: 'generic',
        });
        record(step.op, { review: review.value });
        review = review.value;
        break;
      }
      case 'reviewHelpers': {
        const helpers = await read<unknown>('reviewHelpers', { state: review, department: department(), presetId: 'generic' });
        record(step.op, { helpers: helpers.value });
        break;
      }
      case 'editReview': {
        const { edits } = step;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const listed: any = {
          ...review,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          slotChoices: (review.slotChoices as any[]).map((slot) => ({
            ...slot,
            ...(edits.nameModes.some((m) => m.header === slot.header) ? { nameMode: 'list' } : {}),
            ...(edits.counts.find((c) => c.header === slot.header)
              ? { weekdayCount: edits.counts.find((c) => c.header === slot.header)!.weekdayCount }
              : {}),
            ...(() => {
              const grade = edits.slotGrades.find((g) => g.header === slot.header);
              return grade ? { gradeId: grade.gradeId } : {};
            })(),
          })),
        };
        const recollected = await read<{ people: unknown[] }>('reviewHelpers', { state: listed, department: department(), presetId: 'generic' });
        edited = {
          ...listed,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          people: (recollected.value.people as any[]).map((person) => {
            const grade = edits.personGrades.find((g) => g.key === person.key);
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const p = person as any;
            return { ...p, ...(p.key === edits.merge.from ? { mergedIntoKey: edits.merge.into } : {}), ...(grade ? { gradeId: grade.gradeId } : {}) };
          }),
          unitNameMap: { ...listed.unitNameMap, [edits.mapUnit.key]: edits.mapUnit.to },
          attachmentEnds: {
            ...listed.attachmentEnds,
            [`${edits.attachmentEnd.residentKey}|${edits.attachmentEnd.consultantKey}|${edits.attachmentEnd.from}`]: edits.attachmentEnd.end,
          },
        };
        record(step.op, { review: edited });
        break;
      }
      case 'reviewHelpersEdited': {
        const helpers = await read<unknown>('reviewHelpers', { state: edited, department: department(), presetId: 'generic' });
        record(step.op, { helpers: helpers.value });
        break;
      }
      case 'buildPlan': {
        plan = (await read<unknown>('buildPlan', { state, departmentId, review: edited })).value;
        record(step.op, { plan });
        break;
      }
      case 'applyAll': {
        const applied = await read<{ state: AppState; warnings: string[] }>('applyRotaImport', {
          state,
          departmentId,
          plan,
          warnings: [],
        });
        state = applied.value.state;
        record(step.op, { warnings: applied.value.warnings });
        break;
      }
      case 'applyKept': {
        const applied = await read<{ state: AppState; warnings: string[] }>('applyRotaImport', {
          state,
          departmentId,
          plan,
          warnings: [],
        });
        state = applied.value.state;
        record(step.op, { warnings: applied.value.warnings });
        break;
      }
    }
  }
  return new Map([
    ['import-script.json', JSON.stringify({ today: TODAY, now: NOW, pdf: pdfBase64, steps: SCRIPT }, null, 1) + '\n'],
    ['import-goldens.json', JSON.stringify({ today: TODAY, now: NOW, steps }, null, 1) + '\n'],
  ]);
}

const continued = await pinnedBytes(await makeRotaPdf({ continuation: true }));
const files = new Map([...(await smokeFiles(await pinnedBytes(await makeRotaPdf()))), ...(await scriptFiles(Buffer.from(continued).toString('base64')))]);
if (process.argv[2] === '--check') {
  const stale = [...files].filter(([name, text]) => {
    try {
      return readFileSync(join(fixtures, name), 'utf8') !== text;
    } catch {
      return true;
    }
  });
  if (stale.length > 0) {
    console.error(`make-import-goldens --check: these files are stale (run npx tsx apple/scripts/make-import-goldens.mts):\n${stale.map(([s]) => `  apple/EvenrotaTests/Fixtures/${s}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`make-import-goldens --check: ${files.size} files in apple/EvenrotaTests/Fixtures are current.`);
} else {
  for (const [name, text] of files) writeFileSync(join(fixtures, name), text);
  console.log(`make-import-goldens: wrote ${files.size} files`);
}
