// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = JSON.parse(readFileSync(new URL('../../../../design/tokens.json', import.meta.url), 'utf8')) as {
  color: Record<string, { $value: { light: string; dark: string } }>;
};
const nativeStyle = readFileSync(new URL('../../../../apple/Evenrota/Shell/BrandStyle.swift', import.meta.url), 'utf8');

function luminance(hex: string): number {
  const rgb = [1, 3, 5].map((i) => {
    const value = parseInt(hex.slice(i, i + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return rgb[0]! * 0.2126 + rgb[1]! * 0.7152 + rgb[2]! * 0.0722;
}

const textPairs = [
  ...['surface', 'surface-2', 'canvas', 'home-surface'].flatMap((background) =>
    ['text', 'muted', 'accent-strong'].map((foreground) => [foreground, background] as const)),
  ['accent-strong', 'accent-soft'],
  ['on-accent', 'accent'],
  ['home-on-highlight', 'home-highlight'],
  ['home-on-canvas', 'home-canvas'],
  ['home-highlight', 'home-canvas'],
  ['sidebar-text', 'sidebar'],
  ['sidebar-muted', 'sidebar'],
  ['sidebar-accent', 'sidebar'],
  ['hard', 'surface'],
  ['hard', 'canvas'],
] as const;

describe('shared blue/teal and apricot theme', () => {
  it('uses the high-contrast chrome tint separately from the card-control tint', () => {
    const navigation = nativeStyle.match(/func brandNavigation\(\)[\s\S]*?\n    }/)?.[0];
    const card = nativeStyle.match(/func cardSurface\(\)[\s\S]*?\n    }/)?.[0];
    expect(navigation).toContain('tint(Color("HomeHighlight"))');
    expect(navigation).not.toContain('tint(Color("AccentStrong"))');
    expect(card).toContain('tint(Color("AccentStrong"))');
  });

  it('keeps Home, the shared surfaces and navigation in the same palette', () => {
    expect(source.color.surface!.$value).toEqual(source.color['home-surface']!.$value);
    expect(source.color.sidebar!.$value).toEqual(source.color['home-canvas']!.$value);
    expect(source.color['sidebar-accent']!.$value).toEqual(source.color['home-highlight']!.$value);
    expect(source.color.accent!.$value).toEqual({ light: '#16485b', dark: '#eeac78' });
  });

  for (const mode of ['light', 'dark'] as const) {
    it.each(textPairs)(`${mode}: %s on %s meets normal-text AA`, (foreground, background) => {
      const values = [foreground, background].map((name) => luminance(source.color[name]!.$value[mode]));
      const contrast = (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
      expect(contrast).toBeGreaterThanOrEqual(4.5);
    });
  }
});
