import { describe, expect, it } from 'vitest';
import { backupFileName, parseBackup, serialiseBackup } from './backup';
import { newDepartmentRecord } from './factory';
import { SCHEMA_VERSION } from './types';
import type { AppState } from './types';

describe('backups', () => {
  it('round-trips the whole document', () => {
    const record = newDepartmentRecord('Surgery', 'saudi-scfhs');
    const state: AppState = { schemaVersion: SCHEMA_VERSION, departments: [record], activeDepartmentId: record.department.id, lastBackupAt: null };
    expect(parseBackup(serialiseBackup(state))).toEqual(state);
  });

  it('marks the file as a Rota backup', () => {
    const parsed = JSON.parse(serialiseBackup({ schemaVersion: SCHEMA_VERSION, departments: [], activeDepartmentId: null, lastBackupAt: null }));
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
    const parsed = JSON.parse(serialiseBackup({ schemaVersion: SCHEMA_VERSION, departments: [], activeDepartmentId: null, lastBackupAt: null }));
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
    const text = JSON.stringify({ app: 'rota', schemaVersion: 2, exportedAt: '2026-01-01T09:00:00.000Z', state: { schemaVersion: 2, departments: [], activeDepartmentId: null, lastBackupAt: null } });
    expect(parseBackup(text)).toEqual({ schemaVersion: SCHEMA_VERSION, departments: [], activeDepartmentId: null, lastBackupAt: null });
  });
});


it('218b schema 5 round-trips session defaults and fractional FTE, preserves unknowns, refuses future 6', () => {
  const record = newDepartmentRecord('Duty backup', 'generic');
  record.department.sessionHours = {orDay:8,opdAm:4,opdPm:3.5,academicDay:6};
  record.department.doctors = [{id:'d',name:'سارة أحمد ١ ۲',gradeId:'junior',contractedFraction:0.6}];
  const state = {schemaVersion:5,departments:[record],activeDepartmentId:record.department.id,lastBackupAt:null};
  expect(parseBackup(serialiseBackup(state))).toEqual(state);
  const malformed = JSON.parse(serialiseBackup(state));
  malformed.state.departments[0].department.doctors[0].contractedFraction = '0.6';
  expect(() => parseBackup(JSON.stringify(malformed))).toThrow(/fraction/);
  for (const [outer,inner] of [[6,5],[5,6],[6,6]]) expect(() => parseBackup(JSON.stringify({app:'rota',schemaVersion:outer,state:{...state,schemaVersion:inner}}))).toThrow(/newer/);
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
