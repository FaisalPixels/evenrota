// @vitest-environment node
/**
 * Plan 018c finding 4: the privacy gate must not pass when the owner's real
 * rota files are on the machine but the git-ignored fixture mapping is not —
 * that run would silently miss every name only the mapping knows. Synthetic
 * inputs only: empty stand-in files named like the owner's (never read past
 * the existence check) in a temporary directory.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { buildDictionary, MissingInputsError, MissingMappingError, OWNER_FILES } from './sources';

const WEB_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const dirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'rota-privacy-'));
  dirs.push(dir);
  return dir;
}

/** A Downloads stand-in holding files with the owner's file names (empty: never parsed). */
function downloadsWithOwnerFiles(): string {
  const dir = tempDir();
  for (const name of OWNER_FILES) writeFileSync(join(dir, name), '');
  return dir;
}

function runGate(downloads: string, mapping: string) {
  const result = spawnSync('npx', ['tsx', 'scripts/check-privacy.ts'], {
    cwd: WEB_ROOT,
    encoding: 'utf8',
    env: { ...process.env, ROTA_PRIVACY_DOWNLOADS: downloads, ROTA_PRIVACY_MAPPING: mapping },
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('the fixture mapping is required wherever the real files are', () => {
  it('refuses to build a dictionary without the mapping when the real files are present', async () => {
    const missing = join(tempDir(), 'dmc-gs.names.local.ts');
    await expect(buildDictionary(downloadsWithOwnerFiles(), missing)).rejects.toBeInstanceOf(MissingMappingError);
  });

  it('exits non-zero with a clear message when the real files are here but the mapping is not', () => {
    const { status, output } = runGate(downloadsWithOwnerFiles(), join(tempDir(), 'dmc-gs.names.local.ts'));
    expect(status).toBe(2);
    expect(output).toContain('the private fixture mapping is missing');
    expect(output).toContain('packages/engine/test/fixtures/dmc-gs.names.local.ts');
    expect(output).not.toMatch(/\n0 hits/);
  }, 60_000);

  it('keeps today’s behaviour on a machine without the real files, and says so', async () => {
    const empty = tempDir();
    await expect(buildDictionary(empty, join(empty, 'absent.ts'))).rejects.toBeInstanceOf(MissingInputsError);
    const { status, output } = runGate(empty, join(empty, 'absent.ts'));
    expect(status).toBe(2);
    expect(output).toContain('owner input absent');
    expect(output).toContain('the real rota files are not on this machine');
  }, 60_000);
});
