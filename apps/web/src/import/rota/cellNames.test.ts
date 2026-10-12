import { describe, expect, it } from 'vitest';
import { cellNames, hasListSeparator } from './cellNames';
describe('reviewed cell names', () => {
  it('requires a reviewed mode and splits only spaced slash/newline', () => {
    expect(cellNames('Name A / Name B')).toEqual(['Name A / Name B']);
    expect(cellNames('Name A / Name B', 'list')).toEqual(['Name A', 'Name B']);
    expect(cellNames('سلمى\nريم', 'list')).toEqual(['سلمى', 'ريم']);
    expect(cellNames('Name/A, B', 'list')).toEqual(['Name/A, B']);
    expect(hasListSeparator('Name A / Name B')).toBe(true);
  });
  it('applies markers per token, retains suspect fragments and duplicate evidence', () => {
    expect(cellNames('OFF / Alpha / - / Note 7 / Alpha', 'list')).toEqual(['Alpha', 'Note 7', 'Alpha']);
    expect(cellNames('OFF')).toEqual([]);
  });
});
