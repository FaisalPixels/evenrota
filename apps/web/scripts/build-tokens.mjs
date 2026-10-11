#!/usr/bin/env node
/**
 * The design-token generator (plan 201). Reads design/tokens.json, the one
 * source of every colour, shadow, font stack, motion, radius, spacing and
 * type-scale value, and writes:
 *
 * - apps/web/src/styles/tokens.generated.css (the web's CSS variables);
 * - apps/web/src/styles/tokens.generated.ts (the export palettes, THEME_COLOR,
 *   the per-doctor and per-department IDENTITY colours, and the brand mark's
 *   MARK_COLOURS for the in-app Logo);
 * - design/generated/apple/ (the colour catalogue and Tokens.swift, for plan 204);
 * - the theme-color value in apps/web/index.html, rewritten in place between
 *   its two marker comments (HTML cannot import a token).
 *
 * Usage: `node scripts/build-tokens.mjs [--write | --check] [--root <repo root>]`.
 * --write (the default) writes the files. --check regenerates in memory and
 * exits 1 naming each file that differs. --root exists for the unit tests.
 *
 * Node built-ins only.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HEADER = 'generated from design/tokens.json; do not edit';
const HTML_MARKER_START = '<!-- tokens:theme-color -->';
const HTML_MARKER_END = '<!-- /tokens:theme-color -->';

/** The root font size the rem values assume, for the Apple point values. */
const ROOT_FONT_PX = 16;
const APPLE_DIR = 'design/generated/apple';

/** @param {string} message */
function fail(message) {
  throw new Error(`design/tokens.json: ${message}`);
}

/**
 * A token's light and dark values. A themed token's $value is { light, dark };
 * both must be present.
 * @param {string} path
 * @param {any} token
 * @returns {{ light: string, dark: string }}
 */
function themed(path, token) {
  const value = token?.$value;
  if (value === null || typeof value !== 'object') fail(`${path} must have a { light, dark } $value`);
  for (const mode of ['light', 'dark']) {
    if (typeof value[mode] !== 'string' || value[mode] === '') fail(`${path} is missing its ${mode} value`);
  }
  return value;
}

/**
 * A single-value token (the same in light and dark).
 * @param {string} path
 * @param {any} token
 * @returns {string}
 */
function single(path, token) {
  if (typeof token?.$value !== 'string' || token.$value === '') fail(`${path} must have a string $value`);
  return token.$value;
}

/**
 * The child tokens of a group, in file order, without the $-prefixed fields.
 * @param {string} path
 * @param {any} group
 * @returns {[string, any][]}
 */
function entries(path, group) {
  if (group === null || typeof group !== 'object') fail(`the group ${path} is missing`);
  return Object.entries(group).filter(([key]) => !key.startsWith('$'));
}

/** Colour tokens with light and dark values; the others in `color` are single values. */
function colourTokens(tokens) {
  const all = entries('color', tokens.color);
  return {
    themedColours: all
      .filter(([, token]) => typeof token?.$value !== 'string')
      .map(([name, token]) => ({ name, ...themed(`color.${name}`, token) })),
    singleColours: all
      .filter(([, token]) => typeof token?.$value === 'string')
      .map(([name, token]) => ({ name, value: single(`color.${name}`, token) })),
  };
}

/**
 * The per-doctor and per-department colours: oklch(l c hue) with the hue taken
 * from an id, plus the colour of any text drawn on them (null for none).
 * @returns {{ name: string, l: number, c: number, text: string | null }[]}
 */
function identityTokens(tokens) {
  return entries('identity', tokens.identity).map(([name, token]) => {
    const path = `identity.${name}`;
    const value = token?.$value;
    if (value === null || typeof value !== 'object') fail(`${path} must have an { l, c, text } $value`);
    const { l, c, text } = value;
    if (typeof l !== 'number' || l <= 0 || l >= 1) fail(`${path} needs a lightness l between 0 and 1`);
    if (typeof c !== 'number' || c < 0 || c > 0.4) fail(`${path} needs a chroma c between 0 and 0.4`);
    if (text !== null && !/^#[0-9a-f]{6}$/i.test(text)) fail(`${path} needs a #rrggbb text colour, or null for none`);
    return { name, l, c, text };
  });
}

/** @param {{ keyframes: string, duration: string, easing: string, iteration?: string, fillMode?: string }} m */
function animation(m) {
  return [m.keyframes, m.duration, m.easing, m.iteration, m.fillMode].filter(Boolean).join(' ');
}

/** @param {string} hex `#rrggbb` */
export function hexToSrgb(hex) {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) fail(`${hex} is not a #rrggbb colour`);
  const [red, green, blue] = match.slice(1).map((pair) => (parseInt(pair, 16) / 255).toFixed(3));
  return { red, green, blue, alpha: '1.000' };
}

/** `accent-strong` → `AccentStrong`, `surface-2` → `Surface2`. */
function upperCamel(name) {
  return name
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

/** A Swift identifier for a size step: `2xl` → `xl2`, `md` → `md`. */
function swiftStep(step) {
  const match = /^(\d)(\w+)$/.exec(step);
  return match ? `${match[2]}${match[1]}` : step;
}

/** `0.375rem` → `6`, in points at the 16 px root. */
function remToPoints(path, value) {
  const match = /^(\d*\.?\d+)rem$/.exec(value);
  if (!match) fail(`${path} must be a rem value, not ${value}`);
  return String(Number(match[1]) * ROOT_FONT_PX);
}

function buildCss(tokens) {
  const { themedColours, singleColours } = colourTokens(tokens);
  const print = entries('print', tokens.print).map(([name, token]) => [name, single(`print.${name}`, token)]);
  const shadows = entries('shadow', tokens.shadow).map(([name, token]) => ({ name, ...themed(`shadow.${name}`, token) }));
  const fonts = entries('font', tokens.font).map(([name, token]) => [name, single(`font.${name}`, token)]);
  const motion = entries('motion', tokens.motion).map(([name, token]) => [name, animation(token.$value)]);
  const radius = entries('radius', tokens.radius).map(([name, token]) => [name, single(`radius.${name}`, token)]);
  const spacing = single('spacing.base', tokens.spacing?.base);
  const text = entries('typeScale', tokens.typeScale);

  const light = [
    ...fonts.map(([name, value]) => `  --font-${name}: ${value};`),
    '',
    ...themedColours.map((c) => `  --color-${c.name}: ${c.light};`),
    ...singleColours.filter((c) => c.name !== 'themeColor').map((c) => `  --color-${c.name}: ${c.value};`),
    ...print.map(([name, value]) => `  --color-print-${name}: ${value};`),
    '',
    ...shadows.map((s) => `  --shadow-${s.name}: ${s.light};`),
    '',
    ...motion.map(([name, value]) => `  --animate-${name}: ${value};`),
    '',
    ...radius.map(([name, value]) => `  --radius-${name}: ${value};`),
    `  --spacing: ${spacing};`,
    ...text.flatMap(([step, token]) => [
      `  --text-${step}: ${token.$value.fontSize};`,
      `  --text-${step}--line-height: ${token.$value.lineHeight};`,
    ]),
  ];
  const dark = [
    ...themedColours.map((c) => `    --color-${c.name}: ${c.dark};`),
    '',
    ...shadows.map((s) => `    --shadow-${s.name}: ${s.dark};`),
    '    color-scheme: dark;',
  ];

  return `/* ${HEADER} */

/*
 * Design tokens: "theatre calm". A warm paper canvas, deep ink text and a
 * surgical-teal accent. Status colours keep their meaning everywhere:
 * hard = red, strict = amber, soft = blue, ok = green.
 *
 * Every colour lives in design/tokens.json, so light/dark and future theming
 * only ever touch that file, never individual components.
 */
@theme {
${light.join('\n')}
}

/*
 * Dark-mode overrides. Tailwind v4 only reads @theme at the top level (a
 * nested @theme inside a media query is hoisted and merges with the
 * top-level one, so its values would win everywhere, in light mode too).
 * Overriding the same custom properties on :root instead keeps the light
 * values as the default and only swaps them under the dark media query.
 */
@media (prefers-color-scheme: dark) {
  :root {
${dark.join('\n')}
  }
}
`;
}

function buildTs(tokens) {
  const { singleColours, themedColours } = colourTokens(tokens);
  const themeColor = singleColours.find((c) => c.name === 'themeColor');
  if (!themeColor) fail('color.themeColor is missing');
  // The brand mark's three colours (plan 202b): components/Logo.tsx draws
  // the scheme-following mark with the fill-mark-* classes, but the sidebar
  // (onDark) pins the DARK values whatever the page scheme is — which the
  // scheme-swapping custom properties cannot express.
  const mark = ['mark-tile', 'mark-ring', 'mark-centre'].map((name) => {
    const token = themedColours.find((c) => c.name === name);
    if (!token) fail(`color.${name} is missing`);
    return `  ${name.slice('mark-'.length)}: { light: '${token.light}', dark: '${token.dark}' },`;
  });
  const pdfTokens = entries('export.pdf', tokens.export?.pdf);
  const htmlTokens = entries('export.html', tokens.export?.html);
  const identity = identityTokens(tokens);
  const keys = (list) => list.map(([name]) => `'${name}'`).join(' | ');
  const pdf = pdfTokens.map(([name, token]) => `  ${name}: '${single(`export.pdf.${name}`, token)}',`);
  const html = htmlTokens.map(([name, token]) => {
    const { light, dark } = themed(`export.html.${name}`, token);
    return `  ${name}: { light: '${light}', dark: '${dark}' },`;
  });
  return `// ${HEADER}

/** The browser chrome colour (index.html's theme-color): the light sidebar. */
export const THEME_COLOR = '${themeColor.value}';

/** The PDF sheet's colours (features/export/pdf.ts). */
export const PDF_FILLS: Readonly<Record<${keys(pdfTokens)}, string>> = {
${pdf.join('\n')}
};

/** The HTML page file's light-dark() pairs (features/export/html.ts). */
export const HTML_PAGE_COLOURS: Readonly<Record<${keys(htmlTokens)}, { readonly light: string; readonly dark: string }>> = {
${html.join('\n')}
};

/**
 * The per-doctor and per-department colours (components/doctorColor.ts):
 * oklch(l c hue), the hue from doctorHue(id). text is the colour of the text
 * drawn on it, or null for a decorative dot that carries none.
 */
export const IDENTITY: Readonly<Record<${identity.map((i) => `'${i.name}'`).join(' | ')}, { readonly l: number; readonly c: number; readonly text: string | null }>> = {
${identity.map((i) => `  ${i.name}: { l: ${i.l}, c: ${i.c}, text: ${i.text === null ? 'null' : `'${i.text}'`} },`).join('\n')}
};

/**
 * The brand mark's colours (components/Logo.tsx): the tile, the seven-day
 * ring and the "today" centre, light and dark. The app draws the
 * scheme-following logo with the fill-mark-* classes; onDark (the sidebar)
 * pins the dark values, which the scheme-swapping custom properties cannot
 * express.
 */
export const MARK_COLOURS: Readonly<Record<'tile' | 'ring' | 'centre', { readonly light: string; readonly dark: string }>> = {
${mark.join('\n')}
};
`;
}

function json(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function buildApple(tokens) {
  const { themedColours } = colourTokens(tokens);
  const info = { author: HEADER, version: 1 };
  /** @type {Record<string, string>} */
  const files = { 'Colors.xcassets/Contents.json': json({ info }) };
  for (const c of themedColours) {
    const component = (hex) => ({ 'color-space': 'srgb', components: hexToSrgb(hex) });
    files[`Colors.xcassets/${upperCamel(c.name)}.colorset/Contents.json`] = json({
      colors: [
        { color: component(c.light), idiom: 'universal' },
        { appearances: [{ appearance: 'luminosity', value: 'dark' }], color: component(c.dark), idiom: 'universal' },
      ],
      info,
    });
  }

  const radius = entries('radius', tokens.radius).map(
    ([name, token]) => `    static let ${swiftStep(name)}: CGFloat = ${remToPoints(`radius.${name}`, single(`radius.${name}`, token))}`,
  );
  const spacing = remToPoints('spacing.base', single('spacing.base', tokens.spacing?.base));
  const textStyles = entries('typeScale', tokens.typeScale).map(([step, token]) => {
    const style = token.$value?.appleTextStyle;
    if (typeof style !== 'string' || style === '') fail(`typeScale.${step} is missing its appleTextStyle`);
    return `    static let ${swiftStep(step)}: Font.TextStyle = .${style}`;
  });
  const identity = identityTokens(tokens).flatMap((i) => [
    `    /// ${i.text === null ? 'Decorative: carries no text.' : `Text on it: ${i.text}.`}`,
    `    static let ${i.name}: (lightness: Double, chroma: Double) = (${i.l}, ${i.c})`,
  ]);
  files['Tokens.swift'] = `// ${HEADER}

import SwiftUI

/// The shared design tokens. Sizes are points (1 rem = ${ROOT_FONT_PX} pt); text follows Dynamic Type.
enum Tokens {
  enum Radius {
${radius.join('\n')}
  }

  enum Spacing {
    /// The base unit; layouts use multiples of it.
    static let base: CGFloat = ${spacing}
  }

  /// The web type scale (\`--text-xs\` to \`--text-4xl\`) as Dynamic Type text styles.
  enum TextStyle {
${textStyles.join('\n')}
  }

  /// Per-doctor and per-department colours as OKLCH lightness and chroma; the hue
  /// (0–359) comes from the doctor's or department's id.
  enum Identity {
${identity.join('\n')}
  }
}
`;
  return files;
}

/** index.html with the theme-color between the markers set to the token. */
function buildIndexHtml(tokens, current) {
  const { singleColours } = colourTokens(tokens);
  const themeColor = singleColours.find((c) => c.name === 'themeColor');
  if (!themeColor) fail('color.themeColor is missing');
  const start = current.indexOf(HTML_MARKER_START);
  const end = current.indexOf(HTML_MARKER_END);
  if (start < 0 || end < start) throw new Error(`apps/web/index.html: the ${HTML_MARKER_START} markers are missing`);
  const before = current.slice(0, start + HTML_MARKER_START.length);
  return `${before}<meta name="theme-color" content="${themeColor.value}" />${current.slice(end)}`;
}

/**
 * Every generated file, by path relative to the repository root.
 * @param {string} root
 * @returns {Record<string, string>}
 */
export function generate(root) {
  const tokens = JSON.parse(readFileSync(join(root, 'design/tokens.json'), 'utf8'));
  /** @type {Record<string, string>} */
  const files = {
    'apps/web/src/styles/tokens.generated.css': buildCss(tokens),
    'apps/web/src/styles/tokens.generated.ts': buildTs(tokens),
    'apps/web/index.html': buildIndexHtml(tokens, readFileSync(join(root, 'apps/web/index.html'), 'utf8')),
  };
  for (const [path, content] of Object.entries(buildApple(tokens))) files[`${APPLE_DIR}/${path}`] = content;
  return files;
}

/** The app icon set under design/generated/apple belongs to scripts/build-icons.mjs (plan 202). */
const ICON_SET_DIR = `${APPLE_DIR}/AppIcon.appiconset/`;

/** Files under design/generated/apple that no token produces any more (the icon set aside). */
function staleAppleFiles(root, files) {
  const dir = join(root, APPLE_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .filter((path) => !(path in files) && !path.startsWith(ICON_SET_DIR));
}

function main(argv) {
  const check = argv.includes('--check');
  const rootIndex = argv.indexOf('--root');
  const root = rootIndex >= 0 ? resolve(argv[rootIndex + 1]) : resolve(fileURLToPath(new URL('../../..', import.meta.url)));
  let files;
  try {
    files = generate(root);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return 1;
  }

  if (check) {
    const differ = Object.entries(files)
      .filter(([path, content]) => !existsSync(join(root, path)) || readFileSync(join(root, path), 'utf8') !== content)
      .map(([path]) => path);
    differ.push(...staleAppleFiles(root, files).map((path) => `${path} (no longer generated)`));
    if (differ.length > 0) {
      console.error(`tokens:check: these files differ from design/tokens.json (run \`npm run tokens\`):`);
      for (const path of differ) console.error(`  ${path}`);
      return 1;
    }
    console.log(`tokens:check: ${Object.keys(files).length} generated files match design/tokens.json.`);
    return 0;
  }

  for (const path of staleAppleFiles(root, files)) rmSync(join(root, path));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  console.log(`tokens: wrote ${Object.keys(files).length} files from design/tokens.json.`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
