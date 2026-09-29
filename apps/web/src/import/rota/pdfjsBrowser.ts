/**
 * Browser-only PDF.js setup (plan 008). Imported lazily — a top-level import
 * would put the ~400 kB library into the main bundle every visitor pays for.
 *
 * §2: no runtime network or CDN. The worker is a bundled asset (`?url`), and
 * binary assets are served by the factory below from this app origin. The
 * worker itself must not fetch (`useWorkerFetch: false`), or it would fetch
 * `standardFontDataUrl` file names directly and miss the substitution.
 */
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/** App-origin static assets: the four BSD FoxitSans faces (see checksums.txt). */
const FONT_BASE = `${import.meta.env.BASE_URL}pdf-fonts/`;

/**
 * pdf.js requests the four LiberationSans FILENAMES for non-embedded
 * sans-serif fonts. The map serves the BSD FoxitSans bytes instead — same
 * policy as 017's Node extractor; no GPL Liberation bytes ship.
 */
const FONT_BY_REQUEST: Record<string, string> = {
  'LiberationSans-Regular.ttf': `${FONT_BASE}FoxitSans.pfb`,
  'LiberationSans-Bold.ttf': `${FONT_BASE}FoxitSansBold.pfb`,
  'LiberationSans-Italic.ttf': `${FONT_BASE}FoxitSansItalic.pfb`,
  'LiberationSans-BoldItalic.ttf': `${FONT_BASE}FoxitSansBoldItalic.pfb`,
};

/**
 * Drop-in for DOMBinaryDataFactory (same constructor and `fetch` shape as
 * pdf.js's BaseBinaryDataFactory). Everything outside the mapped standard
 * fonts rejects: no cMap/wasm URL, no remote fetch, ever.
 */
class LocalFontDataFactory {
  // eslint-disable-next-line @typescript-eslint/no-useless-constructor
  constructor(_options: { cMapUrl?: string | null; standardFontDataUrl?: string | null; wasmUrl?: string | null }) {}

  async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    const asset = kind === 'standardFontDataUrl' ? FONT_BY_REQUEST[filename] : undefined;
    if (!asset) throw new Error(`Ensure that the \`${kind}\` API parameter is provided.`);
    const response = await fetch(asset);
    if (!response.ok) throw new Error(`Unable to load font data at: ${asset}`);
    return new Uint8Array(await response.arrayBuffer());
  }
}

/** The configured pdf.js module; the worker URL is set as a side effect above. */
export function getPdfjs(): typeof pdfjs {
  return pdfjs;
}

/** getDocument options every browser read uses: app-local worker and fonts. */
export function browserDocumentOptions(): Parameters<typeof pdfjs.getDocument>[0] {
  return {
    useWorkerFetch: false,
    useSystemFonts: false,
    BinaryDataFactory: LocalFontDataFactory,
  };
}
