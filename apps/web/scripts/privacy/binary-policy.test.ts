import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { binaryPolicy, recordedFontChecksums, repoRoot, UnhandledBinaryError } from './scan';

function bufferWith(seed: string): Buffer {
  const buffer = Buffer.alloc(64);
  buffer.write(seed, 'latin1');
  buffer[63] = 0; // NUL head marker: machine data
  return buffer;
}

function sha256(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

const CHECKSUMS = new Map([
  ['DroidNaskhSerif-Regular.ttf', sha256(bufferWith('regular-bytes'))],
  ['DroidNaskhSerif-Bold.ttf', sha256(bufferWith('bold-bytes'))],
]);

describe('binaryPolicy', () => {
  it('skips a vendored font that matches its recorded checksum', () => {
    expect(binaryPolicy('apps/web/src/features/export/fonts/DroidNaskhSerif-Regular.ttf', bufferWith('regular-bytes'), CHECKSUMS)).toBe('skip');
    expect(binaryPolicy('apps/web/src/features/export/fonts/DroidNaskhSerif-Bold.ttf', bufferWith('bold-bytes'), CHECKSUMS)).toBe('skip');
  });

  it('re-flags a vendored font whose bytes no longer match the record', () => {
    expect(binaryPolicy('apps/web/src/features/export/fonts/DroidNaskhSerif-Regular.ttf', bufferWith('tampered'), CHECKSUMS)).toBe('flag');
  });

  it('skips vendored fonts under the public pdf-fonts directory', () => {
    expect(binaryPolicy('apps/web/public/pdf-fonts/FoxitSans.pfb', bufferWith('foxit'), CHECKSUMS.set('FoxitSans.pfb', sha256(bufferWith('foxit'))))).toBe('skip');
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
  const icons = new Map([
    [ICON, sha256(bufferWith('icon-bytes'))],
    [TOUCH, sha256(bufferWith('touch-bytes'))],
  ]);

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
    expect(binaryPolicy(TOUCH, bufferWith('touch-bytes'), new Map())).toBe('flag');
    // A matching name recorded elsewhere (a font directory's base-name record) is not the record beside it.
    expect(binaryPolicy(TOUCH, bufferWith('touch-bytes'), new Map([['apple-touch-icon.png', sha256(bufferWith('touch-bytes'))]]))).toBe('flag');
  });
});

describe('recordedFontChecksums', () => {
  it('reads the vendored CHECKSUMS.txt pairs by file name', () => {
    // The scanner's own repo root: paths inside it are repo-root-relative.
    const checksums = recordedFontChecksums(repoRoot());
    expect(checksums.get('DroidNaskhSerif-Regular.ttf')).toMatch(/^[0-9a-f]{64}$/);
    expect(checksums.get('FoxitSans.pfb')).toMatch(/^[0-9a-f]{64}$/);
    expect(checksums.size).toBeGreaterThanOrEqual(10);
  });

  it('reads the brand icon CHECKSUMS.txt pairs by full path', () => {
    const checksums = recordedFontChecksums(repoRoot());
    expect(checksums.get('design/generated/apple/AppIcon.appiconset/AppIcon-1024.png')).toMatch(/^[0-9a-f]{64}$/);
    expect(checksums.get('apps/web/public/apple-touch-icon.png')).toMatch(/^[0-9a-f]{64}$/);
    expect(checksums.has('AppIcon-1024.png')).toBe(false);
  });
});
