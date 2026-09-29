import { describe, expect, it } from 'vitest';
import type { Dictionary } from './matcher';
import type { Hit } from './matcher';
import { HitCounter, METADATA_PATH, countAuthorMetadata, createStreamScanner, scanText } from './scan';
import {
  buildIdEntries,
  buildNameEntries,
  buildPhoneEntries,
  formatReport,
  matchIds,
  matchNames,
  matchPhones,
} from './matcher';

// Synthetic identities only — no real value may ever appear in this suite.
const NAMES = buildNameEntries(['Hisham Albalawi', 'F. Qasemi', 'Amal', 'Nadia S']);
const IDS = buildIdEntries(['c-hisham', 'j-f-qasemi']);
const PHONES = buildPhoneEntries(['0512345678']);

describe('name matching', () => {
  it('hits case, spacing and punctuation variants on token boundaries', () => {
    expect(matchNames('Dr. Hisham Albalawi attended', NAMES)).toEqual([0]);
    expect(matchNames('HISHAM  AL-BALAWI', NAMES)).toEqual([0]);
    expect(matchNames('dr.hisham albalawi', NAMES)).toEqual([0]);
  });

  it('hits the initials form and tolerates the missing dot', () => {
    expect(matchNames('F. Qasemi took the Call', NAMES)).toEqual([1]);
    expect(matchNames('F QASEMI (junior)', NAMES)).toEqual([1]);
  });

  it('does not hit a benign longer word that merely contains a token', () => {
    expect(matchNames('the Amalgram report', NAMES)).toEqual([]);
    expect(matchNames('Nadia Srour is unrelated', NAMES)).toEqual([]);
  });

  it('does not match across unrelated words to synthesise a name', () => {
    expect(matchNames('Amal met Nadia', NAMES)).toEqual([2]);
  });

  it('does not synthesise a single-word name from adjacent small words', () => {
    // "has an" must not become a name that merely looks like one.
    expect(matchNames('every doctor has an operating list', NAMES)).toEqual([]);
    expect(matchNames('the clinic has and always will', NAMES)).toEqual([]);
  });

  it('never matches inside a /Users home path segment', () => {
    expect(matchNames('see /Users/amal/notes.txt', NAMES)).toEqual([]);
    expect(matchNames('Amal reviewed the plan', NAMES)).toEqual([2]);
  });

  it('matches a multi-word name over exactly its own words', () => {
    expect(matchNames('initials, "F. Qasemi") concatenate', NAMES)).toEqual([1]);
    // A joined spelling of the same identity still needs both words as
    // separate words: it is a different split, matched by its own entry.
    expect(matchNames('the F.Qasemi spelling', NAMES)).toEqual([]);
  });

  it('keeps the most-split word count when one identity spells several ways', () => {
    // "Nadia S" (2 words) and "NadiaS" (1 word) share a key: the entry must
    // match the split spelling too (plan 017y gate-gap fix).
    const entries = buildNameEntries(['NadiaS', 'Nadia S']);
    expect(entries).toHaveLength(1);
    expect(entries[0]!.words).toBe(2);
    expect(matchNames('signed: Nadia S', entries)).toEqual([0]);
  });
});

describe('hit classification (plan 017x)', () => {
  const dict: Dictionary = { names: NAMES, phones: PHONES, ids: IDS };
  const counterFor = (text: string, path: string): HitCounter => {
    const counter = new HitCounter();
    scanText(text, path, dict, counter);
    return counter;
  };

  it('exempts exactly the ownership attribution row in the master plan', () => {
    expect(counterFor('| Product owner | Amal | Decides product questions | — |', 'plans/MASTER-PLAN.md').total).toBe(0);
  });

  it('charges the same name in any other tracked file or path', () => {
    expect(counterFor('Amal reviewed the rota', 'plans/OTHER-PLAN.md').total).toBe(1);
    expect(counterFor('Amal reviewed the rota', 'docs/notes.md').total).toBe(1);
    // The row shape outside the master plan file is not the exemption.
    expect(counterFor('| Product owner | Amal |', 'docs/other.md').total).toBe(1);
  });

  it('charges a roster name in a blob line of any kind', () => {
    expect(counterFor('the old fixture had Amal on call', 'packages/engine/test/fixtures/old.ts').total).toBe(1);
  });

  it('counts author metadata as exempt occurrences, never hits', () => {
    expect(countAuthorMetadata('Author: Amal <amal@example>\nAuthor: Other <o@example>', dict)).toBe(1);
    // And scanning that line under the metadata pseudo-path is not charged.
    expect(counterFor('Author: Amal <amal@example>', METADATA_PATH).total).toBe(0);
  });

  it('reports exempt metadata through the counter without charging hits', () => {
    const counter = new HitCounter();
    scanText('Author: Amal <amal@example>', METADATA_PATH, dict, counter);
    expect(counter.total).toBe(0);
  });

  it('routes stream Author/AuthorDate lines to metadata, never to content (plan 017z)', () => {
    const counter = new HitCounter();
    const metadata = { count: 0 };
    const scanner = createStreamScanner(dict, counter, metadata);
    for (const line of [
      'commit bcd234',
      'Author: Amal <amal@example>',
      'AuthorDate: Thu Sep 29 20:00:00 2026 +0300',
      '    Amal touched the import logic',
    ]) {
      scanner.scan(line);
    }
    expect(metadata.count).toBe(1);
    const messageHits = counter.list().filter((hit) => hit.path === '<commit message>');
    expect(messageHits).toHaveLength(1);
    expect(messageHits[0]!.count).toBe(1);
  });

  it('resets the file context at each commit boundary (plan 017z)', () => {
    const counter = new HitCounter();
    const metadata = { count: 0 };
    const scanner = createStreamScanner(dict, counter, metadata);
    for (const line of [
      'diff --git a/old.md b/old.md',
      '+++ b/old.md',
      '+Amal worked here',
      'commit efd567',
      'Author: Amal <amal@example>',
      '    Amal touched logic in another file',
    ]) {
      scanner.scan(line);
    }
    const byPath = new Map(counter.list().map((hit) => [hit.path, hit]));
    expect(byPath.get('old.md')?.count).toBe(1);
    // The message hit must be attributed to <commit message>, not old.md.
    expect(byPath.get('<commit message>')?.count).toBe(1);
    expect(byPath.size).toBe(2);
  });

  it('keeps the ownership-row exemption behind a diff marker (plan 017z)', () => {
    const counter = new HitCounter();
    const metadata = { count: 0 };
    const scanner = createStreamScanner(dict, counter, metadata);
    for (const line of [
      'diff --git a/plans/MASTER-PLAN.md b/plans/MASTER-PLAN.md',
      '+++ b/plans/MASTER-PLAN.md',
      '+| Product owner | Amal | Decides product questions and answers §8 | — |',
    ]) {
      scanner.scan(line);
    }
    expect(counter.total).toBe(0);
  });
});

describe('id matching', () => {
  it('hits slug ids case-insensitively and rejects lookalikes', () => {
    expect(matchIds('the rota references c-hisham directly', IDS)).toEqual([0]);
    expect(matchIds('C-Hisham appears in notes', IDS)).toEqual([0]);
    expect(matchIds('mc-hisham is a different token', IDS)).toEqual([]);
    expect(matchIds('c-hishamson stays whole', IDS)).toEqual([]);
  });
});

describe('phone matching', () => {
  it('hits with and without the leading zero', () => {
    expect(matchPhones('call 0512345678 now', PHONES)).toEqual([0]);
    expect(matchPhones('stored as 512345678', PHONES)).toEqual([0]);
  });

  it('hits the +966 form and both Arabic digit families', () => {
    expect(matchPhones('+966 51 234 5678', PHONES)).toEqual([0]);
    expect(matchPhones('٠٥١٢٣٤٥٦٧٨', PHONES)).toEqual([0]);
    expect(matchPhones('۰۵۱۲۳۴۵۶۷۸', PHONES)).toEqual([0]);
  });

  it('does not hit dates or other digit runs', () => {
    expect(matchPhones('on 2026-04-01 and serial 46113', PHONES)).toEqual([]);
    expect(matchPhones('invoice 15123456780', PHONES)).toEqual([]);
  });
});

describe('report discipline', () => {
  it('never prints a dictionary term, only category, count and path', () => {
    const hits: Hit[] = [
      { category: 'name', path: 'docs/x.md', count: 3 },
      { category: 'phone', path: 'docs/x.md', count: 1 },
    ];
    const report = formatReport(hits, '12 tracked files');
    for (const term of ['Hisham', 'Albalawi', 'Qasemi', 'Amal', 'Nadia', '0512345678', 'c-hisham']) {
      expect(report).not.toContain(term);
    }
    expect(report).toContain('name\t3\tdocs/x.md');
    expect(report).toContain('phone\t1\tdocs/x.md');
    expect(report).toContain('4 hits in 2 paths');
  });

  it('reports an empty scan without inventing counts', () => {
    expect(formatReport([], '9 tracked files').split('\n').at(-1)).toBe('0 hits');
  });
});
