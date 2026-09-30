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
import { createHash } from 'node:crypto';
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
    // Patch lines carry a leading diff marker (+/-/space); strip it before
    // the ownership-row test so an added master-plan row stays exempt.
    const content = line.replace(/^[+\-\s]+/, '');
    const ownerRow = path === OWNER_ROW_FILE && content.startsWith(OWNER_ROW_PREFIX);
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
  const checksums = recordedFontChecksums(root);
  const flagged: string[] = [];
  for (const path of paths) {
    let buffer: Buffer;
    try {
      buffer = readFileSync(join(root, path));
    } catch {
      continue; // deleted between listing and reading; the next run sees it
    }
    // A NUL byte in the head marks machine data, not prose. Only the
    // explicitly vendored font binaries may be skipped (and only while
    // they match their recorded checksums); every other binary is a scan
    // failure — a committed binary the dictionary cannot see must stop
    // the run, never pass silently.
    const binary = buffer.subarray(0, 8192).includes(0);
    if (!binary) {
      scanText(buffer.toString('utf8'), path, dictionary, counter);
    } else if (binaryPolicy(path, buffer, checksums) === 'flag') {
      flagged.push(path);
    }
  }
  if (flagged.length > 0) throw new UnhandledBinaryError(flagged);
  return paths.length;
}

/**
 * Vendored font binaries are machine data whose bytes legitimately embed
 * their authors' licence credits, which collide with roster name tokens.
 * They are skippable only while byte-identical to the recorded checksums;
 * any other binary (a committed .xlsx or .pdf, a stray asset) fails the
 * scan loudly instead of being skipped unseen.
 */
const VENDORED_FONT_PATTERNS: RegExp[] = [
  /^apps\/web\/src\/features\/export\/fonts\/DroidNaskhSerif-(Regular|Bold)\.ttf$/,
  /^apps\/web\/public\/pdf-fonts\//,
  /^apps\/web\/scripts\/privacy\/standard_fonts\//,
];

/** The checksum records each vendored-font directory ships next to its bytes. */
const CHECKSUM_FILES = [
  'apps/web/src/features/export/fonts/CHECKSUMS.txt',
  'apps/web/public/pdf-fonts/checksums.txt',
  'apps/web/scripts/privacy/standard_fonts/checksums.txt',
];

export function binaryPolicy(path: string, buffer: Buffer, recordedChecksums: Map<string, string>): 'skip' | 'flag' {
  if (!VENDORED_FONT_PATTERNS.some((pattern) => pattern.test(path))) return 'flag';
  const hash = createHash('sha256').update(buffer).digest('hex');
  const base = path.split('/').pop()!;
  return recordedChecksums.get(base) === hash ? 'skip' : 'flag';
}

/** `<sha256>␣␣<file name>` lines, exactly as every vendored-font directory records them. */
export function recordedFontChecksums(root: string): Map<string, string> {
  const checksums = new Map<string, string>();
  for (const record of CHECKSUM_FILES) {
    let text: string;
    try {
      text = readFileSync(join(root, record), 'utf8');
    } catch {
      continue; // no record: that directory's fonts then re-flag
    }
    for (const line of text.split('\n')) {
      const match = /^([0-9a-f]{64})\s\s(.+)$/.exec(line.trimEnd());
      if (match) checksums.set(match[2]!, match[1]!);
    }
  }
  return checksums;
}

/** A committed binary outside the font allow-list: exit 2, never a silent pass. */
export class UnhandledBinaryError extends Error {
  constructor(paths: string[]) {
    super(`scan failure: unhandled binary asset at ${paths.join(', ')}`);
    this.name = 'UnhandledBinaryError';
  }
}

/**
 * Per-line classifier for a `git log -p` feed (plan 017z). Exported so the
 * routing is synthetically testable. Content lines (diffs and commit/tag
 * messages) are hits attributed to the most recent `diff --git` b-path or
 * to `<commit message>`; `Author:`/`Commit:`/`AuthorDate:`/`CommitDate:`
 * and raw `author `/`committer ` metadata lines are counted separately and
 * never charged. A `commit ` boundary resets the file context, so a message
 * hit can never inherit a previous file's path.
 */
export interface StreamScanner {
  scan(line: string): void;
  currentPath: string;
}

const STREAM_METADATA = /^(Author|Commit|AuthorDate|CommitDate): |^(author|committer) /;

export function createStreamScanner(dictionary: Dictionary, counter: HitCounter, metadata: { count: number }): StreamScanner {
  const scanner: StreamScanner = {
    currentPath: MESSAGE_PATH,
    scan(line: string): void {
      if (STREAM_METADATA.test(line)) {
        metadata.count += matchNames(line, dictionary.names).length;
        metadata.count += matchIds(line, dictionary.ids).length;
        scanner.currentPath = MESSAGE_PATH;
        return;
      }
      if (line.startsWith('commit ') || line.startsWith('Merge: ')) {
        // A new commit: its message belongs to <commit message>, never to
        // the previous file's path.
        scanner.currentPath = MESSAGE_PATH;
        return;
      }
      const diff = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
      if (diff) {
        scanner.currentPath = diff[2]!;
        scanText(line, scanner.currentPath, dictionary, counter);
        return;
      }
      if (line.startsWith('    ') && line.trim().length > 0) {
        scanText(line, MESSAGE_PATH, dictionary, counter);
        return;
      }
      if (inDiff(line)) {
        if (scanner.currentPath === MESSAGE_PATH) scanner.currentPath = '<history>';
        scanText(line, scanner.currentPath, dictionary, counter);
        return;
      }
      scanText(line, scanner.currentPath, dictionary, counter);
    },
  };
  return scanner;
}

function scanPatchStream(root: string, args: string[], dictionary: Dictionary, counter: HitCounter, metadata: { count: number }): Promise<number> {
  const { promise, resolve, reject } = Promise.withResolvers<number>();
  const child = spawn('git', args, { cwd: root });
  const scanner = createStreamScanner(dictionary, counter, metadata);
  let lines = 0;
  let buffered = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    buffered += chunk;
    const complete = buffered.split('\n');
    buffered = complete.pop() ?? '';
    for (const line of complete) {
      lines += 1;
      scanner.scan(line);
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
