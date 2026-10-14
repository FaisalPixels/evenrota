import { newDepartmentRecord } from '../../state/factory';
import { describe, expect, it } from 'vitest';
import type { Department, Grade } from '@rota/engine';
import { buildRows, detectColumns, matchGrade, matchLevel } from './model';

const grades: Grade[] = [
  { id: 'consultant', name: 'Consultant', isResident: false },
  { id: 'senior', name: 'Senior Resident', isResident: true },
  { id: 'junior', name: 'Junior Resident', isResident: true },
];

// buildRows only reads grades, units and doctors; the rest of Department is
// irrelevant to it, so the fixture carries just those three.
const dept = {
  grades,
  units: [{ id: 'u1', name: 'Unit 1' }],
  doctors: [{ id: 'dr-1', name: 'Test One', gradeId: 'consultant' }],
} as Department;

describe('detectColumns', () => {
  it('matches synonyms case-insensitively', () => {
    expect(detectColumns(['Mobile', 'Name'])).toEqual({ phone: 0, name: 1, headerRow: true });
  });

  it('without a Name header, column 0 is names and there is no header row', () => {
    const detected = detectColumns(['Dr. Test One', 'Consultant']);
    expect(detected.name).toBe(0);
    expect(detected.headerRow).toBe(false);
  });
});

describe('matchGrade', () => {
  it('maps R2 to the junior Grade with low confidence', () => {
    expect(matchGrade('R2', grades)).toEqual({ gradeId: 'junior', confidence: 'low' });
  });

  it('maps Arabic-Indic R-levels to a Grade too', () => {
    expect(matchGrade('R٢', grades)).toEqual({ gradeId: 'junior', confidence: 'low' });
  });

  it('matches an exact Grade name with high confidence', () => {
    expect(matchGrade('consultant', grades)).toEqual({ gradeId: 'consultant', confidence: 'high' });
  });

  it('recognises nothing for an unknown word', () => {
    expect(matchGrade('fellow', grades)).toEqual({});
  });
});

describe('buildRows', () => {
  it('flags duplicates against existing doctors and excludes them by default', () => {
    const columns = detectColumns(['Name', 'Grade']);
    const rows = buildRows(
      [
        ['Name', 'Grade'],
        ['Test One', 'Consultant'],
      ],
      columns,
      dept,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ include: false, name: 'Test One', duplicateOf: 'dr-1', problems: ['Already in the department'] });
  });

  it('keeps a problem on rows whose Grade is not recognised', () => {
    const columns = detectColumns(['Name', 'Grade']);
    const rows = buildRows(
      [
        ['Name', 'Grade'],
        ['Test Two', 'fellow'],
      ],
      columns,
      dept,
    );
    expect(rows[0]!.problems).toContain('No Grade recognised');
    expect(rows[0]!.include).toBe(true);
  });

  it('gate b: unticks a later row naming the same person twice in one file, pointing at the first row (plan 206y step 2)', () => {
    const columns = detectColumns(['Name', 'Grade']);
    const rows = buildRows(
      [
        ['Name', 'Grade'],
        ['Test Two', 'Consultant'],
        ['Test Two', 'Senior Resident'],
        ['Test Three', 'Consultant'],
      ],
      columns,
      dept,
    );
    expect(rows.map((r) => r.include)).toEqual([true, false, true]);
    expect(rows[0]!.problems).toEqual([]);
    expect(rows[1]!.problems).toEqual(['Same name as row 1 in this file']);
    expect(rows[2]!.problems).toEqual([]);
  });

  it('gate b: Arabic spellings sharing a nameKey are within-file duplicates too, across both Arabic digit families', () => {
    const columns = detectColumns(['Name', 'Grade']);
    const rows = buildRows(
      [
        ['Name', 'Grade'],
        ['أحمد ١', 'Consultant'],
        ['أحمد ۱', 'Consultant'],
        ['سارة ٢', 'Consultant'],
      ],
      columns,
      dept,
    );
    // nameKey keeps letters only, so Arabic-Indic ١ and Eastern Arabic-Indic ۱ both vanish: the second أحمد duplicates the first; سارة is a different name.
    expect(rows.map((r) => r.include)).toEqual([true, false, true]);
    expect(rows[1]!.problems).toEqual(['Same name as row 1 in this file']);
    expect(rows[2]!.problems).toEqual([]);
  });

  it('gate b: English spellings sharing a nameKey are within-file duplicates too', () => {
    const columns = detectColumns(['Name', 'Grade']);
    const rows = buildRows(
      [
        ['Name', 'Grade'],
        ['A. Kareem', 'Consultant'],
        ['A Kareem', 'Consultant'],
      ],
      columns,
      dept,
    );
    expect(rows.map((r) => r.include)).toEqual([true, false]);
    expect(rows[1]!.problems).toEqual(['Same name as row 1 in this file']);
  });

  it('reads Arabic-Indic digits in levels', () => {
    expect(matchLevel('R٢')).toBe(2);
    expect(matchLevel('۳')).toBe(3);
  });

  it('reads the Training Level from the Grade cell when there is no level column', () => {
    const columns = detectColumns(['Name', 'Grade']);
    const rows = buildRows(
      [
        ['Name', 'Grade'],
        ['Dr. Test Four', 'R4'],
      ],
      columns,
      dept,
    );
    expect(rows[0]).toMatchObject({ gradeId: 'senior', trainingLevel: 4 });
  });

  it('maps units by name and reads levels and phones', () => {
    const columns = detectColumns(['Name', 'Grade', 'Level', 'Mobile', 'Unit']);
    const rows = buildRows(
      [
        ['Name', 'Grade', 'Level', 'Mobile', 'Unit'],
        ['Dr. Test Three', 'R2', 'R2', '0500000003', 'Unit 1'],
      ],
      columns,
      dept,
    );
    expect(rows[0]).toMatchObject({
      include: true,
      name: 'Test Three',
      gradeId: 'junior',
      gradeConfidence: 'low',
      trainingLevel: 2,
      phone: '0500000003',
      unitName: 'Unit 1',
      unitId: 'u1',
    });
  });
});


describe('optional FTE column (218b)', () => {
  const dept = newDepartmentRecord('FTE', 'generic').department;
  it('detects both headers, omits blank/full-time fields and accepts both Arabic digit families', () => {
    for (const header of ['FTE', 'contractedFraction']) {
      const grid = [['Name', 'Grade', header], ['سارة أحمد', 'Junior Resident', '٠٫٦'], ['محمد علي', 'Junior Resident', '۰.۵'], ['Blank', 'Junior Resident', ''], ['Full', 'Junior Resident', '1']];
      const columns = detectColumns(grid[0]!);
      expect(columns.fte).toBe(2);
      const rows = buildRows(grid, columns, dept);
      expect(rows.map(r => r.contractedFraction)).toEqual([0.6, 0.5, undefined, undefined]);
      expect(rows.every(r => r.problems.length === 0)).toBe(true);
    }
  });
  it('keeps unsafe drafts visible with a per-row refusal', () => {
    for (const raw of ['0', '-0.1', '1.1', 'NaN', 'Infinity', 'no', '0x1']) {
      const grid = [['Name', 'Grade', 'fte'], ['Test', 'Junior Resident', raw]];
      const row = buildRows(grid, detectColumns(grid[0]!), dept)[0]!;
      expect(row.fte).toBe(raw);
      expect(row.problems).toContain('Enter a fraction greater than 0 and no more than 1.');
    }
  });
});
