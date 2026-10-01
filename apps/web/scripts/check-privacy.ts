#!/usr/bin/env npx tsx
/// <reference types="node" />
/**
 * The privacy gate (plan 017 F2): `npm run check:privacy [-- --history|--ref <ref>]`.
 *
 * Exit 0 — the requested scan completed with zero hits.
 * Exit 1 — the scan completed and found hits.
 * Exit 2 — the scan could not run (owner inputs missing, unsupported
 *          extraction, git failure). Never reports "clean".
 *
 * Output discipline: counts, category and repo-relative path only. No
 * matched term, no excerpt, no sensitive stack, no owner value in any
 * command argument (the dictionary is built in memory at runtime).
 */
import { buildDictionary, MissingInputsError, MissingMappingError, type DictionaryWithProvenance } from './privacy/sources';
import { formatReport } from './privacy/matcher';
import { repoRoot, scanRepo, UnhandledBinaryError, type ScanMode } from './privacy/scan';

function parseArgs(argv: string[]): { mode: ScanMode; ref?: string } {
  let mode: ScanMode = 'worktree';
  let ref: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--history') {
      mode = 'history';
    } else if (argv[i] === '--ref') {
      ref = argv[i + 1];
      if (!ref) throw new Error('--ref needs a ref name');
      mode = 'ref';
      i += 1;
    } else {
      throw new Error(`unknown argument ${argv[i]}`);
    }
  }
  return { mode, ref };
}

async function main(): Promise<number> {
  let mode: ScanMode;
  let ref: string | undefined;
  try {
    ({ mode, ref } = parseArgs(process.argv.slice(2)));
    repoRoot();
  } catch (error) {
    console.error(`check:privacy cannot run: ${error instanceof Error ? error.message : error}`);
    return 2;
  }

  let dictionary: DictionaryWithProvenance;
  try {
    dictionary = await buildDictionary();
  } catch (error) {
    if (error instanceof MissingInputsError) {
      // Naming the missing input path is required; it is not sensitive.
      for (const path of error.missing) console.error(`check:privacy cannot run: owner input absent: ${path}`);
      console.error(
        'check:privacy cannot run: the real rota files are not on this machine (expected anywhere but the owner\'s machine), ' +
          'so neither the scan nor the fixture-mapping check can run here; nothing was reported clean.',
      );
      return 2;
    }
    if (error instanceof MissingMappingError) {
      // The real files are here, so a scan without the mapping would miss every name only it knows.
      console.error(
        `check:privacy cannot run: the real rota files are on this machine but ${error.message}. ` +
          'Copy the git-ignored mapping into this checkout (it is never committed) and run again.',
      );
      return 2;
    }
    console.error(`check:privacy cannot run: dictionary extraction failed (${error instanceof Error ? error.message : error})`);
    return 2;
  }

  try {
    const { hits, scannedLabel, metadataOccurrences, unhandledBinaries } = await scanRepo(mode, dictionary, { ref });
    const provenance = dictionary.provenance;
    console.log(
      `privacy scan (${mode}); dictionary: ${provenance.xlsxNames} xlsx + ${provenance.pdfNames} pdf names ` +
        `(${provenance.pdfOnlyNames} pdf-only), ${provenance.phones} phones, ${provenance.ids} ids` +
        (provenance.mappingPresent ? `, fixture mapping present (${provenance.mappingNames} names)` : ', fixture mapping absent'),
    );
    console.log(formatReport(hits, scannedLabel));
    // Exempt author/committer metadata is reported, never silently dropped.
    console.log(`metadata occurrences (exempt): ${metadataOccurrences}`);
    if (unhandledBinaries.length > 0) {
      // Loud and specific: a committed binary (in the tree or anywhere in
      // history) the dictionary cannot fully see is a hard stop, never a pass.
      console.error(`check:privacy cannot run: ${new UnhandledBinaryError(unhandledBinaries).message}`);
      return 2;
    }
    return hits.length === 0 ? 0 : 1;
  } catch (error) {
    console.error(`check:privacy cannot run: scan failed (${error instanceof Error ? error.message : error})`);
    return 2;
  }
}

process.exitCode = await main();
