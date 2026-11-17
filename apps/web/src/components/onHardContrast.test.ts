// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * OnCallToday's empty-Slot badge draws its "?" on a "hard" disc. It used to
 * borrow the identity avatar's white text, which on the former dark-mode
 * `--color-hard` (#f07a70) measured 2.72:1 — below WCAG 2.1 AA's 4.5:1. axe never
 * saw it, because no e2e rota covered "today" (plan 206d; the blind spot is
 * closed by e2e/today.spec.ts).
 *
 * The badge now uses the same on-hard pair the destructive Buttons use for
 * text on a hard ground. Like identityContrast.test.ts, the ratios here are
 * computed from the generated CSS, never from a hand-copied value, so a
 * future token edit that breaks the pair fails this test.
 */

const AA_NORMAL_TEXT = 4.5;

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
const hard = themedVar(css, '--color-hard');
const onHard = themedVar(css, '--color-on-hard');

describe('on-hard text on a hard background (plan 206d)', () => {
  it('keeps the token pair the badge needs (light #ffffff on #98251f, dark #2b0805 on #ffb4aa)', () => {
    expect(hard).toEqual({ light: '#98251f', dark: '#ffb4aa' });
    expect(onHard).toEqual({ light: '#ffffff', dark: '#2b0805' });
  });

  it('reproduces the old defect it replaces: white on the former dark hard is 2.72:1, below AA', () => {
    expect(contrast('#ffffff', '#f07a70').toFixed(2)).toBe('2.72');
  });

  it.each([
    ['light', onHard.light, hard.light, '8.02'],
    ['dark', onHard.dark, hard.dark, '10.85'],
  ] as const)('the %s pair reaches AA (%s on %s is %s:1)', (_mode, fg, bg, expected) => {
    const ratio = contrast(fg, bg);
    expect(ratio.toFixed(2)).toBe(expected);
    expect(ratio).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
  });
});
