import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

/**
 * Builds a June 2026 rota PDF with made-up names (plan 008 Step 3), laid out
 * at the coordinates measured on the department's real May export: landscape
 * A4, centre-aligned columns, a three-line header, contact and Units blocks
 * right of the main table, and signature pairs at the bottom. The month's
 * last day has its names drawn 4.2 pt below the date — the real file's
 * geometry that date-anchored rows exist for. Never real names or numbers.
 */
export async function makeRotaPdf(opts?: { continuation?: boolean }): Promise<Uint8Array<ArrayBuffer>> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([842, 595]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  // Main column centres (page-top coordinates, y downward).
  const MAIN = [39.75, 89.9, 136.85, 184.15, 237.35, 290.5, 337.85];
  const CONTACT = [486.6, 534.2, 581.2, 628.8];
  const JUNIOR = 699.5;

  const text = (value: string, centre: number, y: number, size = 6.6, face = font): void => {
    page.drawText(value, { x: centre - face.widthOfTextAtSize(value, size) / 2, y: 595 - y, size, font: face, color: rgb(0, 0, 0) });
  };
  const left = (value: string, x: number, y: number, size = 6.6, face = font): void => {
    page.drawText(value, { x, y: 595 - y, size, font: face, color: rgb(0, 0, 0) });
  };

  // Top matter: revision label and date, organisation, title, month.
  left('1st revise', 11.5, 16.3);
  text('DAMMAM TEST NETWORK', 396, 16.6, 8.4, bold);
  left('03/06/2026', 11.5, 24.5);
  text('GENERAL SURGERY ROTA', 399.5, 27.1, 8.4, bold);
  text('JUNE 2026', 396, 37.7, 8.4, bold);

  // Three-line header: contact headers and "Assitant" above the Date/Day
  // line, the second "Consultant" and the section labels below it.
  ['NAME', 'MOBILE', 'NAME', 'MOBILE', 'NAME', 'MOBILE'].forEach((word, index) => text(word, [486.6, 533.95, 581.2, 628.8, 675.7, 723.05][index]!, 56.9));
  left('Assitant', 171.5, 58.8);
  // The Date-line headers skip the assistant column: its cell is the
  // three-line "Assitant"/"Consultant" pair above and below the line.
  ['Date', 'Day', 'Consultant', 'Senior', 'Jonior ward', 'Jonior ER'].forEach((word, index) =>
    text(word, [MAIN[0]!, MAIN[1]!, MAIN[2]!, MAIN[4]!, MAIN[5]!, MAIN[6]!][index]!, 62.9, 6.6, bold),
  );
  text('PHC', 385.1, 62.9, 6.6, bold);
  text('PHC Resident', 432.4, 62.9, 6.6, bold);
  left('Consultant', 168.3, 67);
  text('CONSULTANT', 510.35, 69.4);
  text('SPECIALISTS', 652.1, 69.4);

  // Five dated rows; the last day's names sit 4.2 pt below its date.
  const consultants = ['Adnan', 'Bilal', 'Caron', 'Dalia', 'Ehsan'];
  const assistants = ['Ghalib', 'Huda', 'Iqbal', 'Jaleela', 'Kamla'];
  const seniors = ['Marwan', 'Nadera', 'Qusai', 'Pedar', 'Rakan'];
  const ward = ['Tariq', 'Waleed', 'Yasir', 'Zahra', 'Basel'];
  const er = ['Amani', 'Fahed', 'Haifa', 'Musab', 'Nabil'];
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  for (let day = 1; day <= 5; day++) {
    const y = 84.6 + (day - 1) * 13;
    const names = day === 5 ? 4.2 : 0.1;
    text(`${day}-Jun-26`, MAIN[0]!, y);
    text(days[day - 1]!, MAIN[1]!, y);
    text(consultants[day - 1]!, MAIN[2]!, y + names);
    text(assistants[day - 1]!, MAIN[3]!, y + names);
    text(seniors[day - 1]!, MAIN[4]!, y + names);
    text(ward[day - 1]!, MAIN[5]!, y + names);
    text(er[day - 1]!, MAIN[6]!, y + names);
    if (day === 1 || day === 3) {
      text('Dr. Testar', CONTACT[0]!, y + 0.1);
      text('0500000001', CONTACT[1]!, y + 0.1);
      text('Dr. Testee', CONTACT[2]!, y + 0.1);
      text('0500000002', CONTACT[3]!, y + 0.1);
    }
  }

  // Units block below the last day: break line, header row, one unit whose
  // consultant and juniors are main-table residents (so Attachments form),
  // and a continuation row adding one more junior to the same unit.
  text('Units distribution', 604.8, 136.8);
  text('Units', 486.55, 149.6);
  text('Consultant', 533.95, 149.6);
  text('A.Consultant', 581.25, 149.6);
  text('Senior', 628.45, 149.6);
  text('Junior', JUNIOR, 149.6);
  text('Ward A', 486.6, 162.6);
  text('Caron', 534, 162.6);
  text('Iqbal', 581.2, 162.6);
  text('Qusai', 628.55, 162.6);
  text('Yasir / Zahra', JUNIOR, 162.6);
  text('Haifa', JUNIOR, 175.6);

  // Two signature pairs side by side after a blank gap.
  left('Dr. Alpha Beta', 11.5, 560, 7.2);
  text('Dr. Gamma', 751.8, 560, 7.2);
  left('Head of Surgery', 11.5, 569, 7.2);
  text('Executive Director', 709.55, 569, 7.2);

  if (opts?.continuation) {
    // A second page WITHOUT its own Date/Day header: days 6–10 continue
    // the first page's table in its columns, exercising itemsToGrid's
    // previous-page layout. Same people where months overlap, so the review
    // links them across files.
    const next = doc.addPage([842, 595]);
    const at = (value: string, centre: number, y: number): void => {
      next.drawText(value, { x: centre - font.widthOfTextAtSize(value, 6.6) / 2, y: 595 - y, size: 6.6, font, color: rgb(0, 0, 0) });
    };
    const consultants = ['Dahban', 'Qabbas', 'Dahban', 'Qabbas', 'Dahban'];
    const assistants = ['Dddd', 'Eeee', 'Ffff', 'Gggg', 'Hhhh'];
    const seniors = ['Hatal', 'Hatal', 'Hatal', 'Hatal', 'Hatal'];
    const ward = ['Fawwaz', 'Zumar', 'Fawwaz', 'Zumar', 'Fawwaz'];
    const er = ['Nabil', 'Nabil', 'Nabil', 'Nabil', 'Nabil'];
    const days = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday'];
    for (let day = 6; day <= 10; day++) {
      const y = 84.6 + (day - 6) * 13;
      at(`${day}-Jun-26`, MAIN[0]!, y);
      at(days[day - 6]!, MAIN[1]!, y);
      at(consultants[day - 6]!, MAIN[2]!, y + 0.1);
      at(assistants[day - 6]!, MAIN[3]!, y + 0.1);
      at(seniors[day - 6]!, MAIN[4]!, y + 0.1);
      at(ward[day - 6]!, MAIN[5]!, y + 0.1);
      at(er[day - 6]!, MAIN[6]!, y + 0.1);
    }
  }

  return new Uint8Array(await doc.save());
}
