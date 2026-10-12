import { describe, expect, it } from 'vitest';
import { parsePersonGrid } from './personGrid';
import { parseRotaGrid } from './parse';

describe('217a person-major parser', () => {
  it('collects one-letter tokens and exact zero-based coordinates without the name marker filter', () => {
    const p=parsePersonGrid([['Doctor','2026-04-01','2026-04-02'],['Dr. Test One','D','N'],['Test Two','D','']]);
    expect(p.headerRow).toBe(0);expect(p.personColumn).toBe(0);expect(p.months).toEqual(['2026-04']);
    expect(p.rows.map(r=>r.name)).toEqual(['Test One','Test Two']);
    expect(p.tokens.find(t=>t.token==='D')).toEqual({token:'D',count:2,sources:[{row:1,col:1,index:0},{row:2,col:1,index:0}]});
    expect(p.tokens.find(t=>t.token==='')).toEqual({token:'',count:1,sources:[{row:2,col:2,index:0}]});
  });
  it('reads a grade band above the header and grade bands between groups using the existing classifier', () => {
    const p=parsePersonGrid([['Junior residents'],['Name','1-Apr-26'],['Test Junior','D'],['Senior residents'],['Test Senior','N']]);
    expect(p.rows.map(r=>r.hint)).toEqual(['junior','senior']);
    expect(p.warnings).toEqual([]);
  });
  it('supports a two-level date header and an explicit person-column review override', () => {
    const grid=[['Doctor','Dates',''],['','2026-04-01','2026-04-02'],['Test One','D','N']];
    expect(parsePersonGrid(grid).columns.map(c=>c.date)).toEqual(['2026-04-01','2026-04-02']);
    expect(parsePersonGrid([['Staff','2026-04-01'],['Test One','D']],{personColumn:0,headerRow:0}).rows).toHaveLength(1);
  });
  it('continues merged names but never continues across a blank row or grade band', () => {
    const p=parsePersonGrid([['Person','2026-04-01'],['Test One','D'],['','N'],[],['','E']]);
    expect(p.rows.map(r=>r.name)).toEqual(['Test One','Test One']);
    expect(p.warnings).toContainEqual({kind:'person-missing',row:4});
  });
  it('skips and counts labelled and numeric-only totals rather than creating people', () => {
    const p=parsePersonGrid([['Name','2026-04-01'],['Test One','D'],['Total','1'],['مجموع','١'],['۲','۳']]);
    expect(p.totalsRows).toBe(3);expect(p.rows).toHaveLength(1);
    expect(p.warnings.filter(w=>w.kind==='totals-row')).toHaveLength(3);
  });
  it('ruling T splits spaced slash and newlines, preserves D/N, and requires confirmed plus/comma', () => {
    const grid=[['Name','2026-04-01'],['Test One','D / E\nN'],['Test Two','D/N'],['Test Three','D + N, E']];
    expect(parsePersonGrid(grid).rows.map(r=>r.cells[0]!.tokens)).toEqual([['D','E','N'],['D/N'],['D + N, E']]);
    expect(parsePersonGrid(grid,{split:{plus:true,comma:true}}).rows[2]!.cells[0]!.tokens).toEqual(['D','N','E']);
  });
  it('preserves Arabic token spelling and normalises both date digit families', () => {
    const p=parsePersonGrid([['اسم الطبيب','٢٠٢٦-٠٤-٠١','۲۰۲۶-۰۴-۰۲'],['طبيب تجريبي','و١','و۱']]);
    expect(p.columns.map(c=>c.date)).toEqual(['2026-04-01','2026-04-02']);
    expect(p.tokens.map(t=>t.token)).toEqual(['و١','و۱']);
  });
  it('holds blank separately from explicit OFF; it assigns neither any meaning', () => {
    const p=parsePersonGrid([['Name','2026-04-01','2026-04-02'],['Test One','','OFF']]);
    expect(p.rows[0]!.cells.map(c=>c.tokens)).toEqual([[''],['OFF']]);
    expect(JSON.stringify(p)).not.toContain('kind":"off');
  });
  it('keeps two months and marks reviewed out-of-month cells as spill, preserving their coordinates', () => {
    const grid=[['Name','2026-04-30','2026-05-01'],['Test One','D','N'],['2026-06-01','E','E']];
    const p=parsePersonGrid(grid,{months:['2026-04']});
    expect(p.months).toEqual(['2026-04','2026-05']);expect(p.rows[0]!.cells[1]!.spill).toBe(true);
    expect(p.warnings).toContainEqual({kind:'spill-row',row:2});expect(p.rows).toHaveLength(1);
    expect(p.tokens.find(t=>t.token==='N')!.sources[0]).toEqual({row:1,col:2,index:0});
  });
  it('refuses a rotated or name-grid header without mutating that existing parser', () => {
    expect(parsePersonGrid([['Date','Day','Junior'],['2026-04-01','Wednesday','Test One']]).rows).toEqual([]);
    expect(parsePersonGrid([['Date','Test One'],['2026-04-01','D']]).warnings).toContainEqual({kind:'header-missing'});
    expect(parseRotaGrid([['Date','Day','Junior'],['2026-04-01','Wednesday','Test One']]).rows[0]!.names).toEqual(['Test One']);
  });
  it('warns on impossible dates and duplicate date columns, with no silent overwrites', () => {
    const p=parsePersonGrid([['Name','2026-04-31','2026-04-01','2026-04-01'],['Test One','N','D','E']]);
    expect(p.warnings).toContainEqual({kind:'date-warning',row:0,col:1,detail:'invalid-date:2026-04-31'});
    expect(p.warnings).toContainEqual({kind:'duplicate-date',row:0,col:3,date:'2026-04-01'});
    expect(p.columns).toHaveLength(2);
    expect(p.warnings).toContainEqual({kind:'unread-column',row:1,col:1,value:'N'});
  });
});
