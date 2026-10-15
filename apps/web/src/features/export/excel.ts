/**
 * The Excel export (plan 012): an editable file laid out like the
 * department's own sheet, so plan 007's importer reads it back to the
 * same Calls. The export is phone-free by construction: the shared model
 * carries no phone field, and the MOBILE columns are written empty.
 */
import type { Workbook } from 'exceljs';
import { PRODUCT_NAME } from '../../brand';
import { SIGNATURES_LABEL } from '../../import/rota/parse';
import { modelFileName, type ExportModel } from './model';

const WEEKEND_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECEFF3' } } as const;
const HOLIDAY_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFCF3E3' } } as const;
const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9DEE5' } } as const;

/** The month's own sheet name: "May 2026". */
export function sheetName(model: ExportModel): string {
  const [upper, year] = model.monthTitle.split(' ');
  const name = upper!.charAt(0) + upper!.slice(1).toLowerCase();
  return `${name} ${year}`;
}

/**
 * The contact heading the importer's section vocabulary recognises
 * ("Specialist" reads as the assistant hint, exactly as on the
 * department's own sheet); unknown Grade names pass through unchanged.
 */
export function contactHeading(gradeName: string): string {
  const lower = gradeName.toLowerCase();
  if (/assi|specialist/.test(lower)) return 'Specialist';
  if (/consult/.test(lower)) return 'Consultant';
  if (/senior/.test(lower)) return 'Senior Resident';
  if (/jun|jon/.test(lower)) return 'Junior Resident';
  return gradeName;
}

/** `new Date(Date.UTC(y, m, d))`: the importer reads Date cells with UTC getters. */
function excelDate(date: string): Date {
  return new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))));
}

/**
 * The pure workbook builder: revision label + date in A1, the three title
 * rows merged over the main table, the Date/Day/Slots table with real
 * date cells, two blank separator columns, then NAME/MOBILE contact
 * pairs per Grade with empty MOBILE values, the Units distribution with a
 * parser-compatible header, the signatures, and the export-only warning.
 */
export async function buildWorkbook(model: ExportModel): Promise<Workbook> {
  // Static import cannot be used here: plan 012's build gate requires
  // exceljs to stay a lazy chunk loaded only when an Excel export runs
  // (the same convention as import/table.ts).
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = PRODUCT_NAME;
  const sheet = workbook.addWorksheet(sheetName(model));

  const mainColumns = 2 + model.slotNames.length; // Date, Day, one per Slot
  const nameCol = mainColumns + 3; // two blank separator columns between
  const phoneCol = nameCol + 1;

  // A1: revision label + date, or the visible Draft marker.
  const a1 = sheet.getCell(1, 1);
  a1.value = model.draft ? 'Draft' : `${model.revisionLabel} ${model.revisionDate}`;
  a1.font = { bold: true };

  // Rows 2–4: organisation / title / month, merged across the main table.
  const titleRows: string[] = [model.organisation, model.title, model.monthTitle];
  titleRows.forEach((text, index) => {
    const row = index + 2;
    sheet.getCell(row, 1).value = text;
    sheet.mergeCells(row, 1, row, mainColumns);
    sheet.getCell(row, 1).font = { bold: true };
  });

  // Row 5, only when a Slot carries call-type identity (plan 220b): the
  // plain-text legend, merged like the titles. Without it the sheet is
  // byte-identical to the pre-220b export.
  if (model.slotLegend && model.slotLegend.length > 0) {
    sheet.getCell(5, 1).value = model.slotLegend.join(' · ');
    sheet.mergeCells(5, 1, 5, mainColumns);
  }

  // The main table: header row 5 (6 with the legend row), then one row per day.
  const headerRowIndex = 5 + (model.slotLegend && model.slotLegend.length > 0 ? 1 : 0);
  const headerCells: string[] = ['Date', 'Day', ...model.slotNames];
  headerCells.forEach((text, index) => {
    const cell = sheet.getCell(headerRowIndex, index + 1);
    cell.value = text;
    cell.font = { bold: true };
    cell.fill = HEADER_FILL;
    cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
  });
  model.rows.forEach((row, rowIndex) => {
    const sheetRow = headerRowIndex + 1 + rowIndex;
    const fill = row.holiday ? HOLIDAY_FILL : row.weekend ? WEEKEND_FILL : undefined;
    const dateCell = sheet.getCell(sheetRow, 1);
    dateCell.value = excelDate(row.date);
    dateCell.numFmt = 'd-mmm-yy';
    sheet.getCell(sheetRow, 2).value = row.holiday ? `${row.day} — ${row.holiday}` : row.day;
    row.cells.forEach((name, slotIndex) => {
      const names = row.cellNames?.[slotIndex];
      const cell = sheet.getCell(sheetRow, slotIndex + 3);
      cell.value = names && names.length > 1 ? names.join('\n') : name;
      if (names && names.length > 1) {
        cell.alignment = { ...cell.alignment, wrapText: true, vertical: 'middle' };
        sheet.getRow(sheetRow).height = Math.max(sheet.getRow(sheetRow).height ?? 0, 18 * names.reduce((n, name) => n + Math.max(1, Math.ceil(name.length / 24)), 0));
      }
    });
    for (let col = 1; col <= mainColumns; col++) {
      const cell = sheet.getCell(sheetRow, col);
      if (fill) cell.fill = fill;
      cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    }
  });

  // Contacts: one NAME/MOBILE pair per Grade, empty MOBILE (phone-free export).
  // The importer reads Grade labels only from rows at or below the first
  // NAME/MOBILE row, so the pair header comes first and each Grade
  // heading follows it.
  let row = headerRowIndex + model.rows.length + 2;
  sheet.getCell(row, nameCol).value = 'NAME';
  sheet.getCell(row, phoneCol).value = 'MOBILE';
  row += 1;
  for (const group of model.contacts) {
    sheet.getCell(row, nameCol).value = contactHeading(group.heading);
    sheet.getCell(row, nameCol).font = { bold: true };
    row += 1;
    for (const person of group.people) {
      sheet.getCell(row, nameCol).value = person.name;
      sheet.getCell(row, phoneCol).value = ''; // empty on purpose: phones never leave the app this way
      row += 1;
    }
    row += 1; // blank row between Grades
  }

  // Units distribution with the parser's header vocabulary.
  row += 1;
  sheet.getCell(row, 1).value = 'Units distribution';
  sheet.getCell(row, 1).font = { bold: true };
  row += 1;
  model.units.header.forEach((heading, index) => {
    const cell = sheet.getCell(row, index + 1);
    cell.value = heading;
    cell.font = { bold: true };
    cell.fill = HEADER_FILL;
  });
  for (const unitRow of model.units.rows) {
    row += 1;
    unitRow.forEach((cellText, index) => {
      sheet.getCell(row, index + 1).value = cellText;
    });
  }

  // Signatures: under the "Signatures" label the importer reads back as
  // written, one name / title pair per row — "Dr." or not, a signature
  // round-trips exactly as stored.
  row += 2;
  if (model.signatures.length > 0) {
    sheet.getCell(row, 1).value = SIGNATURES_LABEL;
    sheet.getCell(row, 1).font = { bold: true };
    row += 1;
  }
  for (const signature of model.signatures) {
    const name = sheet.getCell(row, 1);
    name.value = signature.name;
    name.font = { bold: true };
    sheet.getCell(row, 2).value = signature.title;
    row += 1;
  }

  // Export-only warning.
  // "the Rota" is the domain noun; the product is PRODUCT_NAME (plan 202).
  sheet.getCell(row + 1, 1).value = `Exported from ${PRODUCT_NAME}. Changes made here are not seen by the app; edit the Rota in ${PRODUCT_NAME} and export again.`;

  // Column widths from the longest cell text; the header row stays frozen.
  for (let col = 1; col <= Math.max(mainColumns, phoneCol); col++) {
    let width = 10;
    sheet.eachRow({ includeEmpty: false }, (sheetRow) => {
      const text = sheetRow.getCell(col).text ?? '';
      width = Math.max(width, Math.min(32, text.length + 2));
    });
    sheet.getColumn(col).width = width;
  }
  sheet.views = [{ state: 'frozen', ySplit: headerRowIndex }];

  return workbook;
}

/** Builds the workbook and downloads it as `…-2026-05-1st-revise.xlsx`. */
export async function exportExcel(model: ExportModel): Promise<void> {
  const workbook = await buildWorkbook(model);
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = modelFileName(model, 'xlsx');
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revoking in the same tick can cancel the download in Safari (plan 011).
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
