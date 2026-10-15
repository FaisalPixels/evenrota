/** Sibling person-major renderers. The legacy name-grid builders are untouched. */
import type {Workbook} from 'exceljs';
import type {Content, TDocumentDefinitions} from 'pdfmake/interfaces';
import {WEEKDAY_NAMES} from '@rota/engine';
import {t} from '../../i18n';
import {PRODUCT_NAME} from '../../brand';
import {HTML_PAGE_COLOURS, PDF_FILLS} from '../../styles/tokens.generated';
import type {CodesExportModel} from './codesModel';
import {FONT_FAMILY,loadPdfMake,pdfText} from './pdf';
import {modelFileName} from './model';
import {textWidth} from './fontMetrics';

type Legend = CodesExportModel['legend'][number];
export function codesLegendHours(entry: Legend): string {
  const value = (part: Legend['hours']['weekday']) => `${part.start} (${part.hours} h)`;
  return [value(entry.hours.weekday), ...(entry.hours.weekend ? [`${t('export.codes.weekends')}: ${value(entry.hours.weekend)}`] : []), ...(entry.hours.holiday ? [`${t('export.codes.holidays')}: ${value(entry.hours.holiday)}`] : [])].join('; ');
}
export function codesLegendWeekdays(entry: Legend): string {return entry.weekdays.map(day=>WEEKDAY_NAMES[day]).join(', ');}
const fileName = (model: CodesExportModel, ext: 'xlsx'|'pdf'|'html') => modelFileName(model,ext,'codes');

export async function buildCodesWorkbook(model: CodesExportModel): Promise<Workbook> {
  const {default: ExcelJS} = await import('exceljs');
  const book = new ExcelJS.Workbook(); book.creator = PRODUCT_NAME;
  const sheet=book.addWorksheet(model.monthTitle);
  for (const text of [model.draft?t('export.codes.draft'):`${model.revisionLabel??''} ${model.revisionDate??''}`,model.organisation,model.title,model.monthTitle,t('export.codes.generated',{at:model.generatedAt})]) sheet.addRow([text]);
  sheet.addRow(model.grid[0]);
  for (const row of model.grid.slice(1)) {
    const added=sheet.addRow([row[0],...row.slice(1).map(cell=>cell.split(' / ').join('\n'))]);
    added.alignment={vertical:'middle',wrapText:true};
    added.height=18*Math.max(1,...row.slice(1).map(cell=>cell.split(' / ').length));
  }
  sheet.getColumn(1).width=Math.min(48,Math.max(24,...model.rows.map(row=>row.name.length+2)));
  model.columns.forEach((column,index)=>{
    sheet.getColumn(index+2).width=13;
    sheet.getCell(6,index+2).font={bold:true};
    if (column.weekend || column.holiday) sheet.getColumn(index+2).fill={type:'pattern',pattern:'solid',fgColor:{argb:column.holiday?'FFF2EEDD':'FFECEBE5'}};
  });
  sheet.getRow(6).font={bold:true};
  sheet.views=[{state:'frozen',xSplit:1,ySplit:6}];
  sheet.addRow([]);sheet.addRow([t('export.codes.legend')]);
  model.legend.forEach(entry=>{
    const values=[entry.code,entry.name,codesLegendHours(entry),codesLegendWeekdays(entry)];
    const row=sheet.addRow(values);
    row.alignment={vertical:'top',wrapText:true};
    row.height=18*Math.max(...values.map((value,index)=>Math.ceil(value.length/(index===0?24:12))));
  });
  return book;
}

/** At most seven dates per band; full uncoded Slot names get wider columns. */
export function buildCodesPdfDefinition(model: CodesExportModel): TDocumentDefinitions {
  const content:Content[]=[];
  const tableLayout={hLineWidth:()=>0,vLineWidth:()=>0,paddingLeft:()=>6,paddingRight:()=>6,paddingTop:()=>5,paddingBottom:()=>5};
  // Measure the actual vendored face. Never shrink the 9 pt type or wrap
  // a single token onto a new line, which the list codec reads as a split.
  const personWidth=Math.max(150,...model.rows.map(row=>textWidth(row.name,9)+4));
  const tokenWidth=Math.max(76,...model.legend.map(entry=>textWidth(entry.code,9)+4));
  const bandSize=Math.max(1,Math.min(7,Math.floor((841.89-48-personWidth-12)/(tokenWidth+12))));
  for (let start=0;start<model.columns.length;start+=bandSize) {
    const dates=model.columns.slice(start,start+bandSize);
    content.push({stack:[{text:pdfText(model.organisation),bold:true},{text:pdfText(model.title),fontSize:14,bold:true},{text:model.monthTitle},{text:model.draft?t('export.codes.draft'):`${model.revisionLabel??''} ${model.revisionDate??''}`},{text:t('export.codes.generated',{at:model.generatedAt})}],margin:[0,0,0,12],...(start?{pageBreak:'before' as const}:{})});
    content.push({layout:tableLayout,table:{headerRows:1,keepWithHeaderRows:1,widths:[personWidth,...dates.map(()=>'*')],body:[
      [{text:t('export.codes.person'),bold:true},...dates.map(column=>({text:column.date,bold:true}))],
      ...model.rows.map(row=>[{text:pdfText(row.name),noWrap:true},...dates.map((column,index)=>({stack:row.cells[start+index]!.split(' / ').map(token=>({text:pdfText(token),noWrap:true})),...(column.holiday?{fillColor:PDF_FILLS.holidayFill}:column.weekend?{fillColor:PDF_FILLS.weekendFill}:{})}))])
    ]}});
  }
  content.push({text:t('export.codes.legend'),bold:true,fontSize:12,margin:[0,16,0,8]});
  if(model.legend.length) content.push({layout:tableLayout,table:{headerRows:1,widths:['auto',140,260,'*'],body:[
    ['code','slot','hours','weekdays'].map(key=>({text:t(('export.codes.'+key) as 'export.codes.code'),bold:true})),
    ...model.legend.map(entry=>[{text:pdfText(entry.code),noWrap:true},{text:pdfText(entry.name)},{text:codesLegendHours(entry)},{text:codesLegendWeekdays(entry)}])
  ]}});
  return {pageSize:'A4',pageOrientation:'landscape',pageMargins:[24,24,24,28],defaultStyle:{font:FONT_FAMILY,fontSize:9},content,footer:{text:`${PRODUCT_NAME}`,fontSize:8,margin:[24,6,24,0]},info:{creator:PRODUCT_NAME,producer:PRODUCT_NAME}};
}

function escape(text:string):string {return text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');}
export function buildCodesHtmlPage(model:CodesExportModel):string {
  const e=escape, colors=HTML_PAGE_COLOURS;
  const tonal=(pair:{light:string;dark:string})=>`light-dark(${pair.light},${pair.dark})`;
  return `<!DOCTYPE html><html lang="en" dir="ltr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(model.title)}: ${e(model.monthTitle)}</title><style>
:root{color-scheme:light dark}body{font-family:system-ui,sans-serif;margin:0;padding:clamp(16px,4vw,48px);background:Canvas;color:CanvasText}h1{font-size:1.6rem;margin-block:8px}p{max-width:70ch}label{display:block;margin-block:24px 8px}input{font:inherit;padding:10px;background:Canvas;color:inherit;border:2px solid currentColor;border-radius:4px;max-inline-size:100%;box-sizing:border-box}.scroll{overflow:auto;margin-block:16px 32px}table{border-collapse:collapse;min-inline-size:100%;text-align:start}th,td{padding:12px;vertical-align:top;text-align:start;white-space:pre-line}thead th{white-space:nowrap;background:Canvas;position:sticky;inset-block-start:0}tbody th{min-inline-size:160px}td{min-inline-size:84px}.weekend{background:${tonal(colors.weekend)}}.holiday{background:${tonal(colors.holiday)}}caption{text-align:start;font-weight:600;padding-block:12px}.legend td,.legend tbody th{min-inline-size:0;white-space:normal;overflow-wrap:anywhere}.legend{min-inline-size:0;inline-size:100%;table-layout:fixed}.legend th:first-child{inline-size:3.5rem}.legend thead th{white-space:normal}input:focus-visible,.scroll:focus-visible{outline:3px solid currentColor;outline-offset:4px}[hidden]{display:none!important}.mobile-label{display:none}@media(max-width:600px){.legend{table-layout:auto}.legend thead{display:none}.legend tbody tr{display:grid;grid-template-columns:3.5rem minmax(0,1fr);gap:8px;margin-block:16px}.legend tbody th{grid-row:1/4}.legend tbody th:first-child{inline-size:auto}.legend tbody td{grid-column:2;overflow-wrap:normal}.mobile-label{display:inline;font-weight:600}}</style></head><body>
<header><p>${e(model.organisation)}</p><h1>${e(model.title)}</h1><p>${e(model.monthTitle)} · ${e(model.draft?t('export.codes.draft'):`${model.revisionLabel??''} ${model.revisionDate??''}`)}</p><p>${e(t('export.codes.generated',{at:model.generatedAt}))}</p></header>
<main><label for="search">${e(t('export.codes.search'))}</label><input id="search" type="search" autocomplete="off"><p id="result" role="status"></p><div class="scroll" tabindex="0" role="region" aria-label="${e(t('export.codes.grid'))}"><table><caption>${e(t('export.codes.grid'))}</caption><thead><tr><th scope="col">${e(t('export.codes.person'))}</th>${model.columns.map(col=>`<th scope="col">${e(col.date)}<br>${e(col.day)}</th>`).join('')}</tr></thead><tbody>${model.rows.map(row=>`<tr data-person="${e(row.name.toLocaleLowerCase())}"><th scope="row" dir="auto">${e(row.name)}</th>${row.cells.map((cell,i)=>`<td dir="auto"${model.columns[i]!.holiday?' class="holiday"':model.columns[i]!.weekend?' class="weekend"':''}>${e(cell.split(' / ').join('\n'))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
<div class="scroll" tabindex="0" role="region" aria-label="${e(t('export.codes.legend'))}"><table class="legend"><caption>${e(t('export.codes.legend'))}</caption><thead><tr>${['code','slot','hours','weekdays'].map(key=>`<th scope="col">${e(t(('export.codes.'+key) as 'export.codes.code'))}</th>`).join('')}</tr></thead><tbody>${model.legend.map(entry=>`<tr><th scope="row" dir="auto">${e(entry.code)}</th><td dir="auto"><span class="mobile-label">${e(t('export.codes.slot'))}: </span>${e(entry.name)}</td><td><span class="mobile-label">${e(t('export.codes.hours'))}: </span>${e(codesLegendHours(entry))}</td><td><span class="mobile-label">${e(t('export.codes.weekdays'))}: </span>${e(codesLegendWeekdays(entry))}</td></tr>`).join('')}</tbody></table></div></main>
<script>const search=document.getElementById('search');search.addEventListener('input',()=>{const query=search.value.trim().toLocaleLowerCase();let shown=0;document.querySelectorAll('[data-person]').forEach(row=>{row.hidden=!row.dataset.person.includes(query);if(!row.hidden)shown++});document.getElementById('result').textContent=shown+' / '+${model.rows.length};});if(new URLSearchParams(location.search).get('dir')==='rtl')document.documentElement.dir='rtl';</script></body></html>`;
}

async function download(blob:Blob,name:string):Promise<void>{const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),10_000);}
export async function exportCodesExcel(model:CodesExportModel):Promise<void>{const bytes=await(await buildCodesWorkbook(model)).xlsx.writeBuffer();await download(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),fileName(model,'xlsx'));}
export async function exportCodesPdf(model:CodesExportModel):Promise<void>{await(await loadPdfMake()).createPdf(buildCodesPdfDefinition(model)).download(fileName(model,'pdf'));}
export async function exportCodesHtml(model:CodesExportModel):Promise<void>{await download(new Blob([buildCodesHtmlPage(model)],{type:'text/html;charset=utf-8'}),fileName(model,'html'));}
