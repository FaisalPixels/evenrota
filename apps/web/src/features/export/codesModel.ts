/** Phone-free, person-major codes artifact. Pure data for the 217b renderers and shared Apple core. */
import { monthDates, type ISODate, type MonthKey, type Slot } from '@rota/engine';
import { latestCalls } from '../../state/selectors';
import type { DepartmentRecord } from '../../state/types';
import type { CodeConventions } from '../../import/rota/codes';
import { buildExportModel } from './model';

export interface CodesExportModel {
  draft: boolean;
  revisionLabel?: string;
  revisionDate?: string;
  organisation: string;
  title: string;
  monthTitle: string;
  /** The caller supplies the instant; the builder never reads a clock. */
  generatedAt: string;
  columns: { date: ISODate; dateLabel: string; day: string; weekend: boolean; holiday?: string }[];
  rows: { doctorId: string; name: string; gradeId: string; cells: string[]; conflicts: ISODate[] }[];
  legend: { slotId: string; code: string; name: string; hours: Slot['hours']; weekdays: NonNullable<Slot['weekdays']> }[];
  /** Person followed by ISO date columns, no decorative/title rows. */
  grid: string[][];
  /** The legend can propose these mappings in review; blanks still require a per-file decision. */
  conventions: CodeConventions;
}

export function buildCodesExportModel(record: DepartmentRecord, month: MonthKey, options: { generatedAt: string }): CodesExportModel {
  const base = buildExportModel(record, month);
  const { department } = record;
  const dates = monthDates(month);
  const calls = latestCalls(record.months[month]);
  const bySlot = new Map(department.slots.map(s => [s.id,s]));
  // Old departments have no code: show their own Slot name, never invent a D/E/N interpretation.
  const token = (slot: Slot) => slot.code ?? slot.name;
  const legend = department.slots.map(s => ({ slotId:s.id,code:token(s),name:s.name,hours:structuredClone(s.hours),weekdays:[...(s.weekdays ?? [0,1,2,3,4,5,6])] }));
  const rows = department.doctors
    .filter(d => (!d.activeFrom || d.activeFrom <= dates.at(-1)!) && (!d.activeTo || d.activeTo >= dates[0]!) || calls.some(c=>c.doctorId===d.id && c.date>=dates[0]! && c.date<=dates.at(-1)!))
    .map(d => {
      const conflicts: ISODate[] = [];
      const cells = dates.map(date => {
        const own = calls.filter(c=>c.doctorId===d.id && c.date===date && bySlot.has(c.slotId));
        const slots = department.slots.filter(s=>own.some(c=>c.slotId===s.id));
        if (slots.length>1) conflicts.push(date);
        return slots.map(token).join(' / ');
      });
      return {doctorId:d.id,name:d.name,gradeId:d.gradeId,cells,conflicts};
    });
  const columns = base.rows.map(({date,dateLabel,day,weekend,holiday}) => ({date,dateLabel,day,weekend,...(holiday ? {holiday} : {})}));
  return {
    draft:base.draft,revisionLabel:base.revisionLabel,revisionDate:base.revisionDate,
    organisation:base.organisation,title:base.title,monthTitle:base.monthTitle,generatedAt:options.generatedAt,
    columns,rows,legend,grid:[['Person',...dates],...rows.map(row=>[row.name,...row.cells])],
    conventions:{tokens:legend.map(l=>({token:l.code,meaning:{kind:'slot',slotId:l.slotId}})),blank:{kind:'unknown'}},
  };
}
