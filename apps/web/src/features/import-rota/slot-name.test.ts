import { describe, expect, it } from 'vitest';
import { fixSlotName } from './ImportRotaWizard';

describe('fixSlotName', () => {
  it('fixes known typos and title-cases lowercase words', () => {
    expect(fixSlotName('Jonior ward')).toBe('Junior Ward');
    expect(fixSlotName('assitant consultant')).toBe('Assistant Consultant');
  });

  it('keeps acronym casing as written', () => {
    expect(fixSlotName('Jonior ER')).toBe('Junior ER');
    expect(fixSlotName('PHC')).toBe('PHC');
    expect(fixSlotName('PHC Resident ')).toBe('PHC Resident');
  });
});
