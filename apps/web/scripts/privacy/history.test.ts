// @vitest-environment node
/**
 * Plan 018c finding 3: the --history scan must read every object any ref,
 * stash or reflog entry can reach — not `git log -p --all`, which prints a
 * binary file as "Binary files differ", shows no diff for a merge
 * resolution or a stash's working-tree commit, and never visits a commit
 * only the reflog remembers. Built in a throwaway repository with invented
 * names only.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildNameEntries, type Dictionary } from './matcher';
import { scanRepo, type ScanResult } from './scan';

const IN_XLSX = 'Zorvath Quillane';
const IN_STASH = 'Ysolde Marrowick';
const IN_MERGE = 'Kestrel Vandermoot';
const IN_LOST_COMMIT = 'Thessaly Brindlecombe';

const dictionary: Dictionary = {
  names: buildNameEntries([IN_XLSX, IN_STASH, IN_MERGE, IN_LOST_COMMIT]),
  phones: [],
  ids: [],
};

let repo: string;
let result: ScanResult;

function git(...args: string[]): string {
  return execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], {
    cwd: repo,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_AUTHOR_NAME: 'Test Author', GIT_AUTHOR_EMAIL: 'author@example.invalid', GIT_COMMITTER_NAME: 'Test Author', GIT_COMMITTER_EMAIL: 'author@example.invalid' },
  });
}

function write(path: string, content: string | Uint8Array): void {
  mkdirSync(join(repo, path, '..'), { recursive: true });
  writeFileSync(join(repo, path), content);
}

async function xlsxWith(text: string): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types/>');
  zip.file('xl/sharedStrings.xml', `<?xml version="1.0"?><sst><si><t>${text}</t></si></sst>`);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

beforeAll(async () => {
  repo = mkdtempSync(join(tmpdir(), 'rota-history-'));
  git('init', '-q', '-b', 'main');
  write('roster.txt', 'line A\n');
  write('notes/wip.txt', 'nothing yet\n');
  git('add', '.');
  git('commit', '-q', '-m', 'Start');

  // 1. A rota workbook committed, then deleted: only a binary blob in history.
  write('docs/old-rota.xlsx', await xlsxWith(IN_XLSX));
  git('add', '.');
  git('commit', '-q', '-m', 'Add a workbook');
  git('rm', '-q', 'docs/old-rota.xlsx');
  git('commit', '-q', '-m', 'Remove the workbook');

  // 2. A merge whose conflict resolution is the only place a name appears: on
  // a branch that is not checked out, so the working tree never shows it.
  git('checkout', '-q', '-b', 'feature');
  write('roster.txt', 'line from feature\n');
  git('commit', '-q', '-am', 'Feature edit');
  git('checkout', '-q', 'main');
  git('checkout', '-q', '-b', 'integration');
  write('roster.txt', 'line from integration\n');
  git('commit', '-q', '-am', 'Integration edit');
  try {
    git('merge', '-q', 'feature', '-m', 'Merge feature');
  } catch {
    // The expected conflict.
  }
  write('roster.txt', `${IN_MERGE} resolved this\n`);
  git('add', 'roster.txt');
  git('commit', '-q', '--no-edit');
  git('checkout', '-q', 'main');

  // 3. A commit only the reflog remembers, named in its message.
  write('notes/later.txt', 'later\n');
  git('add', '.');
  git('commit', '-q', '-m', `Note for ${IN_LOST_COMMIT}`);
  git('reset', '-q', '--hard', 'HEAD~1');

  // 4. A stash of a tracked file's working-tree change.
  write('notes/wip.txt', `${IN_STASH} is on call\n`);
  git('stash', 'push', '-q', '-m', 'wip');

  result = await scanRepo('history', dictionary, { root: repo });
}, 60_000);

afterAll(() => {
  if (repo) rmSync(repo, { recursive: true, force: true });
});

const hitsAt = (path: string): number => result.hits.filter((h) => h.path === path && h.category === 'name').reduce((n, h) => n + h.count, 0);

describe('the --history scan reads every reachable object', () => {
  it('finds a name inside a committed-then-deleted .xlsx, and flags the binary', () => {
    expect(hitsAt('docs/old-rota.xlsx')).toBe(1);
    expect(result.unhandledBinaries).toContain('docs/old-rota.xlsx');
  });

  it('finds a name that exists only in a stash', () => {
    expect(hitsAt('notes/wip.txt')).toBe(1);
  });

  it('finds a name that exists only in a merge resolution', () => {
    expect(hitsAt('roster.txt')).toBe(1);
  });

  it('reads every commit message, including a commit only the reflog remembers', () => {
    expect(hitsAt('<commit message>')).toBe(1);
  });

  it('never charges author or committer identity, only counts it', () => {
    expect(result.hits.every((h) => h.path !== '<author and committer metadata>')).toBe(true);
    expect(result.metadataOccurrences).toBe(0);
  });
});
