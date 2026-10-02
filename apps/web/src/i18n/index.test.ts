import { describe, expect, it } from 'vitest';
import { en } from './en';
import { t } from './index';

describe('t', () => {
  it('replaces {placeholders} with the given values', () => {
    expect(t('diagnostics.elapsed', { seconds: '2.3' })).toBe('Elapsed: 2.3 s');
  });

  it('replaces every occurrence of a repeated placeholder', () => {
    expect(t('diagnostics.result.calls', { count: 120 })).toBe('Calls: 120');
  });

  it('returns the string unchanged when no vars are given', () => {
    expect(t('app.tagline')).toBe('Fair on-call, made simple');
  });
});

describe('the English catalogue', () => {
  it('has a non-empty string for every key', () => {
    const entries = Object.entries(en);
    expect(entries.length).toBeGreaterThan(0);
    for (const [key, value] of entries) {
      expect(typeof value, `en['${key}']`).toBe('string');
      expect((value as string).length, `en['${key}']`).toBeGreaterThan(0);
    }
  });
});
