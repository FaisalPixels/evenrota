/**
 * Plan 205 step 4: the backup goldens, made by the WEB's own code in Node
 * (apps/web/src/state/backup.ts and persistence.ts), with invented data
 * only. Writes into apple/EvenrotaTests/Fixtures/ (the unit-test target;
 * never the app bundle):
 *
 *   backup-v1.json                a schema-1 backup (a removed toggle, no Leave
 *                                 entitlements, a reversed Leave to repair)
 *   backup-v2-sample.json         serialiseBackup() of the sample department with a
 *                                 published month, a Revision, Pins, Leave, Arabic
 *                                 names and both Arabic digit families
 *   backup-unknown-fields.json    serialiseBackup() of a document with fields a newer
 *                                 web build might add, inside a department
 *   backup-v6-cycles.json        serialiseBackup() of a document with a repeating
 *                                 cycle (anchor, phases, fairness unit) on a Slot
 *   backup-v7-packs.json         serialiseBackup() of a document whose department
 *                                 applied the England pack (provenance, pending,
 *                                 modified marker, the pack's rule values)
 *   backup-v8-codes.json         serialiseBackup() of a document with Slot codes
 *                                 (one Arabic) and the code-token meanings a
 *                                 confirmed codes import remembers
 *   backup-v9-directory.json     serialiseBackup() of a document with the hospital
 *                                 directory (bilingual entries, both digit families
 *                                 in the aliases, a confirmed switchboard, a retired
 *                                 entry) and a department linked by hospitalId
 *   backup-v10-calltypes.json    serialiseBackup() of a document with a home backup Slot
 *                                 (Arabic name, explicit primarySlotId link), a 0.5 home
 *                                 factor on minRest and a recorded call-back hour total
 *   backup-v11-fairness.json     serialiseBackup() of a document with every 221 field
 *                                 configured: night/late-finish/home/backup weights, a
 *                                 burden class on one Slot (Arabic) with its weight, the
 *                                 weekend-unit choice, the department late-finish
 *                                 threshold and extended Opening Balance counts
 *   backup-v12.json               a backup from a future schema (outer and inner 12)
 *   backup-parsed-<name>.json     JSON.stringify(parseBackup(file)): the web's import,
 *                                 for every golden above except the future v12, and
 *                                 for plan 203's golden-backup.json (a real browser
 *                                 publish backup)
 *   backup-export-<name>.json     serialiseBackup(parseBackup(file)) with the clock fixed
 *                                 at EXPORTED_AT: what an export of that state must be,
 *                                 byte for byte
 *   backup-names.json             backupFileName() and toISOString() for fixed instants
 *                                 under TZ=America/New_York and TZ=Asia/Riyadh (gate c)
 *
 *   npx tsx apple/scripts/make-backup-goldens.mts           write them
 *   npx tsx apple/scripts/make-backup-goldens.mts --check   exit 1, naming each file, if any is stale
 *   npx tsx apple/scripts/make-backup-goldens.mts --verify <dir>
 *       the Apple → web half: every backup one device's Apple tests exported
 *       into <dir> is parsed by the web's parseBackup() and must
 *       deep-equal the web's parseBackup() of the original golden
 *       (roundtrip-<name>.json), or lose nothing (apple-created.json).
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import type { Call } from '@rota/engine';
import { applyRulePackSettings, rulePack } from '@rota/engine';
import { sampleDepartment } from '../../apps/web/src/engine/sample';
import { addEntry, createHospital, markChecked, retireEntry } from '../../apps/web/src/features/directory/ops';
import type { HospitalRecord } from '../../apps/web/src/features/directory/types';
import { backupFileName, parseBackup, serialiseBackup } from '../../apps/web/src/state/backup';
import { defaultDepartmentRecordFields } from '../../apps/web/src/state/factory';
import { SCHEMA_VERSION, type AppState, type DepartmentRecord } from '../../apps/web/src/state/types';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const fixtures = join(here, '..', 'EvenrotaTests', 'Fixtures');

/** The fixed export time used for every byte-for-byte export golden. */
const EXPORTED_AT = '2026-10-02T21:05:00.007Z';

/** Runs `body` with `new Date()` (no arguments) fixed at `iso`, as the web's serialiseBackup() reads it. */
function atFixedClock<T>(iso: string, body: () => T): T {
  const RealDate = Date;
  class FixedDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(iso);
      else super(...(args as [string]));
    }
  }
  globalThis.Date = FixedDate as DateConstructor;
  try {
    return body();
  } finally {
    globalThis.Date = RealDate;
  }
}

/** The web's "Try a sample department" record (HomePage.tsx), with a fixed id instead of a random one. */
function sampleRecord(id: string): DepartmentRecord {
  const department = { ...sampleDepartment(), id };
  return {
    department,
    presetId: 'generic',
    ...defaultDepartmentRecordFields(department.name),
    setupComplete: true,
    firstMonth: '2026-04',
  };
}

/** A few invented Calls for the first days of April 2026. */
function aprilCalls(): Call[] {
  const calls: Call[] = [];
  const juniors = ['j1', 'j2', 'j3', 'j4', 'j5', 'j6', 'j7', 'j8'];
  for (let day = 1; day <= 6; day++) {
    const date = `2026-04-0${day}`;
    calls.push({ date, slotId: 'cons', doctorId: `c${((day - 1) % 4) + 1}` });
    calls.push({ date, slotId: 'senior', doctorId: `s${((day + 1) % 4) + 1}` });
    calls.push({ date, slotId: 'ward', doctorId: juniors[(day * 2) % 8]! });
    calls.push({ date, slotId: 'er', doctorId: juniors[(day * 2 + 1) % 8]! });
  }
  return calls;
}

/** Gate b: invented Arabic names, with Arabic-Indic (٠–٩) and Extended Arabic-Indic (۰–۹) digits. */
const ARABIC_NAMES: Record<string, string> = {
  c1: 'د. سَلمى المُختبِر ٣ ۴',
  s2: 'د. يوسف التجريبي ١٢',
  j3: 'د. نورة الافتراضية ۵۶',
};

function sampleState(): AnyDocument {
  const record = sampleRecord('a7e0c2d4-0000-4000-8000-000000000205');
  record.department.name = 'قسم التجربة ٢٠٢٦ ۲۰۲۶';
  for (const doctor of record.department.doctors) {
    const arabic = ARABIC_NAMES[doctor.id];
    if (arabic) doctor.name = arabic;
  }
  record.exportLayout = {
    organisation: 'مستشفى التجربة',
    title: 'جدول المناوبات ٤ ۴',
    signatures: [{ name: 'د. سَلمى المُختبِر ٣ ۴', title: 'رئيسة القسم' }],
    includePhonesInHtml: false,
  };
  record.leaves = [
    { id: 'leave-1', doctorId: 'j1', from: '2026-04-10', to: '2026-04-14', type: 'annual' },
    { id: 'leave-2', doctorId: 'c1', from: '2026-04-20', to: '2026-04-20', type: 'conference' },
  ];
  record.dayOffRequests = [{ id: 'dor-1', doctorId: 'j3', date: '2026-04-16', status: 'approved', note: 'زفاف ١٦ ۱۶', createdAt: '2026-03-01T08:00:00.000Z' }];
  record.preferences = [{ id: 'pref-1', doctorId: 's2', kind: 'avoid-weekday', weekday: 5, weight: 0.5 }];
  const calls = aprilCalls();
  record.months = {
    '2026-04': {
      month: '2026-04',
      draft: calls,
      pinned: calls.slice(0, 3),
      lastGeneration: {
        at: '2026-03-25T10:00:00.000Z',
        seed: 7,
        status: 'optimal',
        stages: [
          { stage: 'cover', status: 'optimal', objective: 0, seconds: 0.123456789 },
          { stage: 'soft', status: 'optimal', objective: 6000.5, seconds: 1e-7 },
        ],
      },
      requestDeadline: '2026-03-20',
      dueDate: '2026-03-28',
      revisions: [
        {
          number: 0,
          publishedAt: '2026-03-26T09:30:00.000Z',
          calls,
          changes: [],
          // Characters JSON.stringify escapes, and ones it keeps: quote, backslash,
          // newline, tab, a control character, U+2028, an emoji (a surrogate pair).
          note: 'نُشر ١ ۱ — "quoted" \\ back\nnew line\ttab \u0001   ✓ 😀',
        },
      ],
    },
  };
  return { schemaVersion: 2, departments: [record], activeDepartmentId: record.department.id, lastBackupAt: '2026-03-26T09:30:01.250Z' };
}

function unknownFieldsState(): AnyDocument {
  const record = sampleRecord('b1f0c2d4-0000-4000-8000-000000000205') as DepartmentRecord & Record<string, unknown>;
  record.futureField = { addedBy: 'a newer web build', values: [1, 2.5, null, true, 'نص ٧ ۷'] };
  (record.department as unknown as Record<string, unknown>).futureDepartmentSetting = { strength: 'soft', weight: 3 };
  record.months = {
    '2026-05': {
      month: '2026-05',
      draft: [{ date: '2026-05-01', slotId: 'ward', doctorId: 'j2' }],
      pinned: [],
      revisions: [],
      futureMonthField: 'kept',
    } as DepartmentRecord['months'][string],
  };
  const second = sampleRecord('b2f0c2d4-0000-4000-8000-000000000205');
  second.department.name = 'Second sample';
  return { schemaVersion: 2, departments: [record, second], activeDepartmentId: second.department.id, lastBackupAt: null };
}

function v1Backup(): unknown {
  const record = sampleRecord('c3f0c2d4-0000-4000-8000-000000000205') as unknown as Record<string, unknown>;
  // Schema 1: the PDF phone toggle (removed in v2), and no stored Leave entitlements.
  record.exportLayout = { organisation: 'Test Hospital', title: 'SAMPLE ROTA', signatures: [{ name: 'Dr Test', title: 'Chair' }], includePhonesInPdf: true };
  delete record.leaveEntitlements;
  delete record.holidayHistory;
  delete record.estimatedHolidays;
  // A reversed From–To, which migrate() puts in order, and a blank one, which it drops.
  record.leaves = [
    { id: 'leave-r', doctorId: 'j4', from: '2026-04-18', to: '2026-04-15', type: 'annual' },
    { id: 'leave-b', doctorId: 'j5', from: '', to: '2026-04-15' },
  ];
  const state = { schemaVersion: 1, departments: [record], activeDepartmentId: 'c3f0c2d4-0000-4000-8000-000000000205', lastBackupAt: null };
  return { app: 'rota', schemaVersion: 1, exportedAt: '2025-12-31T23:59:59.999Z', state };
}

function v12Backup(): unknown {
  const state = { ...sampleState(), schemaVersion: 12, newInV4: { anything: true } };
  return { app: 'rota', schemaVersion: 12, exportedAt: '2027-06-01T12:00:00.000Z', state };
}

/**
 * A document as saved at any schema: `hospitals` only exists from schema 9,
 * so documents standing in for older schemas are built without it.
 */
type AnyDocument = Omit<AppState, 'hospitals'> & { hospitals?: HospitalRecord[] };

/** Gate b/f: an invented hospital with bilingual entries, a confirmed switchboard and a retired entry. */
function directoryHospital(): HospitalRecord {
  const ids = ['hospital-1', 'entry-1', 'entry-2', 'entry-3', 'entry-4'];
  const deps = { newId: () => ids.shift()!, today: () => '2026-05-20' };
  let hospital = createHospital([], { name: 'Ward A Hospital', nameAr: 'مستشفى التجربة' }, deps)[0]!;
  // Both Arabic digit families live in the alias (numbers themselves are stored ASCII).
  hospital = addEntry(hospital, { service: 'Kitchen', serviceAr: 'المطبخ', aliases: ['Catering', 'التموين ٧ ۷'], contactType: 'extension', number: '0123', diallingContext: 'internal only', hours: 'Sun–Thu 07:00–15:00', provenance: 'manual' }, deps);
  hospital = addEntry(hospital, { service: 'Main switchboard', contactType: 'switchboard', number: '+96611234567', provenance: 'manual' }, deps);
  hospital = markChecked(hospital, 'entry-2', deps, '2027-05-20');
  hospital = addEntry(hospital, { service: 'Old lab line', serviceAr: 'المختبر القديم', contactType: 'direct', number: '059', provenance: 'manual' }, deps);
  hospital = retireEntry(hospital, 'entry-3');
  hospital = addEntry(hospital, { service: 'IT helpdesk', contactType: 'pager', number: '9207', provenance: 'manual' }, deps);
  return hospital;
}

const files = new Map<string, string>();
const pretty = (value: unknown) => JSON.stringify(value, null, 2);

const originals = new Map<string, string>([
  ['v1', pretty(v1Backup())],
  ['v2-sample', pretty({ app: 'rota', schemaVersion: 2, exportedAt: '2026-03-26T09:30:01.250Z', state: sampleState() })],
  ['unknown-fields', pretty({ app: 'rota', schemaVersion: 2, exportedAt: '2026-05-02T07:15:30.500Z', state: unknownFieldsState() })],
]);
for (const [name, text] of originals) files.set(`backup-${name}.json`, text);
files.set('backup-v12.json', pretty(v12Backup()));
const staffing: AppState = { ...unknownFieldsState(), hospitals: [] };
staffing.schemaVersion = SCHEMA_VERSION;
const team = staffing.departments[0]!;
team.department.slots[0]!.count = { weekday: 2, weekend: 3, holiday: 1 };
const slotId = team.department.slots[0]!.id;
const calls: Call[] = ['c1', 'c2'].map(doctorId => ({ date: '2026-05-01', slotId, doctorId }));
team.history = calls;
team.months['2026-05']!.draft = calls;
team.months['2026-05']!.pinned = calls;
team.months['2026-05']!.revisions = [{ number: 0, publishedAt: '2026-05-01T00:00:00.000Z', calls, changes: [] }];
originals.set('v3-staffing', atFixedClock(EXPORTED_AT, () => serialiseBackup(staffing)));
files.set('backup-v3-staffing.json', originals.get('v3-staffing')!);

const shift: AppState = { ...unknownFieldsState(), hospitals: [] };
shift.departments[0]!.department.rules.maxConsecutiveNights.strength = 'strict';
shift.departments[0]!.department.rules.dayOffPer7.strength = 'soft';
shift.departments[0]!.department.slots[0]!.callGapMinDays = 1;
shift.departments[0]!.department.slots[0]!.maxConsecutiveNights = 2;
originals.set('v4-rules', atFixedClock(EXPORTED_AT, () => serialiseBackup(shift)));
files.set('backup-v4-rules.json', originals.get('v4-rules')!);

const duty: AppState = { ...unknownFieldsState(), hospitals: [] };
duty.departments[0]!.department.sessionHours = {orDay: 8, opdAm: 4, opdPm: 3.5, academicDay: 6};
duty.departments[0]!.department.doctors[0]!.contractedFraction = 0.6;
originals.set('v5-duty-hours', atFixedClock(EXPORTED_AT, () => serialiseBackup(duty)));
files.set('backup-v5-duty-hours.json', originals.get('v5-duty-hours')!);

const cycles: AppState = { ...unknownFieldsState(), hospitals: [] };
cycles.schemaVersion = SCHEMA_VERSION;
const cycleSlot = cycles.departments[0]!.department.slots.find(slot => !slot.nightFloat)!;
cycleSlot.cycle = { anchorDate: '2026-03-29', onDays: 7, offDays: 7, phases: [{ doctorId: 'c1', line: 0 }, { doctorId: 'c2', line: 1 }], fairnessUnit: 'blocks' };
originals.set('v6-cycles', atFixedClock(EXPORTED_AT, () => serialiseBackup(cycles)));
files.set('backup-v6-cycles.json', originals.get('v6-cycles')!);

const packs: AppState = { ...unknownFieldsState(), hospitals: [] };
packs.schemaVersion = SCHEMA_VERSION;
const packRecord = packs.departments[0]!;
const engPack = rulePack('eng-tcs');
packRecord.department.rules = applyRulePackSettings(packRecord.department.rules, engPack);
packRecord.rulePack = {
  id: 'eng-tcs',
  version: 1,
  appliedAt: '2026-05-04',
  modifiedAt: '2026-05-09',
  pending: engPack.provisions.filter(provision => provision.unconfirmed !== undefined || provision.conditional === true).map(provision => provision.id),
};
originals.set('v7-packs', atFixedClock(EXPORTED_AT, () => serialiseBackup(packs)));
files.set('backup-v7-packs.json', originals.get('v7-packs')!);

const codes: AppState = { ...unknownFieldsState(), hospitals: [] };
codes.schemaVersion = SCHEMA_VERSION;
const codesRecord = codes.departments[0]!;
// Slot codes, one Arabic (gate b): و is a letter, ۲ an Extended Arabic-Indic digit.
const coded = codesRecord.department.slots.filter(slot => !slot.nightFloat).slice(0, 2);
coded[0]!.code = 'D';
coded[1]!.code = 'و۲';
// What a confirmed codes import remembers: Slots by id (created ones resolve
// to their id before anything is written), a Leave type, and off.
codesRecord.codeConventions = { tokens: [
  { token: 'D', meaning: { kind: 'slot', slotId: coded[0]!.id } },
  { token: 'd', meaning: { kind: 'slot', slotId: coded[0]!.id } },
  { token: 'و۲', meaning: { kind: 'slot', slotId: coded[1]!.id } },
  { token: 'A', meaning: { kind: 'leave', type: 'annual' } },
  { token: 'X', meaning: { kind: 'off' } },
] };
originals.set('v8-codes', atFixedClock(EXPORTED_AT, () => serialiseBackup(codes)));
files.set('backup-v8-codes.json', originals.get('v8-codes')!);

const directory: AppState = { ...unknownFieldsState(), hospitals: [directoryHospital()] };
directory.departments[0]!.hospitalId = 'hospital-1';
originals.set('v9-directory', atFixedClock(EXPORTED_AT, () => serialiseBackup(directory)));
files.set('backup-v9-directory.json', originals.get('v9-directory')!);

/** Gate b: a home backup Slot with an Arabic name, a fractional home factor, and a recorded call-back. */
const calltypes: AppState = { ...unknownFieldsState(), hospitals: [] };
const calltypesRecord = calltypes.departments[0]!;
const primarySlot = calltypesRecord.department.slots.find(slot => !slot.nightFloat)!;
const nightSlot = calltypesRecord.department.slots.find(slot => slot !== primarySlot && !slot.nightFloat) ?? primarySlot;
primarySlot.name = 'منزل';
primarySlot.presence = 'home';
primarySlot.tier = 'backup';
primarySlot.primarySlotId = nightSlot.id;
calltypesRecord.department.rules.minRest = { ...calltypesRecord.department.rules.minRest, homeFactor: 0.5 };
const homeCall: Call = { date: '2026-05-02', slotId: primarySlot.id, doctorId: 'c1', callBackHours: 3.5 };
calltypesRecord.history = [homeCall];
calltypesRecord.months['2026-05']!.draft = [homeCall];
calltypesRecord.months['2026-05']!.pinned = [homeCall];
originals.set('v10-calltypes', atFixedClock(EXPORTED_AT, () => serialiseBackup(calltypes)));
files.set('backup-v10-calltypes.json', originals.get('v10-calltypes')!);

/** Gate b: every 221 field configured, one burden class in Arabic, an explicit zero weight kept. */
const fairness: AppState = { ...unknownFieldsState(), hospitals: [] };
fairness.schemaVersion = SCHEMA_VERSION;
const fairnessRecord = fairness.departments[0]!;
const fairnessDay = fairnessRecord.department.slots.find(slot => !slot.nightFloat)!;
const fairnessNight = fairnessRecord.department.slots.find(slot => slot !== fairnessDay && !slot.nightFloat) ?? fairnessDay;
fairnessDay.burdenClass = 'حار';
fairnessNight.burdenClass = 'take';
fairnessRecord.department.lateFinishAfter = '18:30';
fairnessRecord.department.rules = {
  ...fairnessRecord.department.rules,
  fairness: {
    ...fairnessRecord.department.rules.fairness,
    night: 10,
    lateFinish: 0,
    home: 5,
    backup: 5,
    weekendUnit: 'days',
    burdenWeights: { 'حار': 5 },
  },
};
fairnessRecord.openingTotals = [
  { doctorId: fairnessRecord.department.doctors[0]!.id, total: 3, weekend: 1, holiday: 0, night: 2, lateFinish: 1, home: 0, backup: 1, byBurden: { 'حار': 1 } },
];
originals.set('v11-fairness', atFixedClock(EXPORTED_AT, () => serialiseBackup(fairness)));
files.set('backup-v11-fairness.json', originals.get('v11-fairness')!);

// Plan 203's golden: a real publish backup from the browser (already copied by make-reference.mts).
const goldens = new Map(originals);
goldens.set('golden', readFileSync(join(root, 'spikes', 'apple', 'shared', 'golden-backup.json'), 'utf8'));

for (const [name, text] of goldens) {
  const parsed = parseBackup(text);
  files.set(`backup-parsed-${name}.json`, JSON.stringify(parsed));
  files.set(`backup-export-${name}.json`, atFixedClock(EXPORTED_AT, () => serialiseBackup(parsed)));
}

// Gate c: the file name is local time, exportedAt is UTC.
const instants = ['2026-10-02T21:05:00.007Z', '2026-01-01T04:59:30.000Z', '2026-03-08T07:30:00.000Z', '2026-11-01T05:30:00.000Z'];
const names: { instant: string; timeZone: string; fileName: string; exportedAt: string }[] = [];
const savedTZ = process.env.TZ;
for (const timeZone of ['America/New_York', 'Asia/Riyadh', 'UTC']) {
  process.env.TZ = timeZone;
  for (const instant of instants) {
    const at = new Date(instant);
    names.push({ instant, timeZone, fileName: backupFileName(at), exportedAt: at.toISOString() });
  }
}
if (savedTZ === undefined) delete process.env.TZ;
else process.env.TZ = savedTZ;
files.set('backup-names.json', pretty({ exportedAt: EXPORTED_AT, names }) + '\n');

function verify(dir: string): void {
  let failures = 0;
  let checked = 0;
  const device = basename(dir);
  {
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
      const text = readFileSync(join(dir, file), 'utf8');
      const envelope = JSON.parse(text) as { app?: unknown; schemaVersion?: unknown; exportedAt?: unknown; state?: unknown };
      const shapeOk = envelope.app === 'rota' && envelope.schemaVersion === SCHEMA_VERSION && typeof envelope.exportedAt === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(envelope.exportedAt);
      const parsed = parseBackup(text);
      let equal: boolean;
      let what: string;
      if (file === 'apple-created.json') {
        // Created on Apple: the web's import must change nothing, so nothing is lost.
        equal = isDeepStrictEqual(parsed, envelope.state);
        what = 'web parseBackup(export) deep-equals the exported state (no loss)';
      } else {
        const name = file.replace(/^roundtrip-/, '').replace(/\.json$/, '');
        const original = goldens.get(name);
        if (!original) {
          console.error(`verify: ${device}/${file}: no golden named ${name}`);
          failures++;
          continue;
        }
        equal = isDeepStrictEqual(parsed, parseBackup(original));
        what = `web parseBackup(Apple export) deep-equals web parseBackup(${name} golden)`;
      }
      checked++;
      const ok = equal && shapeOk;
      if (!ok) failures++;
      console.log(`verify: ${device} ${file}: ${what}: ${equal}; envelope ${shapeOk ? 'ok' : 'WRONG'}`);
    }
  }
  if (checked === 0) {
    console.error(`verify: no Apple exports found in ${dir}`);
    process.exit(1);
  }
  const expected = [...goldens.keys()].map((n) => `roundtrip-${n}.json`).concat('apple-created.json');
  const present = new Set(readdirSync(dir));
  for (const name of expected.filter((n) => !present.has(n))) {
    console.error(`verify: ${device}: missing ${name}`);
    failures++;
  }
  console.log(`verify: ${checked} Apple exports, ${failures} failed`);
  if (failures > 0) process.exit(1);
}

const args = process.argv.slice(2);
if (args[0] === '--verify') {
  verify(args[1]!);
} else if (args[0] === '--check') {
  const stale: string[] = [];
  for (const [name, text] of files) {
    let committed = '';
    try {
      committed = readFileSync(join(fixtures, name), 'utf8');
    } catch {
      committed = '';
    }
    if (committed !== text) stale.push(name);
  }
  if (stale.length > 0) {
    console.error(`make-backup-goldens --check: these files are stale (run npx tsx apple/scripts/make-backup-goldens.mts):\n${stale.map((s) => `  apple/EvenrotaTests/Fixtures/${s}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`make-backup-goldens --check: ${files.size} files in apple/EvenrotaTests/Fixtures are current.`);
} else {
  for (const [name, text] of files) writeFileSync(join(fixtures, name), text);
  const sample = parseBackup(originals.get('v2-sample')!);
  const month = sample.departments[0]!.months['2026-04']!;
  console.log(`wrote ${files.size} files into apple/EvenrotaTests/Fixtures`);
  console.log(`  v2-sample after parseBackup: ${sample.departments.length} department, ${month.revisions.length} Revision, ${month.pinned.length} Pins, ${sample.departments[0]!.leaves.length} Leaves, ${month.draft.length} Calls`);
  const v1 = parseBackup(originals.get('v1')!);
  console.log(`  v1 after parseBackup: schemaVersion ${v1.schemaVersion}, leaves ${JSON.stringify(v1.departments[0]!.leaves.map((l) => [l.from, l.to]))}, exportLayout keys ${Object.keys(v1.departments[0]!.exportLayout).join(',')}`);
  const dir = parseBackup(originals.get('v9-directory')!);
  console.log(`  v9-directory after parseBackup: ${dir.hospitals.length} hospital, ${dir.hospitals[0]!.entries.length} entries (${dir.hospitals[0]!.entries.map((e) => e.number).join(', ')}), linked department ${dir.departments[0]!.hospitalId}`);
  const ct = parseBackup(originals.get('v10-calltypes')!);
  const ctSlot = ct.departments[0]!.department.slots.find(s => s.presence === 'home')!;
  console.log(`  v10-calltypes after parseBackup: slot ${ctSlot.name} is ${ctSlot.tier} for ${ctSlot.primarySlotId}, minRest homeFactor ${ct.departments[0]!.department.rules.minRest.homeFactor}, call-back ${ct.departments[0]!.history[0]!.callBackHours} h`);
}
