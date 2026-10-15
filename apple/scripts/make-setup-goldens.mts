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
import { checkDepartment, validateRota } from '@rota/engine';
import type { Call, Doctor, MonthKey, Slot } from '@rota/engine';
import { t } from '../../apps/web/src/i18n';
import * as ops from '../../apps/web/src/features/setup/ops';
import type { DoctorFormInput, OpDeps, OpeningTotalField, SlotFormInput } from '../../apps/web/src/features/setup/ops';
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
  | { op: 'setSessionHours'; key: ops.SessionHoursKey; raw: string }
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
  | { op: 'importDoctors'; source: Source; sheet?: number; headerRow?: boolean; columns?: Partial<Record<'name' | 'grade' | 'level' | 'phone' | 'unit', number | null>>; patches?: Patch[] }
  | { op: 'addTemplateSlots'; templateId: string }
  | { op: 'saveSlot'; slotId: string | null; form: SlotForm }
  | { op: 'moveSlot'; index: number; delta: -1 | 1 }
  | { op: 'upsertSlot'; slot: Slot }
  | { op: 'removeSlot'; slotId: string }
  | { op: 'setAcademicDayEnabled'; on: boolean }
  | { op: 'patchAcademicDay'; change: Record<string, unknown> }
  | { op: 'setAcademicGradeReleased'; gradeId: string; on: boolean }
  | { op: 'addAcademicDoctor'; list: 'alsoReleased' | 'notReleased'; doctorId: string }
  | { op: 'removeAcademicDoctor'; list: 'alsoReleased' | 'notReleased'; doctorId: string }
  | { op: 'patchRule'; id: string; change: Record<string, unknown> }
  | { op: 'setRuleGradeLimit'; rule: 'maxCallsPerMonth' | 'maxWeekendsPerMonth'; gradeId: string; value: number | null }
  | { op: 'setTrainingLevelLimit'; key: string; value: number | null }
  | { op: 'setClinicPostCallPart'; part: 'am' | 'pm'; on: boolean }
  | { op: 'resetRulesToPreset' }
  | { op: 'ensureFirstMonth' }
  | { op: 'setFirstMonth'; month: string | null }
  | { op: 'setOpeningCell'; date: string; slotId: string; doctorId: string; replaceDoctorId?: string; mode?: 'add' }
  | { op: 'setOpeningTotal'; doctorId: string; field: OpeningTotalField; raw: string }
  | { op: 'setHolidayWorked'; holidayName: string; doctorId: string; on: boolean }
  | { op: 'skipOpeningBalance' }
  | { op: 'completeSetup' }
  | { op: 'seedMonth'; month: string; draft: Call[]; pinned: Call[]; revisions: { calls: Call[]; changes: never[] }[]; pendingKinds: Record<string, 'swap' | 'cover'> };

const sessions = (s: Partial<Form['sessions']> = {}): Form['sessions'] => ({
  orWeekdays: [], orDates: [], orCancelled: [], clinics: [], clinicDates: [], clinicCancelled: [], ...s,
});

const form = (f: Partial<Form>): Form => ({
  resident: false, name: '', gradeId: '', unitId: '', phone: '', activeFrom: '', activeTo: '', trainingLevel: '',
  sessions: sessions(), maxCalls: '', maxWeekends: '', blockedWeekdays: [], excludedSlotIds: [], attachments: [], ...f,
});

type SlotForm = Omit<SlotFormInput, 'initial' | 'otherSlots'>;

const slotHours = (start: string, hours: string) => ({ start, hours });

const slotForm = (f: Partial<SlotForm>): SlotForm => ({
  name: '', gradeIds: [], weekdayHours: slotHours('07:00', '24'),
  weekendDifferent: false, weekendHours: slotHours('07:00', '24'),
  holidayDifferent: false, holidayHours: slotHours('07:00', '24'),
  runsOn: [0, 1, 2, 3, 4, 5, 6], balanceGroup: '', weekendBlock: false, nightFloat: false,
  blockLength: '', restDaysBefore: '0', restDaysAfter: '2', releasedFromDayWork: true, countsAsCall: true, ...f,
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
  // The three 206y step-1 paths plan 206's script never reaches: a duplicate
  // inside one file in both languages (the later row unticked), a resident
  // with a Training Level re-saved as a non-resident (the key absent from
  // the JSON), and addUnit after deleting "Unit 2" of three.
  {
    op: 'importDoctors',
    source: { name: 'invented-dupes.csv', text: 'Name,Grade\nA. Kareem,Consultant\nA Kareem,Consultant\nأحمد ١,Consultant\nأحمد ۱,Consultant\n' },
  },
  {
    op: 'saveDoctor', doctorId: null,
    form: form({ resident: true, name: 'Test Lambda', gradeId: 'junior', trainingLevel: '3' }),
  },
  {
    op: 'saveDoctor', doctorId: 'id-21',
    form: form({ name: 'Test Lambda', gradeId: 'consultant' }), // was a resident: trainingLevel leaves the JSON
  },
  { op: 'addUnit' }, // Subspecialty 1
  { op: 'addUnit' }, // Subspecialty 2
  { op: 'addUnit' }, // Subspecialty 3
  { op: 'removeUnit', unitId: 'id-23' }, // Subspecialty 2 goes
  { op: 'addUnit' }, // Subspecialty 2 again
  // Step 4: the template menu, all four templates and an unknown id.
  { op: 'addTemplateSlots', templateId: 'consultant' },
  { op: 'addTemplateSlots', templateId: 'senior' },
  { op: 'addTemplateSlots', templateId: 'junior-balanced' },
  { op: 'addTemplateSlots', templateId: 'night-float' },
  { op: 'addTemplateSlots', templateId: 'day-float' }, // unknown: nothing
  // A new Slot, then a re-edit emptying every optional key.
  {
    op: 'saveSlot', slotId: null,
    form: slotForm({
      name: 'Test Ward', gradeIds: ['junior'],
      weekdayHours: slotHours('16:00', '15'), weekendDifferent: true, weekendHours: slotHours('07:00', '24'),
      balanceGroup: 'junior',
    }),
  },
  {
    op: 'saveSlot', slotId: 'id-31',
    form: slotForm({ name: 'Test Ward', gradeIds: ['junior'], weekdayHours: slotHours('07:00', '12') }),
  },
  // The refusals: nothing is saved.
  { op: 'saveSlot', slotId: null, form: slotForm({ name: '', gradeIds: ['junior'] }) }, // nameRequired
  { op: 'saveSlot', slotId: null, form: slotForm({ name: 'Consultant', gradeIds: ['junior'] }) }, // nameTaken
  { op: 'saveSlot', slotId: null, form: slotForm({ name: 'No Grades', gradeIds: [] }) }, // gradesRequired
  { op: 'saveSlot', slotId: null, form: slotForm({ name: 'No Hours', gradeIds: ['junior'], weekdayHours: slotHours('07:00', '0') }) }, // hours
  { op: 'saveSlot', slotId: null, form: slotForm({ name: 'Bad Time', gradeIds: ['junior'], weekdayHours: slotHours('25:00', '12') }) }, // times
  { op: 'saveSlot', slotId: null, form: slotForm({ name: 'Short Time', gradeIds: ['junior'], weekdayHours: slotHours('9:5', '12') }) }, // times
  // Reordering, past both ends.
  { op: 'moveSlot', index: 0, delta: 1 },
  { op: 'moveSlot', index: 5, delta: -1 },
  { op: 'moveSlot', index: 0, delta: -1 }, // past the start: nothing
  { op: 'moveSlot', index: 5, delta: 1 }, // past the end: nothing
  // A direct upsert: Junior ER gains a Night Float-free rename.
  {
    op: 'upsertSlot',
    slot: {
      id: 'id-29', name: 'Junior ER North', gradeIds: ['junior'],
      hours: { weekday: { start: '16:00', hours: 15 }, weekend: { start: '07:00', hours: 24 }, holiday: { start: '07:00', hours: 24 } },
      balanceGroup: 'junior',
    },
  },
  // The Consultant Slot names an Exception, a Draft, Pins, history and a
  // Revision: removing it must strip the working Calls and keep the record.
  {
    op: 'saveDoctor', doctorId: 'id-12',
    form: form({ name: 'Test Epsilon', gradeId: 'junior', excludedSlotIds: ['id-26'] }),
  },
  { op: 'setFirstMonth', month: '2026-04' },
  { op: 'setOpeningCell', date: '2026-03-30', slotId: 'id-26', doctorId: 'id-11' },
  {
    op: 'seedMonth', month: '2026-03',
    draft: [{ date: '2026-03-30', slotId: 'id-26', doctorId: 'id-11' }],
    pinned: [{ date: '2026-03-30', slotId: 'id-26', doctorId: 'id-11' }],
    revisions: [{ calls: [{ date: '2026-03-29', slotId: 'id-26', doctorId: 'id-18' }], changes: [] }],
    pendingKinds: { '2026-03-30|id-26': 'swap' },
  },
  { op: 'removeSlot', slotId: 'id-26' },
  // The Academic Day: on, patched, Grades unticked and reticked, both doctor
  // lists filled and emptied, off (a patch then changes nothing), on again.
  { op: 'patchAcademicDay', change: { weekday: 0, start: '08:00', end: '12:00', noCallDayBefore: true } },
  { op: 'patchAcademicDay', change: { noCallDayBefore: false } },
  { op: 'setAcademicGradeReleased', gradeId: 'senior', on: false },
  { op: 'setAcademicGradeReleased', gradeId: 'junior', on: false },
  { op: 'setAcademicGradeReleased', gradeId: 'senior', on: true },
  { op: 'setAcademicGradeReleased', gradeId: 'junior', on: true },
  { op: 'addAcademicDoctor', list: 'alsoReleased', doctorId: 'id-8' },
  { op: 'addAcademicDoctor', list: 'notReleased', doctorId: 'id-12' },
  { op: 'removeAcademicDoctor', list: 'alsoReleased', doctorId: 'id-8' },
  { op: 'removeAcademicDoctor', list: 'notReleased', doctorId: 'id-12' },
  { op: 'setAcademicDayEnabled', on: false },
  { op: 'patchAcademicDay', change: { weekday: 2 } }, // off: a no-op
  { op: 'setAcademicDayEnabled', on: true },
  // Step 5: a strength, a weight, a parameter and a null member; Grade and
  // Training Level limits set and cleared; both clinic parts both ways; reset.
  { op: 'patchRule', id: 'callGap', change: { strength: 'soft' } },
  { op: 'patchRule', id: 'callGap', change: { weight: 50 } },
  { op: 'patchRule', id: 'callGap', change: { minDays: 5 } },
  { op: 'patchRule', id: 'orDay', change: { strength: null } },
  { op: 'setRuleGradeLimit', rule: 'maxCallsPerMonth', gradeId: 'junior', value: 5 },
  { op: 'setRuleGradeLimit', rule: 'maxCallsPerMonth', gradeId: 'junior', value: null },
  { op: 'setTrainingLevelLimit', key: '1', value: 8 },
  { op: 'setTrainingLevelLimit', key: '1', value: null },
  { op: 'setClinicPostCallPart', part: 'am', on: true },
  { op: 'setClinicPostCallPart', part: 'am', on: false },
  { op: 'setClinicPostCallPart', part: 'pm', on: false },
  { op: 'setClinicPostCallPart', part: 'pm', on: true },
  { op: 'resetRulesToPreset' },
  // Step 6: the first month cleared and defaulted, cells filled and cleared,
  // totals as typed (blank, zero, negative, huge, unreadable), Holidays both
  // ways, Skip (a fill un-skips it), Finish.
  { op: 'setFirstMonth', month: null },
  { op: 'ensureFirstMonth' },
  { op: 'setOpeningCell', date: '2026-03-29', slotId: 'id-27', doctorId: 'id-16' },
  { op: 'setOpeningCell', date: '2026-03-29', slotId: 'id-27', doctorId: '' },
  { op: 'setOpeningCell', date: '2026-03-31', slotId: 'id-27', doctorId: 'id-16' },
  { op: 'setOpeningTotal', doctorId: 'id-11', field: 'total', raw: '12' },
  { op: 'setOpeningTotal', doctorId: 'id-11', field: 'weekend', raw: '' },
  { op: 'setOpeningTotal', doctorId: 'id-11', field: 'holiday', raw: '-3' },
  { op: 'setOpeningTotal', doctorId: 'id-12', field: 'total', raw: '999999' },
  { op: 'setOpeningTotal', doctorId: 'id-12', field: 'weekend', raw: 'abc' },
  { op: 'setOpeningTotal', doctorId: 'id-11', field: 'total', raw: '0' },
  { op: 'setHolidayWorked', holidayName: 'Eid Al-Fitr', doctorId: 'id-11', on: true },
  { op: 'setHolidayWorked', holidayName: 'عيد الفطر', doctorId: 'id-12', on: true },
  { op: 'setHolidayWorked', holidayName: 'Eid Al-Fitr', doctorId: 'id-11', on: false },
  { op: 'skipOpeningBalance' },
  { op: 'setOpeningCell', date: '2026-03-30', slotId: 'id-27', doctorId: 'id-16' },
  { op: 'completeSetup' },
  // 215b: counted Slot through the same form mapping, then unrelated legacy edit.
  { op: 'saveSlot', slotId: null, form: slotForm({ name: 'Team Ward', gradeIds: ['junior'], weekdayCount: '٢', weekendCountDifferent: true, weekendCount: '۳', holidayCountDifferent: false, holidayCount: '1' }) },
  { op: 'saveSlot', slotId: 'id-32', form: slotForm({ name: 'Team Ward edited', gradeIds: ['junior'] }) },
  { op: 'saveSlot', slotId: null, form: slotForm({ name: 'No Count', gradeIds: ['junior'], weekdayCount: '0' }) },
  { op: 'setOpeningCell', date: '2026-03-31', slotId: 'id-32', doctorId: 'id-12', mode: 'add' },
  { op: 'setOpeningCell', date: '2026-03-31', slotId: 'id-32', doctorId: 'id-13', mode: 'add' },
  { op: 'setOpeningCell', date: '2026-03-31', slotId: 'id-32', doctorId: 'id-8', replaceDoctorId: 'id-13' },
  { op: 'setOpeningCell', date: '2026-03-31', slotId: 'id-32', doctorId: '', replaceDoctorId: 'id-8' },
];

// Plan 218b adds a separate tail. The existing script and all its states remain byte-identical apart from schema.
SCRIPT.push(
  {op: 'createDepartment', name: 'Duty parity ١ ۲', presetId: 'generic'},
  {op: 'setSessionHours', key: 'orDay', raw: '٨'},
  {op: 'setSessionHours', key: 'opdAm', raw: '۴٫۵'},
  {op: 'setSessionHours', key: 'opdPm', raw: '3.5'},
  {op: 'setSessionHours', key: 'academicDay', raw: '6'},
  {op: 'setSessionHours', key: 'orDay', raw: '25'},
  {op: 'upsertSlot', slot: {id: 'duty-slot', name: 'Duty', gradeIds: ['junior'], hours: {weekday: {start: '07:00', hours: 8}}}},
  {op: 'saveDoctor', doctorId: null, form: form({name: 'سارة الاختبار ١ ۲', gradeId: 'junior', contractedFraction: '٠٫٦', sessions: sessions({orWeekdays: [1], clinics: [{weekday:1,part:'am'}]})})},
);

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
    case 'setSessionHours': return updateRecord(state, r => ops.setSessionHours(r, {key: step.key, raw: step.raw}, deps));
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
    case 'addTemplateSlots': return updateRecord(state, (r) => ops.addTemplateSlots(r, { templateId: step.templateId as never }, deps));
    case 'saveSlot': {
      // SlotForm's save, then SlotsStep's upsertSlot.
      const initial: Slot | null = step.slotId ? active(state).department.slots.find((s) => s.id === step.slotId)! : null;
      const result = ops.slotFromForm({ ...step.form, initial, otherSlots: active(state).department.slots }, deps);
      if (!result.ok) return state;
      return updateRecord(state, (r) => ops.upsertSlot(r, { slot: result.slot }, deps));
    }
    case 'moveSlot': return updateRecord(state, (r) => ops.moveSlot(r, { index: step.index, delta: step.delta }, deps));
    case 'upsertSlot': return updateRecord(state, (r) => ops.upsertSlot(r, { slot: step.slot }, deps));
    case 'removeSlot': return updateRecord(state, (r) => ops.removeSlot(r, { slotId: step.slotId }, deps));
    case 'setAcademicDayEnabled': return updateRecord(state, (r) => ops.setAcademicDayEnabled(r, { on: step.on }, deps));
    case 'patchAcademicDay': return updateRecord(state, (r) => ops.patchAcademicDay(r, { change: withoutNulls(step.change) }, deps));
    case 'setAcademicGradeReleased': return updateRecord(state, (r) => ops.setAcademicGradeReleased(r, { gradeId: step.gradeId, on: step.on }, deps));
    case 'addAcademicDoctor': return updateRecord(state, (r) => ops.addAcademicDoctor(r, { list: step.list, doctorId: step.doctorId }, deps));
    case 'removeAcademicDoctor': return updateRecord(state, (r) => ops.removeAcademicDoctor(r, { list: step.list, doctorId: step.doctorId }, deps));
    case 'patchRule': return updateRecord(state, (r) => ops.patchRule(r, { id: step.id, change: withoutNulls(step.change) } as never, deps));
    case 'setRuleGradeLimit':
      return updateRecord(state, (r) => ops.setRuleGradeLimit(r, { rule: step.rule, gradeId: step.gradeId, value: step.value ?? undefined }, deps));
    case 'setTrainingLevelLimit':
      return updateRecord(state, (r) => ops.setTrainingLevelLimit(r, { key: step.key, value: step.value ?? undefined }, deps));
    case 'setClinicPostCallPart': return updateRecord(state, (r) => ops.setClinicPostCallPart(r, { part: step.part, on: step.on }, deps));
    case 'resetRulesToPreset': return updateRecord(state, (r) => ops.resetRulesToPreset(r, {}, deps));
    case 'ensureFirstMonth': return updateRecord(state, (r) => ops.ensureFirstMonth(r, {}, deps));
    case 'setFirstMonth': return updateRecord(state, (r) => ops.setFirstMonth(r, { month: step.month as MonthKey | null }, deps));
    case 'setOpeningCell':
      return updateRecord(state, (r) => ops.setOpeningCell(r, { date: step.date as never, slotId: step.slotId, doctorId: step.doctorId, replaceDoctorId: step.replaceDoctorId, mode: step.mode }, deps));
    case 'setOpeningTotal':
      return updateRecord(state, (r) => ops.setOpeningTotal(r, { doctorId: step.doctorId, field: step.field, raw: step.raw }, deps));
    case 'setHolidayWorked':
      return updateRecord(state, (r) => ops.setHolidayWorked(r, { holidayName: step.holidayName, doctorId: step.doctorId, on: step.on }, deps));
    case 'skipOpeningBalance': return updateRecord(state, (r) => ops.skipOpeningBalance(r, {}, deps));
    case 'completeSetup': return updateRecord(state, (r) => ops.completeSetup(r, {}, deps));
    case 'seedMonth': {
      // Test-only fixture: no setup operation writes a MonthRecord, so the
      // removeSlot step's month is seeded here as literal JSON, key by key in
      // a fixed order. The Swift runner performs the same text replacement,
      // so both sides hold the same bytes before removeSlot runs.
      const text = JSON.stringify(state);
      if (!text.includes('"months":{}')) throw new Error('seedMonth: the record already has months.');
      const month = JSON.stringify({ month: step.month, draft: step.draft, pinned: step.pinned, revisions: step.revisions, pendingKinds: step.pendingKinds });
      return JSON.parse(text.replace('"months":{}', `"months":{${JSON.stringify(step.month)}:${month}}`)) as AppState;
    }
  }
}

/**
 * JSON has no undefined: the Swift side sends null for an omitted patch
 * member, and the core reads it as omitted (apple/core/setup.ts
 * `withoutNulls`). The script replays the core's input path, so it applies
 * the same translation before calling the operation.
 */
function withoutNulls(change: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(change).map(([key, value]) => [key, value ?? undefined]));
}

/** The set-up checks for the state after a step: SetupChecks, in the core. */
function checks(state: AppState): string[] {
  const record = state.departments.find((r) => r.department.id === state.activeDepartmentId)!;
  const names = new Map(record.department.doctors.map((doc) => [doc.id, doc.name]));
  return checkDepartment(record.department).map((problem) => ops.readable(problem, names));
}

async function goldens(): Promise<Map<string, string>> {
  counter = 0;
  let state = emptyState();
  const steps: { op: string; idsUsed: number; state: string; checks: string[] }[] = [];
  for (const step of SCRIPT) {
    state = await apply(state, step);
    // The core (like the persisted document) holds JSON text: every request
    // re-parses it, so a key the operations leave undefined is gone, not
    // kept in place. Live objects would keep such a hidden key and put it
    // back in the middle when it is re-filled (setAcademicDayEnabled off
    // then on); the round-trip normalises the oracle to the stored form.
    state = JSON.parse(JSON.stringify(state)) as AppState;
    steps.push({ op: step.op, idsUsed: counter, state: JSON.stringify(state), checks: checks(state) });
  }
  const record = active(state);
  const doctorId = record.department.doctors[0]!.id;
  const department = JSON.parse(JSON.stringify(record.department)) as typeof record.department;
  department.rules.weeklyHours = {...department.rules.weeklyHours, strength: 'strict', maxAverage: 1};
  department.rules.rollingHours = {...department.rules.rollingHours, strength: 'strict', max: 8};
  const input = {department, month: '2026-04' as MonthKey, leaves: [], dayOffRequests: [], preferences: [], history: [], calls: [{date: '2026-04-06' as const, doctorId, slotId: 'duty-slot'}]};
  // Combined Call/session rows prove complete validation parity without a solver run.
  const result = validateRota(input);
  return new Map([
    ['fixture-duty-hours.json', JSON.stringify({input, result}, null, 2) + '\n'],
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
