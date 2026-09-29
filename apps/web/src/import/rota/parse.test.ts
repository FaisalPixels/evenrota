import { describe, expect, it } from 'vitest';
import type { Grid } from '../table';
import { parseRotaGrid } from './parse';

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
      'Qasim',
      day % 3 ? 'Hathal' : 'Ziyad (junior)',
      day % 2 ? 'Fawwaz' : 'Jumana',
      'Zafar',
      EMPTY,
      EMPTY,
      EMPTY,
      ...contactRows(day),
    ]);
  }
  // Senior and junior contact sections, then the Units table.
  rows.push([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Senior Resident', EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY]);
  rows.push([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Sami', '5000000010', 'Sami 2', '5000000011', EMPTY, EMPTY, EMPTY]);
  rows.push([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Junior Resident', EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY]);
  rows.push([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Bilal', '5000000020', 'Omar', '5000000021', 'Tariq', '5000000022']);
  rows.push([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Units distribution', EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY]);
  rows.push([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Units', 'Consultant', 'A.Consultant', 'Senior', 'Junior', EMPTY, EMPTY]);
  rows.push([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Unit 1', 'Hamdi', 'Qasim', 'Hathal', 'Fawwaz / Jumana', EMPTY, EMPTY]);
  rows.push([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Zafar', EMPTY, EMPTY]);
  rows.push([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'Breast', 'Gharbi', EMPTY, 'Sami', 'Hazim OR', EMPTY, EMPTY]);
  return rows;
}

function contactRows(day: number): string[] {
  const consultants = ['Dr. Hamdi', 'Dr. Ziyad (junior)'];
  const specialists = ['Dr. Fawwaz'];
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
      ['46113', 'Wed', 'Hathal'],
      ['12-May-26', 'Thu', 'Hathal'],
    ];
    const result = parseRotaGrid(grid);
    expect(result.rows.map((r) => r.date)).toEqual(['2026-04-01', '2026-05-12']);

    const ambiguous = parseRotaGrid([['Date', 'Day', 'Senior '], ['3/4/2026', 'Fri', 'Hathal']], );
    expect(ambiguous.rows[0]!.date).toBe('2026-04-03');
    expect(ambiguous.warnings.length).toBeGreaterThan(0);
    expect(warnings).toEqual([]);
  });

  it('reads dates and contact phones written with Arabic-Indic digits', () => {
    const grid: Grid = [
      ['Date', 'Day', 'Senior ', EMPTY, EMPTY, 'NAME', 'MOBILE'],
      [EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, 'CONSULTANT', EMPTY],
      ['١/٤/٢٠٢٦', 'Wed', 'Hathal', EMPTY, EMPTY, 'Dr. Hamdi', '٠٥٠٠٠٠٠٠٠١'],
    ];
    const result = parseRotaGrid(grid);
    expect(result.rows[0]!.date).toBe('2026-04-01');
    expect(result.contacts[0]).toMatchObject({ name: 'Hamdi', phone: '0500000001' });
  });

  it('reads contact sections with the right hints and phones', () => {
    const Hamdi = parsed.contacts.find((c) => c.name === 'Hamdi');
    expect(Hamdi).toMatchObject({ name: 'Hamdi', phone: '5000000001', section: 'consultant' });
    expect(parsed.contacts.find((c) => c.name === 'Fawwaz')).toMatchObject({ section: 'assistant' });
    expect(parsed.contacts.find((c) => c.name === 'Sami')).toMatchObject({ section: 'senior' });
    expect(parsed.contacts.find((c) => c.name === 'Bilal')).toMatchObject({ section: 'junior' });
  });

  it('reads the Units table with continuation rows, splits and OR notes', () => {
    expect(parsed.units).toHaveLength(2);
    expect(parsed.units[0]).toMatchObject({ unit: 'Unit 1', consultant: 'Hamdi', seniors: ['Hathal'], juniors: ['Fawwaz', 'Jumana', 'Zafar'] });
    // The continuation row's junior joins Unit 1.
    expect(parsed.units[0]!.juniors).toContain('Zafar');
    expect(parsed.units[1]).toMatchObject({ unit: 'Breast', consultant: 'Gharbi', seniors: ['Sami'] });
    expect(parsed.units[1]!.juniors).toEqual(['Hazim']);
    expect(parsed.units[1]!.notes).toContain('Hazim: OR');
  });

  it('reads header lines and signatures from extraLines', () => {
    expect(parsed.header).toEqual({ organisation: 'DAMMAM HEALTH NETWORK', title: 'GENERAL SURGERY ROTA', revisionLabel: '1st revise', revisionDate: '2026-05-04' });
    expect(parsed.signatures).toEqual([
      { name: 'Hamdy Alotaymi', title: 'Head of General Surgery' },
      { name: 'Awwad A. Amjad', title: 'Excutive Director, Medical Clinical Affairs' },
    ]);
  });
});
