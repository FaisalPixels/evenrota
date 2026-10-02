// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { IDENTITY } from '../styles/tokens.generated';
import type { IdentityUse } from './doctorColor';

/**
 * The per-doctor and per-department colours are oklch(l c hue), where the hue
 * comes from an id (doctorHue) and so can be any of 0–359. An e2e run only ever
 * samples one hue (the sample department gets a random id), so this sweep is
 * what guarantees that every hue meets WCAG 2.1 AA (DECISIONS §34).
 *
 * Every use that carries text (`text` is not null in design/tokens.json) must
 * reach 4.5:1 against that text colour at every hue. The text is 12–14 px
 * bold, which is not "large text", so 3:1 is not enough.
 *
 * Exempt: `chip` (the rota grid and Fairness dots) and `dot` (Home's rota
 * preview) are 8 px dots with no text inside; the doctor's name sits beside
 * them in the normal text colour. They are decorative (`aria-hidden`, or an
 * empty span), so WCAG 1.4.3 does not apply to them.
 */

const AA_NORMAL_TEXT = 4.5;

/** OKLCH → linear sRGB (Björn Ottosson's matrices, as CSS Color 4 uses them). */
function oklchToLinearSrgb(l: number, c: number, hueDeg: number): [number, number, number] {
  const h = (hueDeg * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

const inGamut = (rgb: number[]) => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4);

/** Linear → 8-bit sRGB, clipping each channel (what Chromium renders). */
function toSrgb8(linear: number[]): number[] {
  return linear.map((v) => {
    const x = Math.min(1, Math.max(0, v));
    return Math.round((x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055) * 255);
  });
}

/**
 * The two ways a browser may bring an out-of-gamut oklch() into sRGB: clip each
 * channel, or (CSS Color 4 gamut mapping) lower the chroma until it fits.
 */
function renderings(l: number, c: number, hue: number): number[][] {
  const clipped = toSrgb8(oklchToLinearSrgb(l, c, hue));
  let lo = 0;
  let hi = c;
  if (inGamut(oklchToLinearSrgb(l, c, hue))) lo = c;
  else
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklchToLinearSrgb(l, mid, hue))) lo = mid;
      else hi = mid;
    }
  return [clipped, toSrgb8(oklchToLinearSrgb(l, lo, hue))];
}

function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map((v) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: number[], b: number[]): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function hexToRgb(hex: string): number[] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

/** The lowest contrast over all 360 hues and both renderings, and the hues below AA. */
function sweep(use: IdentityUse) {
  const { l, c, text } = IDENTITY[use];
  const fg = hexToRgb(text!);
  let worst = { ratio: Infinity, hue: -1 };
  const failing: number[] = [];
  for (let hue = 0; hue < 360; hue++) {
    const ratio = Math.min(...renderings(l, c, hue).map((bg) => contrast(fg, bg)));
    if (ratio < worst.ratio) worst = { ratio, hue };
    if (ratio < AA_NORMAL_TEXT) failing.push(hue);
  }
  return { worst: { ratio: Number(worst.ratio.toFixed(2)), hue: worst.hue }, failing };
}

const uses = Object.keys(IDENTITY) as IdentityUse[];
const withText = uses.filter((use) => IDENTITY[use].text !== null);

describe('identity colours: text contrast at every hue (DECISIONS §34)', () => {
  it('reproduces the contrast axe measured for the badge (oklch(0.55 0.11 184) is #008679, 4.48:1)', () => {
    const [clipped] = renderings(0.55, 0.11, 184);
    expect(clipped).toEqual([0x00, 0x86, 0x79]);
    expect(contrast([255, 255, 255], clipped!).toFixed(2)).toBe('4.48');
  });

  it('covers the badge and the "On call today" initials, and exempts only the textless dots', () => {
    expect(withText).toEqual(['badge', 'avatar']);
    expect(uses.filter((use) => IDENTITY[use].text === null)).toEqual(['chip', 'dot']);
  });

  it.each(withText)('%s reaches 4.5:1 against its text colour at all 360 hues', (use) => {
    const { worst, failing } = sweep(use);
    expect({ use, failing, worst }).toEqual({ use, failing: [], worst });
    expect(worst.ratio).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
  });
});
