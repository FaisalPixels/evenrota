/// <reference types="node" />
/**
 * Scans the repository for the owner's personal data (plan 017 F2). Three
 * modes: the working tree (default), one ref's reachable content and
 * history (--ref <ref>), and everything (--history, adds `git log -p
 * --all`, annotated tag messages, ref names and author/committer
 * metadata). Output discipline lives in the caller: hits are aggregated to
 * counts, category and repo-relative path only — raw history and matched
 * terms are never echoed.
 */
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Dictionary, Hit, HitCategory, MatchOptions } from './matcher';
import { matchIds, matchNames, matchPhones } from './matcher';

export type ScanMode = 'worktree' | 'ref' | 'history';

export interface ScanResult {
  hits: Hit[];
  /** How much was scanned, for the report line only. */
  scannedLabel: string;
}

export function repoRoot(): string {
  const result = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error('not inside a git repository');
  return result.stdout.trim();
}

class Hits {
  private readonly counts = new Map<string, number>();

  add(category: HitCategory, path: string, count: number): void {
    if (count <= 0) return;
    const key = `${category}\u0000${path}`;
    this.counts.set(key, (this.counts.get(key) ?? 0) + count);
  }

  list(): Hit[] {
    return [...this.counts.entries()]
      .map(([key, count]) => {
        const [category, path] = key.split('\u0000');
        return { category: category as HitCategory, path: path!, count };
      })
      .sort((a, b) => a.path.localeCompare(b.path) || a.category.localeCompare(b.category));
  }

  get total(): number {
    return [...this.counts.values()].reduce((sum, count) => sum + count, 0);
  }
}

/** Counts dictionary hits in one text, attributing them to `path`. */
export function scanText(text: string, path: string, dictionary: Dictionary, hits: Hits, options: MatchOptions = {}): void {
  for (const line of text.split('\n')) {
    hits.add('name', path, matchNames(line, dictionary.names, options).length);
    hits.add('phone', path, matchPhones(line, dictionary.phones).length);
    hits.add('id', path, matchIds(line, dictionary.ids).length);
  }
}

function scanWorktree(root: string, dictionary: Dictionary, hits: Hits, options: MatchOptions): number {
  const listed = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'buffer', maxBuffer: 1 << 26 });
  if (listed.status !== 0) throw new Error('git ls-files failed');
  const paths = (listed.stdout as Buffer).toString('utf8').split('\u0000').filter(Boolean);
  for (const path of paths) {
    let text: string;
    try {
      text = readFileSync(join(root, path), 'utf8');
    } catch {
      continue; // deleted between listing and reading; the next run sees it
    }
    scanText(text, path, dictionary, hits, options);
  }
  return paths.length;
}

/**
 * Streams a `git log -p` patch feed, attributing each line's hits to the
 * most recent `diff --git` b-path (or `<history>` before the first one).
 * Resolves with the number of lines scanned; never echoes the stream.
 */
function scanPatchStream(root: string, args: string[], dictionary: Dictionary, hits: Hits, options: MatchOptions): Promise<number> {
  const { promise, resolve, reject } = Promise.withResolvers<number>();
  const child = spawn('git', args, { cwd: root });
  let currentPath = '<history>';
  let lines = 0;
  let buffered = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    buffered += chunk;
    const complete = buffered.split('\n');
    buffered = complete.pop() ?? '';
    for (const line of complete) {
      lines += 1;
      const diff = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
      if (diff) {
        currentPath = diff[2]!;
        continue;
      }
      scanText(line, currentPath, dictionary, hits, options);
    }
  });
  child.on('error', reject);
  child.on('close', (code) => {
    if (code !== 0) reject(new Error(`git ${args.join(' ')} exited ${code}`));
    else resolve(lines);
  });
  return promise;
}

function scanRefNames(root: string, dictionary: Dictionary, hits: Hits, options: MatchOptions): void {
  const listed = spawnSync('git', ['for-each-ref', '--format=%(refname) %(contents)'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 1 << 26,
  });
  if (listed.status !== 0) throw new Error('git for-each-ref failed');
  scanText(listed.stdout, '<refs and tag messages>', dictionary, hits, options);
}

function scanAuthors(root: string, dictionary: Dictionary, hits: Hits, options: MatchOptions): void {
  const log = spawnSync('git', ['log', '--all', '--format=%an%n%ae%n%cn%n%ce'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 1 << 26,
  });
  if (log.status !== 0) throw new Error('git log failed');
  scanText(log.stdout, '<author and committer metadata>', dictionary, hits, options);
}

/** Everything one scan run needs beyond the dictionary. */
export interface ScanRun {
  ref?: string;
  /** Machine-derived carve-out, threaded from the CLI. */
  homeName?: string;
}

export async function scanRepo(mode: ScanMode, dictionary: Dictionary, run: ScanRun = {}): Promise<ScanResult> {
  const root = repoRoot();
  const hits = new Hits();
  const options: MatchOptions = { homeName: run.homeName };
  if (mode === 'worktree') {
    const files = scanWorktree(root, dictionary, hits, options);
    return { hits: hits.list(), scannedLabel: `${files} tracked files` };
  }
  if (mode === 'ref') {
    if (!run.ref) throw new Error('--ref needs a ref name');
    const files = scanWorktree(root, dictionary, hits, options);
    const lines = await scanPatchStream(root, ['log', '-p', '--full-history', run.ref], dictionary, hits, options);
    scanRefNames(root, dictionary, hits, options);
    return { hits: hits.list(), scannedLabel: `${files} tracked files plus ${lines} history lines of ${run.ref}` };
  }
  const files = scanWorktree(root, dictionary, hits, options);
  const lines = await scanPatchStream(root, ['log', '-p', '--all'], dictionary, hits, options);
  scanRefNames(root, dictionary, hits, options);
  scanAuthors(root, dictionary, hits, options);
  return { hits: hits.list(), scannedLabel: `${files} tracked files plus ${lines} history lines across all refs` };
}
