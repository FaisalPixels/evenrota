/// <reference types="node" />
/**
 * Scans the repository for the owner's personal data (plan 017 F2, hit
 * classification per plan 017x). Three modes: the working tree (default),
 * one ref's reachable content and history (--ref <ref>), and everything
 * (--history). The history modes read every OBJECT a ref, stash or reflog
 * entry reaches (`git rev-list --objects` + `git cat-file --batch`, plan
 * 018c finding 3): every version of every file whole — binary ones included,
 * merge resolutions and stash commits included — and every commit and tag
 * message. `git log -p` was not enough: it prints a binary file as "Binary
 * files differ", shows no diff for a merge or a stash's working-tree commit,
 * and never visits a commit only the reflog remembers.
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
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';
import type { Dictionary, Hit, HitCategory } from './matcher';
import { matchIds, matchNames, matchNameSpans, matchPhones } from './matcher';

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
  /**
   * Binary files (in the working tree, or anywhere in history) outside the
   * vendored-font checksum allow-list: the scan cannot vouch for them, so the
   * gate fails (exit 2) naming each path. Their readable text (a workbook's
   * XML, a PDF's text) is still scanned and counted in `hits`.
   */
  unhandledBinaries: string[];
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
  const lines = text.split('\n');
  // Patch lines carry a leading diff marker (+/-/space); strip it before
  // the ownership-row test so an added master-plan row stays exempt.
  const ownerRow = (line: number): boolean =>
    path === OWNER_ROW_FILE && lines[line]!.replace(/^[+\-\s]+/, '').startsWith(OWNER_ROW_PREFIX);
  // Names are matched over the whole text, so a name split across a line
  // break is found too (plan 018c finding 5); counted once per name per line.
  counter.add('name', path, matchNameSpans(text, dictionary.names, ownerRow).length);
  for (const line of lines) {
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

function scanWorktree(root: string, dictionary: Dictionary, counter: HitCounter, flagged: string[]): number {
  const listed = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'buffer', maxBuffer: 1 << 26 });
  if (listed.status !== 0) throw new Error('git ls-files failed');
  const paths = (listed.stdout as Buffer).toString('utf8').split('\u0000').filter(Boolean);
  const checksums = recordedFontChecksums(root);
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
    const binary = isBinary(path, buffer);
    if (!binary) {
      scanText(buffer.toString('utf8'), path, dictionary, counter);
    } else if (binaryPolicy(path, buffer, checksums) === 'flag') {
      flagged.push(path);
    }
  }
  return paths.length;
}

/**
 * Machine data, not prose: a NUL byte in the head, or a document format
 * whose text is compressed (a zip such as .xlsx/.docx, or a PDF) even when
 * its head happens to have no NUL.
 */
export function isBinary(path: string, buffer: Buffer): boolean {
  if (buffer.subarray(0, 8192).includes(0)) return true;
  if (buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) return true;
  if (buffer.subarray(0, 5).toString('latin1') === '%PDF-') return true;
  return /\.(xlsx|xlsm|xls|ods|numbers|docx|doc|pdf|zip)$/i.test(path);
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

/**
 * The brand icons that build-icons.mjs renders (plan 202): exactly these two
 * patterns. Each is skippable only while its bytes match the CHECKSUMS.txt in
 * its own directory, which is recorded by full path, never by base name.
 */
const BRAND_ICON_PATTERNS: RegExp[] = [/^design\/generated\/apple\/AppIcon\.appiconset\/[^/]+\.png$/, /^apps\/web\/public\/apple-touch-icon\.png$/];

/** The checksum records the brand icon directories ship next to their bytes. */
const ICON_CHECKSUM_FILES = ['design/generated/apple/AppIcon.appiconset/CHECKSUMS.txt', 'apps/web/public/CHECKSUMS.txt'];

/**
 * The patched HiGHS WebAssembly (plan 204a): exactly one path, skippable only
 * while its bytes match the one `highs.wasm` line of the CHECKSUMS.txt beside
 * it. Recorded by full path in its own map, so no font or icon record can
 * vouch for it, and it can vouch for nothing else.
 */
const HIGHS_WASM_PATH = 'packages/highs-wasm/wasm/highs.wasm';
const HIGHS_WASM_CHECKSUM_FILE = 'packages/highs-wasm/wasm/CHECKSUMS.txt';

/**
 * The three kinds of checksum record, kept apart so that one kind can never
 * vouch for another's files: vendored fonts by file name, brand icons and the
 * HiGHS WebAssembly by full path.
 */
export interface RecordedChecksums {
  fonts: Map<string, string>;
  icons: Map<string, string>;
  wasm: Map<string, string>;
}

export function binaryPolicy(path: string, buffer: Buffer, recordedChecksums: RecordedChecksums): 'skip' | 'flag' {
  const hash = createHash('sha256').update(buffer).digest('hex');
  if (BRAND_ICON_PATTERNS.some((pattern) => pattern.test(path))) return recordedChecksums.icons.get(path) === hash ? 'skip' : 'flag';
  if (path === HIGHS_WASM_PATH) return recordedChecksums.wasm.get(path) === hash ? 'skip' : 'flag';
  if (!VENDORED_FONT_PATTERNS.some((pattern) => pattern.test(path))) return 'flag';
  const base = path.split('/').pop()!;
  return recordedChecksums.fonts.get(base) === hash ? 'skip' : 'flag';
}

/**
 * History blobs: `git rev-list --objects` names each blob by ONE of its
 * paths (the first seen), so a vendored font's bytes may arrive under any
 * of its copies' paths. A history blob is skipped only when its bytes match
 * a recorded vendored-font, brand-icon or HiGHS WebAssembly checksum
 * exactly — or, for PNGs only (plan 202b round 2), when its sha256 appears
 * in ANY committed version of the icon checksum records: a superseded
 * generated icon, whose record was rewritten with its replacement.
 * Anything else binary is flagged.
 */
export function historyBinaryPolicy(buffer: Buffer, recordedChecksums: RecordedChecksums, historicIconChecksums: ReadonlySet<string> = new Set()): 'skip' | 'flag' {
  const hash = createHash('sha256').update(buffer).digest('hex');
  if (isPng(buffer) && historicIconChecksums.has(hash)) return 'skip';
  return [...recordedChecksums.fonts.values(), ...recordedChecksums.icons.values(), ...recordedChecksums.wasm.values()].includes(hash) ? 'skip' : 'flag';
}

/** The PNG signature: the only blobs the historical icon records can vouch for. */
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function isPng(buffer: Buffer): boolean {
  return buffer.subarray(0, 8).equals(PNG_SIGNATURE);
}

/**
 * Every sha256 any committed version of the icon checksum records
 * (ICON_CHECKSUM_FILES) ever carried, collected over every ref, stash and
 * reflog entry — the same reach the --history scan reads. A generated icon's
 * bytes change when the mark changes, and the CHECKSUMS.txt beside them is
 * rewritten in the same commit, so the superseded blob's hash survives only
 * in those older versions (plan 202b round 2). Font and HiGHS WebAssembly
 * records are deliberately not collected: their bytes must never change, so
 * the current records stay their only voucher.
 */
export function recordedIconChecksumHistory(root: string): Set<string> {
  const hashes = new Set<string>();
  const log = spawnSync('git', ['log', '--all', '--reflog', '--format=%H', '--', ...ICON_CHECKSUM_FILES], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 });
  if (log.status !== 0) return hashes; // no commits yet: nothing was ever recorded
  for (const commit of log.stdout.split('\n').filter(Boolean)) {
    for (const record of ICON_CHECKSUM_FILES) {
      const shown = spawnSync('git', ['show', `${commit}:${record}`], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 });
      if (shown.status !== 0) continue; // that version of the tree had no record there
      for (const line of shown.stdout.split('\n')) {
        const match = /^([0-9a-f]{64})\s\s(.+)$/.exec(line.trimEnd());
        if (match) hashes.add(match[1]!);
      }
    }
  }
  return hashes;
}

/**
 * The text a binary document carries, best effort: every entry of a zip
 * (an .xlsx's shared strings and sheets, a .docx's body) and a PDF's text
 * layer. Whatever is found is scanned like any text; the file is flagged
 * regardless, because a compressed format can hide what this cannot read.
 */
export async function binaryText(buffer: Buffer): Promise<string> {
  if (buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
    try {
      const zip = await JSZip.loadAsync(buffer);
      const parts: string[] = [];
      for (const entry of Object.values(zip.files)) {
        if (entry.dir) continue;
        const text = await entry.async('string');
        // XML markup glues words to their neighbours; keep the text nodes apart.
        parts.push(text.replace(/<[^>]*>/g, '\n'));
      }
      return parts.join('\n');
    } catch {
      return '';
    }
  }
  if (buffer.subarray(0, 5).toString('latin1') === '%PDF-') {
    try {
      const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: false, verbosity: 0 }).promise;
      const lines: string[] = [];
      for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
        const content = await (await doc.getPage(pageNumber)).getTextContent();
        for (const item of content.items) if ('str' in item && item.str) lines.push(item.str);
      }
      return lines.join('\n');
    } catch {
      return '';
    }
  }
  return '';
}

/**
 * `<sha256>␣␣<file name>` lines, exactly as every vendored-font directory
 * records them, keyed by file name. The brand icon records (plan 202) use the
 * same format but are keyed by the icon's full path, in a separate map, so an
 * icon can match only the record beside it. A font record whose name holds a
 * `/` is ignored: it is not a file name, and must never name an icon's path.
 * The HiGHS WebAssembly record (plan 204a) is read only from its own file and
 * only for the name `highs.wasm`; any other line there vouches for nothing.
 */
export function recordedFontChecksums(root: string): RecordedChecksums {
  const checksums: RecordedChecksums = { fonts: new Map(), icons: new Map(), wasm: new Map() };
  try {
    for (const line of readFileSync(join(root, HIGHS_WASM_CHECKSUM_FILE), 'utf8').split('\n')) {
      const match = /^([0-9a-f]{64})\s\s(.+)$/.exec(line.trimEnd());
      if (match && match[2] === 'highs.wasm') checksums.wasm.set(HIGHS_WASM_PATH, match[1]!);
    }
  } catch {
    // no record: the wasm then re-flags
  }
  for (const record of ICON_CHECKSUM_FILES) {
    let text: string;
    try {
      text = readFileSync(join(root, record), 'utf8');
    } catch {
      continue; // no record: that directory's icons then re-flag
    }
    const dir = record.slice(0, record.lastIndexOf('/') + 1);
    for (const line of text.split('\n')) {
      const match = /^([0-9a-f]{64})\s\s(.+)$/.exec(line.trimEnd());
      if (match) checksums.icons.set(`${dir}${match[2]!}`, match[1]!);
    }
  }
  for (const record of CHECKSUM_FILES) {
    let text: string;
    try {
      text = readFileSync(join(root, record), 'utf8');
    } catch {
      continue; // no record: that directory's fonts then re-flag
    }
    for (const line of text.split('\n')) {
      const match = /^([0-9a-f]{64})\s\s(.+)$/.exec(line.trimEnd());
      if (match && !match[2]!.includes('/')) checksums.fonts.set(match[2]!, match[1]!);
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

const TAG_MESSAGE_PATH = '<refs and tag messages>';

/**
 * One commit or annotated-tag object as `git cat-file` prints it: the
 * header up to the first blank line, then the message. author/committer/
 * tagger header lines are owner identity — counted as exempt metadata,
 * never charged; the message is content and every hit in it is charged
 * to `<commit message>` (never to a file path). Other header lines (tree,
 * parent, encoding, signatures) carry no names. Exported for synthetic tests.
 */
export function scanCommitOrTag(text: string, kind: 'commit' | 'tag', dictionary: Dictionary, counter: HitCounter, metadata: { count: number }): void {
  const split = text.indexOf('\n\n');
  const header = split < 0 ? text : text.slice(0, split);
  const message = split < 0 ? '' : text.slice(split + 2);
  for (const line of header.split('\n')) {
    if (/^(author|committer|tagger) /.test(line)) metadata.count += countAuthorMetadata(line, dictionary);
  }
  scanText(message, kind === 'commit' ? MESSAGE_PATH : TAG_MESSAGE_PATH, dictionary, counter);
}

interface ObjectScanStats {
  blobs: number;
  commits: number;
}

/**
 * Reads every object `git rev-list --objects <revisions>` reaches with one
 * `git cat-file --batch` pass: text blobs are scanned whole under their
 * path, binary blobs are skipped only when they are a recorded vendored font
 * (else their readable text is scanned and the path flagged), commit and tag
 * messages are scanned, and their identity lines counted as metadata.
 */
async function scanObjects(
  root: string,
  revisions: string[],
  dictionary: Dictionary,
  counter: HitCounter,
  metadata: { count: number },
  flagged: string[],
): Promise<ObjectScanStats> {
  const listed = spawnSync('git', ['rev-list', '--objects', ...revisions], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 30 });
  if (listed.status !== 0) throw new Error(`git rev-list ${revisions.join(' ')} failed`);
  const pathOf = new Map<string, string>();
  for (const line of listed.stdout.split('\n')) {
    if (!line) continue;
    const space = line.indexOf(' ');
    const id = space < 0 ? line : line.slice(0, space);
    if (!pathOf.has(id)) pathOf.set(id, space < 0 ? '' : line.slice(space + 1));
  }
  // File names are content too: a file named after a doctor is a hit.
  scanText([...new Set(pathOf.values())].filter(Boolean).join('\n'), '<file names>', dictionary, counter);

  const batch = spawnSync('git', ['cat-file', '--batch'], { cwd: root, input: [...pathOf.keys()].join('\n') + '\n', maxBuffer: 1 << 30 });
  if (batch.status !== 0) throw new Error('git cat-file --batch failed');
  const out = batch.stdout as Buffer;
  const checksums = recordedFontChecksums(root);
  const historicIconChecksums = recordedIconChecksumHistory(root);
  const stats: ObjectScanStats = { blobs: 0, commits: 0 };
  let pos = 0;
  while (pos < out.length) {
    const eol = out.indexOf(0x0a, pos);
    if (eol < 0) break;
    const [id, type, size] = out.subarray(pos, eol).toString('utf8').split(' ');
    if (!id || type === undefined || size === undefined) throw new Error('git cat-file could not read an object');
    const body = out.subarray(eol + 1, eol + 1 + Number(size));
    pos = eol + 1 + Number(size) + 1;
    if (type === 'commit' || type === 'tag') {
      if (type === 'commit') stats.commits += 1;
      scanCommitOrTag(body.toString('utf8'), type, dictionary, counter, metadata);
    } else if (type === 'blob') {
      stats.blobs += 1;
      const path = pathOf.get(id) || '<history>';
      if (!isBinary(path, body)) {
        scanText(body.toString('utf8'), path, dictionary, counter);
      } else if (historyBinaryPolicy(body, checksums, historicIconChecksums) === 'flag') {
        scanText(await binaryText(body), path, dictionary, counter);
        if (!flagged.includes(path)) flagged.push(path);
      }
    }
  }
  return stats;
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

/** Everything one scan run needs beyond the dictionary. */
export interface ScanRun {
  ref?: string;
  root?: string;
}

export async function scanRepo(mode: ScanMode, dictionary: Dictionary, run: ScanRun = {}): Promise<ScanResult> {
  const root = run.root ?? repoRoot();
  const counter = new HitCounter();
  const metadata = { count: 0 };
  const flagged: string[] = [];
  const files = scanWorktree(root, dictionary, counter, flagged);
  if (mode === 'worktree') {
    return { hits: counter.list(), scannedLabel: `${files} tracked files`, metadataOccurrences: 0, unhandledBinaries: flagged };
  }
  if (mode === 'ref' && !run.ref) throw new Error('--ref needs a ref name');
  // --history: every ref (branches, tags, refs/stash), every worktree's HEAD,
  // and every reflog entry — older stashes and reset-away commits included.
  const revisions = mode === 'ref' ? [run.ref!] : ['--all', '--reflog'];
  const { blobs, commits } = await scanObjects(root, revisions, dictionary, counter, metadata, flagged);
  scanRefNames(root, dictionary, counter);
  const reach = mode === 'ref' ? `reachable from ${run.ref}` : 'reachable from every ref, stash and reflog entry';
  return {
    hits: counter.list(),
    scannedLabel: `${files} tracked files plus ${blobs} blobs and ${commits} commits ${reach}`,
    metadataOccurrences: metadata.count,
    unhandledBinaries: flagged,
  };
}
