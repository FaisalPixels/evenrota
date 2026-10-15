import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { get, set, del } from 'idb-keyval';
import { addEntry, createHospital, markChecked, retireEntry } from '../features/directory/ops';
import type { HospitalRecord } from '../features/directory/types';
import { newDepartmentRecord } from './factory';
import { parseBackup, serialiseBackup } from './backup';
import { loadDocument, loadState, migrate, saveState } from './persistence';
import { SCHEMA_VERSION } from './types';

function directoryHospital(): HospitalRecord {
  const deps = { newId: (n => () => `hosp-${n++}`)(0), today: () => '2026-05-20' };
  let hospitals = createHospital([], { name: 'Ward A Hospital', nameAr: 'مستشفى التجربة' }, deps);
  hospitals = [{ ...hospitals[0]!, id: 'hospital-1' }];
  const withKitchen = addEntry(hospitals[0]!, {
    service: 'Kitchen',
    serviceAr: 'المطبخ',
    aliases: ['Catering', 'التموين'],
    contactType: 'extension',
    number: '0123',
    diallingContext: 'internal only',
    hours: 'Sun–Thu 07:00–15:00',
    provenance: 'manual',
  }, { ...deps, newId: () => 'entry-1' });
  let hospital = addEntry(withKitchen, {
    service: 'Main switchboard',
    contactType: 'switchboard',
    number: '+96611234567',
    provenance: 'manual',
  }, { ...deps, newId: () => 'entry-2' });
  hospital = addEntry(hospital, {
    service: 'Old lab line',
    serviceAr: 'المختبر القديم',
    contactType: 'direct',
    number: '059',
    provenance: 'manual',
  }, { ...deps, newId: () => 'entry-3' });
  hospital = markChecked(hospital, 'entry-2', { ...deps, newId: () => 'unused' }, '2027-05-20');
  hospital = retireEntry(hospital, 'entry-3');
  return { ...hospital, id: 'hospital-1' };
}

function directoryState(version = SCHEMA_VERSION) {
  const record = newDepartmentRecord('Directory department', 'generic');
  record.hospitalId = 'hospital-1';
  return { schemaVersion: version, departments: [record], hospitals: [directoryHospital()], activeDepartmentId: record.department.id, lastBackupAt: null };
}

describe('230a schema 9 hospital directory', () => {
  it('coordinates web and Apple schema constants', () => {
    expect(SCHEMA_VERSION).toBe(11);
    expect(readFileSync('../../apple/Evenrota/Store/DocumentStore.swift', 'utf8')).toContain('static let schemaVersion = 11');
  });

  it('appends one validating step: absent hospitals load as [] on every older version', () => {
    const record = newDepartmentRecord('Old department', 'generic');
    for (const version of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
      const raw = { schemaVersion: version, departments: [JSON.parse(JSON.stringify(record))], activeDepartmentId: record.department.id, lastBackupAt: null };
      const migrated = migrate(raw);
      expect(migrated.schemaVersion).toBe(11);
      expect(migrated.hospitals).toEqual([]);
      expect('hospitals' in raw).toBe(false);
      expect(JSON.stringify(migrated.departments[0]!.department)).toBe(JSON.stringify(record.department));
    }
  });

  it('never renames or reorders earlier steps: 1..8 documents keep their departments byte-identically', () => {
    const state = directoryState();
    const originalDepartment = JSON.stringify(state.departments[0]!.department);
    for (const version of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
      const migrated = migrate({ ...state, schemaVersion: version });
      expect(JSON.stringify(migrated.departments[0]!.department)).toBe(originalDepartment);
      expect(migrated.hospitals).toEqual(state.hospitals);
    }
  });

  it('round-trips the whole directory through storage and backup, digits exact', async () => {
    const state = directoryState();
    await set('rota:state', { ...state, saveVersion: 4 });
    const loaded = await loadDocument();
    expect(loaded.state!.hospitals).toEqual(state.hospitals);
    expect(loaded.state!.departments[0]!.hospitalId).toBe('hospital-1');
    const numbers = loaded.state!.hospitals[0]!.entries.map((e) => e.number);
    expect(numbers).toEqual(['0123', '+96611234567', '059']);
    const restored = parseBackup(serialiseBackup(loaded.state!));
    expect(restored.hospitals).toEqual(state.hospitals);
    expect(await saveState(restored, loaded.saveVersion)).toBe(5);
    expect((await loadState())!.hospitals).toEqual(state.hospitals);
    await del('rota:state');
  });

  it('keeps a department without hospitalId exactly as it was', () => {
    const state = directoryState();
    delete state.departments[0]!.hospitalId;
    const migrated = migrate(state);
    expect('hospitalId' in migrated.departments[0]!).toBe(false);
    expect(migrated.hospitals).toEqual(state.hospitals);
  });

  const malformedHospitals = [
    null, {}, 'hospital', 8,
    { id: 'h', name: 'Ward A Hospital' },
    { id: '', name: 'Ward A Hospital', entries: [] },
    { id: 'h', name: '  ', entries: [] },
    { id: 'h', name: 'Ward A Hospital', nameAr: '', entries: [] },
    { id: 'h', name: 'Ward A Hospital', entries: {} },
    { id: 'h', name: 'Ward A Hospital', entries: [null] },
    { id: 'h', name: 'Ward A Hospital', entries: [{ id: 'e', service: 'Kitchen', number: '0123', contactType: 'extension', status: 'suggested', provenance: 'manual' }] },
    { id: 'h', name: 'Ward A Hospital', entries: [{ id: 'e', service: ' ', number: '0123', contactType: 'extension', status: 'suggested', provenance: 'manual' }] },
    { id: 'h', name: 'Ward A Hospital', entries: [{ id: 'e', service: 'Kitchen', contactType: 'extension', status: 'suggested', provenance: 'manual' }] },
    { id: 'h', name: 'Ward A Hospital', entries: [{ id: 'e', service: 'Kitchen', number: '', contactType: 'extension', status: 'suggested', provenance: 'manual' }] },
    { id: 'h', name: 'Ward A Hospital', entries: [{ id: 'e', service: 'Kitchen', number: '٠١٢٣', contactType: 'extension', status: 'suggested', provenance: 'manual' }] },
    { id: 'h', name: 'Ward A Hospital', entries: [{ id: 'e', service: 'Kitchen', number: '0123', contactType: 'mobile', status: 'suggested', provenance: 'manual' }] },
    { id: 'h', name: 'Ward A Hospital', entries: [{ id: 'e', service: 'Kitchen', number: '0123', contactType: 'extension', status: 'approved', provenance: 'manual' }] },
    { id: 'h', name: 'Ward A Hospital', entries: [{ id: 'e', service: 'Kitchen', number: '0123', contactType: 'extension', status: 'suggested', provenance: 'guess' }] },
    { id: 'h', name: 'Ward A Hospital', entries: [{ id: 'e', service: 'Kitchen', number: '0123', contactType: 'extension', status: 'suggested', provenance: 'manual', verifiedAt: 'yesterday' }] },
    { id: 'h', name: 'Ward A Hospital', entries: [{ id: 'e', service: 'Kitchen', number: '0123', contactType: 'extension', status: 'suggested', provenance: 'manual', reviewDue: '2026-13-01' }] },
    { id: 'h', name: 'Ward A Hospital', entries: [{ id: 'e', service: 'Kitchen', number: '0123', contactType: 'extension', status: 'suggested', provenance: 'manual', aliases: 'Catering' }] },
  ];

  it('refuses malformed hospitals and entries with nothing written, on 8 and 9 documents', async () => {
    for (const version of [8, 9]) for (const hospitals of malformedHospitals) {
      const state = directoryState(version);
      (state as unknown as Record<string, unknown>).hospitals = hospitals;
      await set('rota:state', state);
      expect(() => migrate(state)).toThrow(/hospital|directory entry/i);
      await expect(loadDocument()).rejects.toThrow(/hospital|directory entry/i);
      expect(await get('rota:state')).toEqual(state);
      expect(() => parseBackup(JSON.stringify({ app: 'rota', schemaVersion: version, state }))).toThrow(/hospital|directory entry/i);
    }
    await del('rota:state');
  });

  it('refuses a malformed department hospital link with nothing written', async () => {
    for (const hospitalId of [7, '', {}, null]) {
      const state = directoryState(9);
      (state.departments[0] as unknown as Record<string, unknown>).hospitalId = hospitalId;
      await set('rota:state', state);
      expect(() => migrate(state)).toThrow(/hospital link/i);
      await expect(loadDocument()).rejects.toThrow(/hospital link/i);
      expect(await get('rota:state')).toEqual(state);
    }
    await del('rota:state');
  });

  it('rejects future schema 12 in either envelope or state', () => {
    for (const [outer, inner] of [[12, 11], [11, 12], [12, 12]]) {
      expect(() => parseBackup(JSON.stringify({ app: 'rota', schemaVersion: outer, state: directoryState(inner) }))).toThrow(/version/);
    }
    expect(() => migrate(directoryState(12))).toThrow(/version/);
  });
});

// Frozen schema-8 reader guards (the d611c7b shapes): a schema-8 build must
// refuse a schema-9 document before migrate() ever runs, so the directory is
// never silently dropped by an older tab or device.
it('schema-8 BASE guards refuse schema-9 data before migrate/write', () => {
  let reached = false;
  const state = directoryState(9);
  for (const [outer, inner] of [[9, 9], [9, 8], [8, 9]]) {
    const raw = JSON.parse(JSON.stringify({ app: 'rota', schemaVersion: outer, state: { ...state, schemaVersion: inner } }));
    const oldParse = () => {
      const nested = typeof raw.state === 'object' && raw.state !== null ? raw.state : {};
      const versions = [raw, nested].filter((v) => 'schemaVersion' in v).map((v) => v.schemaVersion);
      if (versions.some((v) => !Number.isSafeInteger(v) || v < 1)) throw new Error('invalid');
      if (Math.max(...(versions as number[])) > 8) throw new Error('backup.versionTooNew');
      reached = true;
    };
    expect(oldParse).toThrow('backup.versionTooNew');
  }
  const stored = state;
  const original = JSON.stringify(stored);
  const oldLoad = () => { if (stored.schemaVersion > 8) throw new Error('StateVersionError'); reached = true; };
  expect(oldLoad).toThrow('StateVersionError');
  expect(reached).toBe(false);
  expect(JSON.stringify(stored)).toBe(original);
});
