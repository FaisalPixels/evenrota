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
 *
 * In .ts/.tsx files every string literal is checked ('…', "…" and template
 * literals), not only className=/class= attributes: this codebase also keeps
 * class names in lookup objects (ui/Button.tsx VARIANT_CLASSES and friends).
 * A literal is reported when any whitespace-separated token matches the
 * physical-class pattern as a whole token, after stripping Tailwind variant
 * prefixes (hover:ml-2 counts as ml-2). Comments and the i18n text catalogue
 * (src/i18n/**) are skipped, so prose never trips the lint.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const srcDir = join(here, '..', 'src');

// The physical-direction class pattern, matched as a whole token against
// string-literal tokens (after Tailwind variant prefixes are stripped).
const CLASS_PATTERN =
  '-?(?:ml|mr|pl|pr|left|right)-[\\w[\\]./-]+|text-(?:left|right)|border-(?:l|r)(?:-\\w+)?|rounded-(?:l|r)(?:-\\w+)?';
const PHYSICAL_TOKEN_RE = new RegExp(`^(?:${CLASS_PATTERN})$`);
const CSS_PROPERTY_RE = /margin-(left|right)|padding-(left|right)|\b(left|right):/;

// Words after which a `/` starts a regular expression rather than division.
const REGEX_KEYWORDS = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'case', 'do', 'else', 'yield', 'await', 'throw',
]);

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

/**
 * Extracts every string literal from TypeScript/JavaScript source as
 * { line, value }: the literal's contents and the line it starts on.
 * Comments are skipped. Regular-expression literals are skipped best-effort:
 * a `/` that never closes on its line is treated as division. Template
 * interpolation (${ … }) is code, not literal text: strings inside it are
 * found separately. Escaped quotes (\' \" \` \\) do not close a literal.
 * @param {string} code
 * @returns {{ line: number, value: string }[]}
 */
function extractStringLiterals(code) {
  const literals = [];
  let line = 1;
  let i = 0;
  const n = code.length;
  // Open template literals, innermost last; each collects the literal text
  // seen so far (interpolation splits it into chunks, concatenated back).
  /** @type {{ line: number, value: string }[]} */
  const templates = [];
  let mode = 'code'; // 'code' | 'single' | 'double' | 'template'
  let stringLine = 1; // line where the open '…' or "…" literal started
  let braceDepth = 0; // { } nesting inside a template interpolation
  let lastChar = ''; // last significant code character, for / regex-vs-division
  let lastWord = ''; // last identifier in code

  /** @param {{ line: number, value: string }} tmpl */
  function flushTemplate(tmpl) {
    if (tmpl.value.trim()) literals.push(tmpl);
  }

  while (i < n) {
    const ch = code[i];
    if (ch === '\n') {
      line++;
      i++;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i++;
      continue;
    }

    if (mode === 'single' || mode === 'double') {
      const quote = mode === 'single' ? "'" : '"';
      let value = '';
      while (i < n && code[i] !== quote && code[i] !== '\n') {
        if (code[i] === '\\') {
          value += code.slice(i, i + 2);
          i += 2;
          continue;
        }
        value += code[i];
        i++;
      }
      if (code[i] === quote) i++; // an unclosed literal leaves the newline for the main loop
      if (value.trim()) literals.push({ line: stringLine, value });
      mode = 'code';
      lastChar = quote;
      lastWord = '';
      continue;
    }

    if (mode === 'template') {
      const tmpl = templates[templates.length - 1];
      if (ch === '\\') {
        tmpl.value += code.slice(i, i + 2);
        i += 2;
        continue;
      }
      if (ch === '`') {
        templates.pop();
        flushTemplate(tmpl);
        mode = 'code';
        lastChar = '`';
        lastWord = '';
        i++;
        continue;
      }
      if (ch === '$' && code[i + 1] === '{') {
        flushTemplate(tmpl);
        tmpl.value = '';
        braceDepth = 0;
        mode = 'code';
        lastChar = '{';
        lastWord = '';
        i += 2;
        continue;
      }
      tmpl.value += ch;
      i++;
      continue;
    }

    // mode === 'code'
    if (ch === '/' && code[i + 1] === '/') {
      while (i < n && code[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && code[i + 1] === '*') {
      i += 2;
      while (i < n && !(code[i] === '*' && code[i + 1] === '/')) {
        if (code[i] === '\n') line++;
        i++;
      }
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"') {
      stringLine = line;
      mode = ch === "'" ? 'single' : 'double';
      i++;
      continue;
    }
    if (ch === '`') {
      templates.push({ line, value: '' });
      mode = 'template';
      i++;
      continue;
    }
    if (ch === '/') {
      const isRegex =
        lastChar === '' ||
        '([{,;=:?!&|+-*%^<>~'.includes(lastChar) ||
        (/[\w$]/.test(lastChar) && REGEX_KEYWORDS.has(lastWord));
      if (isRegex) {
        let j = i + 1;
        let inClass = false;
        while (j < n && code[j] !== '\n') {
          if (code[j] === '\\') {
            j += 2;
            continue;
          }
          if (code[j] === '[') inClass = true;
          else if (code[j] === ']') inClass = false;
          else if (code[j] === '/' && !inClass) break;
          j++;
        }
        if (j < n && code[j] === '/') {
          i = j + 1;
          lastChar = '/';
          lastWord = '';
          continue;
        }
      }
      lastChar = '/';
      lastWord = '';
      i++;
      continue;
    }
    if (ch === '{') {
      braceDepth++;
      lastChar = '{';
      lastWord = '';
      i++;
      continue;
    }
    if (ch === '}') {
      if (braceDepth === 0 && templates.length > 0) {
        // End of a template interpolation: back into the template literal.
        mode = 'template';
        i++;
        continue;
      }
      braceDepth--;
      lastChar = '}';
      lastWord = '';
      i++;
      continue;
    }
    if (/[\w$]/.test(ch)) {
      let word = '';
      while (i < n && /[\w$]/.test(code[i])) {
        word += code[i];
        i++;
      }
      lastWord = word;
      lastChar = word[word.length - 1];
      continue;
    }
    lastChar = ch;
    lastWord = '';
    i++;
  }

  // Unterminated template at EOF: keep what it holds.
  for (const tmpl of templates) flushTemplate(tmpl);
  return literals;
}

/**
 * True when the whitespace-separated token names a physical-direction class,
 * counting after Tailwind variant prefixes are stripped (hover:ml-2 → ml-2).
 * @param {string} token
 */
function isPhysicalClass(token) {
  return PHYSICAL_TOKEN_RE.test(token.split(':').pop() ?? '');
}

/** @type {string[]} */
const violations = [];

for (const file of walk(srcDir)) {
  if (relative(srcDir, file).split(sep)[0] === 'i18n') continue; // prose, not classes
  const isCss = extname(file) === '.css';
  const source = readFileSync(file, 'utf8');
  if (isCss) {
    source.split('\n').forEach((lineText, i) => {
      if (CSS_PROPERTY_RE.test(lineText)) violations.push(`${file}:${i + 1}: ${lineText.trim()}`);
    });
    continue;
  }
  for (const literal of extractStringLiterals(source)) {
    if (literal.value.split(/\s+/).some(isPhysicalClass)) {
      violations.push(`${file}:${literal.line}: ${literal.value.trim()}`);
    }
  }
}

if (violations.length > 0) {
  console.error('RTL lint failed: physical-direction classes/properties found (use logical equivalents instead):\n');
  for (const v of violations) console.error(v);
  process.exit(1);
} else {
  console.log('RTL lint passed: no physical-direction classes or CSS properties found.');
  process.exit(0);
}
