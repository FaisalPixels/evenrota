#!/usr/bin/env node
/**
 * RTL lint: fails the build if any physical-direction CSS or Tailwind class
 * (left/right/ml/mr/pl/pr/text-left/text-right/border-l/border-r/rounded-l/
 * rounded-r, or the CSS margin-left/right, padding-left/right, left:/right:)
 * shows up in apps/web/src. This app must flip cleanly to Arabic later, so
 * only logical properties/utilities (ms-, me-, ps-, pe-, start-, end-,
 * text-start, text-end, border-s, border-e, rounded-s, rounded-e; in CSS,
 * margin-inline-start/end etc.) are allowed. See the "Styling" convention in
 * plans/001-web-scaffold-and-engine-worker.md.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const srcDir = join(here, '..', 'src');

const TAILWIND_CLASS_RE =
  /\b(-?(ml|mr|pl|pr|left|right)-[\w[\]./-]+|text-(left|right)|border-(l|r)(-\w+)?|rounded-(l|r)(-\w+)?)\b/;
const CSS_PROPERTY_RE = /margin-(left|right)|padding-(left|right)|\b(left|right):/;
// className="...", className={'...'} or className={`...`}, and plain class="..." (in .html-ish strings).
const CLASS_ATTR_RE = /\b(?:className|class)\s*=\s*\{?\s*(["'`])((?:(?!\1)[\s\S])*)\1/g;

/** @param {string} dir */
function walk(dir) {
  /** @type {string[]} */
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      out.push(...walk(full));
    } else if (['.ts', '.tsx', '.css'].includes(extname(full))) {
      out.push(full);
    }
  }
  return out;
}

/** @type {string[]} */
const violations = [];

for (const file of walk(srcDir)) {
  const isCss = extname(file) === '.css';
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    const lineNo = i + 1;
    if (isCss) {
      if (CSS_PROPERTY_RE.test(line)) {
        violations.push(`${file}:${lineNo}: ${line.trim()}`);
      }
      return;
    }
    for (const match of line.matchAll(CLASS_ATTR_RE)) {
      const classes = match[2];
      if (TAILWIND_CLASS_RE.test(classes)) {
        violations.push(`${file}:${lineNo}: ${line.trim()}`);
      }
    }
  });
}

if (violations.length > 0) {
  console.error('RTL lint failed: physical-direction classes/properties found (use logical equivalents instead):\n');
  for (const v of violations) console.error(v);
  process.exit(1);
} else {
  console.log('RTL lint passed: no physical-direction classes or CSS properties found.');
  process.exit(0);
}
