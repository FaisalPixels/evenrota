/**
 * Text widths in the vendored Droid Naskh+Serif faces, for laying the PDF
 * out before pdfmake renders it (the one-page month needs every name on
 * one line). The tables are the faces' advance widths for U+0020–U+007E in
 * 1/1000 em, read once from fonts/DroidNaskhSerif-{Regular,Bold}.ttf with
 * fontkit (unitsPerEm 2048). Anything else is estimated generously, so a
 * name is, if anything, shrunk slightly more than it needs.
 */

// prettier-ignore
const REGULAR = [260,333,408,559,559,896,742,220,346,346,500,559,250,310,286,288,559,559,559,559,559,559,559,559,559,559,287,250,559,559,559,500,921,705,654,614,727,623,590,714,793,367,357,700,623,938,763,742,604,742,656,544,613,717,675,1047,660,625,592,359,288,360,559,459,577,563,614,492,614,535,369,538,635,320,300,585,310,945,645,577,614,614,471,451,352,635,579,862,578,565,511,428,559,428,561];
// prettier-ignore
const BOLD = [260,382,508,559,559,906,801,290,400,400,502,559,294,310,304,288,559,559,559,559,559,559,559,559,559,559,304,294,559,559,559,550,921,753,672,668,767,653,621,769,819,401,368,734,654,952,788,787,638,787,707,586,653,747,698,1067,732,693,666,414,288,414,559,459,577,599,649,527,649,571,407,560,667,352,345,636,352,986,667,613,645,648,523,488,405,667,606,856,646,579,529,442,559,442,561];

/**
 * Arabic letters, per letter: shaped words in these faces measure about
 * 490–590 per letter (isolated forms are wider, joined forms narrower).
 */
const ARABIC = 650;
/** Arabic-Indic digits are narrower than this; other scripts and symbols are guessed wide. */
const OTHER = 700;
/** "…" in both faces. */
export const ELLIPSIS = '…';
const ELLIPSIS_WIDTH = 1000;

function charWidth(char: string, table: number[]): number {
  const code = char.codePointAt(0)!;
  if (code >= 0x20 && code <= 0x7e) return table[code - 0x20]!;
  if (char === ELLIPSIS) return ELLIPSIS_WIDTH;
  if (code >= 0x0600 && code <= 0x06ff) return /\p{L}/u.test(char) ? ARABIC : code >= 0x064b && code <= 0x065f ? 0 : OTHER;
  return OTHER;
}

/** The width in points of `text` at `fontSize` in the regular or bold face. */
export function textWidth(text: string, fontSize: number, bold = false): number {
  const table = bold ? BOLD : REGULAR;
  let units = 0;
  for (const char of text) units += charWidth(char, table);
  return (units / 1000) * fontSize;
}
