import { get, set } from 'idb-keyval';
import { describe, expect, it } from 'vitest';
import { applyRulePackSettings, rulePack } from '@rota/engine';
import { newDepartmentRecord } from './factory';
import { parseBackup } from './backup';
import { loadDocument, loadState, migrate, readSaveVersion, SaveConflictError, saveState, StateVersionError } from './persistence';
import { SCHEMA_VERSION } from './types';
import type { AppState, DepartmentRecord } from './types';

function stateWith(...names: string[]): AppState {
  const departments = names.map((n) => newDepartmentRecord(n, 'saudi-scfhs'));
  return { schemaVersion: SCHEMA_VERSION, departments, hospitals: [], activeDepartmentId: departments[0]?.department.id ?? null, lastBackupAt: null };
}

/** A v1-shaped department record: today's data plus whatever export layout an old document carried. */
function v1Record(layout: Record<string, unknown>): { record: Record<string, unknown>; departmentId: string } {
  const record = newDepartmentRecord('Surgery', 'generic');
  return { record: { ...record, exportLayout: layout }, departmentId: record.department.id };
}

describe('IndexedDB persistence', () => {
  it('saves and loads the same document', async () => {
    const state = stateWith('Surgery', 'Medicine');
    const version = await readSaveVersion();
    await saveState(state, version);
    expect(await loadState()).toEqual(state);
  });

  it('stores a save version that grows by one, and refuses a save based on an older version (review finding 3)', async () => {
    const before = await readSaveVersion();
    const first = await saveState(stateWith('Surgery'), before);
    expect(first).toBe(before + 1);
    expect((await loadDocument()).saveVersion).toBe(first);

    // A second tab still based on `before` tries to save: refused, nothing written.
    await expect(saveState(stateWith('Medicine'), before)).rejects.toBeInstanceOf(SaveConflictError);
    expect((await loadState())!.departments.map((r) => r.department.name)).toEqual(['Surgery']);
    expect(await readSaveVersion()).toBe(first);
  });

  it('keeps the IndexedDB key rota:state after the Evenrota rebrand (plan 202)', async () => {
    const state = stateWith('Invented Surgery');
    await saveState(state, await readSaveVersion());
    const stored = (await get('rota:state')) as { departments: { department: { name: string } }[] } | undefined;
    expect(stored?.departments.map((r) => r.department.name)).toEqual(['Invented Surgery']);
  });

  it('refuses a document written by a newer version', async () => {
    await set('rota:state', { schemaVersion: 99, departments: [] });
    await expect(loadState()).rejects.toBeInstanceOf(StateVersionError);
  });
});

describe('migrate', () => {
  it('fills fields missing from an older document with defaults', () => {
    const record = newDepartmentRecord('Surgery', 'generic') as Partial<ReturnType<typeof newDepartmentRecord>>;
    delete record.requestCapPerMonth;
    delete record.estimatedHolidays;
    const migrated = migrate({ schemaVersion: 1, departments: [record], activeDepartmentId: null, lastBackupAt: null });
    expect(migrated.departments[0]!.requestCapPerMonth).toBe(2);
    expect(migrated.departments[0]!.estimatedHolidays).toEqual({});
  });

  it('keeps the department data itself', () => {
    const record = newDepartmentRecord('Surgery', 'generic');
    const migrated = migrate({ schemaVersion: 1, departments: [record], activeDepartmentId: null, lastBackupAt: null });
    expect(migrated.departments[0]!.department).toEqual(record.department);
  });

  // Schema v2 (plan 012): the removed `includePhonesInPdf` toggle must not
  // survive in stored data, however it got there — a spread would keep it.
  it('reconstructs a v1 export layout without the removed PDF toggle', () => {
    const { record } = v1Record({
      organisation: 'DAMMAM HEALTH NETWORK',
      title: 'GENERAL SURGERY ROTA',
      signatures: [{ name: 'Dr. A. B. Sample', title: 'Chairman' }, { not: 'a signature' }, 'junk'],
      includePhonesInPdf: true,
      includePhonesInHtml: true,
    });
    const migrated = migrate({ schemaVersion: 1, departments: [record], activeDepartmentId: null, lastBackupAt: null });
    const layout = migrated.departments[0]!.exportLayout;
    expect('includePhonesInPdf' in layout).toBe(false);
    expect(layout.organisation).toBe('DAMMAM HEALTH NETWORK');
    expect(layout.title).toBe('GENERAL SURGERY ROTA');
    expect(layout.signatures).toEqual([{ name: 'Dr. A. B. Sample', title: 'Chairman' }]);
    expect(layout.includePhonesInHtml).toBe(true);
  });

  it('reconstructs the export layout defaults when a v1 record has none', () => {
    const { record } = v1Record({ includePhonesInPdf: true });
    delete record.exportLayout;
    const migrated = migrate({ schemaVersion: 1, departments: [record], activeDepartmentId: null, lastBackupAt: null });
    expect(migrated.departments[0]!.exportLayout).toEqual({ organisation: '', title: 'SURGERY ROTA', signatures: [], includePhonesInHtml: false });
  });

  it('loads a v1 document from IndexedDB without the removed field', async () => {
    const { record } = v1Record({ includePhonesInPdf: true });
    await set('rota:state', { schemaVersion: 1, departments: [record], activeDepartmentId: null, lastBackupAt: null });
    const loaded = await loadState();
    expect(loaded!.schemaVersion).toBe(SCHEMA_VERSION);
    expect('includePhonesInPdf' in loaded!.departments[0]!.exportLayout).toBe(false);
    expect(loaded!.departments[0]!.exportLayout.title).toBe('SURGERY ROTA');
  });

  it('restores a v1 backup without the removed field, everything else preserved', () => {
    const { record, departmentId } = v1Record({
      organisation: 'DAMMAM HEALTH NETWORK',
      title: 'GENERAL SURGERY ROTA',
      signatures: [{ name: 'Dr. A. B. Sample', title: 'Chairman' }],
      includePhonesInPdf: true,
      includePhonesInHtml: true,
    });
    const backup = JSON.stringify({ app: 'rota', schemaVersion: 1, exportedAt: '2026-05-01T10:00:00Z', state: { schemaVersion: 1, departments: [record], activeDepartmentId: departmentId, lastBackupAt: null } });
    const state = parseBackup(backup);
    expect(state.schemaVersion).toBe(SCHEMA_VERSION);
    expect('includePhonesInPdf' in state.departments[0]!.exportLayout).toBe(false);
    expect(state.departments[0]!.exportLayout).toEqual({
      organisation: 'DAMMAM HEALTH NETWORK',
      title: 'GENERAL SURGERY ROTA',
      signatures: [{ name: 'Dr. A. B. Sample', title: 'Chairman' }],
      includePhonesInHtml: true,
    });
    expect(state.departments[0]!.months).toEqual({});
    expect(state.activeDepartmentId).toBe(departmentId);
  });

  it('drops or repairs monthly inputs with invalid dates when loading (plan 018c finding 2)', async () => {
    const record = newDepartmentRecord('Surgery', 'generic');
    const raw = {
      ...record,
      department: {
        ...record.department,
        holidays: [
          { name: 'Good Day', from: '2026-04-02', to: '2026-04-02' },
          { name: 'Blank Day', from: '', to: '2026-04-03' },
          { name: 'Backwards Day', from: '2026-04-09', to: '2026-04-08' },
        ],
      },
      leaves: [
        { id: 'ok', doctorId: 'd1', from: '2026-04-01', to: '2026-04-03', type: 'annual' },
        { id: 'blank-from', doctorId: 'd1', from: '', to: '2026-04-03', type: 'annual' },
        { id: 'nonsense', doctorId: 'd1', from: '2026-02-30', to: '2026-03-02', type: 'annual' },
        { id: 'reversed', doctorId: 'd2', from: '2026-04-10', to: '2026-04-07', type: 'sick' },
      ],
      dayOffRequests: [
        { id: 'r-ok', doctorId: 'd1', date: '2026-04-05', status: 'pending', createdAt: '2026-03-01T00:00:00Z' },
        { id: 'r-blank', doctorId: 'd1', date: '', status: 'approved', createdAt: '2026-03-01T00:00:00Z' },
      ],
      preferences: [
        { id: 'p-ok', doctorId: 'd1', kind: 'avoid-date', date: '2026-04-20' },
        { id: 'p-blank', doctorId: 'd1', kind: 'want-date', date: '' },
        { id: 'p-weekday', doctorId: 'd1', kind: 'avoid-weekday', weekday: 5 },
        { id: 'p-bad-weekday', doctorId: 'd1', kind: 'avoid-weekday', weekday: 9 },
      ],
    };
    await set('rota:state', { schemaVersion: SCHEMA_VERSION, departments: [raw], activeDepartmentId: null, lastBackupAt: null });
    const loaded = (await loadState())!.departments[0]!;
    expect(loaded.leaves).toEqual([
      { id: 'ok', doctorId: 'd1', from: '2026-04-01', to: '2026-04-03', type: 'annual' },
      { id: 'reversed', doctorId: 'd2', from: '2026-04-07', to: '2026-04-10', type: 'sick' },
    ]);
    expect(loaded.dayOffRequests.map((r) => r.id)).toEqual(['r-ok']);
    expect(loaded.preferences.map((p) => p.id)).toEqual(['p-ok', 'p-weekday']);
    expect(loaded.department.holidays).toEqual([
      { name: 'Good Day', from: '2026-04-02', to: '2026-04-02' },
      { name: 'Backwards Day', from: '2026-04-08', to: '2026-04-09' },
    ]);
  });

  it('seeds missing Leave entitlements from the Preset, and keeps edited ones (plan 018c finding 13)', () => {
    const saudi = newDepartmentRecord('Surgery', 'saudi-scfhs') as Partial<ReturnType<typeof newDepartmentRecord>>;
    delete saudi.leaveEntitlements;
    const generic = newDepartmentRecord('Medicine', 'generic') as Partial<ReturnType<typeof newDepartmentRecord>>;
    delete generic.leaveEntitlements;
    const edited = { ...newDepartmentRecord('Edited', 'saudi-scfhs'), leaveEntitlements: [{ type: 'annual', days: 30, source: '' }] };
    const migrated = migrate({ schemaVersion: 2, departments: [saudi, generic, edited], activeDepartmentId: null, lastBackupAt: null });
    expect(migrated.departments[0]!.leaveEntitlements!.map((e) => [e.type, e.days])).toEqual([
      ['annual', 28],
      ['eid', 0],
      ['conference', 7],
      ['emergency', 4],
    ]);
    expect(migrated.departments[0]!.leaveEntitlements![0]!.source).toContain('SCFHS');
    expect(migrated.departments[1]!.leaveEntitlements).toEqual([]);
    expect(migrated.departments[2]!.leaveEntitlements).toEqual([{ type: 'annual', days: 30, source: '' }]);
  });

  it('repairs opening totals a NaN bug stored: non-finite or negative become 0, an all-zero row goes (plan 206y step 1)', () => {
    const record = newDepartmentRecord('Surgery', 'generic');
    const doctored = {
      ...record,
      openingTotals: [
        { doctorId: 'a', total: NaN, weekend: 0, holiday: 0 },
        { doctorId: 'b', total: 3, weekend: Infinity, holiday: -2 },
        { doctorId: 'c', total: 0, weekend: 0, holiday: 0 },
        { doctorId: 'd', total: '5' as unknown as number, weekend: 1, holiday: 0 },
      ],
    };
    const migrated = migrate({ schemaVersion: SCHEMA_VERSION, departments: [doctored], activeDepartmentId: null, lastBackupAt: null });
    expect(migrated.departments[0]!.openingTotals).toEqual([
      { doctorId: 'b', total: 3, weekend: 0, holiday: 0 },
      { doctorId: 'd', total: 5, weekend: 1, holiday: 0 },
    ]);
  });

  it('keeps valid pending kinds on months, drops junk, and omits empty maps (plan 206y step 13)', () => {
    const record = newDepartmentRecord('Surgery', 'generic');
    const doctored = {
      ...record,
      months: {
        '2026-04': {
          month: '2026-04',
          draft: [],
          pinned: [],
          revisions: [],
          pendingKinds: { '2026-04-02|s1': 'swap', '2026-04-03|s1': 'cover', '2026-04-04|s1': 'assign', '2026-04-05|s1': 7, '': 'swap' },
        },
        '2026-05': { month: '2026-05', draft: [], pinned: [], revisions: [], pendingKinds: {} },
        '2026-06': { month: '2026-06', draft: [], pinned: [], revisions: [], pendingKinds: 'swap' },
        '2026-07': { month: '2026-07', draft: [], pinned: [], revisions: [] },
      },
    };
    const migrated = migrate({ schemaVersion: SCHEMA_VERSION, departments: [doctored], activeDepartmentId: null, lastBackupAt: null });
    const months = migrated.departments[0]!.months;
    expect(months['2026-04']!.pendingKinds).toEqual({ '2026-04-02|s1': 'swap', '2026-04-03|s1': 'cover' });
    expect('pendingKinds' in months['2026-05']!).toBe(false);
    expect('pendingKinds' in months['2026-06']!).toBe(false);
    expect('pendingKinds' in months['2026-07']!).toBe(false);
    expect(JSON.stringify(months['2026-07']!)).toBe('{"month":"2026-07","draft":[],"pinned":[],"revisions":[]}');
  });

  it('rejects things that are not app-state documents', () => {
    expect(() => migrate(null)).toThrow();
    expect(() => migrate({ departments: [] })).toThrow();
    expect(() => migrate({ schemaVersion: 1, departments: [{ presetId: 'generic' }] })).toThrow();
  });
});


describe('218b schema 5 duty fields', () => {
  it('coordinates schema 5 and validates 4→5 without inserting fields', () => {
    expect(SCHEMA_VERSION).toBe(11);
    const state = stateWith('Duty');
    const original = JSON.stringify(state.departments.map(r => r.department));
    for (const version of [1,2,3,4,5]) {
      expect(JSON.stringify(migrate({...state, schemaVersion: version}).departments.map(r => r.department))).toBe(original);
    }
  });
  it('refuses malformed FTE/session defaults without overwriting the stored document', async () => {
    for (const version of [4,5]) for (const bad of [0,-0.1,1.1,NaN,Infinity,'0.6',null]) {
      const state = stateWith('Invalid');
      state.schemaVersion = version;
      state.departments[0]!.department.doctors = [{id:'d',name:'Test',gradeId:'junior',contractedFraction:bad as number}];
      await set('rota:state', state);
      await expect(loadDocument()).rejects.toThrow(/fraction/);
      expect(await get('rota:state')).toEqual(state);
    }
    for (const bad of [-1,25,NaN,Infinity,'8',null,[]]) {
      const state = stateWith('Invalid');
      state.departments[0]!.department.sessionHours = (typeof bad === 'number' || typeof bad === 'string' ? {orDay:bad} : bad) as never;
      await set('rota:state', state);
      await expect(loadDocument()).rejects.toThrow(/session/i);
      expect(await get('rota:state')).toEqual(state);
    }
  });
});


describe('219b schema 6 cycle fields', () => {
  it('coordinates schema 6 and validates 5→6 without inserting fields', () => {
    const state = stateWith('Cycles');
    const original = JSON.stringify(state.departments.map(r => r.department));
    for (const version of [1,2,3,4,5,6]) {
      expect(JSON.stringify(migrate({...state, schemaVersion: version}).departments.map(r => r.department))).toBe(original);
    }
  });
  const cycleRecord = () => {
    const state = stateWith('Cycles');
    state.departments[0]!.department.doctors = [{id:'a',name:'Doctor A',gradeId:'senior'},{id:'b',name:'Doctor B',gradeId:'senior'}];
    state.departments[0]!.department.slots = [{id:'s',name:'Day Ward',gradeIds:['senior'],hours:{weekday:{start:'08:00',hours:12}}}];
    return state;
  };
  it('keeps a valid cycle through migration and the department JSON unchanged', () => {
    const state = cycleRecord();
    state.departments[0]!.department.slots[0]!.cycle = {anchorDate:'2026-03-29',onDays:7,offDays:7,phases:[{doctorId:'a',line:0},{doctorId:'b',line:1}],fairnessUnit:'blocks'};
    const original = JSON.stringify(state.departments[0]!.department);
    for (const version of [5,6]) {
      expect(JSON.stringify(migrate({...state, schemaVersion: version}).departments[0]!.department)).toBe(original);
    }
  });
  it('refuses malformed cycles without overwriting the stored document', async () => {
    const good = {anchorDate:'2026-03-29',onDays:7,offDays:7,phases:[{doctorId:'a',line:0}]};
    const bad = [
      'cycle', [], null,
      {...good, anchorDate:'2026-02-30'}, {...good, onDays:0}, {...good, offDays:-1},
      {...good, onDays:4, offDays:3}, {...good, fairnessUnit:'other'},
      {...good, phases:[{doctorId:'a',line:2}]}, {...good, phases:[{doctorId:'unknown',line:0}]},
      {...good, phases:[{doctorId:'a',line:0},{doctorId:'a',line:1}]}, {...good, phases:'a'},
    ];
    for (const version of [5,6]) for (const cycle of bad) {
      const state = cycleRecord();
      state.schemaVersion = version;
      state.departments[0]!.department.slots[0]!.cycle = cycle as never;
      await set('rota:state', state);
      await expect(loadDocument()).rejects.toThrow(/cycle/i);
      expect(await get('rota:state')).toEqual(state);
    }
  });
  it('refuses a cycle alongside Night Float without overwriting the stored document', async () => {
    const state = cycleRecord();
    state.schemaVersion = 6;
    const slot = state.departments[0]!.department.slots[0]!;
    slot.nightFloat = {blockLength:7,restDaysAfter:2};
    slot.cycle = {anchorDate:'2026-03-29',onDays:7,offDays:7};
    await set('rota:state', state);
    await expect(loadDocument()).rejects.toThrow(/cycle/i);
    expect(await get('rota:state')).toEqual(state);
  });
});

describe('222b schema 7 rule-pack provenance', () => {
  it('coordinates schema 7 and validates 6→7 without inserting fields', () => {
    const state = stateWith('Packs');
    const original = JSON.stringify(state.departments.map(r => r.department));
    for (const version of [1,2,3,4,5,6,7]) {
      expect(JSON.stringify(migrate({...state, schemaVersion: version}).departments.map(r => r.department))).toBe(original);
    }
    for (const record of state.departments) expect('rulePack' in record).toBe(false);
  });
  const packRecord = () => {
    const state = stateWith('Packs');
    state.departments[0]!.department.rules = applyRulePackSettings(state.departments[0]!.department.rules, rulePack('eng-tcs'));
    state.departments[0]!.rulePack = { id: 'eng-tcs', version: 1, appliedAt: '2026-05-04', pending: ['eng-weekly-48', 'eng-exception-long-5', 'eng-exception-days-8'] };
    return state;
  };
  it('keeps valid provenance through migration and the department JSON unchanged', () => {
    const state = packRecord();
    const original = JSON.stringify(state.departments[0]!.department);
    for (const version of [6, 7]) {
      const migrated = migrate({...state, schemaVersion: version});
      expect(JSON.stringify(migrated.departments[0]!.department)).toBe(original);
      expect(migrated.departments[0]!.rulePack).toEqual(state.departments[0]!.rulePack);
    }
    const overlay = stateWith('Overlay');
    overlay.departments[0]!.department.rules = applyRulePackSettings(overlay.departments[0]!.department.rules, rulePack('acgme-em'));
    overlay.departments[0]!.rulePack = { id: 'acgme-em', version: 1, appliedAt: '2026-05-04', modifiedAt: '2026-05-09', pending: ['em-equivalent-rest'] };
    expect(migrate({...overlay, schemaVersion: 6}).departments[0]!.rulePack).toEqual(overlay.departments[0]!.rulePack);
  });
  it('refuses malformed provenance without overwriting the stored document', async () => {
    const good = { id: 'eng-tcs', version: 1, appliedAt: '2026-05-04', pending: ['eng-weekly-48', 'eng-exception-long-5', 'eng-exception-days-8'] };
    const bad = [
      'eng-tcs', [], null, 7,
      {...good, id: 'no-such-pack'},
      {...good, version: 2},
      {...good, version: 1.5},
      {...good, appliedAt: '2026-02-30'},
      {...good, appliedAt: 20260504},
      {...good, modifiedAt: 'yesterday'},
      {...good, pending: 'eng-weekly-48'},
      {...good, pending: ['eng-weekly-48', 'acgme-weekly-80']},
      {...good, pending: ['']},
    ];
    for (const version of [6, 7]) for (const rulePackValue of bad) {
      const state = packRecord();
      state.schemaVersion = version;
      state.departments[0]!.rulePack = rulePackValue as never;
      await set('rota:state', state);
      await expect(loadDocument()).rejects.toThrow(/rule pack/i);
      expect(await get('rota:state')).toEqual(state);
    }
    await set('rota:state', packRecord());
    const loaded = await loadState();
    expect(loaded!.departments[0]!.rulePack).toEqual(good);
  });
});

describe('217b schema 8 Slot codes and remembered conventions', () => {
  it('coordinates schema 8 and validates 7→8 without inserting fields', () => {
    const state = stateWith('Codes');
    const original = JSON.stringify(state.departments.map(r => r.department));
    for (const version of [1,2,3,4,5,6,7,8]) {
      expect(JSON.stringify(migrate({...state, schemaVersion: version}).departments.map(r => r.department))).toBe(original);
    }
    for (const record of state.departments) expect('codeConventions' in record).toBe(false);
  });
  const codesRecord = () => {
    const state = stateWith('Codes');
    state.departments[0]!.department.slots = [
      {id:'day',name:'Day Ward',gradeIds:[],hours:{weekday:{start:'08:00',hours:12}},code:'D'},
      {id:'night',name:'Night',gradeIds:[],hours:{weekday:{start:'20:00',hours:12}},code:'و۲'},
    ];
    state.departments[0]!.codeConventions = { tokens: [
      { token: 'D', meaning: { kind: 'slot', slotId: 'day' } },
      { token: 'و۲', meaning: { kind: 'slot', slotId: 'night' } },
      { token: 'A', meaning: { kind: 'leave', type: 'annual' } },
      { token: 'X', meaning: { kind: 'off' } },
    ] };
    return state;
  };
  it('keeps valid codes and conventions through migration with the department JSON unchanged', () => {
    const state = codesRecord();
    const original = JSON.stringify(state.departments[0]!.department);
    for (const version of [7, 8]) {
      const migrated = migrate({...state, schemaVersion: version});
      expect(JSON.stringify(migrated.departments[0]!.department)).toBe(original);
      expect(migrated.departments[0]!.codeConventions).toEqual(state.departments[0]!.codeConventions);
    }
  });
  it('refuses malformed Slot codes without overwriting the stored document', async () => {
    for (const version of [7, 8]) for (const bad of ['', ' D', 'D ', 'ABCDE', 'D/N', 'D,N', 7, null, {}]) {
      const state = codesRecord();
      state.schemaVersion = version;
      state.departments[0]!.department.slots[0]!.code = bad as never;
      await set('rota:state', state);
      await expect(loadDocument()).rejects.toThrow(/code/i);
      expect(await get('rota:state')).toEqual(state);
    }
    // Arabic-Indic digits fold onto ASCII digits: n١ collides with N1.
    for (const version of [7, 8]) {
      const state = codesRecord();
      state.schemaVersion = version;
      state.departments[0]!.department.slots = [
        {id:'a',name:'A',gradeIds:[],hours:{weekday:{start:'08:00',hours:12}},code:'N1'},
        {id:'b',name:'B',gradeIds:[],hours:{weekday:{start:'08:00',hours:12}},code:'n١'},
      ];
      await set('rota:state', state);
      await expect(loadDocument()).rejects.toThrow(/another Slot/i);
      expect(await get('rota:state')).toEqual(state);
    }
    await set('rota:state', codesRecord());
    const loaded = await loadState();
    expect(loaded!.departments[0]!.department.slots.map(slot => slot.code)).toEqual(['D', 'و۲']);
  });
  it('refuses malformed conventions without overwriting the stored document', async () => {
    const good: DepartmentRecord['codeConventions'] = { tokens: [{ token: 'D', meaning: { kind: 'slot', slotId: 'day' } }] };
    const bad = [
      'D', [], null, 8, {}, { tokens: 'D' }, { tokens: {} },
      { tokens: [null, 'D', 7] },
      { tokens: [{ meaning: { kind: 'off' } }] },
      { tokens: [{ token: '', meaning: { kind: 'off' } }] },
      { tokens: [{ token: ' D', meaning: { kind: 'off' } }] },
      { tokens: [{ token: 'D' }] },
      { tokens: [{ token: 'D', meaning: { kind: 'unknown' } }] },
      { tokens: [{ token: 'D', meaning: { kind: 'slot' } }] },
      { tokens: [{ token: 'D', meaning: { kind: 'slot', slotId: '' } }] },
      { tokens: [{ token: 'D', meaning: { kind: 'slot', slotId: 7 } }] },
      { tokens: [{ token: 'D', meaning: { kind: 'newSlot', newSlot: { name: 'N' } } }] },
      { tokens: [{ token: 'D', meaning: { kind: 'leave' } }] },
      { tokens: [{ token: 'D', meaning: { kind: 'leave', type: '' } }] },
      { tokens: [{ token: 'D', meaning: 'off' }] },
    ];
    for (const version of [7, 8]) for (const conventions of bad) {
      const state = codesRecord();
      state.schemaVersion = version;
      (state.departments[0] as unknown as Record<string, unknown>).codeConventions = conventions;
      await set('rota:state', state);
      await expect(loadDocument()).rejects.toThrow(/conventions/i);
      expect(await get('rota:state')).toEqual(state);
    }
    // The good shape still loads, and a stale Slot reference is tolerated
    // (the next import prunes it), never repaired here.
    const state = codesRecord();
    state.departments[0]!.codeConventions = { tokens: [{ token: 'OLD', meaning: { kind: 'slot', slotId: 'deleted' } }, ...good.tokens] };
    await set('rota:state', state);
    const loaded = await loadState();
    expect(loaded!.departments[0]!.codeConventions).toEqual(state.departments[0]!.codeConventions);
  });
});
