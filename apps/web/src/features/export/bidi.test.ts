import { describe, expect, it } from 'vitest';
import { hasRtl, visualOrder, visualPieces } from './bidi';

describe('visualOrder', () => {
  it('reverses the words of an Arabic run so they read right to left', () => {
    expect(visualOrder('محمد علي')).toBe('علي محمد');
    expect(visualOrder('عبد الله محمد')).toBe('محمد الله عبد');
  });

  it('leaves Latin text, single Arabic words and empty text as they are', () => {
    expect(visualOrder('Maximilian Wolfgang Featherstone')).toBe('Maximilian Wolfgang Featherstone');
    expect(visualOrder('سامي')).toBe('سامي');
    expect(visualOrder('')).toBe('');
    expect(visualOrder('12-May-26')).toBe('12-May-26');
  });

  it('keeps Latin and digit runs in logical order around an Arabic run', () => {
    // An LTR line: the Latin title first, then the Arabic run read right to left.
    expect(visualOrder('Dr. محمد علي')).toBe('Dr. علي محمد');
    expect(visualOrder('محمد علي (OR)')).toBe('علي محمد (OR)');
    expect(visualOrder('Unit 2 محمد علي / Jun Zeta')).toBe('Unit 2 علي محمد / Jun Zeta');
    // A number after Arabic words belongs to their run; its digits stay in order.
    expect(visualOrder('محمد علي 12')).toBe('12 علي محمد');
    expect(visualOrder('محمد ١٢')).toBe('١٢ محمد');
  });

  it('keeps the spacing between words', () => {
    expect(visualOrder('محمد  علي')).toBe('علي  محمد');
    expect(visualOrder(' محمد علي ')).toBe(' علي محمد ');
  });

  it('splits the result into word and space pieces for the PDF', () => {
    expect(visualPieces('محمد علي')).toEqual(['علي', ' ', 'محمد']);
    expect(visualPieces('Dr. محمد علي')).toEqual(['Dr.', ' ', 'علي', ' ', 'محمد']);
    expect(hasRtl('Featherstone')).toBe(false);
    expect(hasRtl('جمانة')).toBe(true);
  });
});
