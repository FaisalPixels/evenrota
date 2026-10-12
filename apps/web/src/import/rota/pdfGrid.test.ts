import { describe, expect, it } from 'vitest';
import { itemsToGrid, type TextItem } from './pdfGrid';
import { parseRotaGrid } from './parse';

/**
 * Hand-built text items reproducing the real department export's geometry
 * (measured on the May 2026 file) with invented names: a three-line header,
 * whitespace merge artifacts, contact/Units side tables, a slash-continued
 * side cell, and — the case this module exists for — a row whose names sit
 * 4.2 pt below its date, as the month's last day does in the real file.
 */
const H = 6.6;

function item(text: string, x: number, y: number, width: number, height = H): TextItem {
  return { text, x, y, width, height };
}

const CONSULTANTS = ['Adnan', 'Bilal', 'Caron', 'Dalia', 'Ehsan', 'Fajer'];
const ASSISTANTS = ['Ghalib', 'Huda', 'Iqbal', 'Jaleela', 'Kamla', 'Luwai'];
const SENIORS = ['Marwan', 'Nadera', 'Qusai', 'Pedar', 'Rakan', 'Saham'];
const WARD = ['Tariq', 'Waleed', 'Yasir', 'Zahra', 'Basel', 'Dania'];
const ER = ['Amani', 'Fahed', 'Haifa', 'Musab', 'Nabil', 'Riyad'];

function mayItems(): TextItem[] {
  const items: TextItem[] = [
    item('1st revise', 11.5, 16.3, 28.4),
    item('DAMMAM TEST NETWORK', 335.3, 16.6, 121.3, 8.4),
    item('04/05/2026', 11.5, 24.5, 33.3),
    item('GENERAL SURGERY ROTA', 344, 27.1, 111.1, 8.4),
    item('MAY 2026', 376.4, 37.7, 39.4, 8.4),
    // The three-line header: contact headers and "Assitant" above the
    // Date/Day line, the second "Consultant" and the section labels below.
    item('NAME', 477.1, 56.9, 19),
    item('MOBILE', 521.5, 56.9, 24.9),
    item('NAME', 571.6, 56.9, 19),
    item('MOBILE', 616.1, 56.9, 24.9),
    item('NAME', 666.2, 56.9, 19),
    item('MOBILE', 710.6, 56.9, 24.9),
    item('Assitant', 171.5, 58.8, 23.5),
    // Excel merge artifacts: whitespace with huge widths must not fuse cells.
    item('', 32.4, 62.9, 0),
    item(' ', 46.4, 62.9, 37.3),
    item(' ', 95.4, 62.9, 178.1),
    item('Date', 32.4, 62.9, 14),
    item('Day', 83.6, 62.9, 11.8),
    item('Consultant', 121, 62.9, 31.7),
    item('Senior', 227.8, 62.9, 19.1),
    item('Jonior ward', 273.5, 62.9, 34),
    item('Jonior ER', 323.3, 62.9, 29),
    item('PHC', 378.1, 62.9, 14),
    item('PHC Resident', 411.4, 62.9, 42),
    item('Consultant', 168.3, 67, 31.7),
    item('CONSULTANT', 487.9, 69.4, 44.9),
    item('SPECIALISTS', 630.8, 69.4, 42.6),
  ];
  for (let day = 1; day <= 31; day++) {
    const y = 84.6 + (day - 1) * 13;
    const names = day === 31 ? 4.2 : 0.1; // the real file's last day sits low
    items.push(
      item(`${day}-May-26`, 24, y, 31.5),
      item('Friday', 76.6, y, 26.6),
      item(CONSULTANTS[day % CONSULTANTS.length]!, 127.7, y + names, 18.3),
      item(ASSISTANTS[day % ASSISTANTS.length]!, 177.3, y + names, 13.7),
      item(SENIORS[day % SENIORS.length]!, 224.8, y + names, 25.1),
      item(WARD[day % WARD.length]!, 281.8, y + names, 17.6),
      item(ER[day % ER.length]!, 330.1, y + names, 15.5),
    );
    if ([1, 3, 8, 19, 22].includes(day)) {
      items.push(
        item('Dr. Testar', 473.5, y + 0.1, 26.2),
        item('0500000001', 517.5, y + 0.1, 33.4),
        item('Dr. Testee', 562.1, y + 0.1, 38),
        item('0500000002', 612.1, y + 0.1, 33.4),
      );
    }
  }
  // Side tables below the last day: the Units distribution break, the Units
  // header (same pitch as the date rows), three unit rows — one with a
  // single-item slash cell, one with a wrapped junior cell continuing on the
  // next line.
  const unitsHeaderY = 487.6;
  items.push(
    item('Units distribution', 577.5, 474.8, 54.6),
    item('Units', 479.1, unitsHeaderY, 14.9),
    item('Consultant', 518.1, unitsHeaderY, 31.7),
    item('A.Consultant', 562.3, unitsHeaderY, 37.9),
    item('Senior', 618.9, unitsHeaderY, 19.1),
    item('Junior', 690.5, unitsHeaderY, 18),
    item('Ward A', 478, 500.6, 17.1),
    item('Rakan', 522, 500.6, 18.9),
    item('Saham', 565.4, 500.6, 31.5),
    item('Basel', 619.1, 500.6, 18.9),
    item('Dania / Fajer', 675.5, 500.6, 48),
    item('Ward B', 478, 513.6, 17.1),
    item('Nadera', 522, 513.6, 18.9),
    item('Marwan', 565.4, 513.6, 31.5),
    item('Qusai', 619.1, 513.6, 18.9),
    item('F. Test /', 670.9, 513.6, 56.8),
    item('Jawad', 687.6, 521.6, 23.9), // the continuation, 8 pt below, centred like its column
    item('PHC W', 478, 528.6, 17.1),
    item('Pedar', 522, 528.6, 18.9),
    item('Huda', 565.4, 528.6, 31.5),
    item('Ehsan', 619.1, 528.6, 18.9),
    item('Jaleela', 691, 528.6, 15.5),
    // Signature pairs trail after a blank gap: two names at 560, their
    // titles at 569 — left pair and right pair share the y lines.
    item('Dr. Alpha Beta', 11.5, 560, 58.6, 7.2),
    item('Dr. Gamma', 723.1, 560, 57.4, 7.2),
    item('Head of Surgery', 11.5, 569, 84.3, 7.2),
    item('Executive Director', 638.7, 569, 141.7, 7.2),
  );
  return items;
}

describe('itemsToGrid', () => {
  it('builds the header row with the three-line cell merged and side headers on the row', () => {
    const { grid } = itemsToGrid(mayItems(), 792);
    // Seven side columns: the two contact pairs, the section-label columns
    // between them, and the mobile column right of the wrapped labels.
    expect(grid[0]).toEqual([
      'Date',
      'Day',
      'Consultant',
      'Assitant Consultant',
      'Senior',
      'Jonior ward',
      'Jonior ER',
      'PHC',
      'PHC Resident',
      '',
      'NAME',
      'MOBILE',
      'NAME',
      'MOBILE',
      'NAME',
      '',
      'MOBILE',
    ]);
  });

  it('keeps the month\u2019s last day\u2019s names, drawn 4 pt below the date, in that day\u2019s row', () => {
    const { grid } = itemsToGrid(mayItems(), 792);
    const lastDay = grid.find((row) => row[0] === '31-May-26');
    expect(lastDay).toBeDefined();
    // All five names land on their own columns, none lost to the offset.
    expect(lastDay!.slice(2, 7)).toEqual(['Bilal', 'Huda', 'Nadera', 'Waleed', 'Fahed']);
    // The PHC columns stay empty and the separator keeps its place.
    expect(lastDay!.slice(7, 10)).toEqual(['', '', '']);
  });

  it('places every date row on its own grid row in order', () => {
    const { grid } = itemsToGrid(mayItems(), 792);
    const dateRows = grid.filter((row) => /^\d{1,2}-May-26$/.test(row[0] ?? ''));
    expect(dateRows).toHaveLength(31);
    expect(dateRows[0]![0]).toBe('1-May-26');
    expect(dateRows[30]![0]).toBe('31-May-26');
    expect(dateRows.every((row) => row[1] === 'Friday')).toBe(true);
  });

  it('joins a slash-continued side cell and removes the continuation from its own line', () => {
    const { grid } = itemsToGrid(mayItems(), 792);
    const joined = grid.find((row) => row.some((cell) => cell === 'F. Test / Jawad'));
    expect(joined).toBeDefined();
    // The continuation never appears as a standalone cell: it was removed
    // from its own line and appended to the slash cell.
    expect(grid.filter((row) => row.includes('Jawad'))).toHaveLength(0);
    // A single-item slash cell passes through untouched.
    expect(grid.find((row) => row.includes('Dania / Fajer'))).toBeDefined();
  });

  it('feeds the shared parser: side tables stay out of the Slots', () => {
    const { grid, top, bottom } = itemsToGrid(mayItems(), 792);
    const rota = parseRotaGrid(grid, { top, bottom });
    expect(rota.month).toBe('2026-05');
    expect(rota.slotColumns.map((slot) => slot.header)).toEqual([
      'Consultant',
      'Assitant Consultant',
      'Senior',
      'Jonior ward',
      'Jonior ER',
      'PHC',
      'PHC Resident',
    ]);
    expect(rota.slotColumns.map((slot) => slot.gradeHint)).toEqual(['consultant', 'assistant', 'senior', 'junior', 'junior', 'unknown', 'unknown']);
    expect(rota.slotColumns.filter((slot) => slot.empty).map((slot) => slot.header)).toEqual(['PHC', 'PHC Resident']);
    expect(rota.rows).toHaveLength(31);
    expect(rota.rows.every((row) => row.names[5] === null && row.names[6] === null)).toBe(true);
    expect(rota.header).toEqual({
      organisation: 'DAMMAM TEST NETWORK',
      title: 'GENERAL SURGERY ROTA',
      revisionLabel: '1st revise',
      revisionDate: '2026-05-04',
    });
    expect(rota.contacts).toHaveLength(10);
    // The wide section labels straddle two side columns and join the mobile
    // one, right of their pair's name column. Plan 017w showed this is the
    // real May PDF's shape and that the pair under the first label is the
    // section the label names: labels bind to pairs left-to-right by order,
    // so the first pair's contact keeps its own section instead of losing
    // the hint (which used to duplicate people under a wrong Grade).
    expect(rota.contacts[0]).toEqual({ name: 'Testar', phone: '0500000001', section: 'consultant' });
    expect(rota.units.map((unit) => unit.unit)).toEqual(['Ward A', 'Ward B', 'PHC W']);
    expect(rota.units[1]!.juniors).toEqual(['F. Test', 'Jawad']);
    expect(rota.signatures).toEqual([
      { name: 'Alpha Beta', title: 'Head of Surgery' },
      { name: 'Gamma', title: 'Executive Director' },
    ]);
  });

  it('returns the revision label in top and the paired signature lines in bottom', () => {
    const { top, bottom } = itemsToGrid(mayItems(), 792);
    expect(top).toEqual(['1st revise', 'DAMMAM TEST NETWORK', '04/05/2026', 'GENERAL SURGERY ROTA', 'MAY 2026']);
    expect(bottom).toEqual(['Dr. Alpha Beta', 'Head of Surgery', 'Dr. Gamma', 'Executive Director']);
  });

  it('returns an empty grid when the page has no Date/Day header', () => {
    const { grid, top, bottom } = itemsToGrid([item('Some letter text', 20, 40, 80), item('More text', 20, 50, 60)], 792);
    expect(grid).toEqual([]);
    expect(top).toEqual([]);
    expect(bottom).toEqual([]);
  });

  it('keeps a row with an impossible date as its own row so the parser can drop it with a warning', () => {
    const items = [
      item('Date', 32.4, 62.9, 14),
      item('Day', 83.6, 62.9, 11.8),
      item('Consultant', 121, 62.9, 31.7),
      item('30-Apr-26', 24, 84.6, 31.5),
      item('Caron', 127.7, 84.7, 18.3),
      item('31-Apr-26', 24, 97.6, 31.5),
      item('Dalia', 127.7, 97.7, 18.3),
    ];
    const { grid } = itemsToGrid(items, 792);
    expect(grid.slice(1).map((row) => [row[0], row[2]])).toEqual([
      ['30-Apr-26', 'Caron'],
      ['31-Apr-26', 'Dalia'],
    ]);
    const rota = parseRotaGrid(grid, { top: [], bottom: [] });
    expect(rota.rows).toEqual([{ date: '2026-04-30', names: ['Caron'] }]);
    expect(rota.warnings.some((w) => w.includes('31-Apr-26'))).toBe(true);
  });

  it('keeps a wrapped name on its own date row, whether its first line sits above the date or its second below', () => {
    const h = 7;
    const centred = (text: string, centre: number, y: number): TextItem => item(text, centre - text.length * 1.7, y, text.length * 3.4, h);
    const items: TextItem[] = [centred('Date', 40, 60), centred('Day', 90, 60), centred('Consultant', 150, 60), centred('Senior', 220, 60)];
    // Tall rows: one wrapped cell makes every row two lines high.
    const pitch = 2.3 * h;
    for (let day = 1; day <= 5; day++) {
      const y = 80 + day * pitch;
      items.push(centred(`${day}-Apr-26`, 40, y), centred('Wed', 90, y), centred('Cccc', 220, y));
      // Bottom-aligned cell: the first line sits one line above the date.
      if (day === 3) items.push(centred('Abdulrahman', 150, y - 1.1 * h), centred('Alqahtani', 150, y));
      // Top-aligned cell: the second line sits one line below the date.
      else if (day === 4) items.push(centred('Mohammed', 150, y), centred('Alshehri', 150, y + 1.1 * h));
      else items.push(centred(`Name${day}`, 150, y));
    }
    const rota = parseRotaGrid(itemsToGrid(items, 842).grid);
    expect(rota.rows.map((row) => `${row.date} ${row.names[0]}`)).toEqual([
      '2026-04-01 Name1',
      '2026-04-02 Name2',
      '2026-04-03 Abdulrahman Alqahtani',
      '2026-04-04 Mohammed Alshehri',
      '2026-04-05 Name5',
    ]);
  });

  it('passes Arabic-digit dates and phones through untouched for the parser to normalise', () => {
    // The gridifier never rewrites cell text: the parser's asciiDigits sees
    // both digit families exactly as the PDF drew them (gate b).
    const items = [
      item('NAME', 486.6, 56.9, 19),
      item('MOBILE', 534, 56.9, 24.9),
      item('Date', 32.4, 62.9, 14),
      item('Day', 83.6, 62.9, 11.8),
      item('Consultant', 121, 62.9, 31.7),
      item('٣١-May-٢٦', 24, 84.6, 31.5), // Arabic-Indic ٣١ / ٢٦
      item('Caron', 121, 84.7, 18.3),
      item('Dr. Testar', 486.6 - 13, 84.7, 26.2),
      item('٠٥٠٠٠٠٠٠٠١', 517.5, 84.7, 33.4), // Arabic-Indic phone
    ];
    const { grid } = itemsToGrid(items, 792);
    expect(grid[1]![0]).toBe('٣١-May-٢٦');
    expect(grid[1]![2]).toBe('Caron');
    expect(grid[1]).toContain('٠٥٠٠٠٠٠٠٠١');
    const rota = parseRotaGrid(grid, { top: [], bottom: [] });
    expect(rota.rows[0]!.date).toBe('2026-05-31');
    expect(rota.contacts[0]).toMatchObject({ phone: '0500000001' });
  });
});


it('uses tall date-row geometry at both page edges and excludes off-table notes', () => {
  const centred = (text: string, x: number, y: number): TextItem => item(text, x - text.length * 1.7, y, text.length * 3.4, 7);
  const result = itemsToGrid([
    centred('Date', 40, 60), centred('Day', 90, 60), centred('Junior', 180, 60),
    centred('1-May-26', 40, 120), centred('Fri', 90, 120),
    centred('Alexandra Meridian', 180, 90), centred('Featherstone / Benedict', 180, 105), centred('Rowan Vandermeer', 180, 120),
    centred('2-May-26', 40, 200), centred('Sat', 90, 200),
    centred('Cornelius Ocean', 180, 200), centred('Hallowell / Desmond', 180, 215), centred('Arthur Testperson', 180, 230),
    centred('Off-table note', 180, 260),
  ], 842);
  expect(parseRotaGrid(result.grid).rows).toEqual([
    { date: '2026-05-01', names: ['Alexandra Meridian Featherstone / Benedict Rowan Vandermeer'] },
    { date: '2026-05-02', names: ['Cornelius Ocean Hallowell / Desmond Arthur Testperson'] },
  ]);
  expect(result.unplaced).toBe(1);
});
