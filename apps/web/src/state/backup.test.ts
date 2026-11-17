import { describe, expect, it } from 'vitest';
import { applyRulePackSettings, rulePack } from '@rota/engine';
import type { Call, Slot } from '@rota/engine';
import { backupFileName, parseBackup, serialiseBackup } from './backup';
import { emptyMonth, newDepartmentRecord } from './factory';
import { SCHEMA_VERSION } from './types';
import type { AppState, HospitalRecord, RulePackProvenance } from './types';
import { buildExportModel } from '../features/export/model';

describe('backups', () => {
  it('round-trips the whole document', () => {
    const record = newDepartmentRecord('Surgery', 'saudi-scfhs');
    const state: AppState = { schemaVersion: SCHEMA_VERSION, departments: [record], hospitals: [], activeDepartmentId: record.department.id, lastBackupAt: null };
    expect(parseBackup(serialiseBackup(state))).toEqual(state);
  });

  it('migrates an all-seven legacy Department and keeps its stored Calls in backups and exports', () => {
    const base = newDepartmentRecord('Example General Hospital: General Surgery (invented)', 'generic');
    const gradeId = base.department.grades[0]!.id;
    const slot: Slot = {
      id: 'audit-slot',
      name: 'Audit Slot',
      gradeIds: [gradeId],
      hours: { weekday: { start: '08:00', hours: 8 } },
    };
    const call: Call = { date: '2026-05-12', slotId: slot.id, doctorId: 'audit-doctor' };
    const record = {
      ...base,
      department: {
        ...base.department,
        weekendDays: [0, 1, 2, 3, 4, 5, 6],
        doctors: [{ id: 'audit-doctor', name: 'Audit Doctor', gradeId }],
        slots: [slot],
      },
      months: { '2026-05': { ...emptyMonth('2026-05'), draft: [call] } },
    };
    const state = {
      schemaVersion: 1,
      departments: [record],
      activeDepartmentId: record.department.id,
      lastBackupAt: null,
    };
    const oldBackup = JSON.stringify({ app: 'rota', schemaVersion: 1, state });
    const migrated = parseBackup(oldBackup);
    const migratedRecord = migrated.departments[0]!;

    expect(migratedRecord.department.weekendDays).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(migratedRecord.months['2026-05']!.draft).toEqual([call]);
    expect(buildExportModel(migratedRecord, '2026-05').rows[11]!.cells).toEqual(['Audit Doctor']);
    const restored = parseBackup(serialiseBackup(migrated)).departments[0]!;
    expect(restored.department.weekendDays).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(restored.months['2026-05']!.draft).toEqual([call]);
  });

  it('marks the file as a Rota backup', () => {
    const parsed = JSON.parse(serialiseBackup({ schemaVersion: SCHEMA_VERSION, departments: [], hospitals: [], activeDepartmentId: null, lastBackupAt: null }));
    expect(parsed.app).toBe('rota');
    expect(parsed.schemaVersion).toBe(SCHEMA_VERSION);
    expect(typeof parsed.exportedAt).toBe('string');
  });

  it('rejects files that are not Rota backups', () => {
    expect(() => parseBackup('{"app":"other"}')).toThrow('This file is not an Evenrota backup.');
    expect(() => parseBackup('not json')).toThrow();
  });

  it('names files by local date and time', () => {
    expect(backupFileName(new Date(2026, 4, 3, 9, 7))).toBe('rota-backup-2026-05-03-0907.json');
    expect(backupFileName(new Date(2026, 11, 31, 23, 59))).toBe('rota-backup-2026-12-31-2359.json');
  });
});

/**
 * The rebrand to Evenrota (plan 202) keeps every stored identifier: backups
 * taken before it, marked `app: 'rota'` and named `rota-backup-*.json`, still
 * restore, and new backups keep that marker and name.
 */
describe('backups from before the Evenrota rebrand', () => {
  function oldBackupFile(schemaVersion: 1 | 2): File {
    const record = newDepartmentRecord('Invented Surgery', 'saudi-scfhs');
    const departments = [schemaVersion === 1 ? { ...record, exportLayout: { ...record.exportLayout, includePhonesInPdf: true } } : record];
    const state = { schemaVersion, departments, activeDepartmentId: record.department.id, lastBackupAt: null };
    const json = JSON.stringify({ app: 'rota', schemaVersion, exportedAt: '2026-01-01T09:00:00.000Z', state }, null, 2);
    return new File([json], 'rota-backup-2026-01-01-0900.json', { type: 'application/json' });
  }

  it.each([1, 2] as const)('restores a v%i backup file named rota-backup-2026-01-01-0900.json', async (version) => {
    const file = oldBackupFile(version);
    expect(file.name).toBe('rota-backup-2026-01-01-0900.json');
    const state = parseBackup(await file.text());
    expect(state.schemaVersion).toBe(SCHEMA_VERSION);
    expect(state.departments.map((r) => r.department.name)).toEqual(['Invented Surgery']);
    expect(state.activeDepartmentId).toBe(state.departments[0]!.department.id);
    expect('includePhonesInPdf' in state.departments[0]!.exportLayout).toBe(false);
  });

  it('still writes the app: rota marker and the rota-backup-* file name', () => {
    const parsed = JSON.parse(serialiseBackup({ schemaVersion: SCHEMA_VERSION, departments: [], hospitals: [], activeDepartmentId: null, lastBackupAt: null }));
    expect(parsed.app).toBe('rota');
    expect(backupFileName(new Date(2026, 0, 1, 9, 0))).toBe('rota-backup-2026-01-01-0900.json');
  });
});

/**
 * Plan 205w: a backup written by a newer build must be refused, not migrated
 * down — migrating would stamp it as this version and silently drop every
 * field this build does not understand. The shape follows plan 205's
 * `backup-v3.json` golden: outer and inner version, an unknown field, and an
 * invented Arabic department name with both digit families.
 */
describe('backups from a newer schema (plan 205w)', () => {
  function backupText(outer: unknown, inner: unknown): string {
    const record = newDepartmentRecord('قسم التجربة ٢٠٢٦ ۲۰۲۶', 'saudi-scfhs');
    const state = { schemaVersion: inner, departments: [record], activeDepartmentId: record.department.id, lastBackupAt: null, newInV3: { anything: true } };
    return JSON.stringify({ app: 'rota', schemaVersion: outer, exportedAt: '2027-06-01T12:00:00.000Z', state });
  }
  const tooNew = (stored: number): string =>
    `This backup was made by a newer version of Evenrota (version ${stored}; this app understands up to version ${SCHEMA_VERSION}). Update the app first.`;

  it('refuses a backup whose outer and inner versions are both newer', () => {
    expect(() => parseBackup(backupText(SCHEMA_VERSION + 1, SCHEMA_VERSION + 1))).toThrow(tooNew(SCHEMA_VERSION + 1));
  });

  it('refuses a backup whose outer version alone is newer', () => {
    expect(() => parseBackup(backupText(SCHEMA_VERSION + 1, SCHEMA_VERSION))).toThrow(tooNew(SCHEMA_VERSION + 1));
  });

  it('refuses a backup whose inner state version alone is newer', () => {
    expect(() => parseBackup(backupText(SCHEMA_VERSION, SCHEMA_VERSION + 1))).toThrow(tooNew(SCHEMA_VERSION + 1));
  });

  it('names the newest of the two versions when they differ', () => {
    expect(() => parseBackup(backupText(SCHEMA_VERSION + 1, SCHEMA_VERSION + 4))).toThrow(tooNew(SCHEMA_VERSION + 4));
  });

  it.each([
    ['a fractional outer version', 2.5, SCHEMA_VERSION],
    ['a fractional inner version', SCHEMA_VERSION, 1.5],
    ['a string outer version', '3', SCHEMA_VERSION],
    ['a string inner version', SCHEMA_VERSION, '2'],
    ['a null outer version', null, SCHEMA_VERSION],
    ['an infinite outer version', '1e999', SCHEMA_VERSION],
  ])('refuses %s as not an Evenrota backup', (_name, outer, inner) => {
    // 1e999 cannot be written by JSON.stringify; splice it in as a raw JSON number.
    const text = outer === '1e999' ? backupText('@@', inner).replace('"@@"', '1e999') : backupText(outer, inner);
    expect(() => parseBackup(text)).toThrow('This file is not an Evenrota backup.');
  });

  it('accepts a backup without an outer version, as the envelope field is optional', () => {
    const record = newDepartmentRecord('Invented Surgery', 'saudi-scfhs');
    const text = JSON.stringify({ app: 'rota', state: { schemaVersion: SCHEMA_VERSION, departments: [record], activeDepartmentId: null, lastBackupAt: null } });
    expect(parseBackup(text).departments.map((r) => r.department.name)).toEqual(['Invented Surgery']);
  });

  it.each([1, 2] as const)('still restores a v%i backup, outer and inner', (version) => {
    const record = newDepartmentRecord('قسم التجربة ٢٠٢٦ ۲۰۲۶', 'saudi-scfhs');
    const state = parseBackup(backupText(version, version).replace(',"newInV3":{"anything":true}', ''));
    expect(state.schemaVersion).toBe(SCHEMA_VERSION);
    expect(state.departments.map((r) => r.department.name)).toEqual([record.department.name]);
  });

  it('still restores a v2 backup whose departments were all deleted (gate a)', () => {
    const text = JSON.stringify({ app: 'rota', schemaVersion: 2, exportedAt: '2026-01-01T09:00:00.000Z', state: { schemaVersion: 2, departments: [], hospitals: [], activeDepartmentId: null, lastBackupAt: null } });
    expect(parseBackup(text)).toEqual({ schemaVersion: SCHEMA_VERSION, departments: [], hospitals: [], activeDepartmentId: null, lastBackupAt: null });
  });
});


it('218b duty fields round-trip at the current schema, preserve unknowns, refuse future 12', () => {
  const record = newDepartmentRecord('Duty backup', 'generic');
  record.department.sessionHours = {orDay:8,opdAm:4,opdPm:3.5,academicDay:6};
  record.department.doctors = [{id:'d',name:'سارة أحمد ١ ۲',gradeId:'junior',contractedFraction:0.6}];
  const state = {schemaVersion:SCHEMA_VERSION,departments:[record],hospitals:[],activeDepartmentId:record.department.id,lastBackupAt:null};
  expect(parseBackup(serialiseBackup(state))).toEqual(state);
  const malformed = JSON.parse(serialiseBackup(state));
  malformed.state.departments[0].department.doctors[0].contractedFraction = '0.6';
  expect(() => parseBackup(JSON.stringify(malformed))).toThrow(/fraction/);
  for (const [outer,inner] of [[12,11],[11,12],[12,12]]) expect(() => parseBackup(JSON.stringify({app:'rota',schemaVersion:outer,state:{...state,schemaVersion:inner}}))).toThrow(/newer/);
});


// Frozen schema-4 web guard from 26b5145 apps/web/src/state/backup.ts.
// Only its translation and migrate dependencies are spies; the guard is unchanged.
it('218b BASE schema-4 readers refuse new duty backups before migration or writes', () => {
  let reached = false;
  const SCHEMA_VERSION = 4;
  const t = (key: string, _args?: unknown) => key;
  const migrate = (_raw: unknown) => {reached = true; return {};};
  function oldParse(text: string) {
    const parsed = JSON.parse(text) as { app?: unknown; schemaVersion?: unknown; state?: unknown };
    if (parsed.app !== 'rota') throw new Error(t('backup.invalid'));
    const inner = typeof parsed.state === 'object' && parsed.state !== null ? (parsed.state as { schemaVersion?: unknown }) : {};
    const versions = [parsed, inner].filter((v) => 'schemaVersion' in v).map((v) => v.schemaVersion);
    if (versions.some((v) => !Number.isSafeInteger(v) || (v as number) < 1)) throw new Error(t('backup.invalid'));
    const stored = Math.max(...(versions as number[]));
    if (stored > SCHEMA_VERSION) throw new Error(t('backup.versionTooNew', { stored, current: SCHEMA_VERSION }));
    return migrate(parsed.state);
  }
  const record = newDepartmentRecord('Old reader duty', 'generic');
  record.department.sessionHours = {orDay:8};
  record.department.doctors = [{id:'d',name:'Test',gradeId:'junior',contractedFraction:0.6}];
  for (const [outer,inner] of [[5,5],[5,4],[4,5]]) {
    const stored = {schemaVersion:inner,departments:[record]};
    const original = JSON.stringify(stored);
    expect(() => oldParse(JSON.stringify({app:'rota',schemaVersion:outer,state:stored}))).toThrow('backup.versionTooNew');
    // Frozen DocumentStore.load guard: before engine.migrate(raw).
    const appleLoadGuard = () => {if (stored.schemaVersion > 4) throw new Error('versionTooNew'); reached = true;};
    if (inner === 5) expect(appleLoadGuard).toThrow('versionTooNew');
    expect(JSON.stringify(stored)).toBe(original);
  }
  expect(reached).toBe(false);
});



it('219b schema 6 round-trips a repeating cycle, preserves unknowns, refuses malformed phases and future 12', () => {
  const record = newDepartmentRecord('Cycle backup', 'generic');
  record.department.doctors = [{id:'a',name:'د. أ ١',gradeId:'junior'},{id:'b',name:'Doctor B',gradeId:'junior'}];
  record.department.slots = [{id:'s',name:'Day Ward',gradeIds:['junior'],hours:{weekday:{start:'08:00',hours:12}},cycle:{anchorDate:'2026-03-29',onDays:7,offDays:7,phases:[{doctorId:'a',line:0},{doctorId:'b',line:1}],fairnessUnit:'blocks'},futureSlotField:'kept'}] as never;
  const state = {schemaVersion:SCHEMA_VERSION,departments:[record],hospitals:[],activeDepartmentId:record.department.id,lastBackupAt:null};
  expect(parseBackup(serialiseBackup(state))).toEqual(state);
  const malformed = JSON.parse(serialiseBackup(state));
  malformed.state.departments[0].department.slots[0].cycle.phases = [{doctorId:'a',line:2}];
  expect(() => parseBackup(JSON.stringify(malformed))).toThrow(/cycle/i);
  malformed.state.departments[0].department.slots[0].cycle = {anchorDate:'2026-03-29',onDays:4,offDays:3};
  expect(() => parseBackup(JSON.stringify(malformed))).toThrow(/cycle/i);
  for (const [outer,inner] of [[12,11],[11,12],[12,12]]) expect(() => parseBackup(JSON.stringify({app:'rota',schemaVersion:outer,state:{...state,schemaVersion:inner}}))).toThrow(/newer/);
});


// Frozen schema-5 web guard from 1eb494c apps/web/src/state/backup.ts at SCHEMA_VERSION = 5.
// Only its translation and migrate dependencies are spies; the guard is unchanged.
it('219b BASE schema-5 readers refuse new cycle backups before migration or writes', () => {
  let reached = false;
  const SCHEMA_VERSION = 5;
  const t = (key: string, _args?: unknown) => key;
  const migrate = (_raw: unknown) => {reached = true; return {};};
  function oldParse(text: string) {
    const parsed = JSON.parse(text) as { app?: unknown; schemaVersion?: unknown; state?: unknown };
    if (parsed.app !== 'rota') throw new Error(t('backup.invalid'));
    const inner = typeof parsed.state === 'object' && parsed.state !== null ? (parsed.state as { schemaVersion?: unknown }) : {};
    const versions = [parsed, inner].filter((v) => 'schemaVersion' in v).map((v) => v.schemaVersion);
    if (versions.some((v) => !Number.isSafeInteger(v) || (v as number) < 1)) throw new Error(t('backup.invalid'));
    const stored = Math.max(...(versions as number[]));
    if (stored > SCHEMA_VERSION) throw new Error(t('backup.versionTooNew', { stored, current: SCHEMA_VERSION }));
    return migrate(parsed.state);
  }
  const record = newDepartmentRecord('Old reader cycles', 'generic');
  record.department.doctors = [{id:'a',name:'Test',gradeId:'junior'}];
  record.department.slots = [{id:'s',name:'Day Ward',gradeIds:['junior'],hours:{weekday:{start:'08:00',hours:12}},cycle:{anchorDate:'2026-03-29',onDays:7,offDays:7}}];
  for (const [outer,inner] of [[6,6],[6,5],[5,6]]) {
    const stored = {schemaVersion:inner,departments:[record]};
    const original = JSON.stringify(stored);
    expect(() => oldParse(JSON.stringify({app:'rota',schemaVersion:outer,state:stored}))).toThrow('backup.versionTooNew');
    // Frozen DocumentStore.load guard: before engine.migrate(raw).
    const appleLoadGuard = () => {if (stored.schemaVersion > 5) throw new Error('versionTooNew'); reached = true;};
    if (inner === 6) expect(appleLoadGuard).toThrow('versionTooNew');
    expect(JSON.stringify(stored)).toBe(original);
  }
  expect(reached).toBe(false);
});


it('222b schema 7 round-trips pack provenance, preserves unknowns, refuses malformed provenance and future 12', () => {
  const record = newDepartmentRecord('Pack backup', 'generic');
  const pack = rulePack('eng-tcs');
  record.department.rules = applyRulePackSettings(record.department.rules, pack);
  const good: RulePackProvenance = { id: 'eng-tcs', version: 1, appliedAt: '2026-05-04', modifiedAt: '2026-05-09', pending: ['eng-weekly-48', 'eng-exception-long-5', 'eng-exception-days-8'] };
  record.rulePack = good;
  const state = {schemaVersion:SCHEMA_VERSION,departments:[record],hospitals:[],activeDepartmentId:record.department.id,lastBackupAt:null};
  expect(parseBackup(serialiseBackup(state))).toEqual(state);
  const malformed = JSON.parse(serialiseBackup(state));
  for (const bad of [
    'eng-tcs', [], null, 7,
    {...good, id: 'no-such-pack'},
    {...good, version: 2},
    {...good, version: 1.5},
    {...good, appliedAt: '2026-13-01'},
    {...good, appliedAt: '2026-05-04T09:00:00Z'},
    {...good, modifiedAt: 'not-a-date'},
    {...good, pending: 'eng-weekly-48'},
    {...good, pending: ['eng-weekly-48', 'no-such-provision']},
    {...good, pending: ['eng-weekly-48', '']},
  ]) {
    malformed.state.departments[0].rulePack = bad;
    const text = JSON.stringify(malformed);
    expect(() => parseBackup(text), JSON.stringify(bad)).toThrow(/rule pack/i);
  }
  for (const [outer,inner] of [[12,11],[11,12],[12,12]]) expect(() => parseBackup(JSON.stringify({app:'rota',schemaVersion:outer,state:{...state,schemaVersion:inner}}))).toThrow(/newer/);
});


// Frozen schema-6 web guard from this branch's round-1 base (ba3faac apps/web/src/state/backup.ts).
// Only its translation and migrate dependencies are spies; the guard is unchanged.
it('222b BASE schema-6 readers refuse pack backups before migration or writes', () => {
  let reached = false;
  const SCHEMA_VERSION = 6;
  const t = (key: string, _args?: unknown) => key;
  const migrate = (_raw: unknown) => {reached = true; return {};};
  function oldParse(text: string) {
    const parsed = JSON.parse(text) as { app?: unknown; schemaVersion?: unknown; state?: unknown };
    if (parsed.app !== 'rota') throw new Error(t('backup.invalid'));
    const inner = typeof parsed.state === 'object' && parsed.state !== null ? (parsed.state as { schemaVersion?: unknown }) : {};
    const versions = [parsed, inner].filter((v) => 'schemaVersion' in v).map((v) => v.schemaVersion);
    if (versions.some((v) => !Number.isSafeInteger(v) || (v as number) < 1)) throw new Error(t('backup.invalid'));
    const stored = Math.max(...(versions as number[]));
    if (stored > SCHEMA_VERSION) throw new Error(t('backup.versionTooNew', { stored, current: SCHEMA_VERSION }));
    return migrate(parsed.state);
  }
  const record = newDepartmentRecord('Old reader packs', 'generic');
  record.rulePack = { id: 'eng-tcs', version: 1, appliedAt: '2026-05-04', pending: ['eng-weekly-48'] };
  for (const [outer,inner] of [[7,7],[7,6],[6,7]]) {
    const stored = {schemaVersion:inner,departments:[record]};
    const original = JSON.stringify(stored);
    expect(() => oldParse(JSON.stringify({app:'rota',schemaVersion:outer,state:stored}))).toThrow('backup.versionTooNew');
    // Frozen DocumentStore.load guard: before engine.migrate(raw).
    const appleLoadGuard = () => {if (stored.schemaVersion > 6) throw new Error('versionTooNew'); reached = true;};
    if (inner === 7) expect(appleLoadGuard).toThrow('versionTooNew');
    expect(JSON.stringify(stored)).toBe(original);
  }
  expect(reached).toBe(false);
});


it('217b schema 8 round-trips Slot codes and remembered conventions, refuses malformed and future 12', () => {
  const record = newDepartmentRecord('Codes backup', 'generic');
  record.department.slots = [
    {id:'day',name:'Day Ward',gradeIds:[],hours:{weekday:{start:'08:00',hours:12}},code:'D'},
    {id:'night',name:'Night',gradeIds:[],hours:{weekday:{start:'20:00',hours:12}},code:'و۲'},
  ];
  record.codeConventions = { tokens: [
    { token: 'D', meaning: { kind: 'slot', slotId: 'day' } },
    { token: 'و۲', meaning: { kind: 'slot', slotId: 'night' } },
    { token: 'A', meaning: { kind: 'leave', type: 'annual' } },
    { token: 'X', meaning: { kind: 'off' } },
  ] };
  const state = {schemaVersion:SCHEMA_VERSION,departments:[record],hospitals:[],activeDepartmentId:record.department.id,lastBackupAt:null};
  expect(parseBackup(serialiseBackup(state))).toEqual(state);
  const malformed = JSON.parse(serialiseBackup(state));
  for (const bad of [
    'D', [], null, 8, {}, { tokens: 'D' }, { tokens: [null] },
    { tokens: [{ token: 'D' }] },
    { tokens: [{ token: 'D', meaning: { kind: 'unknown' } }] },
    { tokens: [{ token: 'D', meaning: { kind: 'slot', newSlot: { name: 'N' } } }] },
    { tokens: [{ token: 'D', meaning: { kind: 'slot', slotId: '' } }] },
    { tokens: [{ token: 'D', meaning: { kind: 'leave', type: '' } }] },
  ]) {
    malformed.state.departments[0].codeConventions = bad;
    expect(() => parseBackup(JSON.stringify(malformed)), JSON.stringify(bad)).toThrow(/conventions/i);
  }
  for (const bad of ['', ' D', 'ABCDE', 'D/N']) {
    malformed.state.departments[0].codeConventions = record.codeConventions;
    malformed.state.departments[0].department.slots[0].code = bad;
    expect(() => parseBackup(JSON.stringify(malformed)), bad).toThrow(/code/i);
  }
  malformed.state.departments[0].department.slots[0].code = 'N1';
  malformed.state.departments[0].department.slots[1].code = 'n١';
  expect(() => parseBackup(JSON.stringify(malformed))).toThrow(/another Slot/i);
  for (const [outer,inner] of [[12,11],[11,12],[12,12]]) expect(() => parseBackup(JSON.stringify({app:'rota',schemaVersion:outer,state:{...state,schemaVersion:inner}}))).toThrow(/newer/);
});


// Frozen schema-7 web guard from this round's merge base (91f25c4 apps/web/src/state/backup.ts).
// Only its translation and migrate dependencies are spies; the guard is unchanged.
it('217b BASE schema-7 readers refuse codes backups before migration or writes', () => {
  let reached = false;
  const SCHEMA_VERSION = 7;
  const t = (key: string, _args?: unknown) => key;
  const migrate = (_raw: unknown) => {reached = true; return {};};
  function oldParse(text: string) {
    const parsed = JSON.parse(text) as { app?: unknown; schemaVersion?: unknown; state?: unknown };
    if (parsed.app !== 'rota') throw new Error(t('backup.invalid'));
    const inner = typeof parsed.state === 'object' && parsed.state !== null ? (parsed.state as { schemaVersion?: unknown }) : {};
    const versions = [parsed, inner].filter((v) => 'schemaVersion' in v).map((v) => v.schemaVersion);
    if (versions.some((v) => !Number.isSafeInteger(v) || (v as number) < 1)) throw new Error(t('backup.invalid'));
    const stored = Math.max(...(versions as number[]));
    if (stored > SCHEMA_VERSION) throw new Error(t('backup.versionTooNew', { stored, current: SCHEMA_VERSION }));
    return migrate(parsed.state);
  }
  const record = newDepartmentRecord('Old reader codes', 'generic');
  record.department.slots = [{id:'day',name:'Day Ward',gradeIds:[],hours:{weekday:{start:'08:00',hours:12}},code:'D'}];
  record.codeConventions = { tokens: [{ token: 'D', meaning: { kind: 'slot', slotId: 'day' } }] };
  for (const [outer,inner] of [[8,8],[8,7],[7,8]]) {
    const stored = {schemaVersion:inner,departments:[record]};
    const original = JSON.stringify(stored);
    expect(() => oldParse(JSON.stringify({app:'rota',schemaVersion:outer,state:stored}))).toThrow('backup.versionTooNew');
    // Frozen DocumentStore.load guard: before engine.migrate(raw).
    const appleLoadGuard = () => {if (stored.schemaVersion > 7) throw new Error('versionTooNew'); reached = true;};
    if (inner === 8) expect(appleLoadGuard).toThrow('versionTooNew');
    expect(JSON.stringify(stored)).toBe(original);
  }
  expect(reached).toBe(false);
});

describe('230a schema 9 directory backups', () => {
  const directoryHospital = (): HospitalRecord[][number] => ({
    id: 'hospital-1',
    name: 'Ward A Hospital',
    nameAr: 'مستشفى التجربة',
    entries: [
      { id: 'entry-1', service: 'Kitchen', serviceAr: 'المطبخ', aliases: ['Catering', 'التموين'], contactType: 'extension', number: '0123', diallingContext: 'internal only', provenance: 'manual', status: 'suggested' },
      { id: 'entry-2', service: 'Main switchboard', contactType: 'switchboard', number: '+96611234567', provenance: 'manual', verifiedAt: '2026-05-20', reviewDue: '2027-05-20', status: 'confirmed' },
      { id: 'entry-3', service: 'Old lab line', serviceAr: 'المختبر القديم', contactType: 'direct', number: '059', provenance: 'manual', status: 'retired' },
    ],
  });

  it('includes the directory in every backup and restores it unchanged', () => {
    const record = newDepartmentRecord('Directory department', 'generic');
    record.hospitalId = 'hospital-1';
    const state: AppState = { schemaVersion: SCHEMA_VERSION, departments: [record], hospitals: [directoryHospital()], activeDepartmentId: record.department.id, lastBackupAt: null };
    const text = serialiseBackup(state);
    expect(JSON.parse(text).state.hospitals).toEqual(state.hospitals);
    const restored = parseBackup(text);
    expect(restored.hospitals).toEqual(state.hospitals);
    expect(restored.departments[0]!.hospitalId).toBe('hospital-1');
    expect(restored.hospitals[0]!.entries.map((e) => e.number)).toEqual(['0123', '+96611234567', '059']);
  });

  it('a schema-8 document restored into a schema-9 backup keeps its directory and gains nothing else', () => {
    const record = newDepartmentRecord('Schema-8 department', 'generic');
    const old = { schemaVersion: 8, departments: [record], hospitals: [directoryHospital()], activeDepartmentId: record.department.id, lastBackupAt: null };
    const restored = parseBackup(JSON.stringify({ app: 'rota', schemaVersion: 8, state: old }));
    expect(restored.schemaVersion).toBe(SCHEMA_VERSION);
    expect(restored.hospitals).toEqual([directoryHospital()]);
    expect(JSON.stringify(restored.departments[0]!.department)).toBe(JSON.stringify(record.department));
  });

  it('BASE schema-8 readers refuse a schema-9 directory backup before migration or writes', () => {
    let reached = false;
    const t = (key: string) => key;
    function oldParse(text: string) {
      const parsed = JSON.parse(text) as { app?: unknown; schemaVersion?: unknown; state?: unknown };
      if (parsed.app !== 'rota') throw new Error(t('backup.invalid'));
      const inner = typeof parsed.state === 'object' && parsed.state !== null ? (parsed.state as { schemaVersion?: unknown }) : {};
      const versions = [parsed, inner].filter((v) => 'schemaVersion' in v).map((v) => v.schemaVersion);
      if (versions.some((v) => !Number.isSafeInteger(v) || (v as number) < 1)) throw new Error(t('backup.invalid'));
      if (Math.max(...(versions as number[])) > 8) throw new Error(t('backup.versionTooNew'));
      reached = true;
      return {};
    }
    const record = newDepartmentRecord('Old reader directory', 'generic');
    const stored = { schemaVersion: 9, departments: [record], hospitals: [directoryHospital()] };
    const original = JSON.stringify(stored);
    for (const outer of [8, 9]) {
      expect(() => oldParse(JSON.stringify({ app: 'rota', schemaVersion: outer, state: stored }))).toThrow('backup.versionTooNew');
    }
    const appleLoadGuard = () => { if (stored.schemaVersion > 8) throw new Error('versionTooNew'); reached = true; };
    expect(appleLoadGuard).toThrow('versionTooNew');
    expect(reached).toBe(false);
    expect(JSON.stringify(stored)).toBe(original);
  });
});
