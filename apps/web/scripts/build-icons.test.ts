// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error: a plain .mjs script without type declarations
import { generate, renderPng } from './build-icons.mjs';

/** The brand generator (plan 202), run as a process on a temporary copy of the repository's inputs. */

const SCRIPT = fileURLToPath(new URL('./build-icons.mjs', import.meta.url));
const REPO = fileURLToPath(new URL('../../..', import.meta.url));
const ICON_SET = 'design/generated/apple/AppIcon.appiconset';

/** The mark's pieces, exactly as the generator emits them (plan 202b). */
const SIDE = '<rect x="12.67" y="4" width="6.66" height="4.4" rx="0.6"/>';
const CORNER =
  '<path d="M4.6 10.27Q4 10.27 4 9.67A5.67 5.67 0 0 1 9.67 4Q10.27 4 10.27 4.6L10.27 7.8Q10.27 8.4 9.67 8.4A1.27 1.27 0 0 0 8.4 9.67Q8.4 10.27 7.8 10.27Z" transform="scale(-1 1) translate(-32 0)"/>';
const CENTRE = '<rect x="11.2" y="11.2" width="9.6" height="9.6" rx="2"/>';
const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;

let root: string;

function run(...args: string[]) {
  const result = spawnSync(process.execPath, [SCRIPT, '--root', root, ...args], { encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

const read = (path: string) => readFileSync(join(root, path));
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

type Tokens = { color: Record<string, { $value: { light: string; dark: string } }> };

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'rota-icons-'));
  cpSync(join(REPO, 'design/tokens.json'), join(root, 'design/tokens.json'));
  cpSync(join(REPO, 'apps/web/index.html'), join(root, 'apps/web/index.html'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('build-icons', () => {
  it('renders byte-identical PNGs every time', () => {
    const svg = readFileSync(join(REPO, 'design/brand/app-icon.svg'), 'utf8');
    expect(renderPng(svg, 1024).equals(renderPng(svg, 1024))).toBe(true);
    const first = generate(REPO) as Record<string, string | Buffer>;
    const second = generate(REPO) as Record<string, string | Buffer>;
    for (const [path, bytes] of Object.entries(first)) {
      expect(Buffer.from(bytes).equals(Buffer.from(second[path]!)), path).toBe(true);
    }
  });

  it('writes the app icon PNGs at 1024 px and the touch icon at 180 px', () => {
    expect(run().status).toBe(0);
    const size = (bytes: Buffer) => [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
    for (const name of ['AppIcon-1024.png', 'AppIcon-1024-dark.png', 'AppIcon-1024-tinted.png']) {
      expect(size(read(`${ICON_SET}/${name}`)), name).toEqual([1024, 1024]);
    }
    expect(size(read('apps/web/public/apple-touch-icon.png'))).toEqual([180, 180]);
  });

  it('writes Xcode’s single-size Contents.json: one universal iOS 1024 image, plus dark and tinted', () => {
    expect(run().status).toBe(0);
    const contents = JSON.parse(read(`${ICON_SET}/Contents.json`).toString('utf8'));
    expect(contents.images).toEqual([
      { filename: 'AppIcon-1024.png', idiom: 'universal', platform: 'ios', size: '1024x1024' },
      { appearances: [{ appearance: 'luminosity', value: 'dark' }], filename: 'AppIcon-1024-dark.png', idiom: 'universal', platform: 'ios', size: '1024x1024' },
      { appearances: [{ appearance: 'luminosity', value: 'tinted' }], filename: 'AppIcon-1024-tinted.png', idiom: 'universal', platform: 'ios', size: '1024x1024' },
    ]);
    expect(contents.info.version).toBe(1);
  });

  it('records each PNG’s SHA-256 in the CHECKSUMS.txt beside it', () => {
    expect(run().status).toBe(0);
    const record = read(`${ICON_SET}/CHECKSUMS.txt`).toString('utf8');
    for (const name of ['AppIcon-1024.png', 'AppIcon-1024-dark.png', 'AppIcon-1024-tinted.png']) {
      expect(record).toContain(`${sha256(read(`${ICON_SET}/${name}`))}  ${name}\n`);
    }
    expect(read('apps/web/public/CHECKSUMS.txt').toString('utf8')).toContain(`${sha256(read('apps/web/public/apple-touch-icon.png'))}  apple-touch-icon.png\n`);
  });

  it('draws the seven-day mark: exactly 7 ring pieces and 1 centre (plan 202b)', () => {
    expect(run().status).toBe(0);
    const icon = read('design/brand/app-icon.svg').toString('utf8');
    expect(count(icon, SIDE)).toBe(4);
    expect(count(icon, CORNER)).toBe(3);
    expect(count(icon, SIDE) + count(icon, CORNER)).toBe(7);
    expect(count(icon, CENTRE)).toBe(1);
  });

  it('leaves the top-right ring position open (plan 202b)', () => {
    expect(run().status).toBe(0);
    const icon = read('design/brand/app-icon.svg').toString('utf8');
    // The top-right corner piece would be the mirrored path at rotate(0).
    expect(icon).not.toContain('<g transform="rotate(0 16 16)"><path');
    // Every other position is drawn exactly once: the sides at 0/90/180/270, the corners at 90/180/270.
    for (const angle of [0, 90, 180, 270]) expect(count(icon, `<g transform="rotate(${angle} 16 16)"><rect`)).toBe(1);
    for (const angle of [90, 180, 270]) expect(count(icon, `<g transform="rotate(${angle} 16 16)"><path`)).toBe(1);
  });

  it('the centre is the brightest fill in every variant (plan 202b)', () => {
    expect(run().status).toBe(0);
    const luminance = (hex: string) => {
      const [red, green, blue] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
    };
    for (const name of ['app-icon.svg', 'app-icon-dark.svg', 'app-icon-tinted.svg']) {
      const icon = read(`design/brand/${name}`).toString('utf8');
      const centre = /<g fill="(#[0-9a-f]{6})"><rect x="11\.2"/.exec(icon);
      expect(centre, name).not.toBeNull();
      // Every fill except the centre's own must be darker.
      const rest = icon.replace(centre![0], '');
      for (const [, other] of rest.matchAll(/fill="(#[0-9a-f]{6})"/g)) {
        expect(luminance(centre![1]!), `${name}: ${centre![1]} vs ${other}`).toBeGreaterThan(luminance(other));
      }
    }
  });

  it('--check fails on a stale file', () => {
    expect(run().status).toBe(0);
    writeFileSync(join(root, 'design/brand/mark.svg'), '<svg xmlns="http://www.w3.org/2000/svg">stale</svg>\n');
    const result = run('--check');
    expect(result.status).toBe(1);
    expect(result.output).toContain('design/brand/mark.svg');
  });

  it('takes the mark’s colours from design/tokens.json, and writes the favicon between the markers in index.html', () => {
    const tokens = JSON.parse(read('design/tokens.json').toString('utf8')) as Tokens;
    tokens.color['accent']!.$value = { light: '#123456', dark: '#654321' };
    tokens.color['on-accent']!.$value = { light: '#fefefe', dark: '#252525' };
    tokens.color['mark-ring']!.$value = { light: '#abcdef', dark: '#fedcba' };
    writeFileSync(join(root, 'design/tokens.json'), JSON.stringify(tokens));
    expect(run().status).toBe(0);
    const html = read('apps/web/index.html').toString('utf8');
    const favicon = /<!-- icons:favicon --><link rel="icon" type="image\/svg\+xml" href="data:image\/svg\+xml,([^"]+)" \/><!-- \/icons:favicon -->/.exec(html);
    expect(favicon).not.toBeNull();
    const svg = decodeURIComponent(favicon![1]!);
    expect(svg).toContain(
      '.t{fill:#123456}.r{fill:#abcdef}.c{fill:#ffffff}@media (prefers-color-scheme:dark){.t{fill:#252525}.r{fill:#fedcba}.c{fill:#ffffff}}',
    );
    expect(read('design/brand/app-icon.svg').toString('utf8')).toContain('fill="#123456"');
    expect(read('design/brand/app-icon.svg').toString('utf8')).toContain('fill="#abcdef"');
    expect(read('design/brand/app-icon-dark.svg').toString('utf8')).toContain('fill="#252525"');
    expect(read('design/brand/app-icon-dark.svg').toString('utf8')).toContain('fill="#fedcba"');
    // The rest of index.html is untouched.
    expect(html.replace(favicon![0], '')).toBe(readFileSync(join(REPO, 'apps/web/index.html'), 'utf8').replace(/<!-- icons:favicon -->.*<!-- \/icons:favicon -->/, ''));
  });

  it('--check passes on fresh output and exits 1 naming a PNG after a one-byte change', () => {
    expect(run().status).toBe(0);
    expect(run('--check').status).toBe(0);
    const path = join(root, ICON_SET, 'AppIcon-1024.png');
    const bytes = readFileSync(path);
    bytes[bytes.length - 20] ^= 0xff;
    writeFileSync(path, bytes);
    const result = run('--check');
    expect(result.status).toBe(1);
    expect(result.output).toContain(`${ICON_SET}/AppIcon-1024.png`);
  });

  it('--check exits 1 when a token changed but the icons were not regenerated', () => {
    expect(run().status).toBe(0);
    const tokens = JSON.parse(read('design/tokens.json').toString('utf8')) as Tokens;
    // The dark app icon's tile is on-accent's dark value (plan 202b).
    tokens.color['on-accent']!.$value.dark = '#050505';
    writeFileSync(join(root, 'design/tokens.json'), JSON.stringify(tokens));
    const result = run('--check');
    expect(result.status).toBe(1);
    expect(result.output).toContain(`${ICON_SET}/AppIcon-1024-dark.png`);
    expect(result.output).toContain('apps/web/index.html');
  });

  it('a brand colour without a dark value is an error naming the token', () => {
    const tokens = JSON.parse(read('design/tokens.json').toString('utf8')) as { color: Record<string, { $value: Record<string, string> }> };
    delete tokens.color['accent']!.$value['dark'];
    writeFileSync(join(root, 'design/tokens.json'), JSON.stringify(tokens));
    const result = run();
    expect(result.status).toBe(1);
    expect(result.output).toContain('color.accent');
    const fresh = JSON.parse(readFileSync(join(REPO, 'design/tokens.json'), 'utf8')) as typeof tokens;
    delete fresh.color['mark-ring']!.$value['dark'];
    writeFileSync(join(root, 'design/tokens.json'), JSON.stringify(fresh));
    const second = run();
    expect(second.status).toBe(1);
    expect(second.output).toContain('color.mark-ring');
  });
});
