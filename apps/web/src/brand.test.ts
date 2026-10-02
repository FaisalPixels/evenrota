// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PRODUCT_NAME } from './brand';
import { en } from './i18n/en';
import { t } from './i18n';

/**
 * The product is Evenrota; "Rota" is also the domain noun (a Department's
 * monthly Rota, CONTEXT.md) and stays (DECISIONS §22, plan 202).
 */
const PRODUCT_KEYS = ['app.title', 'state.versionTooNew', 'backup.invalid', 'backup.versionTooNew'] as const;

describe('the product name', () => {
  it('is Evenrota', () => {
    expect(PRODUCT_NAME).toBe('Evenrota');
  });

  it('is the browser title in index.html, so the two cannot drift', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html.match(/<title>([^<]*)<\/title>/)?.[1]).toBe(PRODUCT_NAME);
  });

  it('reaches the version and backup messages', () => {
    expect(t('app.title')).toBe('Evenrota');
    expect(t('state.versionTooNew', { stored: 3, current: 2 })).toContain('a newer version of Evenrota');
    expect(t('backup.invalid')).toBe('This file is not an Evenrota backup.');
    expect(t('backup.versionTooNew', { stored: 3, current: 2 })).toContain('a newer version of Evenrota');
  });
});

describe('the vocabulary guard: "Rota" the domain noun is untouched', () => {
  it('keeps the domain-noun strings', () => {
    expect(en['nav.rota']).toBe('Rota');
    expect(en['page.rota.title']).toBe('Rota');
  });

  it('uses the product name in the product-name keys only', () => {
    const withProduct = Object.entries(en)
      .filter(([, value]) => value.includes(PRODUCT_NAME))
      .map(([key]) => key)
      .sort();
    expect(withProduct).toEqual([...PRODUCT_KEYS].sort());
  });
});
