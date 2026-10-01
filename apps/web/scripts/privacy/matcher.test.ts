import { describe, expect, it } from 'vitest';
import type { Dictionary } from './matcher';
import type { Hit } from './matcher';
import { HitCounter, METADATA_PATH, countAuthorMetadata, scanCommitOrTag, scanText } from './scan';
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

  it('matches a multi-word name over its own words, or fewer when they are joined', () => {
    expect(matchNames('initials, "F. Qasemi") concatenate', NAMES)).toEqual([1]);
    // A joined spelling of the same identity is the same name (plan 018c
    // finding 5) — but never MORE words than the name has.
    expect(matchNames('the F.Qasemi spelling', NAMES)).toEqual([1]);
  });

  it('keeps the most-split word count when one identity spells several ways', () => {
    // "Nadia S" (2 words) and "NadiaS" (1 word) share a key: the entry must
    // match the split spelling too (plan 017y gate-gap fix).
    const entries = buildNameEntries(['NadiaS', 'Nadia S']);
    expect(entries.filter((e) => !e.derived)).toHaveLength(1);
    expect(entries[0]!.words).toBe(2);
    expect(matchNames('signed: Nadia S', entries)).toEqual([0]);
  });
});

describe('ordinary spellings of a real name (plan 018c finding 5)', () => {
  // Invented names only.
  const entries = buildNameEntries(['Xanthe Quillfeather', 'Orrin Brin', 'Zarek Mirelle', 'Mirelle Dovanne', 'Lior Senior', 'Tamsin Al Vorrek']);
  const dict: Dictionary = { names: entries, phones: [], ids: [] };
  const count = (text: string, path = 'docs/notes.md'): number => {
    const counter = new HitCounter();
    scanText(text, path, dict, counter);
    return counter.total;
  };

  it('matches a distinctive surname of 5+ letters on its own', () => {
    expect(count('Dr Quillfeather covers Friday')).toBe(1);
    expect(count('QUILLFEATHER is on leave')).toBe(1);
    expect(count('Dovanne swapped with someone')).toBe(1);
  });

  it('never matches a short, shared or common-word surname on its own', () => {
    expect(count('Brin is short for nothing here')).toBe(0); // 4 letters
    expect(count('Mirelle alone is also a given name')).toBe(0); // a given name in the dictionary
    expect(count('the senior on call')).toBe(0); // rota vocabulary
    expect(count('Ola Brin and Orrin Brin')).toBe(1);
    expect(count('Lior Senior signed')).toBe(1);
  });

  it('matches "Surname, Given" order', () => {
    expect(count('Quillfeather, Xanthe (consultant)')).toBe(1);
    expect(count('BRIN, Orrin')).toBe(1);
    expect(count('Al Vorrek, Tamsin')).toBe(1);
  });

  it('matches joined forms', () => {
    expect(count('XantheQuillfeather was paged')).toBe(1);
    expect(count('xanthe.quillfeather@example.invalid')).toBe(1);
    expect(count('file orrin_brin_rota.txt')).toBe(1);
    expect(count('Al-Vorrek and AlVorrek')).toBe(1);
  });

  it('matches a name split across a line break, but not across a blank line', () => {
    expect(count('on call tonight: Orrin\nBrin, then nobody')).toBe(1);
    expect(count('signed by Xanthe\nQuillfeather on Monday')).toBe(1);
    expect(count('Orrin\n\nBrin')).toBe(0);
  });

  it('counts one occurrence once: a full name does not also count its surname', () => {
    expect(count('Xanthe Quillfeather')).toBe(1);
    expect(count('Tamsin Al Vorrek')).toBe(1);
  });

  it('keeps the existing exemptions and false-positive guards', () => {
    expect(count('see /Users/quillfeather/notes.txt')).toBe(0);
    expect(count('| Product owner | Quillfeather | Decides | — |', 'plans/MASTER-PLAN.md')).toBe(0);
    expect(count('every doctor has an operating list')).toBe(0);
    expect(count('the Quillfeathers family and Quill alone')).toBe(0);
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

  // Plan 018c finding 3: history is read object by object, so commit and tag
  // objects are classified whole (these replace plan 017z's git-log stream cases).
  it('routes a commit object\'s author and committer lines to metadata, its message to <commit message>', () => {
    const counter = new HitCounter();
    const metadata = { count: 0 };
    scanCommitOrTag(
      [
        'tree 4b825dc642cb6eb9a060e54bf8d69288fbee4904',
        'parent 1111111111111111111111111111111111111111',
        'author Amal <amal@example> 1759168800 +0300',
        'committer Amal <amal@example> 1759168800 +0300',
        '',
        'Amal touched the import logic',
      ].join('\n'),
      'commit',
      dict,
      counter,
      metadata,
    );
    expect(metadata.count).toBe(2);
    expect(counter.list()).toEqual([{ category: 'name', path: '<commit message>', count: 1 }]);
  });

  it('charges an annotated tag\'s message and exempts its tagger', () => {
    const counter = new HitCounter();
    const metadata = { count: 0 };
    scanCommitOrTag(
      ['object 1111111111111111111111111111111111111111', 'type commit', 'tag v1', 'tagger Amal <amal@example> 1759168800 +0300', '', 'Release for Amal'].join('\n'),
      'tag',
      dict,
      counter,
      metadata,
    );
    expect(metadata.count).toBe(1);
    expect(counter.list()).toEqual([{ category: 'name', path: '<refs and tag messages>', count: 1 }]);
  });

  it('keeps the ownership-row exemption for the master plan\'s blob, at that path only', () => {
    const row = '| Product owner | Amal | Decides product questions and answers §8 | — |';
    const counter = new HitCounter();
    scanText(`# Plan\n${row}\n`, 'plans/MASTER-PLAN.md', dict, counter);
    expect(counter.total).toBe(0);
    scanText(`# Plan\n${row}\n`, 'plans/OTHER.md', dict, counter);
    expect(counter.total).toBe(1);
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
