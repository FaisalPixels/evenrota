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

  it('takes every colour from design/tokens.json, and writes the favicon between the markers in index.html', () => {
    const tokens = JSON.parse(read('design/tokens.json').toString('utf8')) as Tokens;
    tokens.color['accent']!.$value = { light: '#123456', dark: '#654321' };
    writeFileSync(join(root, 'design/tokens.json'), JSON.stringify(tokens));
    expect(run().status).toBe(0);
    const html = read('apps/web/index.html').toString('utf8');
    const favicon = /<!-- icons:favicon --><link rel="icon" type="image\/svg\+xml" href="data:image\/svg\+xml,([^"]+)" \/><!-- \/icons:favicon -->/.exec(html);
    expect(favicon).not.toBeNull();
    const svg = decodeURIComponent(favicon![1]!);
    expect(svg).toContain('.t{fill:#123456}');
    expect(svg).toContain('@media (prefers-color-scheme:dark){.t{fill:#654321}');
    expect(read('design/brand/app-icon.svg').toString('utf8')).toContain('fill="#123456"');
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
    tokens.color['on-accent']!.$value.light = '#fefefe';
    writeFileSync(join(root, 'design/tokens.json'), JSON.stringify(tokens));
    const result = run('--check');
    expect(result.status).toBe(1);
    expect(result.output).toContain(`${ICON_SET}/AppIcon-1024.png`);
    expect(result.output).toContain('apps/web/index.html');
  });

  it('a brand colour without a dark value is an error naming the token', () => {
    const tokens = JSON.parse(read('design/tokens.json').toString('utf8')) as { color: Record<string, { $value: Record<string, string> }> };
    delete tokens.color['accent']!.$value['dark'];
    writeFileSync(join(root, 'design/tokens.json'), JSON.stringify(tokens));
    const result = run();
    expect(result.status).toBe(1);
    expect(result.output).toContain('color.accent');
  });
});
