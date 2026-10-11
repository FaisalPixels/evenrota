import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { binaryPolicy, historyBinaryPolicy, recordedFontChecksums, recordedIconChecksumHistory, repoRoot, scanRepo, UnhandledBinaryError } from './scan';
import type { Dictionary } from './matcher';

function bufferWith(seed: string): Buffer {
  const buffer = Buffer.alloc(64);
  buffer.write(seed, 'latin1');
  buffer[63] = 0; // NUL head marker: machine data
  return buffer;
}

/** Machine data with the PNG signature (a NUL-free head alone is not enough here). */
function pngWith(seed: string): Buffer {
  const buffer = Buffer.alloc(64);
  buffer.write(seed, 'latin1');
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buffer, 0);
  buffer[63] = 0;
  return buffer;
}

function sha256(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

const FONTS = new Map([
  ['DroidNaskhSerif-Regular.ttf', sha256(bufferWith('regular-bytes'))],
  ['DroidNaskhSerif-Bold.ttf', sha256(bufferWith('bold-bytes'))],
]);
const CHECKSUMS = { fonts: FONTS, icons: new Map<string, string>(), wasm: new Map<string, string>() };

describe('binaryPolicy', () => {
  it('skips a vendored font that matches its recorded checksum', () => {
    expect(binaryPolicy('apps/web/src/features/export/fonts/DroidNaskhSerif-Regular.ttf', bufferWith('regular-bytes'), CHECKSUMS)).toBe('skip');
    expect(binaryPolicy('apps/web/src/features/export/fonts/DroidNaskhSerif-Bold.ttf', bufferWith('bold-bytes'), CHECKSUMS)).toBe('skip');
  });

  it('re-flags a vendored font whose bytes no longer match the record', () => {
    expect(binaryPolicy('apps/web/src/features/export/fonts/DroidNaskhSerif-Regular.ttf', bufferWith('tampered'), CHECKSUMS)).toBe('flag');
  });

  it('skips vendored fonts under the public pdf-fonts directory', () => {
    expect(binaryPolicy('apps/web/public/pdf-fonts/FoxitSans.pfb', bufferWith('foxit'), { ...CHECKSUMS, fonts: FONTS.set('FoxitSans.pfb', sha256(bufferWith('foxit'))) })).toBe('skip');
  });

  it('flags any other tracked binary — a committed .xlsx never passes silently', () => {
    expect(binaryPolicy('docs/rota-leak.xlsx', bufferWith('workbook'), CHECKSUMS)).toBe('flag');
    expect(binaryPolicy('some/asset.ttf', bufferWith('unknown font'), CHECKSUMS)).toBe('flag');
  });

  it('names every flagged path in the failure', () => {
    const error = new UnhandledBinaryError(['docs/rota-leak.xlsx', 'some/asset.ttf']);
    expect(error.message).toBe('scan failure: unhandled binary asset at docs/rota-leak.xlsx, some/asset.ttf');
  });
});

/**
 * The brand icons (plan 202): exactly two path patterns, each skippable only
 * while its bytes match the CHECKSUMS.txt beside it (recorded by full path).
 * Synthetic bytes only.
 */
describe('binaryPolicy: the brand icon allowance', () => {
  const ICON = 'design/generated/apple/AppIcon.appiconset/AppIcon-1024.png';
  const TOUCH = 'apps/web/public/apple-touch-icon.png';
  const icons = {
    fonts: new Map<string, string>(),
    wasm: new Map<string, string>(),
    icons: new Map([
      [ICON, sha256(bufferWith('icon-bytes'))],
      [TOUCH, sha256(bufferWith('touch-bytes'))],
    ]),
  };

  it('skips an icon whose bytes match the checksum beside it', () => {
    expect(binaryPolicy(ICON, bufferWith('icon-bytes'), icons)).toBe('skip');
    expect(binaryPolicy(TOUCH, bufferWith('touch-bytes'), icons)).toBe('skip');
  });

  it('flags an icon with one byte changed', () => {
    const changed = bufferWith('icon-bytes');
    changed[5] ^= 0x01;
    expect(binaryPolicy(ICON, changed, icons)).toBe('flag');
  });

  it('flags a PNG anywhere else, even with bytes recorded for an icon', () => {
    expect(binaryPolicy('design/brand/AppIcon-1024.png', bufferWith('icon-bytes'), icons)).toBe('flag');
    expect(binaryPolicy('apps/web/public/AppIcon-1024.png', bufferWith('icon-bytes'), icons)).toBe('flag');
    expect(binaryPolicy('design/generated/apple/AppIcon.appiconset/nested/AppIcon-1024.png', bufferWith('icon-bytes'), icons)).toBe('flag');
    expect(binaryPolicy('apps/web/public/apple-touch-icon-2.png', bufferWith('touch-bytes'), icons)).toBe('flag');
  });

  it('flags a PNG at an allowed path with no checksum record', () => {
    expect(binaryPolicy('design/generated/apple/AppIcon.appiconset/AppIcon-1024-dark.png', bufferWith('icon-bytes'), icons)).toBe('flag');
    expect(binaryPolicy(TOUCH, bufferWith('touch-bytes'), { fonts: new Map(), icons: new Map(), wasm: new Map() })).toBe('flag');
    // A matching name recorded elsewhere (a font directory's base-name record) is not the record beside it.
    expect(binaryPolicy(TOUCH, bufferWith('touch-bytes'), { fonts: new Map([['apple-touch-icon.png', sha256(bufferWith('touch-bytes'))]]), icons: new Map(), wasm: new Map() })).toBe('flag');
  });
});

describe('recordedFontChecksums', () => {
  it('reads the vendored CHECKSUMS.txt pairs by file name', () => {
    // The scanner's own repo root: paths inside it are repo-root-relative.
    const checksums = recordedFontChecksums(repoRoot());
    expect(checksums.fonts.get('DroidNaskhSerif-Regular.ttf')).toMatch(/^[0-9a-f]{64}$/);
    expect(checksums.fonts.get('FoxitSans.pfb')).toMatch(/^[0-9a-f]{64}$/);
    expect(checksums.fonts.size).toBeGreaterThanOrEqual(10);
  });

  it('reads the brand icon CHECKSUMS.txt pairs by full path', () => {
    const checksums = recordedFontChecksums(repoRoot());
    expect(checksums.icons.get('design/generated/apple/AppIcon.appiconset/AppIcon-1024.png')).toMatch(/^[0-9a-f]{64}$/);
    expect(checksums.icons.get('apps/web/public/apple-touch-icon.png')).toMatch(/^[0-9a-f]{64}$/);
    expect(checksums.icons.has('AppIcon-1024.png')).toBe(false);
    expect(checksums.icons.size).toBe(4);
    expect([...checksums.fonts.keys()].some((name) => name.includes('/'))).toBe(false);
  });
});

/**
 * Reviewer checkpoint 1, finding 6: a vendored-font record must never vouch
 * for a brand icon. Font records are keyed by file name; a font CHECKSUMS.txt
 * line whose name holds a `/` is ignored, so it cannot name an icon's full
 * path. A scratch root with synthetic bytes only.
 */
describe('recordedFontChecksums: font records cannot vouch for an icon', () => {
  const ICON = 'design/generated/apple/AppIcon.appiconset/anything.png';
  const png = bufferWith('png-bytes');

  function scratchRoot(files: Record<string, string>): string {
    const root = mkdtempSync(join(tmpdir(), 'privacy-records-'));
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(root, dirname(path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    return root;
  }

  it('flags an icon-directory PNG whose only record is a font CHECKSUMS.txt line naming its full path', () => {
    const root = scratchRoot({ 'apps/web/src/features/export/fonts/CHECKSUMS.txt': `SHA-256:\n${sha256(png)}  ${ICON}\n` });
    try {
      const checksums = recordedFontChecksums(root);
      expect(binaryPolicy(ICON, png, checksums)).toBe('flag');
      // The `/` line is ignored, not re-keyed: it vouches for nothing, in history either.
      expect(checksums.fonts.size + checksums.icons.size + checksums.wasm.size).toBe(0);
      expect(historyBinaryPolicy(png, checksums)).toBe('flag');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('still skips a font by its base-name record and an icon by the record beside it', () => {
    const font = bufferWith('font-bytes');
    const root = scratchRoot({
      'apps/web/src/features/export/fonts/CHECKSUMS.txt': `${sha256(font)}  DroidNaskhSerif-Regular.ttf\n`,
      'design/generated/apple/AppIcon.appiconset/CHECKSUMS.txt': `${sha256(png)}  anything.png\n`,
    });
    try {
      const checksums = recordedFontChecksums(root);
      expect(binaryPolicy('apps/web/src/features/export/fonts/DroidNaskhSerif-Regular.ttf', font, checksums)).toBe('skip');
      expect(binaryPolicy(ICON, png, checksums)).toBe('skip');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

/**
 * The patched HiGHS WebAssembly (plan 204a): exactly one path, skippable only
 * while its bytes match the `highs.wasm` line of the CHECKSUMS.txt beside it.
 * Kept apart from the font and icon records in both directions. Synthetic
 * bytes, apart from the check that the committed record matches the
 * committed binary.
 */
describe('binaryPolicy: the HiGHS WebAssembly allowance', () => {
  const WASM = 'packages/highs-wasm/wasm/highs.wasm';
  const RECORD = 'packages/highs-wasm/wasm/CHECKSUMS.txt';
  const bytes = bufferWith('wasm-bytes');

  function scratchRoot(files: Record<string, string>): string {
    const root = mkdtempSync(join(tmpdir(), 'privacy-wasm-'));
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(root, dirname(path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    return root;
  }

  function withRoot(files: Record<string, string>, check: (checksums: ReturnType<typeof recordedFontChecksums>) => void): void {
    const root = scratchRoot(files);
    try {
      check(recordedFontChecksums(root));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  it('skips the wasm whose bytes match the record beside it, in the work tree and in history', () => {
    withRoot({ [RECORD]: `SHA-256:\n${sha256(bytes)}  highs.wasm\n` }, (checksums) => {
      expect(checksums.wasm.get(WASM)).toBe(sha256(bytes));
      expect(binaryPolicy(WASM, bytes, checksums)).toBe('skip');
      expect(historyBinaryPolicy(bytes, checksums)).toBe('skip');
    });
  });

  it('flags the wasm with one byte changed', () => {
    withRoot({ [RECORD]: `${sha256(bytes)}  highs.wasm\n` }, (checksums) => {
      const changed = Buffer.from(bytes);
      changed[5] ^= 0x01;
      expect(binaryPolicy(WASM, changed, checksums)).toBe('flag');
      expect(historyBinaryPolicy(changed, checksums)).toBe('flag');
    });
  });

  it('flags the same bytes at any other path', () => {
    withRoot({ [RECORD]: `${sha256(bytes)}  highs.wasm\n` }, (checksums) => {
      expect(binaryPolicy('packages/highs-wasm/highs.wasm', bytes, checksums)).toBe('flag');
      expect(binaryPolicy('packages/highs-wasm/wasm/nested/highs.wasm', bytes, checksums)).toBe('flag');
      expect(binaryPolicy('packages/highs-wasm/wasm/other.wasm', bytes, checksums)).toBe('flag');
      expect(binaryPolicy('apps/web/public/highs.wasm', bytes, checksums)).toBe('flag');
      expect(binaryPolicy('design/generated/apple/AppIcon.appiconset/highs.png', bytes, checksums)).toBe('flag');
    });
  });

  it('flags the wasm with no record, and ignores any other name in its record', () => {
    withRoot({}, (checksums) => {
      expect(checksums.wasm.size).toBe(0);
      expect(binaryPolicy(WASM, bytes, checksums)).toBe('flag');
    });
    withRoot({ [RECORD]: `${sha256(bytes)}  other.wasm\n${sha256(bytes)}  wasm/highs.wasm\n${sha256(bytes)}  ${WASM}\n` }, (checksums) => {
      expect(checksums.wasm.size).toBe(0);
      expect(binaryPolicy(WASM, bytes, checksums)).toBe('flag');
      expect(binaryPolicy('packages/highs-wasm/wasm/other.wasm', bytes, checksums)).toBe('flag');
    });
  });

  it('a font or icon record cannot vouch for the wasm', () => {
    withRoot(
      {
        'apps/web/src/features/export/fonts/CHECKSUMS.txt': `${sha256(bytes)}  highs.wasm\n${sha256(bytes)}  ${WASM}\n`,
        'design/generated/apple/AppIcon.appiconset/CHECKSUMS.txt': `${sha256(bytes)}  highs.wasm\n`,
        'apps/web/public/CHECKSUMS.txt': `${sha256(bytes)}  ../../../${WASM}\n`,
      },
      (checksums) => {
        expect(checksums.wasm.size).toBe(0);
        expect(binaryPolicy(WASM, bytes, checksums)).toBe('flag');
      },
    );
  });

  it('the wasm record cannot vouch for a font or an icon', () => {
    withRoot({ [RECORD]: `${sha256(bytes)}  highs.wasm\n${sha256(bytes)}  DroidNaskhSerif-Regular.ttf\n${sha256(bytes)}  AppIcon-1024.png\n` }, (checksums) => {
      expect(checksums.fonts.size + checksums.icons.size).toBe(0);
      expect(binaryPolicy('apps/web/src/features/export/fonts/DroidNaskhSerif-Regular.ttf', bytes, checksums)).toBe('flag');
      expect(binaryPolicy('design/generated/apple/AppIcon.appiconset/AppIcon-1024.png', bytes, checksums)).toBe('flag');
    });
  });

  it('the committed record matches the committed wasm, and is its only entry', () => {
    const root = repoRoot();
    const checksums = recordedFontChecksums(root);
    expect(checksums.wasm.size).toBe(1);
    const committed = readFileSync(join(root, WASM));
    expect(checksums.wasm.get(WASM)).toBe(sha256(committed));
    expect(binaryPolicy(WASM, committed, checksums)).toBe('skip');
  });
});

/**
 * Plan 202b round 2: generated icon bytes legitimately change when the mark
 * changes, and the CHECKSUMS.txt beside them is rewritten in the same commit —
 * so a superseded icon blob's hash lives only in an older committed version of
 * the records. A history PNG is skippable when its sha256 appears in ANY
 * committed version of the icon checksum files; nothing else changes: fonts
 * and the HiGHS WebAssembly stay bound to the current records, and any other
 * binary still fails closed. Synthetic bytes only.
 */
describe('historyBinaryPolicy: the superseded icon allowance (plan 202b round 2)', () => {
  const EMPTY = { fonts: new Map<string, string>(), icons: new Map<string, string>(), wasm: new Map<string, string>() };

  it('skips a PNG whose hash only an old committed CHECKSUMS.txt version recorded', () => {
    const historic = new Set([sha256(pngWith('month-grid'))]);
    expect(historyBinaryPolicy(pngWith('month-grid'), EMPTY, historic)).toBe('skip');
  });

  it('flags a PNG whose hash no committed version ever recorded (fails closed)', () => {
    const historic = new Set([sha256(pngWith('month-grid'))]);
    expect(historyBinaryPolicy(pngWith('seven-day'), EMPTY, historic)).toBe('flag');
    expect(historyBinaryPolicy(pngWith('seven-day'), EMPTY)).toBe('flag');
  });

  it('a historical icon record cannot vouch for a font or the wasm: only for PNGs', () => {
    const wasm = bufferWith('wasm-bytes');
    const font = bufferWith('font-bytes');
    const planted = new Set([sha256(wasm), sha256(font)]);
    expect(historyBinaryPolicy(wasm, EMPTY, planted)).toBe('flag');
    expect(historyBinaryPolicy(font, EMPTY, planted)).toBe('flag');
  });
});

/**
 * The same policy through the real scan, in a throwaway repository: an icon is
 * regenerated (its CHECKSUMS.txt rewritten with it), and a stray PNG is
 * committed and then removed. Invented content only.
 */
describe('the --ref/--history scan and superseded generated icons (plan 202b round 2)', () => {
  const ICON = 'design/generated/apple/AppIcon.appiconset/AppIcon-1024.png';
  const RECORD = 'design/generated/apple/AppIcon.appiconset/CHECKSUMS.txt';
  const STRAY = 'docs/stray.png';
  const v1 = pngWith('month-grid');
  const v2 = pngWith('seven-day');
  const stray = pngWith('stray-asset');
  const dictionary: Dictionary = { names: [], phones: [], ids: [] };

  let repo: string;

  function git(...args: string[]): string {
    return execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], {
      cwd: repo,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GIT_AUTHOR_NAME: 'Test Author', GIT_AUTHOR_EMAIL: 'author@example.invalid', GIT_COMMITTER_NAME: 'Test Author', GIT_COMMITTER_EMAIL: 'author@example.invalid' },
    });
  }

  function write(path: string, content: string | Buffer): void {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), content);
  }

  beforeAll(() => {
    repo = mkdtempSync(join(tmpdir(), 'privacy-icons-'));
    git('init', '-q', '-b', 'main');
    // v1: the superseded icon, recorded by the CHECKSUMS.txt of its day.
    write(ICON, v1);
    write(RECORD, `SHA-256:\n${sha256(v1)}  AppIcon-1024.png\n`);
    git('add', '.');
    git('commit', '-q', '-m', 'Icons v1');
    // v2: the icon changes, and the record is rewritten with it; a stray PNG
    // joins the tree, then leaves it — reachable from history only.
    write(ICON, v2);
    write(RECORD, `SHA-256:\n${sha256(v2)}  AppIcon-1024.png\n`);
    write(STRAY, stray);
    git('add', '.');
    git('commit', '-q', '-m', 'Icons v2 and a stray');
    git('rm', '-q', STRAY);
    git('commit', '-q', '-m', 'Remove the stray');
  }, 60_000);

  afterAll(() => {
    if (repo) rmSync(repo, { recursive: true, force: true });
  });

  it('collects every sha256 any committed version of the icon records carried', () => {
    const hashes = recordedIconChecksumHistory(repo);
    expect(hashes.has(sha256(v1))).toBe(true);
    expect(hashes.has(sha256(v2))).toBe(true);
    expect(hashes.size).toBe(2);
  });

  it('skips the superseded icon blob, listed only in an old record version', async () => {
    const result = await scanRepo('ref', dictionary, { root: repo, ref: 'main' });
    expect(result.unhandledBinaries).not.toContain(ICON);
    expect(result.hits).toEqual([]);
  });

  it('still flags a PNG whose hash appears in no version of any checksum file', async () => {
    const result = await scanRepo('ref', dictionary, { root: repo, ref: 'main' });
    expect(result.unhandledBinaries).toContain(STRAY);
    const history = await scanRepo('history', dictionary, { root: repo });
    expect(history.unhandledBinaries).toContain(STRAY);
    expect(history.unhandledBinaries).not.toContain(ICON);
  });
});
