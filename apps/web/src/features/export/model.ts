/**
 * The one export model (plan 012): everything the PDF, Excel and HTML
 * renderers show, built once from a DepartmentRecord and its month.
 *
 * Phone policy (owner, clean cutover): `ExportModel` is phone-free — the
 * PDF and Excel can never carry phones, not even by accident. Only
 * `HtmlExportModel` has a `phone` field, and only when the Scheduler opts
 * in via `includePhonesInHtml`.
 */
import type { Call, Doctor, ISODate, MonthKey } from '@rota/engine';
import { WEEKDAY_NAMES, monthDates, weekdayOf } from '@rota/engine';
import { isPublished, latestCalls, revisionLabel, slotDisplayName, slotLegend } from '../../state/selectors';
import type { DepartmentRecord } from '../../state/types';

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_UPPER = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];

export interface ExportModel {
  /** True when the month has no published Revision: the Draft is exported and marked. */
  draft: boolean;
  /** The newest Revision's label, e.g. "1st revise"; absent for a Draft. */
  revisionLabel?: string;
  /** The newest Revision's publication date as DD/MM/YYYY (calendar date, not an instant). */
  revisionDate?: string;
  organisation: string;
  title: string;
  /** The month, upper case: "MAY 2026". */
  monthTitle: string;
  /** Slot names in the department's own order; `rows[].cells` indexes into it. */
  slotNames: string[];
  /**
   * The plain-text call-type legend (plan 220b): one entry per Slot with a
   * non-default identity plus the abbreviations key, rendered by the
   * Excel/PDF/HTML header blocks. Absent when every Slot is in-house
   * primary, so exports without call types stay byte-identical.
   */
  slotLegend?: string[];
  /** One row per day of the month, in order. */
  rows: {
    date: ISODate;
    /** "12-May-26". */
    dateLabel: string;
    day: string;
    weekend: boolean;
    /** Holiday name when the whole day lies in one. */
    holiday?: string;
    /** The doctor names for each Slot, in `slotNames` order; '' when empty. */
    cells: string[];
    /** Structured individual names, present only where a team needs list transport. */
    cellNames?: string[][];
  }[];
  /** Contacts grouped by Grade, in the department's Grade order, sorted by name. */
  contacts: { heading: string; people: { name: string }[] }[];
  /** "Units distribution": Unit label, then one column per Grade in Grade order. */
  units: { header: string[]; rows: string[][] };
  signatures: { name: string; title: string }[];
}

/** The only export model that may carry phones (opt-in, off by default). */
export interface HtmlExportModel extends ExportModel {
  includePhones: boolean;
  contacts: { heading: string; people: { name: string; phone?: string }[] }[];
}

/** "12-May-26" — English month abbreviation, 2-digit year. */
function dateLabel(date: ISODate): string {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  return `${day}-${MONTH_SHORT[month - 1]}-${String(year % 100).padStart(2, '0')}`;
}

/** "04/05/2026" from an ISO calendar date — DD/MM/YYYY, as the department writes it. */
function slashDate(date: ISODate): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;
}

/**
 * The Revision's publication day as DD/MM/YYYY: the LOCAL calendar day of
 * the stored instant, the same day the app's badge shows. Slicing the
 * stored ISO string would print the UTC day (publishing at 01:30 on 6 May
 * in Riyadh is 22:30 UTC on 5 May). An imported Revision stores its date
 * at local noon, which reads back as that same date in any zone.
 */
function publicationDate(publishedAt: string): string {
  const instant = new Date(publishedAt);
  if (Number.isNaN(instant.getTime())) return slashDate(publishedAt.slice(0, 10) as ISODate);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(instant.getDate())}/${pad(instant.getMonth() + 1)}/${instant.getFullYear()}`;
}

/** Inclusive overlap between the doctor's stay and the month. */
function activeIn(doctor: Doctor, monthStart: ISODate, monthEnd: ISODate): boolean {
  if (doctor.activeFrom && doctor.activeFrom > monthEnd) return false;
  if (doctor.activeTo && doctor.activeTo < monthStart) return false;
  return true;
}

function monthBounds(month: MonthKey): { monthStart: ISODate; monthEnd: ISODate } {
  const dates = monthDates(month);
  return { monthStart: dates[0]!, monthEnd: dates[dates.length - 1]! };
}

/**
 * The doctors on the sheet at some point in the month, grouped by Grade in
 * the department's Grade order; only groups with at least one doctor are
 * kept. Names sorted alphabetically — the order the department's own sheet
 * uses inside each Grade.
 */
function contactGroups(record: DepartmentRecord, month: MonthKey, includePhones: boolean): { heading: string; people: { name: string; phone?: string }[] }[] {
  const { monthStart, monthEnd } = monthBounds(month);
  return record.department.grades
    .flatMap((grade) => {
      const people = record.department.doctors
        .filter((doctor) => doctor.gradeId === grade.id && activeIn(doctor, monthStart, monthEnd))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((doctor) => (includePhones && doctor.phone ? { name: doctor.name, phone: doctor.phone } : { name: doctor.name }));
      return people.length > 0 ? [{ heading: grade.name, people }] : [];
    });
}

/**
 * "Units distribution": one row per Doctor of the first non-resident Grade
 * in each Unit, ordered by Unit then name, with the Unit cell filled only
 * on the Unit's first row. A resident's Grade column lists the residents
 * attached to that consultant at any time in the month, joined " / ";
 * other non-resident doctors of the Unit go on the Unit's first row.
 */
function unitTable(record: DepartmentRecord, month: MonthKey): { header: string[]; rows: string[][] } {
  const department = record.department;
  const { monthStart, monthEnd } = monthBounds(month);
  const byId = new Map(department.doctors.map((doctor) => [doctor.id, doctor]));
  const monthOverlap = (from: ISODate, to: ISODate): boolean => from <= monthEnd && to >= monthStart;
  const attachments = department.attachments.filter((a) => monthOverlap(a.from, a.to));
  const attached = new Set(attachments.map((a) => a.residentId));
  const grades = department.grades;
  const header = [record.unitLabel, ...grades.map((grade) => grade.name)];
  const rows: string[][] = [];
  for (const unit of department.units) {
    const members = department.doctors.filter((doctor) => doctor.unitId === unit.id);
    // The row anchors: doctors of the first Grade, in Grade order, that has
    // a non-attached (non-resident) member in this Unit.
    const anchorGrade = grades.find((grade) => members.some((m) => m.gradeId === grade.id && !attached.has(m.id)));
    if (!anchorGrade) continue;
    const anchors = members.filter((m) => m.gradeId === anchorGrade.id && !attached.has(m.id)).sort((a, b) => a.name.localeCompare(b.name));
    for (const [index, anchor] of anchors.entries()) {
      const row = grades.map((grade) => {
        if (grade.id === anchorGrade.id) return anchor.name;
        const residents = attachments
          .filter((a) => a.consultantId === anchor.id)
          .flatMap((a) => {
            const resident = byId.get(a.residentId);
            return resident && resident.gradeId === grade.id ? [resident] : [];
          });
        const unattached = members.filter((m) => m.gradeId === grade.id && !attached.has(m.id));
        return [...residents, ...unattached]
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((doctor) => doctor.name)
          .join(' / ');
      });
      rows.push([index === 0 ? unit.name : '', ...row]);
    }
  }
  return { header, rows };
}

function holidayOn(record: DepartmentRecord, date: ISODate): string | undefined {
  const holiday = record.department.holidays.find((h) => h.from <= date && h.to >= date);
  return holiday?.name;
}

/**
 * The phone-free model for the PDF and Excel exports. The Calls come from
 * `latestCalls`: the newest Revision once published, the Draft before
 * that — an unpublished month exports visibly marked as a Draft, never as
 * the official Rota.
 */
export function buildExportModel(record: DepartmentRecord, month: MonthKey): ExportModel {
  const monthRecord = record.months[month];
  const calls = latestCalls(monthRecord);
  const published = isPublished(monthRecord);
  const last = monthRecord?.revisions[monthRecord.revisions.length - 1];
  const { department } = record;
  const byId = new Map(department.doctors.map((doctor) => [doctor.id, doctor]));
  const year = Number(month.slice(0, 4));
  const monthNumber = Number(month.slice(5, 7));

  const slotNames = department.slots.map((slot) => slotDisplayName(slot, department.slots));
  const legend = slotLegend(department.slots);
  const rows = monthDates(month).map((date) => {
    const dayCalls = calls.filter((call: Call) => call.date === date);
    const cellNames = department.slots.map(slot => dayCalls.filter(call => call.slotId === slot.id).map(call => byId.get(call.doctorId)?.name ?? call.doctorId).sort((a, b) => a.localeCompare(b)));
    const cells = cellNames.map(names => names.join(' / '));
    const weekday = weekdayOf(date);
    return {
      date,
      dateLabel: dateLabel(date),
      day: WEEKDAY_NAMES[weekday]!,
      weekend: department.weekendDays.includes(weekday),
      holiday: holidayOn(record, date),
      cells,
      ...(cellNames.some(names => names.length > 1) ? { cellNames } : {}),
    };
  });

  return {
    draft: !published,
    revisionLabel: published && last ? revisionLabel(last.number) : undefined,
    revisionDate: published && last ? publicationDate(last.publishedAt) : undefined,
    organisation: record.exportLayout.organisation,
    title: record.exportLayout.title,
    monthTitle: `${MONTH_UPPER[monthNumber - 1]} ${year}`,
    slotNames,
    ...(legend.length > 0 ? { slotLegend: legend } : {}),
    rows,
    contacts: contactGroups(record, month, false),
    units: unitTable(record, month),
    signatures: record.exportLayout.signatures,
  };
}

/** The HTML model: the shared model plus phones, only when opted in. */
export function buildHtmlExportModel(record: DepartmentRecord, month: MonthKey, opts: { includePhones: boolean }): HtmlExportModel {
  const model = buildExportModel(record, month);
  return {
    ...model,
    includePhones: opts.includePhones,
    contacts: contactGroups(record, month, opts.includePhones),
  };
}

/** "General Surgery" → "general-surgery", for file names. */
function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** "MAY 2026" → "2026-05". */
function monthKeyOfTitle(monthTitle: string): MonthKey {
  const [name, year] = monthTitle.split(' ');
  return `${year}-${String(MONTH_UPPER.indexOf(name!) + 1).padStart(2, '0')}`;
}

function fileName(leader: string, month: MonthKey, draft: boolean, revisionLabel: string | undefined, ext: 'pdf' | 'xlsx' | 'html'): string {
  const revision = draft ? 'draft' : slug(revisionLabel ?? 'Published');
  return `${slug(leader)}-${month}-${revision}.${ext}`;
}

/**
 * `test-health-network-2026-05-1st-revise.pdf` / `…-draft.html` — the same
 * name the renderers derive from the model (`modelFileName`), so a file
 * always carries its month and revision whatever way it was exported.
 */
export function exportFileName(record: DepartmentRecord, month: MonthKey, ext: 'pdf' | 'xlsx' | 'html', layout: 'names' | 'codes' = 'names'): string {
  const monthRecord = record.months[month];
  const last = monthRecord?.revisions[monthRecord.revisions.length - 1];
  const published = monthRecord !== undefined && isPublished(monthRecord);
  return fileName(record.exportLayout.organisation || record.exportLayout.title, month, !published, published ? revisionLabel(last!.number) : undefined, ext).replace(`.${ext}`, `${layout === 'codes' ? '-codes' : ''}.${ext}`);
}

/** The renderer-side name, derived from the model alone. */
export function modelFileName(model: Pick<ExportModel, 'organisation' | 'title' | 'monthTitle' | 'draft' | 'revisionLabel'>, ext: 'pdf' | 'xlsx' | 'html', layout: 'names' | 'codes' = 'names'): string {
  return fileName(model.organisation || model.title, monthKeyOfTitle(model.monthTitle), model.draft, model.revisionLabel, ext).replace(`.${ext}`, `${layout === 'codes' ? '-codes' : ''}.${ext}`);
}
