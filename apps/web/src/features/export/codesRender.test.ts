import {expect,it} from 'vitest';
import * as legacyPdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import {newDepartmentRecord} from '../../state/factory';
import {readTableFile} from '../../import/table';
import {readPersonGridPdf} from '../../import/rota/personGridPdf';
import type {PdfjsModule} from '../../import/rota/pdf';
import {applyCodesImport} from '../../import/rota/codesApply';
import {initCodesFiles,collectCodesPeople,codesConflicts,proposedCodesCalls,unresolvedCodesTokens} from '../import-rota/codesReview';
import {buildCodesExportModel} from './codesModel';
import {buildCodesWorkbook,buildCodesPdfDefinition,buildCodesHtmlPage} from './codesRender';
import {loadPdfMake} from './pdf';
import {exportFileName} from './model';

function fixture(conflict = false) {
  const r = newDepartmentRecord('Codes Test','generic');
  r.department.slots = [{id:'day',name:'Day',code:'D',gradeIds:['junior'],hours:{weekday:{start:'08:00',hours:8}}},{id:'night',name:'Night',code:'و',gradeIds:['junior'],hours:{weekday:{start:'20:00',hours:12}}}];
  r.department.doctors = [{id:'a',name:'Doctor A',gradeId:'junior'},{id:'b',name:'Doctor B',gradeId:'junior'}];
  r.months['2026-05'] = {month:'2026-05',draft:[{date:'2026-05-01',doctorId:'a',slotId:'day'},{date:'2026-05-31',doctorId:conflict?'a':'b',slotId:'night'},...(conflict?[{date:'2026-05-31',doctorId:'a',slotId:'day'}]:[])],pinned:[],revisions:[]};
  return r;
}
const modelOf = (conflict=false) => buildCodesExportModel(fixture(conflict),'2026-05',{generatedAt:'2026-05-01T12:00:00Z'});
const sorted = (calls: {date:string;doctorId:string;slotId:string}[]) => [...calls].sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));

for (const format of ['xlsx','pdf'] as const) {
  it(`${format} codes round trip via real bytes, review and apply preserves Calls and Arabic`, async () => {
    const r = fixture(); const model = modelOf();
    let source;
    if (format === 'xlsx') {
      const buffer = await (await buildCodesWorkbook(model)).xlsx.writeBuffer();
      const sheets = await readTableFile(new File([buffer], 'codes.xlsx'));
      source = {kind:'workbook' as const,fileName:'codes.xlsx',sheets:sheets.map(sheet=>({sheetName:sheet.sheetName??null,grid:sheet.grid}))};
    } else {
      const pdf = await (await loadPdfMake()).createPdf(buildCodesPdfDefinition(model)).getBuffer();
      const parsed = await readPersonGridPdf(new File([new Uint8Array(pdf)], 'codes.pdf'),legacyPdfjs as unknown as PdfjsModule);
      source = {kind:'pdf' as const,fileName:'codes.pdf',...parsed};
    }
    const {files,errors} = initCodesFiles([source],[],r.department.slots);
    expect(errors).toEqual([]); expect(files).toHaveLength(1);
    files[0]!.conventions.blank = {kind:'off'};
    const people = collectCodesPeople(files).map(p=>({...p,gradeId:'junior'}));
    const warnings:string[]=[];
    const result = applyCodesImport(r,{files,people,slotGrades:{},replaceMonths:{'2026-05':true},firstMonth:'2026-06'},warnings);
    expect(warnings).toEqual([]);
    expect(sorted(result.months['2026-05']!.draft)).toEqual(sorted(r.months['2026-05']!.draft));
  });
}

for (const format of ['xlsx', 'pdf'] as const) it(`${format} keeps a wrapped multi-code cell complete and refuses its one-person/date conflict`, async () => {
  const r=fixture(true), model=modelOf(true);
  const source = format === 'pdf'
    ? {kind:'pdf' as const,fileName:'codes.pdf',...await readPersonGridPdf(new File([new Uint8Array(await (await loadPdfMake()).createPdf(buildCodesPdfDefinition(model)).getBuffer())],'codes.pdf'),legacyPdfjs as unknown as PdfjsModule)}
    : {kind:'workbook' as const,fileName:'codes.xlsx',sheets:(await readTableFile(new File([await (await buildCodesWorkbook(model)).xlsx.writeBuffer()],'codes.xlsx'))).map(sheet=>({sheetName:sheet.sheetName??null,grid:sheet.grid}))};
  const {files}=initCodesFiles([source],[],r.department.slots);
  files[0]!.conventions.blank={kind:'off'};
  const people=collectCodesPeople(files).map(p=>({...p,gradeId:'junior'}));
  expect(sorted(proposedCodesCalls(r,files[0]!,people))).toEqual(sorted(r.months['2026-05']!.draft));
  expect(codesConflicts(files[0]!)).toHaveLength(1);
  expect(applyCodesImport(r,{files,people,slotGrades:{},replaceMonths:{'2026-05':true},firstMonth:'2026-06'})).toBe(r);
});

for (const format of ['xlsx', 'pdf'] as const) it(`${format} offers the legend's full Slot name when the Slot has no code`, async () => {
  const r = fixture();
  delete r.department.slots[0]!.code;
  r.department.slots[0]!.name = 'Uncoded Day Service';
  const model = buildCodesExportModel(r, '2026-05', {generatedAt:'2026-05-01T12:00:00Z'});
  const source = format === 'pdf'
    ? {kind:'pdf' as const,fileName:'codes.pdf',...await readPersonGridPdf(new File([new Uint8Array(await (await loadPdfMake()).createPdf(buildCodesPdfDefinition(model)).getBuffer())],'codes.pdf'),legacyPdfjs as unknown as PdfjsModule)}
    : {kind:'workbook' as const,fileName:'codes.xlsx',sheets:(await readTableFile(new File([await (await buildCodesWorkbook(model)).xlsx.writeBuffer()],'codes.xlsx'))).map(sheet=>({sheetName:sheet.sheetName??null,grid:sheet.grid}))};
  const {files, errors} = initCodesFiles([source], [], r.department.slots);
  expect(errors).toEqual([]);
  files[0]!.conventions.blank = {kind:'off'};
  expect(unresolvedCodesTokens(files[0]!)).toEqual([]);
  const people = collectCodesPeople(files).map(p=>({...p,gradeId:'junior'}));
  expect(sorted(proposedCodesCalls(r, files[0]!, people))).toEqual(sorted(r.months['2026-05']!.draft));
});

it('renders a PDF for an empty department without an invalid empty legend table', async () => {
  const r = fixture(); r.department.slots = []; r.department.doctors = [];
  const bytes = await (await loadPdfMake()).createPdf(buildCodesPdfDefinition(buildCodesExportModel(r, '2026-05', {generatedAt:'2026-05-01T12:00:00Z'}))).getBuffer();
  expect(bytes.byteLength).toBeGreaterThan(0);
});

it('joins horizontal bands after repeated headers on vertical page breaks', async () => {
  const r = fixture();
  r.department.doctors = Array.from({length:45}, (_, i)=>({id:`p${i}`,name:`Person ${i}`,gradeId:'junior'}));
  r.months['2026-05']!.draft = r.department.doctors.flatMap(d=>[
    {date:'2026-05-01',doctorId:d.id,slotId:'day'},
    {date:'2026-05-31',doctorId:d.id,slotId:'night'},
  ]);
  const model = buildCodesExportModel(r, '2026-05', {generatedAt:'2026-05-01T12:00:00Z'});
  const bytes = await (await loadPdfMake()).createPdf(buildCodesPdfDefinition(model)).getBuffer();
  const parsed = await readPersonGridPdf(new File([new Uint8Array(bytes)],'codes.pdf'), legacyPdfjs as unknown as PdfjsModule);
  expect(parsed.grid[0]).toEqual(model.grid[0]);
  expect(parsed.grid.slice(1).map(row=>[row[0],...Array.from({length:31},(_,i)=>row[i+1]??'')])).toEqual(model.grid.slice(1));
});

it('uses repeated headers, 9 pt type and an honest legend, with escaped searchable HTML', () => {
  const model=modelOf();
  const definition=buildCodesPdfDefinition(model);
  expect(definition.pageOrientation).toBe('landscape');
  expect(definition.defaultStyle?.fontSize).toBe(9);
  const html=buildCodesHtmlPage({...model,title:'<script>unsafe</script>'});
  expect(html).toContain('&lt;script&gt;unsafe&lt;/script&gt;');
  expect(html).toContain('type="search"'); expect(html).toContain('addEventListener'); expect(html).toContain('Legend'); expect(html).toContain('و');
  expect(exportFileName(fixture(),'2026-05','xlsx','codes')).toMatch(/-codes.xlsx$/);
});
