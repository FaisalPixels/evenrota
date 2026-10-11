import { describe, expect, it } from 'vitest';
import type { Grid } from '../table';
import { parseDateCell, parseRotaGrid, SIGNATURES_LABEL, spillSummary } from './parse';

const EMPTY = '';
/** A DMC-shaped sheet, structure preserved, all names and numbers made up. */
function fixtureGrid(): Grid {
  const rows: Grid = [];
  rows.push(['Date', 'Day', 'Consultant ', 'Assitant Consultant', 'Senior ', 'Jonior ward', 'Jonior ER', 'PHC', 'PHC Resident ', EMPTY, 'NAME', 'MOBILE', 'NAME', 'MOBILE', 'NAME', 'MOBILE']);
  rows.push([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'CONSULTANT', EMPTY, 'SPECIALIST', EMPTY, EMPTY, EMPTY, EMPTY]);
  for (let day = 1; day <= 30; day++) {
    const serial = 46112 + day; // 46113 = 2026-04-01
    rows.push([
      String(serial),
      'Wed',
      day % 2 ? 'Dahban' : 'F. Gharbi',
      'Qabbas',
      day % 3 ? 'Hatal' : 'Ziyad',
      day % 2 ? 'Fawwaz' : 'Jumana',
      'Zumar',
      EMPTY,
      EMPTY,
      EMPTY,
      ...contactRows(day),
    ]);
  }
  // Senior and junior contact sections, then the Units table.
  rows.push([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Senior Resident', EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY]);
  rows.push([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Shibli', '5000000010', 'Shibli 2', '5000000011', EMPTY, EMPTY, EMPTY]);
  rows.push([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Junior Resident', EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY]);
  rows.push([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Burhan', '5000000020', 'Awwad', '5000000021', 'Tuwaiq', '5000000022']);
  rows.push([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Units distribution', EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY]);
  rows.push([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Units', 'Consultant', 'A.Consultant', 'Senior', 'Junior', EMPTY, EMPTY]);
  rows.push([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Unit 1', 'Hamdy', 'Qabbas', 'Hatal', 'Fawwaz / Jumana', EMPTY, EMPTY]);
  rows.push([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Zumar', EMPTY, EMPTY]);
  rows.push([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Breast', 'Gharbi', EMPTY, 'Shibli', 'Hazim OR', EMPTY, EMPTY]);
  return rows;
}

function contactRows(day: number): string[] {
  const consultants = ['Dr. Hamdi', 'Dr. Ziyad'];
  const specialists = ['Dr. Fawsal Q'];
  return [
    day <= consultants.length ? consultants[day - 1]! : EMPTY,
    day <= consultants.length ? `500000000${day}` : EMPTY,
    day <= specialists.length ? specialists[day - 1]! : EMPTY,
    day <= specialists.length ? `500000000${day + 5}` : EMPTY,
    EMPTY,
    EMPTY,
  ];
}

const parsed = parseRotaGrid(fixtureGrid(), {
  top: ['DAMMAM HEALTH NETWORK', 'GENERAL SURGERY ROTA', '1st revise 04/05/2026'],
  bottom: ['Dr.Hamdy Alotaymi', 'Head of General Surgery', 'Dr.Awwad A. Amjad', 'Excutive Director, Medical Clinical Affairs'],
});

describe('parseRotaGrid', () => {
  it('finds the header row and seven slot columns, two of them empty', () => {
    expect(parsed.slotColumns).toHaveLength(7);
    expect(parsed.slotColumns.map((s) => s.header)).toEqual(['Consultant', 'Assitant Consultant', 'Senior', 'Jonior ward', 'Jonior ER', 'PHC', 'PHC Resident']);
    expect(parsed.slotColumns.filter((s) => s.empty).map((s) => s.header)).toEqual(['PHC', 'PHC Resident']);
  });

  it('detects assistant before consultant, including typos', () => {
    expect(parsed.slotColumns.map((s) => s.gradeHint)).toEqual(['consultant', 'assistant', 'senior', 'junior', 'junior', 'unknown', 'unknown']);
  });

  it('reads thirty data rows in the majority month', () => {
    expect(parsed.rows).toHaveLength(30);
    expect(parsed.month).toBe('2026-04');
    expect(parsed.rows[0]!.date).toBe('2026-04-01');
  });

  it('converts serial dates and D-Mon-YY dates', () => {
    const warnings: string[] = [];
    const grid: Grid = [
      ['Date', 'Day', 'Senior '],
      ['46113', 'Wed', 'Hatal'],
      ['12-May-26', 'Thu', 'Hatal'],
    ];
    const result = parseRotaGrid(grid);
    expect(result.rows.map((r) => r.date)).toEqual(['2026-04-01', '2026-05-12']);

    const ambiguous = parseRotaGrid([['Date', 'Day', 'Senior '], ['3/4/2026', 'Fri', 'Hatal']], );
    expect(ambiguous.rows[0]!.date).toBe('2026-04-03');
    expect(ambiguous.warnings.length).toBeGreaterThan(0);
    expect(warnings).toEqual([]);
  });

  it('reads dates and contact phones written with Arabic-Indic digits', () => {
    const grid: Grid = [
      ['Date', 'Day', 'Senior ', EMPTY, EMPTY, 'NAME', 'MOBILE'],
      [EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'CONSULTANT', EMPTY],
      ['١/٤/٢٠٢٦', 'Wed', 'Hatal', EMPTY, EMPTY, 'Dr. Hamdi', '٠٥٠٠٠٠٠٠٠١'],
    ];
    const result = parseRotaGrid(grid);
    expect(result.rows[0]!.date).toBe('2026-04-01');
    expect(result.contacts[0]).toMatchObject({ name: 'Hamdi', phone: '0500000001' });
  });

  it('reads contact sections with the right hints and phones', () => {
    const hamdi = parsed.contacts.find((c) => c.name === 'Hamdi');
    expect(hamdi).toMatchObject({ name: 'Hamdi', phone: '5000000001', section: 'consultant' });
    expect(parsed.contacts.find((c) => c.name === 'Fawsal Q')).toMatchObject({ section: 'assistant' });
    expect(parsed.contacts.find((c) => c.name === 'Shibli')).toMatchObject({ section: 'senior' });
    expect(parsed.contacts.find((c) => c.name === 'Burhan')).toMatchObject({ section: 'junior' });
  });

  it('reads the plural SPECIALISTS section as assistant, not as the Consultant label to its left', () => {
    // The real workbooks label the second section "SPECIALISTS"; a singular
    // "SPECIALIST" must keep working too. The section's own label, not the
    // neighbouring Consultant column, decides the Grade hint (plan 017w).
    const grid: Grid = [
      ['Date', 'Day', 'Consultant', EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'NAME', 'MOBILE', 'NAME', 'MOBILE'],
      [EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'CONSULTANT', EMPTY, 'SPECIALISTS', EMPTY],
      ['46113', 'Wed', 'Dahban', EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Dr. Hamdi', '5000000001', 'Dr. Qabbas', '5000000002'],
      [EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Units distribution', EMPTY, EMPTY, EMPTY],
    ];
    const result = parseRotaGrid(grid);
    expect(result.contacts.find((c) => c.name === 'Hamdi')).toMatchObject({ section: 'consultant' });
    expect(result.contacts.find((c) => c.name === 'Qabbas')).toMatchObject({ section: 'assistant' });
  });

  it('binds PDF-shifted section labels to their own pairs and switches at stacked labels', () => {
    // The May PDF's text layer lands each section label one grid column to
    // the right of the workbook positions (CONSULTANT on the first pair's
    // MOBILE cell, SPECIALISTS on the unfound third pair's NAME cell — its
    // MOBILE is not adjacent, so only two pairs are found), and a later
    // single label (Senior/Junior Resident) switches every pair.
    const pad = [EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY];
    const lead = [EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY];
    const grid: Grid = [
      ['Date', 'Day', 'Consultant', ...pad, 'NAME', 'MOBILE', 'NAME', 'MOBILE', 'NAME', EMPTY, 'MOBILE'],
      [...lead, EMPTY, 'CONSULTANT', EMPTY, EMPTY, 'SPECIALISTS', EMPTY, EMPTY],
      ['46113', 'Wed', 'Dahban', ...pad, 'Dr. Hamdi', '5000000001', 'Dr. Qabbas', '5000000002', EMPTY, EMPTY, EMPTY],
      [...lead, EMPTY, EMPTY, EMPTY, 'Senior Resident', EMPTY, EMPTY, EMPTY],
      [...lead, 'Shibli', '5000000010', 'Masarra', '5000000011', EMPTY, EMPTY, EMPTY],
      [...lead, EMPTY, EMPTY, EMPTY, 'Junior Resident', EMPTY, EMPTY, EMPTY],
      [...lead, 'Burhan', '5000000020', 'Awwad', '5000000021', EMPTY, EMPTY, EMPTY],
      [...lead, 'Units distribution', EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY],
    ];
    const result = parseRotaGrid(grid);
    expect(result.contacts.find((c) => c.name === 'Hamdi')).toMatchObject({ section: 'consultant' });
    expect(result.contacts.find((c) => c.name === 'Qabbas')).toMatchObject({ section: 'assistant' });
    expect(result.contacts.find((c) => c.name === 'Shibli')).toMatchObject({ section: 'senior' });
    expect(result.contacts.find((c) => c.name === 'Masarra')).toMatchObject({ section: 'senior' });
    expect(result.contacts.find((c) => c.name === 'Burhan')).toMatchObject({ section: 'junior' });
    expect(result.contacts.find((c) => c.name === 'Awwad')).toMatchObject({ section: 'junior' });
  });

  it('reads the Units table with continuation rows, splits and OR notes', () => {
    expect(parsed.units).toHaveLength(2);
    expect(parsed.units[0]).toMatchObject({ unit: 'Unit 1', consultant: 'Hamdy', seniors: ['Hatal'], juniors: ['Fawwaz', 'Jumana', 'Zumar'] });
    // The continuation row's junior joins Unit 1.
    expect(parsed.units[0]!.juniors).toContain('Zumar');
    expect(parsed.units[1]).toMatchObject({ unit: 'Breast', consultant: 'Gharbi', seniors: ['Shibli'] });
    expect(parsed.units[1]!.juniors).toEqual(['Hazim']);
    expect(parsed.units[1]!.notes).toContain('Hazim: OR');
  });

  it('reads dates from the Date header column, past leading index columns', () => {
    const grid: Grid = [
      ['No', 'Date', 'Day', 'Consultant '],
      ['1', '46113', 'Wed', 'Dr Test'],
      ['2', '12-Apr-26', 'Sun', 'Dr Other'],
    ];
    const result = parseRotaGrid(grid);
    expect(result.rows.map((r) => r.date)).toEqual(['2026-04-01', '2026-04-12']);
    expect(result.slotColumns.map((s) => s.col)).toEqual([3]);
    expect(result.rows[0]!.names).toEqual(['Dr Test']);
  });

  it('warns once when a header row has no dated rows', () => {
    const result = parseRotaGrid([['Date', 'Day', 'Consultant '], [EMPTY, EMPTY, EMPTY]]);
    expect(result.rows).toHaveLength(0);
    expect(result.warnings.filter((w) => w.includes('no dated rows'))).toHaveLength(1);
  });

  it('gives a null month for empty or header-only input instead of inventing one', () => {
    expect(parseRotaGrid([]).month).toBeNull();
    const headerOnly = parseRotaGrid([['Date', 'Day', 'Consultant '], [EMPTY, EMPTY, EMPTY]]);
    expect(headerOnly.month).toBeNull();
    // A year line in the page text must not become a century month.
    const yearOnly = parseRotaGrid([['Date', 'Day', 'Consultant '], [EMPTY, EMPTY, EMPTY]], {
      top: ['GENERAL SURGERY ROTA 2026'],
      bottom: [],
    });
    expect(yearOnly.month).toBeNull();
  });

  it('warns once per file for repeated ambiguous day/month dates', () => {
    const result = parseRotaGrid([
      ['Date', 'Day', 'Consultant '],
      ['3/4/2026', 'Fri', 'Dr Test'],
      ['4/5/2026', 'Sat', 'Dr Other'],
      ['5/6/2026', 'Sun', 'Dr Third'],
    ]);
    // The day/month interpretation itself is retained.
    expect(result.rows.map((r) => r.date)).toEqual(['2026-04-03', '2026-05-04', '2026-06-05']);
    expect(result.warnings.filter((w) => /day\/month/i.test(w))).toHaveLength(1);
  });

  it('rejects impossible calendar dates with one warning and no row, leap years included', () => {
    const scratch: string[] = [];
    expect(parseDateCell('31/04/2026', scratch)).toBeNull();
    expect(parseDateCell('4/13/2026', scratch)).toBeNull();
    expect(parseDateCell('29/02/2027', scratch)).toBeNull();
    expect(parseDateCell('2026-02-30', scratch)).toBeNull();
    expect(parseDateCell('31-Jun-26', scratch)).toBeNull();
    expect(parseDateCell('0/05/2026', scratch)).toBeNull();
    // Real days stay valid, including 29 February in a leap year.
    expect(parseDateCell('29/02/2028', [])).toBe('2028-02-29');
    expect(parseDateCell('2028-02-29', [])).toBe('2028-02-29');
    expect(parseDateCell('30-Apr-26', [])).toBe('2026-04-30');
    expect(parseDateCell('31/12/2026', [])).toBe('2026-12-31');

    const result = parseRotaGrid([
      ['Date', 'Day', 'Consultant '],
      ['30/04/2026', 'Thu', 'Dr Test'],
      ['31/04/2026', 'Fri', 'Dr Other'],
      ['31-Apr-26', 'Fri', 'Dr Other'],
    ]);
    expect(result.rows.map((row) => row.date)).toEqual(['2026-04-30']);
    const invalid = result.warnings.filter((w) => w.includes('not real calendar dates'));
    expect(invalid).toHaveLength(1);
    expect(invalid[0]).toContain('31/04/2026');
    expect(invalid[0]).toContain('31-Apr-26');
  });

  it('labels the 11th to 13th revisions with "th" and reads Arabic-Indic revision dates', () => {
    const label = (line: string): string | undefined => parseRotaGrid([['Date', 'Day', 'Consultant']], { top: [line], bottom: [] }).header.revisionLabel;
    expect(label('11th revise')).toBe('11th revise');
    expect(label('12th revise')).toBe('12th revise');
    expect(label('13th revise')).toBe('13th revise');
    expect(label('111th revise')).toBe('111th revise');
    expect(label('21st revise')).toBe('21st revise');
    expect(label('22nd revise')).toBe('22nd revise');
    expect(label('3rd revise')).toBe('3rd revise');

    const rota = parseRotaGrid([['1st revise'], ['٠٤/٠٥/٢٠٢٦'], ['Date', 'Day', 'Consultant'], ['٠١/٠٤/٢٠٢٦', 'Wed', 'Dr Test']]);
    expect(rota.rows[0]!.date).toBe('2026-04-01');
    expect(rota.header.revisionDate).toBe('2026-05-04');
    // On the label line itself, in either Arabic digit family.
    expect(parseRotaGrid([['Date', 'Day', 'Consultant']], { top: ['2nd revise ۰۶/۰۵/۲۰۲۶'], bottom: [] }).header).toMatchObject({
      revisionLabel: '2nd revise',
      revisionDate: '2026-05-06',
    });
    // An impossible revision date is not stored.
    expect(parseRotaGrid([['Date', 'Day', 'Consultant']], { top: ['1st revise', '31/04/2026'], bottom: [] }).header.revisionDate).toBeUndefined();
  });

  it('skips one blank spacer column between Slot headers and stops at two blanks or NAME', () => {
    const afterDay = parseRotaGrid([
      ['Date', 'Day', EMPTY, 'Consultant', 'Senior', EMPTY, 'Junior ER'],
      ['46113', 'Wed', EMPTY, 'Dr Test', 'Dr Third', EMPTY, 'Dr Fourth'],
    ]);
    expect(afterDay.slotColumns.map((slot) => slot.header)).toEqual(['Consultant', 'Senior', 'Junior ER']);
    expect(afterDay.rows[0]!.names).toEqual(['Dr Test', 'Dr Third', 'Dr Fourth']);

    const twoBlanks = parseRotaGrid([
      ['Date', 'Day', 'Consultant', EMPTY, EMPTY, 'Notes'],
      ['46113', 'Wed', 'Dr Test', EMPTY, EMPTY, 'Remark'],
    ]);
    expect(twoBlanks.slotColumns.map((slot) => slot.header)).toEqual(['Consultant']);

    const contactList = parseRotaGrid([
      ['Date', 'Day', 'Consultant', EMPTY, 'NAME', 'MOBILE'],
      ['46113', 'Wed', 'Dr Test', EMPTY, 'Dr. Hamdi', '0500000001'],
    ]);
    expect(contactList.slotColumns.map((slot) => slot.header)).toEqual(['Consultant']);
  });

  it('never reads a section label as a contact, singular or plural, Generic Preset included', () => {
    const grid: Grid = [
      ['Date', 'Day', 'Consultant', EMPTY, EMPTY, 'NAME', 'MOBILE'],
      ['46113', 'Wed', 'Dr Test', EMPTY, EMPTY, 'Consultant', EMPTY],
      [EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Dr Test', EMPTY],
      [EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Specialist', EMPTY],
      [EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Qabbas', EMPTY],
      [EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Attending', EMPTY],
      [EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Oakes', EMPTY],
    ];
    expect(parseRotaGrid(grid).contacts.map((c) => [c.name, c.section])).toEqual([
      ['Test', 'consultant'],
      ['Qabbas', 'assistant'],
      ['Oakes', 'unknown'],
    ]);
  });

  it('reads the labelled signature block exactly as written, "Dr." or not', () => {
    const grid: Grid = [
      ['Date', 'Day', 'Consultant'],
      ['46113', 'Wed', 'Dr Test'],
      [EMPTY, EMPTY, EMPTY],
      [SIGNATURES_LABEL, EMPTY, EMPTY],
      ['A. B. Sample', 'Chairman', EMPTY],
      ['Dr. C. D. Sample', 'Executive Director', EMPTY],
      [EMPTY, EMPTY, EMPTY],
      ['Exported from Rota.', EMPTY, EMPTY],
    ];
    expect(parseRotaGrid(grid).signatures).toEqual([
      { name: 'A. B. Sample', title: 'Chairman' },
      { name: 'Dr. C. D. Sample', title: 'Executive Director' },
    ]);
  });

  // Excel exports from before plan 202 end "Exported from Rota."; later ones
  // name Evenrota. The importer reads both generations identically.
  const OLD_FOOTER = 'Exported from Rota. Changes made here are not seen by the app; edit the Rota in Rota and export again.';
  const NEW_FOOTER = 'Exported from Evenrota. Changes made here are not seen by the app; edit the Rota in Evenrota and export again.';
  // The Excel export writes the signature label only when there are signatures.
  const SIGNED = [
    { name: 'Dr. A. B. Sample', title: 'Chairman' },
    { name: 'C. D. Sample', title: 'Executive Director' },
  ];
  const exportedGrid = (footer: string, signatures: typeof SIGNED): Grid => [
    ['Date', 'Day', 'Consultant', 'Junior Ward'],
    ['46143', 'Fri', 'Dr. Cons One', 'Dr. Jun One'],
    ['46144', 'Sat', 'Dr. Cons Two', 'Dr. Jun Two'],
    [EMPTY, EMPTY, EMPTY, EMPTY],
    ...(signatures.length > 0 ? [[SIGNATURES_LABEL, EMPTY, EMPTY, EMPTY]] : []),
    ...signatures.map((s) => [s.name, s.title, EMPTY, EMPTY]),
    [EMPTY, EMPTY, EMPTY, EMPTY],
    [footer, EMPTY, EMPTY, EMPTY],
  ];

  it.each([
    ['with', SIGNED],
    ['without', []],
  ] as const)('reads an export with the new Evenrota footer exactly as one with the old Rota footer, %s signatures', (_, signatures) => {
    const before = parseRotaGrid(exportedGrid(OLD_FOOTER, [...signatures]));
    const after = parseRotaGrid(exportedGrid(NEW_FOOTER, [...signatures]));
    expect(after).toEqual(before);
    expect(after.signatures).toEqual(signatures);
    expect(after.rows.map((row) => [row.date, ...row.names])).toEqual([
      ['2026-05-01', 'Dr. Cons One', 'Dr. Jun One'],
      ['2026-05-02', 'Dr. Cons Two', 'Dr. Jun Two'],
    ]);
  });

  it('reads header lines and signatures from extraLines', () => {
    expect(parsed.header).toEqual({ organisation: 'DAMMAM HEALTH NETWORK', title: 'GENERAL SURGERY ROTA', revisionLabel: '1st revise', revisionDate: '2026-05-04' });
    expect(parsed.signatures).toEqual([
      { name: 'Hamdy Alotaymi', title: 'Head of General Surgery' },
      { name: 'Awwad A. Amjad', title: 'Excutive Director, Medical Clinical Affairs' },
    ]);
  });

  it('keeps each Units-table row with its own consultant, inherits a merged consultant cell, and drops dates in people columns', () => {
    const grid: Grid = [
      ['Date', 'Day', 'Consultant'],
      ['2026-04-01', 'Wed', 'Hamdi'],
      [],
      ['Units', 'Consultant', 'A.Consultant', 'Senior', 'Junior'],
      ['Unit 1', 'Hamdi', '', 'Hatal', 'Fawwaz'],
      ['', 'Qabbas', '', '', 'Zumar / 25-Jun-26'],
      ['', '', '', '', 'Jumana'],
      ['Breast', 'Gharbi', '', 'Shibli', ''],
    ];
    const units = parseRotaGrid(grid).units;
    expect(units.map((u) => u.unit)).toEqual(['Unit 1', 'Breast']);
    expect(units[0]!.rows).toEqual([
      { consultant: 'Hamdi', assistant: [], seniors: ['Hatal'], juniors: ['Fawwaz'] },
      { consultant: 'Qabbas', assistant: [], seniors: [], juniors: ['Zumar'] },
      { consultant: 'Qabbas', assistant: [], seniors: [], juniors: ['Jumana'] },
    ]);
    expect(units[0]!.juniors).toEqual(['Fawwaz', 'Zumar', 'Jumana']);
    expect(units[1]!.rows).toEqual([{ consultant: 'Gharbi', assistant: [], seniors: ['Shibli'], juniors: [] }]);
  });

  it('reads marker cells under Slot columns as empty and warns with their distinct tokens', () => {
    const grid: Grid = [
      ['Date', 'Day', 'Consultant', 'Senior'],
      ['1/4/2026', 'Wed', 'OFF', 'Hatal'],
      ['2/4/2026', 'Thu', '-', 'Hatal'],
      ['3/4/2026', 'Fri', 'OFF', 'Hatal'],
      ['4/4/2026', 'Sat', 'n/a', 'Hatal'],
      ['5/4/2026', 'Sun', 'Dr. Hamdi', 'standby'],
    ];
    const result = parseRotaGrid(grid);
    expect(result.rows.map((row) => row.names)).toEqual([
      [null, 'Hatal'],
      [null, 'Hatal'],
      [null, 'Hatal'],
      [null, 'Hatal'],
      ['Dr. Hamdi', null],
    ]);
    // Five marker cells, four distinct tokens, all listed; the people are
    // never created, and the column of markers only stays empty.
    const warning = result.warnings.find((w) => w.includes('markers such as'));
    expect(warning).toBe('5 cells held markers such as "OFF", "-", "n/a", "standby" and were read as empty.');
  });

  it('lists at most five distinct marker tokens, with a trailing ellipsis', () => {
    const grid: Grid = [
      ['Date', 'Day', 'Consultant'],
      ...['off', '-', 'x', 'nil', 'tbd', 'vacant', 'none'].map((marker, i) => [`${i + 1}/4/2026`, 'Wed', marker]),
    ];
    const result = parseRotaGrid(grid);
    expect(result.warnings).toContainEqual(expect.stringMatching(/^7 cells held markers such as "off", "-", "x", "nil", "tbd", … and were read as empty\.$/));
    expect(result.rows.every((row) => row.names[0] === null)).toBe(true);
  });

  it('reads Arabic markers as empty and keeps Arabic names, in both Arabic digit families', () => {
    const grid: Grid = [
      ['Date', 'Day', 'Consultant'],
      ['٠١/٠٤/٢٠٢٦', 'Wed', 'لا يوجد'],
      ['٢/٤/٢٠٢٦', 'Thu', '—'],
      ['٣/٤/٢٠٢٦', 'Fri', '٠٥٠٠٠٠٠٠٠١'], // digits only: never a person
      ['۴/۴/۲۰۲۶', 'Sat', '۰۵۰۰۰۰۰۰۰۱'], // Eastern Arabic-Indic digits: same
      ['۵/۴/۲۰۲٦', 'Sun', 'محمد أحمد'],
    ];
    const result = parseRotaGrid(grid);
    expect(result.rows.map((row) => row.names[0])).toEqual([null, null, null, null, 'محمد أحمد']);
    const warning = result.warnings.find((w) => w.includes('markers such as'));
    expect(warning).toContain('لا يوجد');
    expect(warning).toContain('—');
    expect(warning).toContain('٠٥٠٠٠٠٠٠٠١');
    expect(warning).toContain('۰۵۰۰۰۰۰۰۰۱');
  });

  describe('Units table via the "Units distribution" label', () => {
    /** The generic Preset's Grades: a renamed consultant Grade and two resident Grades. */
    const grades = [
      { name: 'Attending', isResident: false },
      { name: 'Senior Resident', isResident: true },
      { name: 'Junior Resident', isResident: true },
    ];

    it('reads the next non-blank row as the header, whatever its words, mapping columns by Grade name', () => {
      const grid: Grid = [
        ['Date', 'Day', 'Consultant', 'Junior'],
        ['2026-04-13', 'Mon', 'Oakes', 'Quinn'],
        [EMPTY, EMPTY, EMPTY, EMPTY],
        ['Units distribution', EMPTY, EMPTY, EMPTY],
        [EMPTY, EMPTY, EMPTY, EMPTY], // a blank row before the header is allowed
        ['Team', 'Attending', 'Senior Resident', 'Junior Resident'],
        ['Team A', 'Oakes', 'Perez', 'Quinn'],
        ['Team B', 'Rios', EMPTY, 'Vale'],
      ];
      const result = parseRotaGrid(grid, { top: [], bottom: [] }, grades);
      expect(result.warnings).toEqual([]);
      expect(result.units.map((u) => [u.unit, u.consultant, u.seniors, u.juniors])).toEqual([
        ['Team A', 'Oakes', ['Perez'], ['Quinn']],
        ['Team B', 'Rios', [], ['Vale']],
      ]);
    });

    it('keeps mapping by the regex vocabulary when no Grades are given', () => {
      const grid: Grid = [
        ['Date', 'Day', 'Consultant'],
        ['2026-04-13', 'Mon', 'Oakes'],
        ['Units distribution', EMPTY, EMPTY],
        ['Team', 'Consultant', 'Senior', 'Junior'],
        ['Team A', 'Oakes', 'Perez', 'Quinn'],
      ];
      const result = parseRotaGrid(grid);
      expect(result.units.map((u) => [u.unit, u.consultant, u.seniors, u.juniors])).toEqual([
        ['Team A', 'Oakes', ['Perez'], ['Quinn']],
      ]);
    });

    it('warns when a Units table was found but its header could not be read', () => {
      const message = 'A Units table was found but its columns could not be matched; Units and Attachments were not imported.';
      // The label is the last row: no header follows.
      const noHeader = parseRotaGrid([
        ['Date', 'Day', 'Consultant'],
        ['2026-04-13', 'Mon', 'Oakes'],
        ['Units distribution', EMPTY, EMPTY],
      ]);
      expect(noHeader.units).toEqual([]);
      expect(noHeader.warnings).toContain(message);
      // A next non-blank row with a single cell is not a header either.
      const loneCell = parseRotaGrid([
        ['Date', 'Day', 'Consultant'],
        ['2026-04-13', 'Mon', 'Oakes'],
        ['Units distribution', EMPTY, EMPTY],
        [EMPTY, 'Team A', EMPTY],
      ]);
      expect(loneCell.units).toEqual([]);
      expect(loneCell.warnings).toContain(message);
    });

    it('stops the contact reader at the label wherever it sits in the row', () => {
      const grid: Grid = [
        ['Date', 'Day', 'Consultant', EMPTY, EMPTY, 'NAME', 'MOBILE'],
        ['2026-04-13', 'Mon', 'Oakes', EMPTY, EMPTY, 'Dr. Ness', '0500000031'],
        // The label sits left of the contact block's first column.
        ['Units distribution', EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY],
        ['Team', 'Attending', 'Senior Resident', 'Junior Resident', EMPTY, EMPTY, EMPTY],
        ['Team A', 'Oakes', 'Perez', 'Quinn', EMPTY, 'Vale', 'Watts'],
      ];
      const result = parseRotaGrid(grid, { top: [], bottom: [] }, grades);
      expect(result.contacts.map((c) => c.name)).toEqual(['Ness']);
      expect(result.units).toHaveLength(1);
    });
  });

  it('counts date cells it cannot read, with up to three examples', () => {
    const grid: Grid = [
      ['Date', 'Day', 'Consultant'],
      ['2026-04-13', 'Mon', 'Oakes'],
      ['25/6/26', 'Thu', 'Rios'], // two-digit year: not a shape we read
      ['June 25', 'Wed', 'Perez'], // month name first: not a shape we read
    ];
    const result = parseRotaGrid(grid);
    expect(result.rows.map((row) => row.names[0])).toEqual(['Oakes']);
    const warning = result.warnings.find((w) => w.includes('could not be read as dates'));
    expect(warning).toBe('2 date cells could not be read as dates, so their rows were skipped: "25/6/26", "June 25".');
    // An impossible calendar date is date-shaped and keeps its own warning.
    expect(warning).not.toContain('31/04/2026');

    const many = parseRotaGrid([
      ['Date', 'Day', 'Consultant'],
      ...['June 1', 'June 2', 'June 3', 'June 4', '25/6/26'].map((cell, i) => [cell, 'Wed', `Dr ${i}`]),
    ]);
    expect(many.rows).toHaveLength(0);
    expect(many.warnings).toContainEqual(
      '5 date cells could not be read as dates, so their rows were skipped: "June 1", "June 2", "June 3", ….',
    );
  });

  it('does not count the Units table below a blank row as unreadable dates', () => {
    // Our own export writes the Units table from the first column, under a
    // blank separator row: its Unit names are not date cells.
    const grid: Grid = [
      ['Date', 'Day', 'Consultant'],
      ['2026-04-13', 'Mon', 'Oakes'],
      [EMPTY, EMPTY, EMPTY],
      ['Units distribution', EMPTY, EMPTY],
      ['Team', 'Attending'],
      ['Team A', 'Oakes'],
    ];
    const result = parseRotaGrid(grid);
    expect(result.warnings.filter((w) => w.includes('could not be read as dates'))).toEqual([]);
    expect(result.units.map((u) => u.unit)).toEqual(['Team A']);
  });

  describe('a sheet holding two months', () => {
    const day = (month: string, d: number): string => `${month}-${String(d).padStart(2, '0')}`;

    /** April 1–30 with `spill` extra dated rows in another month appended. */
    function twoMonthGrid(spill: { month: string; days: number }[]): Grid {
      const rows: Grid = [['Date', 'Day', 'Consultant']];
      for (let d = 1; d <= 30; d++) rows.push([day('2026-04', d), 'Wed', d % 2 ? 'Oakes' : 'Rios']);
      for (const extra of spill) for (let d = 1; d <= extra.days; d++) rows.push([day(extra.month, d), 'Thu', 'Perez']);
      return rows;
    }

    it('splits a minority month of seven or more rows into a second parsed month', () => {
      const result = parseRotaGrid(twoMonthGrid([{ month: '2026-05', days: 10 }]));
      expect(result.month).toBe('2026-04');
      expect(result.rows).toHaveLength(30);
      expect(result.rows.every((row) => row.date.startsWith('2026-04'))).toBe(true);
      expect(result.extraMonth).toMatchObject({ month: '2026-05' });
      expect(result.extraMonth!.rows).toHaveLength(10);
      expect(result.extraMonth!.rows.every((row) => row.date.startsWith('2026-05'))).toBe(true);
    });

    it('keeps one sheet in one month: no split, no empty extra month', () => {
      const result = parseRotaGrid(twoMonthGrid([]));
      expect(result.rows).toHaveLength(30);
      expect(result.extraMonth).toBeUndefined();
    });

    it('does not split a short minority: the rows stay and the summary names the months', () => {
      const result = parseRotaGrid(twoMonthGrid([{ month: '2026-05', days: 3 }]));
      expect(result.extraMonth).toBeUndefined();
      expect(result.rows).toHaveLength(33);
      expect(spillSummary(result)).toBe('3 rows outside 2026-04 were ignored (2026-05: 3).');
    });

    it('does not split rows spread over two other months, and names both', () => {
      const result = parseRotaGrid(twoMonthGrid([
        { month: '2026-03', days: 1 },
        { month: '2026-05', days: 8 },
      ]));
      expect(result.extraMonth).toBeUndefined();
      expect(result.rows).toHaveLength(39);
      expect(spillSummary(result)).toBe('9 rows outside 2026-04 were ignored (2026-03: 1, 2026-05: 8).');
    });
  });

  it('tolerates one blank row inside the Units table and ends it at two', () => {
    const grid: Grid = [
      ['Date', 'Day', 'Consultant'],
      ['2026-04-13', 'Mon', 'Oakes'],
      ['Units', 'Consultant', 'Senior', 'Junior'],
      ['Unit A', 'Oakes', 'Perez', 'Quinn'],
      [EMPTY, EMPTY, EMPTY, EMPTY], // one blank row inside the table
      [EMPTY, 'Rios', EMPTY, 'Vale'], // a continuation row after the blank
      ['Unit B', 'Ness', EMPTY, 'Wale'],
      [EMPTY, EMPTY, EMPTY, EMPTY], // first blank after the table
      [EMPTY, EMPTY, EMPTY, EMPTY], // second: the table ends
      ['Stray Text', 'Not A Person', EMPTY, EMPTY],
    ];
    const units = parseRotaGrid(grid).units;
    expect(units.map((u) => [u.unit, u.consultant])).toEqual([
      ['Unit A', 'Oakes'],
      ['Unit B', 'Ness'],
    ]);
    expect(units[0]!.juniors).toEqual(['Quinn', 'Vale']);
    expect(units.some((u) => u.consultant === 'Not A Person')).toBe(false);
  });

  it('reads every senior and junior column, not just the first', () => {
    const grid: Grid = [
      ['Date', 'Day', 'Consultant'],
      ['2026-04-13', 'Mon', 'Oakes'],
      ['Units', 'Consultant', 'Senior', 'Junior', 'Jonior ER'],
      ['Unit A', 'Oakes', 'Perez', 'Quinn', 'Vale'],
      ['Unit B', 'Rios', 'Tess', 'Wale', 'Yuri'],
    ];
    const units = parseRotaGrid(grid).units;
    expect(units[0]).toMatchObject({ seniors: ['Perez'], juniors: ['Quinn', 'Vale'] });
    expect(units[1]).toMatchObject({ seniors: ['Tess'], juniors: ['Wale', 'Yuri'] });
  });

  it('ends the Units table at the signatures label and the export footer', () => {
    const labelled: Grid = [
      ['Date', 'Day', 'Consultant'],
      ['2026-04-13', 'Mon', 'Oakes'],
      ['Units', 'Consultant', 'Junior'],
      ['Unit A', 'Oakes', 'Quinn'],
      [EMPTY, EMPTY, EMPTY], // one blank row: tolerated, so the stop must be explicit
      [SIGNATURES_LABEL, EMPTY, EMPTY],
      ['A. B. Sample', 'Chairman', EMPTY],
      [EMPTY, EMPTY, EMPTY],
      ['Exported from Evenrota. Changes made here are not seen by the app.', EMPTY, EMPTY],
    ];
    expect(parseRotaGrid(labelled).units.map((u) => u.unit)).toEqual(['Unit A']);

    const footerOnly: Grid = [
      ['Date', 'Day', 'Consultant'],
      ['2026-04-13', 'Mon', 'Oakes'],
      ['Units', 'Consultant', 'Junior'],
      ['Unit A', 'Oakes', 'Quinn'],
      [EMPTY, EMPTY, EMPTY], // one blank row before the footer
      ['Exported from Evenrota. Changes made here are not seen by the app.', EMPTY, EMPTY],
    ];
    expect(parseRotaGrid(footerOnly).units.map((u) => u.unit)).toEqual(['Unit A']);
  });
});
