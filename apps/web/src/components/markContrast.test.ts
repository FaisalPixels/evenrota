// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The brand mark (plan 202b, DECISIONS §53) is a graphical object: the seven
 * day-pieces and the "today" centre must each stand off the tile at WCAG
 * 1.4.11's 3:1 for non-text contrast, in both schemes. Like
 * onHardContrast.test.ts, the ratios here are computed from the generated
 * CSS, never from a hand-copied value, so a future token edit that breaks a
 * pair fails this test.
 *
 * The same three tokens drive the in-app Logo (Logo.tsx) and, with the same
 * values, the favicon (design/brand/mark.svg); Logo.test.tsx pins that
 * agreement separately.
 */

const NON_TEXT = 3;

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const x = parseInt(hex.slice(i, i + 2), 16) / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

/** The light and dark values of one colour custom property in the generated CSS. */
function themedVar(css: string, name: string): { light: string; dark: string } {
  const [lightCss, darkCss] = css.split('@media (prefers-color-scheme: dark)');
  const pick = (block: string | undefined): string => {
    const m = block?.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
    if (!m) throw new Error(`${name} not found in both the light and dark blocks`);
    return m[1]!.toLowerCase();
  };
  return { light: pick(lightCss), dark: pick(darkCss) };
}

const css = readFileSync(new URL('../styles/tokens.generated.css', import.meta.url), 'utf8');
const tile = themedVar(css, '--color-mark-tile');
const ring = themedVar(css, '--color-mark-ring');
const centre = themedVar(css, '--color-mark-centre');

describe('the brand mark: non-text contrast on its tile (plan 202b round 2)', () => {
  it('keeps the three token pairs the mark needs', () => {
    expect(tile).toEqual({ light: '#0a6c5d', dark: '#052520' });
    expect(ring).toEqual({ light: '#8fe3d1', dark: '#3cc7ae' });
    expect(centre).toEqual({ light: '#ffffff', dark: '#ffffff' });
  });

  it.each([
    ['light', ring.light, '4.24'],
    ['dark', ring.dark, '7.72'],
  ] as const)('the %s ring stands off the %s tile at ≥ 3:1 (%s:1)', (mode, colour, expected) => {
    const ratio = contrast(colour, tile[mode]);
    expect(ratio.toFixed(2)).toBe(expected);
    expect(ratio).toBeGreaterThanOrEqual(NON_TEXT);
  });

  it.each([
    ['light', centre.light, '6.33'],
    ['dark', centre.dark, '16.25'],
  ] as const)('the %s centre stands off the %s tile at ≥ 3:1 (%s:1)', (mode, colour, expected) => {
    const ratio = contrast(colour, tile[mode]);
    expect(ratio.toFixed(2)).toBe(expected);
    expect(ratio).toBeGreaterThanOrEqual(NON_TEXT);
  });
});
