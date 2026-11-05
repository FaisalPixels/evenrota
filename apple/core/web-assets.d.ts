/**
 * Vite-provided modules for the core's typecheck only (plan 207). The web's
 * `pdfjsBrowser.ts` enters the core program through `pdf.ts`'s lazy import;
 * esbuild, not Vite, builds the core, and the branch that loads this adapter
 * never runs there (the core always injects its own pdf.js). These
 * declarations describe the Vite spellings so `tsc -p apple/core` stays
 * green; they change no runtime behaviour.
 */
declare module 'pdfjs-dist/build/pdf.worker.min.mjs?url' {
  const url: string;
  export default url;
}

declare module '*.ttf?inline' {
  const font: string;
  export default font;
}

interface ImportMeta {
  readonly env: { readonly BASE_URL: string };
}
