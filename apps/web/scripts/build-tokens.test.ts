// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/** The token generator (plan 201), run as a process on a temporary copy of the repository's inputs. */

const SCRIPT = fileURLToPath(new URL('./build-tokens.mjs', import.meta.url));
const REPO = fileURLToPath(new URL('../../..', import.meta.url));
const CSS = 'apps/web/src/styles/tokens.generated.css';

type Tokens = { color: Record<string, { $value: unknown }>; identity: Record<string, { $value: unknown }> };

let root: string;

function run(...args: string[]) {
  const result = spawnSync(process.execPath, [SCRIPT, '--root', root, ...args], { encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

function read(path: string): string {
  return readFileSync(join(root, path), 'utf8');
}

function tokens(): Tokens {
  return JSON.parse(read('design/tokens.json')) as Tokens;
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'rota-tokens-'));
  cpSync(join(REPO, 'design/tokens.json'), join(root, 'design/tokens.json'));
  cpSync(join(REPO, 'apps/web/index.html'), join(root, 'apps/web/index.html'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('build-tokens', () => {
  it('writes exactly one top-level @theme and never an @theme inside @media', () => {
    expect(run().status).toBe(0);
    // The copied comment explains the nested-@theme trap; only rules count.
    const css = read(CSS).replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css.match(/@theme\b/g)).toHaveLength(1);
    expect(css).toMatch(/^@theme \{$/m);
    const media = css.slice(css.indexOf('@media'));
    expect(media).toContain('@media (prefers-color-scheme: dark) {\n  :root {');
    expect(media).not.toContain('@theme');
    expect(media).toContain('color-scheme: dark;');
  });

  it('puts every themed colour in the light and the dark block', () => {
    expect(run().status).toBe(0);
    const css = read(CSS);
    const [light, dark] = [css.slice(0, css.indexOf('@media')), css.slice(css.indexOf('@media'))];
    const themed = Object.entries(tokens().color).filter(([, token]) => typeof token.$value === 'object');
    // The 20 theme colours of plan 019, plus the brand mark's three colours (plan 202b).
    expect(themed).toHaveLength(23);
    for (const [name, token] of themed) {
      const value = token.$value as { light: string; dark: string };
      expect(light).toContain(`  --color-${name}: ${value.light};\n`);
      expect(dark).toContain(`    --color-${name}: ${value.dark};\n`);
    }
  });

  it('keeps the Arabic-capable font stacks byte for byte (gate b)', () => {
    expect(run().status).toBe(0);
    const css = read(CSS);
    expect(css).toContain(
      "--font-sans: ui-sans-serif, -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', 'Noto Sans', 'Noto Sans Arabic', 'Geeza Pro', system-ui, sans-serif;",
    );
    expect(css).toContain(
      "--font-display: ui-rounded, 'SF Pro Rounded', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', 'Noto Sans Arabic', system-ui, sans-serif;",
    );
  });

  it('converts #0a6c5d to sRGB components with three decimals', () => {
    expect(run().status).toBe(0);
    const accent = JSON.parse(read('design/generated/apple/Colors.xcassets/Accent.colorset/Contents.json')) as {
      colors: { color: { components: Record<string, string> }; appearances?: unknown[] }[];
    };
    expect(tokens().color.accent.$value).toEqual({ light: '#0a6c5d', dark: '#3cc7ae' });
    expect(accent.colors[0].appearances).toBeUndefined();
    expect(accent.colors[0].color.components).toEqual({ red: '0.039', green: '0.424', blue: '0.365', alpha: '1.000' });
    expect(accent.colors[1].appearances).toEqual([{ appearance: 'luminosity', value: 'dark' }]);
  });

  it('rewrites only the theme-color between the markers in index.html', () => {
    const json = tokens() as Tokens & { color: { themeColor: { $value: string } } };
    json.color.themeColor.$value = '#123456';
    writeFileSync(join(root, 'design/tokens.json'), JSON.stringify(json));
    const before = read('apps/web/index.html');
    expect(run().status).toBe(0);
    const after = read('apps/web/index.html');
    expect(after).toContain('<!-- tokens:theme-color --><meta name="theme-color" content="#123456" /><!-- /tokens:theme-color -->');
    expect(after.replace('#123456', '#10302b')).toBe(before);
  });

  it('--check passes on fresh output and exits 1 naming a file after a one-character edit', () => {
    expect(run().status).toBe(0);
    expect(run('--check').status).toBe(0);
    const css = read(CSS);
    writeFileSync(join(root, CSS), css.replace('--color-canvas: #0b1012;', '--color-canvas: #0b1013;'));
    const result = run('--check');
    expect(result.status).toBe(1);
    expect(result.output).toContain(CSS);
    expect(result.output).not.toContain('tokens.generated.ts');
  });

  it('--check exits 1 when the JSON changed but the files were not regenerated', () => {
    expect(run().status).toBe(0);
    writeFileSync(join(root, 'design/tokens.json'), read('design/tokens.json').replace('#0b1012', '#0b1013'));
    const result = run('--check');
    expect(result.status).toBe(1);
    expect(result.output).toContain(CSS);
    expect(result.output).toContain('design/generated/apple/Colors.xcassets/Canvas.colorset/Contents.json');
  });

  it('--check reports a colour set that no token produces any more', () => {
    expect(run().status).toBe(0);
    cpSync(
      join(root, 'design/generated/apple/Colors.xcassets/Canvas.colorset'),
      join(root, 'design/generated/apple/Colors.xcassets/Gone.colorset'),
      { recursive: true },
    );
    const result = run('--check');
    expect(result.status).toBe(1);
    expect(result.output).toContain('Gone.colorset/Contents.json (no longer generated)');
    expect(run().status).toBe(0);
    expect(run('--check').status).toBe(0);
  });

  it('leaves the app icon set to the icon generator: never stale, never removed (plan 202)', () => {
    expect(run().status).toBe(0);
    const icon = join(root, 'design/generated/apple/AppIcon.appiconset/Contents.json');
    mkdirSync(dirname(icon), { recursive: true });
    writeFileSync(icon, '{}\n');
    expect(run('--check').status).toBe(0);
    expect(run().status).toBe(0);
    expect(readFileSync(icon, 'utf8')).toBe('{}\n');
  });

  it('a colour missing its dark value is an error naming the token', () => {
    const json = tokens();
    json.color['sidebar-warn'] = { $value: { light: '#f2b85a' } };
    writeFileSync(join(root, 'design/tokens.json'), JSON.stringify(json));
    const result = run();
    expect(result.status).toBe(1);
    expect(result.output).toContain('color.sidebar-warn is missing its dark value');
  });

  it('emits every identity colour into the TS and Tokens.swift (DECISIONS §34)', () => {
    expect(run().status).toBe(0);
    const identity = Object.entries(tokens().identity).filter(([name]) => !name.startsWith('$'));
    expect(identity.map(([name]) => name)).toEqual(['badge', 'avatar', 'chip', 'dot']);
    const ts = read('apps/web/src/styles/tokens.generated.ts');
    const swift = read('design/generated/apple/Tokens.swift');
    for (const [name, token] of identity) {
      const { l, c, text } = token.$value as { l: number; c: number; text: string | null };
      expect(ts).toContain(`  ${name}: { l: ${l}, c: ${c}, text: ${text === null ? 'null' : `'${text}'`} },`);
      expect(swift).toContain(`static let ${name}: (lightness: Double, chroma: Double) = (${l}, ${c})`);
    }
  });

  it('emits the mark’s three colours as MARK_COLOURS for the in-app Logo (plan 202b round 2; the loop’s values from plan 202c)', () => {
    expect(run().status).toBe(0);
    const ts = read('apps/web/src/styles/tokens.generated.ts');
    expect(ts).toContain("export const MARK_COLOURS: Readonly<Record<'tile' | 'ring' | 'centre', { readonly light: string; readonly dark: string }>> = {");
    expect(ts).toContain("  tile: { light: '#0a6c5d', dark: '#052520' },");
    expect(ts).toContain("  ring: { light: '#ffffff', dark: '#ffffff' },");
    expect(ts).toContain("  centre: { light: '#8fe3d1', dark: '#3cc7ae' },");
  });

  it('a mark colour missing from design/tokens.json is an error naming the token', () => {
    const json = tokens();
    delete json.color['mark-centre'];
    writeFileSync(join(root, 'design/tokens.json'), JSON.stringify(json));
    const result = run();
    expect(result.status).toBe(1);
    expect(result.output).toContain('color.mark-centre is missing');
  });

  it('an identity colour without a lightness is an error naming the token', () => {
    const json = tokens();
    json.identity.badge = { $value: { c: 0.11, text: '#ffffff' } };
    writeFileSync(join(root, 'design/tokens.json'), JSON.stringify(json));
    const result = run();
    expect(result.status).toBe(1);
    expect(result.output).toContain('identity.badge needs a lightness l between 0 and 1');
  });
});
