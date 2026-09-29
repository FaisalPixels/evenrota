/// <reference types="node" />
/**
 * Scans the repository for the owner's personal data (plan 017 F2, hit
 * classification per plan 017x). Three modes: the working tree (default),
 * one ref's reachable content and history (--ref <ref>), and everything
 * (--history, adds `git log -p --all`, annotated tag messages, ref names
 * and author/committer metadata).
 *
 * Classification contract (DECISIONS.md, grounded in master §8.3):
 *   - blob/diff content and commit/tag MESSAGE lines are HITS;
 *   - author/committer metadata lines are owner identity — exempt from
 *     hits, but counted and reported separately, never silently dropped;
 *   - the single `| Product owner | … |` attribution row in
 *     plans/MASTER-PLAN.md is owner attribution — exempt;
 *   - every other content occurrence of a roster name (including the
 *     machine user's own first name in any other tracked file or old
 *     blob) is a HIT.
 *
 * Output discipline lives in the caller: hits are aggregated to counts,
 * category and repo-relative path only — raw history and matched terms
 * are never echoed.
 */
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Dictionary, Hit, HitCategory } from './matcher';
import { matchIds, matchNames, matchPhones } from './matcher';

export type ScanMode = 'worktree' | 'ref' | 'history';

/** Pseudo-path attributed to author/committer metadata (exempt, counted). */
export const METADATA_PATH = '<author and committer metadata>';
/** Pseudo-path attributed to commit/tag message lines with no file context. */
const MESSAGE_PATH = '<commit message>';
const OWNER_ROW_PREFIX = '| Product owner |';
const OWNER_ROW_FILE = 'plans/MASTER-PLAN.md';

export interface ScanResult {
  hits: Hit[];
  /** How much was scanned, for the report line only. */
  scannedLabel: string;
  /** Exempt author/committer metadata occurrences, reported separately. */
  metadataOccurrences: number;
}

export function repoRoot(): string {
  const result = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error('not inside a git repository');
  return result.stdout.trim();
}

/** Aggregates hits to (category, path) counts. Exported for synthetic tests. */
export class HitCounter {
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

/**
 * Counts dictionary hits in one text, attributing them to `path`. The only
 * content exemption is the ownership attribution row in the master plan —
 * narrow to that exact file and row shape.
 */
export function scanText(text: string, path: string, dictionary: Dictionary, counter: HitCounter): void {
  // Author/committer metadata is exempt wherever it is routed from.
  if (path === METADATA_PATH) return;
  for (const line of text.split('\n')) {
    const ownerRow = path === OWNER_ROW_FILE && line.trimStart().startsWith(OWNER_ROW_PREFIX);
    counter.add('name', path, ownerRow ? 0 : matchNames(line, dictionary.names).length);
    counter.add('phone', path, matchPhones(line, dictionary.phones).length);
    counter.add('id', path, matchIds(line, dictionary.ids).length);
  }
}

/**
 * Author/committer metadata is owner identity: exempt from hits, counted so
 * the report can show it was seen and deliberately not charged. Exported for
 * synthetic tests.
 */
export function countAuthorMetadata(text: string, dictionary: Dictionary): number {
  let occurrences = 0;
  for (const line of text.split('\n')) {
    occurrences += matchNames(line, dictionary.names).length;
    occurrences += matchIds(line, dictionary.ids).length;
  }
  return occurrences;
}

function scanWorktree(root: string, dictionary: Dictionary, counter: HitCounter): number {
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
    scanText(text, path, dictionary, counter);
  }
  return paths.length;
}

/**
 * Streams a `git log -p` patch feed. Content lines (blobs/diffs and commit
 * or tag messages) are hits attributed to the most recent `diff --git`
 * b-path or to `<commit message>`; `Author:`/`Commit:` metadata lines are
 * counted separately and never charged. Resolves with the number of lines
 * scanned; never echoes the stream.
 */
function scanPatchStream(root: string, args: string[], dictionary: Dictionary, counter: HitCounter, metadata: { count: number }): Promise<number> {
  const { promise, resolve, reject } = Promise.withResolvers<number>();
  const child = spawn('git', args, { cwd: root });
  let currentPath = MESSAGE_PATH;
  let inMessage = false;
  let lines = 0;
  let buffered = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    buffered += chunk;
    const complete = buffered.split('\n');
    buffered = complete.pop() ?? '';
    for (const line of complete) {
      lines += 1;
      if (/^(author|committer) /.test(line)) {
        metadata.count += matchNames(line, dictionary.names).length;
        continue;
      }
      if (line.startsWith('commit ') || line.startsWith('Merge: ') || line.startsWith('Date: ')) {
        inMessage = false;
        continue;
      }
      const diff = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
      if (diff) {
        currentPath = diff[2]!;
        inMessage = false;
        scanText(line, currentPath, dictionary, counter);
        continue;
      }
      if (line.startsWith('    ') && line.trim().length > 0 && !inDiff(line)) {
        inMessage = true;
        scanText(line, MESSAGE_PATH, dictionary, counter);
        continue;
      }
      if (inDiff(line)) {
        currentPath = currentPath === MESSAGE_PATH ? '<history>' : currentPath;
        scanText(line, currentPath, dictionary, counter);
        continue;
      }
      scanText(line, inMessage ? MESSAGE_PATH : currentPath, dictionary, counter);
    }
  });
  child.on('error', reject);
  child.on('close', (code) => {
    if (code !== 0) reject(new Error(`git ${args.join(' ')} exited ${code}`));
    else resolve(lines);
  });
  return promise;
}

function inDiff(line: string): boolean {
  return /^(--- a\/|\+\+\+ b\/|@@|index |old mode|new mode|deleted file|new file|similarity|rename |Binary files|\+\+\+ \/)/.test(line) || line.startsWith('+') || line.startsWith('-');
}

/** Ref names and annotated tag message contents are content: hits. */
function scanRefNames(root: string, dictionary: Dictionary, counter: HitCounter): void {
  const listed = spawnSync('git', ['for-each-ref', '--format=%(refname) %(contents)'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 1 << 26,
  });
  if (listed.status !== 0) throw new Error('git for-each-ref failed');
  scanText(listed.stdout, '<refs and tag messages>', dictionary, counter);
}

/**
 * --history only: every author/committer identity across all refs, counted
 * as exempt metadata, never charged as hits.
 */
function countAllAuthorMetadata(root: string, dictionary: Dictionary): number {
  const log = spawnSync('git', ['log', '--all', '--format=%an%n%ae%n%cn%n%ce'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 1 << 26,
  });
  if (log.status !== 0) throw new Error('git log failed');
  return countAuthorMetadata(log.stdout, dictionary);
}

/** Everything one scan run needs beyond the dictionary. */
export interface ScanRun {
  ref?: string;
}

export async function scanRepo(mode: ScanMode, dictionary: Dictionary, run: ScanRun = {}): Promise<ScanResult> {
  const root = repoRoot();
  const counter = new HitCounter();
  const metadata = { count: 0 };
  if (mode === 'worktree') {
    const files = scanWorktree(root, dictionary, counter);
    return { hits: counter.list(), scannedLabel: `${files} tracked files`, metadataOccurrences: 0 };
  }
  if (mode === 'ref') {
    if (!run.ref) throw new Error('--ref needs a ref name');
    const files = scanWorktree(root, dictionary, counter);
    const lines = await scanPatchStream(root, ['log', '-p', '--full-history', run.ref], dictionary, counter, metadata);
    scanRefNames(root, dictionary, counter);
    return {
      hits: counter.list(),
      scannedLabel: `${files} tracked files plus ${lines} history lines of ${run.ref}`,
      metadataOccurrences: metadata.count,
    };
  }
  const files = scanWorktree(root, dictionary, counter);
  const lines = await scanPatchStream(root, ['log', '-p', '--all'], dictionary, counter, metadata);
  scanRefNames(root, dictionary, counter);
  const metadataOccurrences = metadata.count + countAllAuthorMetadata(root, dictionary);
  return {
    hits: counter.list(),
    scannedLabel: `${files} tracked files plus ${lines} history lines across all refs`,
    metadataOccurrences,
  };
}
