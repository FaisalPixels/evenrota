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
