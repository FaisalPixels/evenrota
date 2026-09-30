import { describe, expect, it } from 'vitest';
import { isBinaryBuffer } from './scan';

describe('isBinaryBuffer', () => {
  it('treats a NUL byte in the head as machine data', () => {
    const binary = Buffer.alloc(40);
    binary.write('font binary', 'latin1');
    binary[39] = 0;
    expect(isBinaryBuffer(binary)).toBe(true);
  });

  it('treats prose without NUL bytes as text', () => {
    expect(isBinaryBuffer(Buffer.from('plain prose for the dictionary scan', 'utf8'))).toBe(false);
  });
});
