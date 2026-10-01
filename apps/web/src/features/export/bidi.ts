/**
 * Visual word order for PDF text (finding 8). pdfmake 0.3 has no
 * right-to-left support: it shapes each word (so an Arabic word's letters
 * join and run right to left correctly) but lays the words out left to
 * right in logical order, so "محمد علي" prints as "علي محمد" to a reader.
 * This helper hands pdfmake the words of every right-to-left run in visual
 * order instead, inside a left-to-right line:
 * - a run of Arabic (or Hebrew) words is reversed word by word, so it reads
 *   correctly right to left;
 * - a number following those words belongs to the run (its digits keep
 *   their order), and punctuation between two of them stays inside it;
 * - Latin words, and numbers or punctuation before or after the run, keep
 *   their logical order; the spacing between words is kept.
 * It is a small, word-level stand-in for the Unicode bidi algorithm — no
 * bracket mirroring, no right-to-left paragraph — enough for names,
 * headings and titles.
 */

/** A letter of a right-to-left script. */
const RTL_LETTER = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;
const LETTER = /\p{L}/u;
const DIGIT = /\p{Nd}/u;

type WordKind = 'rtl' | 'ltr' | 'number' | 'neutral';

/** A word's direction from its first letter; a word without letters is a number or neutral punctuation. */
function kindOf(word: string): WordKind {
  for (const char of word) {
    if (LETTER.test(char)) return RTL_LETTER.test(char) ? 'rtl' : 'ltr';
  }
  return DIGIT.test(word) ? 'number' : 'neutral';
}

export function visualOrder(text: string): string {
  if (!RTL_LETTER.test(text)) return text;
  // Words at even indices (possibly ''), the whitespace between them at odd ones.
  const tokens = text.split(/(\s+)/);
  const out: string[] = [];
  let index = 0;
  while (index < tokens.length) {
    if (index % 2 === 1 || kindOf(tokens[index]!) !== 'rtl') {
      out.push(tokens[index]!);
      index += 1;
      continue;
    }
    // The run: from this Arabic word to the last word that still belongs to it.
    let last = index;
    let next = index + 2;
    while (next < tokens.length && tokens[next] !== '') {
      const kind = kindOf(tokens[next]!);
      if (kind === 'rtl' || kind === 'number') {
        last = next;
        next += 2;
        continue;
      }
      if (kind === 'neutral') {
        // Punctuation joins the run only when another Arabic word follows it.
        let ahead = next + 2;
        while (ahead < tokens.length && tokens[ahead] !== '' && kindOf(tokens[ahead]!) === 'neutral') ahead += 2;
        if (ahead < tokens.length && tokens[ahead] !== '' && kindOf(tokens[ahead]!) === 'rtl') {
          last = ahead;
          next = ahead + 2;
          continue;
        }
      }
      break;
    }
    out.push(...tokens.slice(index, last + 1).reverse());
    index = last + 1;
  }
  return out.join('');
}

/**
 * The visual-order text as separate word and space pieces, for pdfmake.
 * pdfmake keeps a word's trailing space inside the word, and the font
 * engine turns an Arabic word round together with that space — the gap
 * would land beside the run instead of between its words. Passed as
 * separate inline pieces, each space stays between its two words.
 */
export function visualPieces(text: string): string[] {
  return visualOrder(text)
    .split(/(\s+)/)
    .filter((piece) => piece !== '');
}

/** Whether the text holds a right-to-left letter at all. */
export function hasRtl(text: string): boolean {
  return RTL_LETTER.test(text);
}
