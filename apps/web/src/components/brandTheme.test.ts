// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { en } from '../i18n/en';

const source = JSON.parse(readFileSync(new URL('../../../../design/tokens.json', import.meta.url), 'utf8')) as {
  color: Record<string, { $value: { light: string; dark: string } }>;
};
const nativeStyle = readFileSync(new URL('../../../../apple/Evenrota/Shell/BrandStyle.swift', import.meta.url), 'utf8');
const nativeFields = readFileSync(new URL('../../../../apple/Evenrota/Setup/SetupControls.swift', import.meta.url), 'utf8');
const nativePublication = readFileSync(new URL('../../../../apple/Evenrota/Rota/RotaPublicationSheet.swift', import.meta.url), 'utf8');
const nativeStrings = JSON.parse(readFileSync(new URL('../../../../apple/Evenrota/Localizable.xcstrings', import.meta.url), 'utf8'));

function rgb(hex: string): number[] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
}

function luminance(color: readonly number[]): number {
  const linear = color.map((value) => {
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return linear[0]! * 0.2126 + linear[1]! * 0.7152 + linear[2]! * 0.0722;
}

function composite(foreground: readonly number[], background: readonly number[], alpha: number): number[] {
  return foreground.map((value, i) => value * alpha + background[i]! * (1 - alpha));
}

function contrast(foreground: readonly number[], background: readonly number[]): number {
  const values = [foreground, background].map(luminance);
  return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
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
  ['on-hard', 'hard'],
] as const;

describe('shared blue/teal and apricot theme', () => {
  it('gives empty native fields an explicit contrast-safe prompt', () => {
    for (const field of ['SetupTextField', 'SetupFormField']) {
      const body = nativeFields.split(`struct ${field}: View {`)[1]?.split('\nstruct ')[0];
      expect(body).toContain('prompt: Text(verbatim: shortTitle ?? label).foregroundStyle(Color("Muted"))');
      expect(body).not.toContain('prompt: nil');
    }
    expect(nativePublication).toContain('prompt: Text(.rotaPublicationNote).foregroundStyle(Color("Muted"))');
    expect(nativePublication).toContain('SetupLabel(Text(.rotaPublicationNote))');
    expect(nativePublication).not.toContain('.textFieldStyle(.roundedBorder)');
  });

  it('describes phone sharing consistently with the export policy in both clients', () => {
    const hint = en['setup.doctor.phone.hint'];
    expect(hint).toContain('names-layout HTML only');
    expect(hint).toContain('PDF, Excel and Codes exports exclude phone numbers');
    expect(nativeStrings.strings.setupDoctorPhoneHint.localizations.en.stringUnit.value).toBe(hint);
  });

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
      const foregroundColor = rgb(source.color[foreground]!.$value[mode]);
      const backgroundColor = rgb(source.color[background]!.$value[mode]);
      expect(contrast(foregroundColor, backgroundColor)).toBeGreaterThanOrEqual(4.5);
    });

    it.each(['hard', 'strict', 'soft', 'ok'])(`${mode}: %s text and tinted badges meet normal-text AA`, (foreground) => {
      const foregroundColor = rgb(source.color[foreground]!.$value[mode]);
      for (const background of ['canvas', 'surface', 'surface-2']) {
        const base = rgb(source.color[background]!.$value[mode]);
        // Badges use 12% fills, including inside Rota cells with 8% rule tints.
        for (const underlay of [null, 'hard', 'strict']) {
          const surface = underlay === null ? base : composite(rgb(source.color[underlay]!.$value[mode]), base, 0.08);
          for (const alpha of [0, 0.12]) {
            const fill = composite(foregroundColor, surface, alpha);
            expect(
              contrast(foregroundColor, fill),
              `${foreground} at ${alpha} over ${underlay ?? 'plain'} ${background}`,
            ).toBeGreaterThanOrEqual(4.5);
          }
        }
      }
    });
  }
});
