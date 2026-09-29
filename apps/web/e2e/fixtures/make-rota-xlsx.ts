import { Buffer } from 'node:buffer';
import ExcelJS from 'exceljs';

/**
 * Builds a DMC-shaped April 2026 rota workbook with made-up names (plan 007
 * Step 5). Structure matches the real file: merged Date/Day headers, seven
 * slot columns (two never used), a three-pair contact list with sections,
 * and a Units table with a continuation row, an "A / B" junior cell and a
 * "Name OR" note. Never real names or numbers.
 */
export async function makeRotaXlsx(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('APRIL 2026');

  // Row 1: main headers (merged down into row 2 in the real file; the values
  // sit in row 1 here, which the parser accepts).
  const header = ['Date', 'Day', 'Consultant ', 'Assitant Consultant', 'Senior ', 'Jonior ward', 'Jonior ER', 'PHC', 'PHC Resident '];
  sheet.addRow(header);
  // Contact list headers to the right.
  sheet.getRow(1).getCell(11).value = 'NAME';
  sheet.getRow(1).getCell(12).value = 'MOBILE';
  sheet.getRow(1).getCell(13).value = 'NAME';
  sheet.getRow(1).getCell(14).value = 'MOBILE';
  sheet.getRow(1).getCell(15).value = 'NAME';
  sheet.getRow(1).getCell(16).value = 'MOBILE';

  // Row 2: section labels (merged wide).
  sheet.mergeCells(2, 11, 2, 12);
  sheet.getCell(2, 11).value = 'CONSULTANT';
  sheet.mergeCells(2, 13, 2, 16);
  sheet.getCell(2, 13).value = 'SPECIALISTS';

  // Rows 3–32: one date per row; 5 used slot columns, PHC columns empty.
  const consultants = ['Dahban', 'Qabbas'];
  const seniors = ['Hatal', 'Shibli'];
  const juniorsWard = ['Fawwaz', 'Jumana'];
  const juniorsEr = ['Zumar', 'Awwad'];
  for (let day = 1; day <= 30; day++) {
    const row = sheet.addRow([
      new Date(Date.UTC(2026, 3, day)),
      'Wed',
      consultants[day % 2]!,
      'Adel',
      seniors[day % 2]!,
      juniorsWard[day % 2]!,
      juniorsEr[day % 2]!,
      null,
      null,
      null,
    ]);
    // Contact list beside the table: consultants (rows 3–12), specialists (13–18).
    if (day <= 10) {
      row.getCell(11).value = day % 2 ? 'Dr. Hamdy' : 'Dr. Ziyad';
      row.getCell(12).value = 5000000000 + day;
    }
    if (day <= 6) {
      row.getCell(13).value = day % 2 ? 'Dr. F. Gharbi' : 'Dr. Hathal';
      row.getCell(14).value = 5000000020 + day;
    }
  }

  // Senior section (row 15) and junior section (row 21), merged wide.
  sheet.mergeCells(15, 11, 15, 16);
  sheet.getCell(15, 11).value = 'Senior Resident';
  sheet.getRow(16).getCell(11).value = 'Shibli 2';
  sheet.getRow(16).getCell(12).value = 5000000010;
  sheet.getRow(17).getCell(13).value = 'Rawwaf';
  sheet.getRow(17).getCell(14).value = 5000000011;
  sheet.mergeCells(21, 11, 21, 16);
  sheet.getCell(21, 11).value = 'Junior Resident';
  sheet.getRow(22).getCell(11).value = 'Burhan';
  sheet.getRow(22).getCell(12).value = 5000000020;
  sheet.getRow(23).getCell(13).value = 'Hazim';
  sheet.getRow(23).getCell(14).value = 5000000021;

  // Units table: header, two units, one continuation row, an "A / B" cell
  // and a "Name OR" note.
  sheet.mergeCells(25, 11, 25, 16);
  sheet.getCell(25, 11).value = 'Units distribution';
  sheet.getRow(26).getCell(11).value = 'Units';
  sheet.getRow(26).getCell(12).value = 'Consultant';
  sheet.getRow(26).getCell(13).value = 'A.Consultant';
  sheet.getRow(26).getCell(14).value = 'Senior';
  sheet.mergeCells(26, 15, 26, 16);
  sheet.getRow(26).getCell(15).value = 'Junior';
  sheet.getRow(27).getCell(11).value = 'Unit 1';
  sheet.getRow(27).getCell(12).value = 'Hamdy';
  sheet.getRow(27).getCell(13).value = 'Adel';
  sheet.getRow(27).getCell(14).value = 'Shibli 2';
  sheet.getRow(27).getCell(15).value = 'Fawwaz / Jumana';
  sheet.getRow(28).getCell(15).value = 'Zumar'; // continuation of Unit 1
  sheet.getRow(29).getCell(11).value = 'Breast';
  sheet.getRow(29).getCell(12).value = 'Gharbi'; // spelling variant of "F. Gharbi"
  sheet.getRow(29).getCell(14).value = 'Rawwaf';
  sheet.getRow(29).getCell(15).value = 'Hazim OR';

  // ExcelJS declares its own Buffer type; Playwright's setInputFiles wants Node's.
  return (await workbook.xlsx.writeBuffer()) as unknown as Buffer;
}
