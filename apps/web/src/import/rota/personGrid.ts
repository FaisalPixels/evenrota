/** Pure sibling of the date-major parser: retain tokens for review, never infer their meaning. */
import { monthOf, type ISODate, type MonthKey } from '@rota/engine';
import { asciiDigits, cleanName } from '../names';
import { parseDateCell, parseRotaGrid, looksLikeDateCell, type GradeHint } from './parse';
import { splitCodeCell, type TokenSplitConvention } from './codes';

export interface CodeSource { row: number; col: number; index: number }
export interface PersonGridCell {
  row: number; col: number; date: ISODate; value: string; tokens: string[]; spill: boolean;
}
export type PersonGridWarning =
  | { kind: 'header-missing' }
  | { kind: 'person-missing' | 'totals-row' | 'spill-row'; row: number }
  | { kind: 'date-warning'; row: number; col: number; detail: string }
  | { kind: 'duplicate-date'; row: number; col: number; date: ISODate }
  | { kind: 'unread-column'; row: number; col: number; value: string };
export interface ParsedPersonGrid {
  headerRow: number; personColumn: number;
  columns: { col: number; date: ISODate }[];
  months: MonthKey[];
  rows: { row: number; name: string; hint: GradeHint; cells: PersonGridCell[] }[];
  tokens: { token: string; count: number; sources: CodeSource[] }[];
  totalsRows: number;
  warnings: PersonGridWarning[];
}
export interface PersonGridOptions {
  /** Proposed detection can be replaced by the Scheduler's confirmed columns/header. */
  personColumn?: number; headerRow?: number;
  /** Optional reviewed month selection: outside dates are retained and flagged as spill. */
  months?: readonly MonthKey[];
  split?: TokenSplitConvention;
}
const PERSON_HEADER = /^(?:name|doctor|person|doctor name|staff name|اسم|الاسم|اسم الطبيب|اسم الدكتور|الطبيب)$/i;
const TOTAL = /^(?:total(?:s)?(?:\s.*)?|grand total|مجموع|المجموع|الإجمالي|اجمالي)$/i;

/** The person-header test, shared with the person-major PDF reader (217b). */
export function personHeader(value: string): boolean {
  return PERSON_HEADER.test(value.trim());
}

/** Reuse gradeHintOf through its public Slot-column classification, leaving parse.ts byte-untouched. */
function gradeHint(header: string): GradeHint {
  return parseRotaGrid([['Date','Day',header]]).slotColumns[0]?.gradeHint ?? 'unknown';
}

export function parsePersonGrid(grid: readonly (readonly string[])[], options: PersonGridOptions = {}): ParsedPersonGrid {
  const out: ParsedPersonGrid = { headerRow:-1,personColumn:-1,columns:[],months:[],rows:[],tokens:[],totalsRows:0,warnings:[] };
  const dates = (row: number, person: number) => (grid[row] ?? []).flatMap((value,col) => {
    if (col === person) return [];
    const warnings: string[] = [];
    const date = parseDateCell(value,warnings);
    return date ? [{col,date}] : [];
  });
  let labelRow = -1;
  if (options.personColumn !== undefined && options.headerRow !== undefined && options.personColumn >= 0 && options.headerRow >= 0 && dates(options.headerRow, options.personColumn).length) {
    out.personColumn=options.personColumn;out.headerRow=options.headerRow;labelRow=options.headerRow;
  } else {
    for (let row=0;row<grid.length;row++) {
      const person = options.personColumn ?? grid[row]!.findIndex(c => PERSON_HEADER.test(c.trim()));
      if (person < 0) continue;
      const header = options.headerRow ?? (dates(row,person).length ? row : row+1);
      if (!dates(header,person).length) continue;
      out.personColumn=person;out.headerRow=header;labelRow=row;break;
    }
  }
  if (out.headerRow < 0) { out.warnings.push({kind:'header-missing'});return out; }
  const seen = new Set<ISODate>();
  for (const [col,value] of (grid[out.headerRow] ?? []).entries()) {
    if (col === out.personColumn) continue;
    const warnings: string[] = [];
    const date=parseDateCell(value,warnings);
    for (const detail of warnings) out.warnings.push({kind:'date-warning',row:out.headerRow,col,detail});
    if (!date) continue;
    if (seen.has(date)) out.warnings.push({kind:'duplicate-date',row:out.headerRow,col,date});
    seen.add(date);out.columns.push({col,date});
  }
  out.months=[...new Set(out.columns.map(c=>monthOf(c.date)))].sort();
  const dateCols=new Set(out.columns.map(c=>c.col));
  const gradeCol=(grid[labelRow] ?? []).findIndex(c=>/^(?:grade|rank|الدرجة)$/i.test(c.trim()));
  let hint: GradeHint='unknown';
  for(let row=0;row<labelRow;row++) for(const value of grid[row] ?? []) {
    const proposed=gradeHint(value);if(proposed!=='unknown') hint=proposed;
  }
  let current: {name:string;hint:GradeHint}|undefined;
  const tokens=new Map<string,ParsedPersonGrid['tokens'][number]>();
  for(let row=out.headerRow+1;row<grid.length;row++) {
    const values=grid[row]!;
    if(values.every(v=>!v.trim())) {current=undefined;continue;}
    const raw=(values[out.personColumn] ?? '').trim();
    const nonempty=values.filter(v=>v.trim());
    if(TOTAL.test(raw) || nonempty.every(v=>/^\d+(?:[.,]\d+)?$/.test(asciiDigits(v.trim())))) {
      out.totalsRows++;out.warnings.push({kind:'totals-row',row});current=undefined;continue;
    }
    if(looksLikeDateCell(raw)) {out.warnings.push({kind:'spill-row',row});current=undefined;continue;}
    const band=gradeHint(raw);
    if(band!=='unknown' && values.every((v,col)=>col===out.personColumn || !v.trim())) {hint=band;current=undefined;continue;}
    if(raw) current={name:cleanName(raw),hint:gradeCol>=0 ? gradeHint(values[gradeCol] ?? '') : hint};
    if(!current) {out.warnings.push({kind:'person-missing',row});continue;}
    const cells=out.columns.map(({col,date})=>{
      const value=values[col] ?? '';
      const cellTokens=splitCodeCell(value,options.split);
      cellTokens.forEach((token,index)=>{
        let entry=tokens.get(token);
        if(!entry) {entry={token,count:0,sources:[]};tokens.set(token,entry);}
        entry.count++;entry.sources.push({row,col,index});
      });
      return {row,col,date,value,tokens:cellTokens,spill:options.months !== undefined && !options.months.includes(monthOf(date))};
    });
    for(const [col,value] of values.entries()) if(col!==out.personColumn && col!==gradeCol && !dateCols.has(col) && value.trim()) out.warnings.push({kind:'unread-column',row,col,value});
    out.rows.push({row,...current,cells});
  }
  out.tokens=[...tokens.values()];
  return out;
}
