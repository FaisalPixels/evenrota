/**
 * Plan 206 step 1.3: the setup parity goldens. A script of setup edits runs
 * here, in Node, through the WEB's own shared operations
 * (apps/web/src/features/setup/ops.ts, import-doctors/apply.ts and model.ts,
 * import/table.ts, state/factory.ts), with ids from a counter (id-1, id-2, …)
 * and a fixed "today". The Apple unit test (EvenrotaTests/SetupParityTests)
 * runs the same script through Swift and the core, and the AppState after
 * every step must be byte-identical to the golden.
 *
 * Invented data only. Writes into apple/EvenrotaTests/Fixtures/ (the
 * unit-test target; never the app bundle):
 *
 *   setup-script.json    the steps, as the Apple test reads them
 *   setup-goldens.json   { today, steps: [{ op, idsUsed, state }] }: `state` is
 *                        JSON.stringify(AppState) after the step, as a string
 *
 *   npx tsx apple/scripts/make-setup-goldens.mts           write them
 *   npx tsx apple/scripts/make-setup-goldens.mts --check   exit 1, naming each file, if any is stale
 *
 * The .xlsx step: Node writes the workbook with ExcelJS; the Apple test writes
 * the same table with its own minimal writer (TestShared/XLSXWriter.swift).
 * Both must read back to the same grid, so the department matches.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import type { Doctor } from '@rota/engine';
import { t } from '../../apps/web/src/i18n';
import * as ops from '../../apps/web/src/features/setup/ops';
import type { DoctorFormInput, OpDeps } from '../../apps/web/src/features/setup/ops';
import { applyDoctorImport } from '../../apps/web/src/features/import-doctors/apply';
import { buildRows, detectColumns, type ImportRow } from '../../apps/web/src/features/import-doctors/model';
import { readPastedText, readTableFile, type Grid } from '../../apps/web/src/import/table';
import { emptyState, newDepartmentRecord } from '../../apps/web/src/state/factory';
import type { AppState, DepartmentRecord } from '../../apps/web/src/state/types';

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, '..', 'EvenrotaTests', 'Fixtures');
const TODAY = '2026-04-15';

type Form = Omit<DoctorFormInput, 'initial'>;
type Patch =
  | { index: number; include: boolean }
  | { index: number; gradeId: string }
  | { index: number; trainingLevel: number | null }
  | { index: number; phone: string }
  | { index: number; unit: string };
type Source =
  | { name: string; text: string }
  | { name: string; sheets: { name: string; rows: string[][] }[] }
  | { paste: string };

type Step =
  | { op: 'createDepartment'; name: string; presetId: 'saudi-scfhs' | 'generic' }
  | { op: 'setDepartmentName'; name: string }
  | { op: 'setWeekendDays'; weekendDays: number[] }
  | { op: 'setTrainingYearStartMonth'; month: number }
  | { op: 'setUnitLabel'; unitLabel: string }
  | { op: 'addGrade'; name: string }
  | { op: 'renameGrade'; gradeId: string; name: string }
  | { op: 'setGradeResident'; gradeId: string; isResident: boolean }
  | { op: 'removeGrade'; gradeId: string }
  | { op: 'reapplyPreset' }
  | { op: 'addUnit' }
  | { op: 'renameUnit'; unitId: string; name: string }
  | { op: 'removeUnit'; unitId: string }
  | { op: 'saveDoctor'; doctorId: string | null; form: Form }
  | { op: 'deleteDoctor'; doctorId: string }
  | { op: 'importDoctors'; source: Source; sheet?: number; headerRow?: boolean; columns?: Partial<Record<'name' | 'grade' | 'level' | 'phone' | 'unit', number | null>>; patches?: Patch[] };

const sessions = (s: Partial<Form['sessions']> = {}): Form['sessions'] => ({
  orWeekdays: [], orDates: [], orCancelled: [], clinics: [], clinicDates: [], clinicCancelled: [], ...s,
});

const form = (f: Partial<Form>): Form => ({
  resident: false, name: '', gradeId: '', unitId: '', phone: '', activeFrom: '', activeTo: '', trainingLevel: '',
  sessions: sessions(), maxCalls: '', maxWeekends: '', blockedWeekdays: [], excludedSlotIds: [], attachments: [], ...f,
});

/** The script: every operation steps 1–3 and the doctor import use, with invented data. */
const SCRIPT: Step[] = [
  { op: 'createDepartment', name: 'Test Surgery', presetId: 'saudi-scfhs' },
  { op: 'setDepartmentName', name: 'جراحة الاختبار ١ ۲' },
  { op: 'setWeekendDays', weekendDays: [0, 6] },
  { op: 'setTrainingYearStartMonth', month: 7 },
  { op: 'setUnitLabel', unitLabel: 'Team' },
  { op: 'addGrade', name: 'Fellow' },
  { op: 'addGrade', name: 'زميل' }, // no Latin slug: a new id
  { op: 'addGrade', name: '   ' }, // blank: nothing
  { op: 'renameGrade', gradeId: 'fellow', name: 'Clinical Fellow' },
  { op: 'setGradeResident', gradeId: 'fellow', isResident: true },
  { op: 'addUnit' },
  { op: 'addUnit' },
  { op: 'addUnit' },
  { op: 'renameUnit', unitId: 'id-3', name: 'Breast' },
  { op: 'renameUnit', unitId: 'id-4', name: 'وحدة ٢' },
  {
    op: 'saveDoctor', doctorId: null,
    form: form({
      name: '  Dr. Test Alpha  ', gradeId: 'consultant', unitId: 'id-3', phone: ' 0500000001 ', activeFrom: '2026-01-01',
      sessions: sessions({ orWeekdays: [0, 2], orDates: ['2026-04-09'], orCancelled: ['2026-04-12'], clinics: [{ weekday: 1, part: 'pm' }, { weekday: 3, part: 'am' }], clinicDates: [{ date: '2026-04-20', part: 'am' }], clinicCancelled: ['2026-04-27'] }),
      maxCalls: '6', maxWeekends: '0', blockedWeekdays: [5], excludedSlotIds: [],
    }),
  },
  {
    op: 'saveDoctor', doctorId: null,
    form: form({ name: 'د. سلمى الاختبار', gradeId: 'assistant-consultant', unitId: 'id-4', phone: '٠٥٠٠٠٠٠٠٠٢', sessions: sessions({ orWeekdays: [4] }) }),
  },
  { op: 'saveDoctor', doctorId: null, form: form({ name: '', gradeId: 'consultant' }) }, // refused: name required
  { op: 'saveDoctor', doctorId: null, form: form({ name: 'Test Nobody', gradeId: '' }) }, // refused: Grade required
  {
    op: 'saveDoctor', doctorId: null,
    form: form({
      resident: true, name: 'Test Beta', gradeId: 'junior', unitId: 'id-3', phone: '۰۵۰۰۰۰۰۰۰۳', trainingLevel: '2',
      sessions: sessions({ clinics: [{ weekday: 6, part: 'am' }] }),
      attachments: [
        { consultantId: 'id-6', from: '2026-04-01', to: '2026-04-30' },
        { consultantId: 'id-7', from: '2026-05-01', to: '2026-06-30' },
        { consultantId: '', from: '2026-07-01', to: '2026-07-31' }, // incomplete: dropped
      ],
    }),
  },
  {
    op: 'saveDoctor', doctorId: null,
    form: form({ resident: true, name: 'Test Gamma', gradeId: 'fellow', trainingLevel: '', attachments: [{ consultantId: 'id-6', from: '2026-04-01', to: '2026-06-30' }] }),
  },
  // Re-edit the consultant: every optional field emptied (gate a).
  {
    op: 'saveDoctor', doctorId: 'id-6',
    form: form({ name: 'Test Alpha', gradeId: 'consultant', unitId: '', phone: '', activeFrom: '', sessions: sessions(), maxCalls: '', maxWeekends: '', blockedWeekdays: [] }),
  },
  // Re-edit the resident: Training Level blank, Attachments removed.
  { op: 'saveDoctor', doctorId: 'id-8', form: form({ resident: true, name: 'Test Beta', gradeId: 'junior', unitId: 'id-3', phone: '۰۵۰۰۰۰۰۰۰۳', trainingLevel: '', attachments: [] }) },
  { op: 'removeUnit', unitId: 'id-3' },
  { op: 'removeGrade', gradeId: 'id-2' }, // unused: removed
  { op: 'removeGrade', gradeId: 'fellow' }, // used by Test Gamma: kept
  { op: 'deleteDoctor', doctorId: 'id-6' }, // the consultant Test Gamma is attached to: the Attachment goes too
  {
    op: 'importDoctors',
    source: { name: 'invented-doctors.csv', text: 'Name,Grade,Level,Mobile,Unit\nDr Test Delta,Consultant,,0500000004,Unit New\nTest Epsilon,R2,,٠٥٠٠٠٠٠٠٠٥,unit  new\nسارة الاختبار,Junior Resident,R۳,۰۵۰۰۰۰۰۰۰۶,وحدة ٢\nTest Beta,Junior,,,\nTest Zeta,Registrar,,,Unit 1\n' },
    patches: [{ index: 4, gradeId: 'assistant-consultant' }, { index: 1, gradeId: 'junior' }, { index: 4, unit: '' }],
  },
  {
    op: 'importDoctors',
    source: {
      name: 'invented-doctors.xlsx',
      sheets: [
        { name: 'Notes', rows: [['Invented list for a test']] },
        { name: 'Doctors', rows: [['Doctor', 'Grade', 'Phone', 'Team'], ['Test Eta', 'Senior Resident', '0500000007', 'Breast'], ['Test Theta', 'PGY 4', '0500000008', ''], ['محمد الاختبار', 'Consultant', '٠٥٠٠٠٠٠٠٠٩', 'وحدة ١']] },
      ],
    },
    sheet: 1,
    patches: [{ index: 1, trainingLevel: 4 }, { index: 1, phone: ' 0500000010 ' }, { index: 2, include: false }],
  },
  { op: 'importDoctors', source: { paste: 'Test Iota\tAttending\nTest Kappa\tConsultant\n' }, headerRow: false, columns: { grade: 1 } },
  { op: 'reapplyPreset' },
  { op: 'setUnitLabel', unitLabel: 'Subspecialty' },
];

// ── Running the script through the web's operations ─────────────────────

let counter = 0;
const deps: OpDeps = { newId: () => `id-${++counter}`, today: () => TODAY };

/** The web store's updateRecord(). */
function updateRecord(state: AppState, update: (r: DepartmentRecord) => DepartmentRecord): AppState {
  return { ...state, departments: state.departments.map((r) => (r.department.id === state.activeDepartmentId ? update(r) : r)) };
}
const active = (state: AppState): DepartmentRecord => state.departments.find((r) => r.department.id === state.activeDepartmentId)!;

/** The import dialog's row edits (ImportDoctorsDialog.tsx). */
function patchRow(rows: ImportRow[], patch: Patch, dept: DepartmentRecord['department']): ImportRow[] {
  const noGrade = t('importDoctors.problem.noGrade');
  return rows.map((row, i) => {
    if (i !== patch.index) return row;
    if ('include' in patch) return { ...row, include: patch.include };
    if ('gradeId' in patch) {
      const gradeId = patch.gradeId || undefined;
      return {
        ...row,
        gradeId,
        gradeConfidence: gradeId ? 'high' : undefined,
        problems: gradeId ? row.problems.filter((p) => p !== noGrade) : [...new Set([...row.problems, noGrade])],
      };
    }
    if ('trainingLevel' in patch) return { ...row, trainingLevel: patch.trainingLevel ?? undefined };
    if ('phone' in patch) return { ...row, phone: patch.phone.trim() || undefined };
    const existing = dept.units.find((unit) => unit.id === patch.unit);
    return existing ? { ...row, unitId: existing.id, unitName: existing.name } : { ...row, unitId: undefined, unitName: patch.unit || undefined };
  });
}

async function xlsxBytes(sheets: { name: string; rows: string[][] }[]): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  for (const sheet of sheets) workbook.addWorksheet(sheet.name).addRows(sheet.rows);
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

async function grid(source: Source, sheet: number): Promise<Grid> {
  if ('paste' in source) return readPastedText(source.paste);
  const bytes = 'text' in source ? new TextEncoder().encode(source.text) : await xlsxBytes(source.sheets);
  const sheets = await readTableFile(new File([bytes], source.name));
  return sheets[sheet]!.grid;
}

async function apply(state: AppState, step: Step): Promise<AppState> {
  switch (step.op) {
    case 'createDepartment': {
      // newDepartmentRecord() reads crypto.randomUUID(): lend it the counter.
      const real = globalThis.crypto.randomUUID.bind(globalThis.crypto);
      Object.defineProperty(globalThis.crypto, 'randomUUID', { value: () => deps.newId(), configurable: true, writable: true });
      try {
        const record = newDepartmentRecord(step.name, step.presetId);
        return { ...state, departments: [...state.departments, record], activeDepartmentId: record.department.id };
      } finally {
        Object.defineProperty(globalThis.crypto, 'randomUUID', { value: real, configurable: true, writable: true });
      }
    }
    case 'setDepartmentName': return updateRecord(state, (r) => ops.setDepartmentName(r, { name: step.name }, deps));
    case 'setWeekendDays': return updateRecord(state, (r) => ops.setWeekendDays(r, { weekendDays: step.weekendDays as never }, deps));
    case 'setTrainingYearStartMonth': return updateRecord(state, (r) => ops.setTrainingYearStartMonth(r, { month: step.month }, deps));
    case 'setUnitLabel': return updateRecord(state, (r) => ops.setUnitLabel(r, { unitLabel: step.unitLabel as never }, deps));
    case 'addGrade': return updateRecord(state, (r) => ops.addGrade(r, { name: step.name }, deps));
    case 'renameGrade': return updateRecord(state, (r) => ops.renameGrade(r, { gradeId: step.gradeId, name: step.name }, deps));
    case 'setGradeResident': return updateRecord(state, (r) => ops.setGradeResident(r, { gradeId: step.gradeId, isResident: step.isResident }, deps));
    case 'removeGrade': return updateRecord(state, (r) => ops.removeGrade(r, { gradeId: step.gradeId }, deps));
    case 'reapplyPreset': return updateRecord(state, (r) => ops.reapplyPreset(r, {}, deps));
    case 'addUnit': return updateRecord(state, (r) => ops.addUnit(r, {}, deps));
    case 'renameUnit': return updateRecord(state, (r) => ops.renameUnit(r, { unitId: step.unitId, name: step.name }, deps));
    case 'removeUnit': return updateRecord(state, (r) => ops.removeUnit(r, { unitId: step.unitId }, deps));
    case 'deleteDoctor': return updateRecord(state, (r) => ops.deleteDoctor(r, { doctorId: step.doctorId }, deps));
    case 'saveDoctor': {
      // DoctorForm's save, then PeopleStep's upsertDoctor or ResidentsStep's upsertResident.
      const initial: Doctor | null = step.doctorId ? active(state).department.doctors.find((d) => d.id === step.doctorId)! : null;
      const result = ops.doctorFromForm({ ...step.form, initial }, deps);
      if (!result.ok) return state;
      return updateRecord(state, (r) =>
        step.form.resident
          ? ops.upsertResident(r, { doctor: result.doctor, attachments: result.attachments }, deps)
          : ops.upsertDoctor(r, { doctor: result.doctor }, deps),
      );
    }
    case 'importDoctors': {
      // The dialog: read, detect the columns, review (with the Scheduler's edits), Confirm.
      const table = await grid(step.source, step.sheet ?? 0);
      const detected = detectColumns(table[0] ?? []);
      const columns = { ...detected };
      for (const [field, value] of Object.entries(step.columns ?? {})) {
        (columns as Record<string, unknown>)[field] = value ?? undefined;
      }
      const headerRow = step.headerRow ?? detected.headerRow;
      const dept = active(state).department;
      let rows = buildRows(table, { ...columns, headerRow }, dept);
      for (const patch of step.patches ?? []) rows = patchRow(rows, patch, dept);
      return updateRecord(state, (r) => applyDoctorImport(r, rows, deps));
    }
  }
}

async function goldens(): Promise<Map<string, string>> {
  counter = 0;
  let state = emptyState();
  const steps: { op: string; idsUsed: number; state: string }[] = [];
  for (const step of SCRIPT) {
    state = await apply(state, step);
    steps.push({ op: step.op, idsUsed: counter, state: JSON.stringify(state) });
  }
  return new Map([
    ['setup-script.json', JSON.stringify({ today: TODAY, steps: SCRIPT }, null, 2) + '\n'],
    ['setup-goldens.json', JSON.stringify({ today: TODAY, steps }, null, 1) + '\n'],
  ]);
}

const files = await goldens();
if (process.argv[2] === '--check') {
  const stale = [...files].filter(([name, text]) => {
    try {
      return readFileSync(join(fixtures, name), 'utf8') !== text;
    } catch {
      return true;
    }
  });
  if (stale.length > 0) {
    console.error(`make-setup-goldens --check: these files are stale (run npx tsx apple/scripts/make-setup-goldens.mts):\n${stale.map(([s]) => `  apple/EvenrotaTests/Fixtures/${s}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`make-setup-goldens --check: ${files.size} files in apple/EvenrotaTests/Fixtures are current.`);
} else {
  for (const [name, text] of files) writeFileSync(join(fixtures, name), text);
  const final = JSON.parse([...files.values()][1]!).steps.at(-1);
  console.log(`make-setup-goldens: wrote ${files.size} files (${SCRIPT.length} steps, ${final.idsUsed} ids)`);
}
