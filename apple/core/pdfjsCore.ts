/**
 * pdf.js inside the Evenrota core (plan 207 step 1, R1). The web reads text
 * PDFs with pdfjs-dist through apps/web/src/import/rota/pdfjsBrowser.ts; the
 * core configures the same library version the same way, so the parsed
 * results are identical by construction (ADR 0002). Two differences from the
 * browser adapter, both because the core is esbuild, not Vite:
 *   - the worker script is served by CoreSchemeHandler under the app scheme,
 *     not a bundled `?url` asset;
 *   - the font base is the same app-scheme URL, not `import.meta.env`.
 */
import './streamAsyncIterator';
import * as pdfjs from 'pdfjs-dist';
import type { PdfjsModule } from '../../apps/web/src/import/rota/pdf';

pdfjs.GlobalWorkerOptions.workerSrc = 'evenrota-core://core/pdf.worker.min.mjs';

/** App-scheme static assets: the four BSD FoxitSans faces (see checksums.txt). */
const FONT_BASE = 'evenrota-core://core/pdf-fonts/';

/**
 * pdf.js requests the four LiberationSans FILENAMES for non-embedded
 * sans-serif fonts. The map serves the BSD FoxitSans bytes instead — same
 * policy as the web's adapter; no GPL Liberation bytes ship.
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

/**
 * The configured pdf.js module; the worker URL is set as a side effect
 * above. The web's `readRotaPdf` applies document options only to its own
 * browser adapter, never to an injected module — so this wrapper carries the
 * core's options (app-local worker and fonts, exactly the browser's) into
 * every getDocument call. Everything else is the library itself.
 */
export function corePdfjs(): PdfjsModule {
  const lib = pdfjs as unknown as PdfjsModule;
  const getDocument = lib.getDocument.bind(lib);
  const wrapped = (...args: Parameters<PdfjsModule['getDocument']>): ReturnType<PdfjsModule['getDocument']> =>
    getDocument({ ...coreDocumentOptions(), ...args[0] });
  return new Proxy(lib, {
    get(target, property, receiver) {
      if (property === 'getDocument') return wrapped;
      return Reflect.get(target, property, receiver);
    },
  });
}

/** getDocument options every core read uses: app-local worker and fonts. */
export function coreDocumentOptions(): Parameters<typeof pdfjs.getDocument>[0] {
  return {
    useWorkerFetch: false,
    useSystemFonts: false,
    BinaryDataFactory: LocalFontDataFactory,
  };
}
