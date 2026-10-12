import { describe, expect, it } from 'vitest';
import { buildCodesExportModel } from './codesModel';
import { buildExportModel } from './model';
import { department } from './test-fixtures';
import { parsePersonGrid } from '../../import/rota/personGrid';
import { prefillCodeConventions, resolveCodeMeaning, diffCodesImport } from '../../import/rota/codes';
import { parseBackup } from '../../state/backup';
import { SCHEMA_VERSION } from '../../state/types';
import { validateRota, type Call } from '@rota/engine';
const generatedAt='2026-05-01T12:00:00Z';

describe('217a codes export model', () => {
  it('builds person rows, calendar columns, metadata and a full department legend without phones', () => {
    const r=department();r.department.slots[0]!.code='D';r.department.slots[1]!.code='و۱';
    r.department.slots[1]!.hours.weekend={start:'07:00',hours:24};r.department.slots[1]!.weekdays=[0,1,2,3,4];
    const m=buildCodesExportModel(r,'2026-05',{generatedAt});
    expect(m.monthTitle).toBe('MAY 2026');expect(m.generatedAt).toBe(generatedAt);expect(m.draft).toBe(false);expect(m.revisionLabel).toBe('1st revise');
    expect(m.columns).toHaveLength(31);expect(m.columns[11]).toMatchObject({date:'2026-05-12',dateLabel:'12-May-26',day:'Tuesday'});
    expect(m.rows.find(row=>row.doctorId===r.department.doctors[0]!.id)!.cells[11]).toBe('D');
    expect(m.legend).toEqual(r.department.slots.map(s=>({slotId:s.id,code:s.code,name:s.name,hours:s.hours,weekdays:s.weekdays ?? [0,1,2,3,4,5,6]})));
    expect(JSON.stringify(m)).not.toContain('0500000001');expect(m.grid[0]).toEqual(['Person',...m.columns.map(c=>c.date)]);
  });
  it('missing codes retain Slot names as tokens, never invent D/E/N; unassigned cells remain blank/unknown', () => {
    const r=department();const before=JSON.stringify(r);const m=buildCodesExportModel(r,'2026-05',{generatedAt});
    expect(m.legend.map(l=>l.code)).toEqual(['Consultant','Junior Ward']);
    expect(m.rows[0]!.cells[0]).toBe('');expect(m.conventions.blank).toEqual({kind:'unknown'});
    expect(JSON.stringify(r)).toBe(before);expect(JSON.stringify(r)).not.toContain('"code"');
  });
  it('uses latest published Calls and retains multiple distinct codes and staffing doctors with stable spaced-slash transport', () => {
    const r=department();const [a,b]=r.department.slots;const [one,two]=r.department.doctors;
    a!.code='D';b!.code='N';a!.count={weekday:2};
    r.months['2026-05']!.revisions[0]!.calls=[{date:'2026-05-12',slotId:a!.id,doctorId:one!.id},{date:'2026-05-12',slotId:a!.id,doctorId:two!.id},{date:'2026-05-12',slotId:b!.id,doctorId:one!.id}];
    r.months['2026-05']!.draft=[];
    const m=buildCodesExportModel(r,'2026-05',{generatedAt});
    expect(m.rows.find(row=>row.doctorId===one!.id)!.cells[11]).toBe('D / N');
    expect(m.rows.find(row=>row.doctorId===two!.id)!.cells[11]).toBe('D');
    expect(m.rows.find(row=>row.doctorId===one!.id)!.conflicts).toEqual(['2026-05-12']);
    expect(m.legend).toHaveLength(2);
  });
  it('pure grid text round-trips tokens, coordinates, Arabic code, and all Calls with reviewed conventions', () => {
    const r=department();r.department.slots[0]!.code='D';r.department.slots[1]!.code='و۱';
    const m=buildCodesExportModel(r,'2026-05',{generatedAt});const p=parsePersonGrid(m.grid);const conventions=prefillCodeConventions(p,m.conventions);
    expect(p.columns.map(c=>c.date)).toEqual(m.columns.map(c=>c.date));
    const calls:Call[]=[];
    for(const row of p.rows) for(const cell of row.cells) for(const token of cell.tokens) {
      const meaning=resolveCodeMeaning(token,conventions);
      if(meaning.kind==='slot'&&'slotId' in meaning) calls.push({date:cell.date,slotId:meaning.slotId,doctorId:r.department.doctors.find(d=>d.name.replace(/^Dr\. /,'')===row.name)!.id});
    }
    expect(diffCodesImport(r.months['2026-05']!.revisions[0]!.calls,calls).counts).toEqual({added:0,removed:0,kept:2});
    const token=p.tokens.find(t=>t.token==='و۱')!;expect(token.count).toBe(1);
    const source=token.sources[0]!;expect(m.grid[source.row]![source.col]).toBe('و۱');
    expect(source.col).toBe(12);expect(source.index).toBe(0);
  });
  it('round-trips multi-code cells without silently resolving a same-person/date conflict', () => {
    const r=department();const [a,b]=r.department.slots;const doctorId=r.department.doctors[0]!.id;a!.code='D';b!.code='N';
    r.months['2026-05']!.revisions[0]!.calls=[{date:'2026-05-12',slotId:a!.id,doctorId},{date:'2026-05-12',slotId:b!.id,doctorId}];
    const m=buildCodesExportModel(r,'2026-05',{generatedAt});const p=parsePersonGrid(m.grid);
    expect(p.rows.find(row=>row.name==='Cons One')!.cells[11]!.tokens).toEqual(['D','N']);
    expect(m.rows.find(row=>row.doctorId===doctorId)!.conflicts).toEqual(['2026-05-12']);
  });
  it('old department and invented backup lacking codes/kinds still parse, validate and export', () => {
    const r=department();const state={schemaVersion:SCHEMA_VERSION,departments:[r],activeDepartmentId:r.department.id,lastBackupAt:null};
    const restored=parseBackup(JSON.stringify({app:'rota',schemaVersion:SCHEMA_VERSION,state}));
    const old=restored.departments[0]!;
    expect(old.preferences).toEqual([]);expect(old.department.slots.every(s=>s.code===undefined)).toBe(true);
    expect(buildCodesExportModel(old,'2026-05',{generatedAt}).rows).not.toHaveLength(0);
    expect(buildExportModel(old,'2026-05')).toEqual(buildExportModel(r,'2026-05'));
    expect(validateRota({department:old.department,month:'2026-05',calls:old.months['2026-05']!.revisions[0]!.calls})).toEqual(validateRota({department:r.department,month:'2026-05',calls:r.months['2026-05']!.revisions[0]!.calls}));
  });
  it('code requests survive read sanitisation without a schema bump, and removal restores legacy absence', () => {
    const r=department();const slotId=r.department.slots[0]!.id;r.department.slots[0]!.code='و١';
    r.preferences=[{id:'want',kind:'want-slot',doctorId:r.department.doctors[0]!.id,slotId}];
    const state={schemaVersion:SCHEMA_VERSION,departments:[r],activeDepartmentId:r.department.id,lastBackupAt:null};
    const restored=parseBackup(JSON.stringify({app:'rota',schemaVersion:SCHEMA_VERSION,state})).departments[0]!;
    expect(restored.preferences).toEqual(r.preferences);expect(restored.department.slots[0]!.code).toBe('و١');
    delete restored.department.slots[0]!.code;restored.preferences=[];
    expect(JSON.stringify(restored.department.slots[0])).not.toContain('"code"');expect(restored.preferences).toEqual([]);expect(SCHEMA_VERSION).toBe(2);
  });
  it('never changes existing name-grid export bytes when optional codes are added', () => {
    const r=department();const before=JSON.stringify(buildExportModel(r,'2026-05'));r.department.slots[0]!.code='N';
    expect(JSON.stringify(buildExportModel(r,'2026-05'))).toBe(before);
  });
});
