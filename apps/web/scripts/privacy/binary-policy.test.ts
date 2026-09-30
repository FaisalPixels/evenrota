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

describe('recordedFontChecksums', () => {
  it('reads the vendored CHECKSUMS.txt pairs by file name', () => {
    // The scanner's own repo root: paths inside it are repo-root-relative.
    const checksums = recordedFontChecksums(repoRoot());
    expect(checksums.get('DroidNaskhSerif-Regular.ttf')).toMatch(/^[0-9a-f]{64}$/);
    expect(checksums.get('FoxitSans.pfb')).toMatch(/^[0-9a-f]{64}$/);
    expect(checksums.size).toBeGreaterThanOrEqual(10);
  });
});
