import { describe, expect, it } from 'vitest';
import { cleanName, looksLikeName, nameKey, normalisePhone } from './names';

describe('names', () => {
  it('cleanName strips the Dr. prefix and collapses whitespace', () => {
    expect(cleanName('Dr. Hamdi')).toBe('Hamdi');
    expect(cleanName('  Dr   Shibli   Hathal ')).toBe('Shibli Hathal');
    // Names that merely start with "Dr" are not prefixes.
    expect(cleanName('Drew Test')).toBe('Drew Test');
  });

  it('nameKey works for Arabic names, not only Latin ones', () => {
    expect(nameKey('محمد أحمد')).not.toBe('');
    expect(nameKey('محمد  أحمد')).toBe(nameKey('محمد أحمد'));
    expect(looksLikeName('محمد أحمد')).toBe(true);
    expect(looksLikeName('د. محمد')).toBe(true);
  });

  it('nameKey ignores punctuation, case and spaces', () => {
    expect(nameKey('A. Kareem')).toBe(nameKey('A.Kareem'));
    expect(nameKey('Al Munif')).toBe(nameKey('Almunif'));
  });

  it('normalisePhone keeps a leading + and the digits, without guessing zeros', () => {
    expect(normalisePhone(' +966 50-000-0001 ')).toBe('+966500000001');
    expect(normalisePhone('500000009')).toBe('500000009');
  });

  it('normalisePhone converts Arabic-Indic digits', () => {
    expect(normalisePhone('٠٥٠٠٠٠٠٠٠١')).toBe('0500000001');
    expect(normalisePhone('۰۵۰۰۰۰۰۰۰۱')).toBe('0500000001');
  });

  it('looksLikeName rejects header words and letter-less cells', () => {
    expect(looksLikeName('MOBILE')).toBe(false);
    expect(looksLikeName('Senior Resident')).toBe(false);
    expect(looksLikeName('Test One')).toBe(true);
    expect(looksLikeName('0500000001')).toBe(false);
  });
});
