/**
 * Repairs `.xlsx` workbooks whose sheets list duplicate or overlapping merge
 * ranges — ExcelJS throws `Cannot merge already merged cells` on those, and
 * files edited by hand in Excel often look like this (plan 017 F1).
 *
 * Runs in the browser and in Node (the privacy tool reuses it on the owner's
 * real files): the ZIP is opened with JSZip and each worksheet XML is parsed
 * with a portable DOMParser/XMLSerializer pair. Never writes a cleaned copy
 * anywhere.
 */
import type { Document } from '@xmldom/xmldom';

/** An inclusive cell rectangle in 1-based sheet coordinates. */
interface Rect {
  c1: number;
  r1: number;
  c2: number;
  r2: number;
}

function columnIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

function parseRect(ref: string): Rect | null {
  const m = /^([A-Za-z]+)(\d+)(?::([A-Za-z]+)(\d+))?$/.exec(ref.trim());
  if (!m) return null;
  const c1 = columnIndex(m[1]!);
  const r1 = Number(m[2]!);
  const c2 = m[3] ? columnIndex(m[3]!) : c1;
  const r2 = m[4] ? Number(m[4]!) : r1;
  return { c1: Math.min(c1, c2), r1: Math.min(r1, r2), c2: Math.max(c1, c2), r2: Math.max(r1, r2) };
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.c1 <= b.c2 && a.c2 >= b.c1 && a.r1 <= b.r2 && a.r2 >= b.r1;
}

export async function repairXlsxMerges(data: ArrayBuffer): Promise<ArrayBuffer> {
  // Static imports are deliberately avoided: like ExcelJS, JSZip and
  // @xmldom/xmldom must load only through this lazy XLSX path so they never
  // reach the main bundle (plan 017 F1; gate d proves the split).
  const { default: JSZip } = await import('jszip');
  const { DOMParser, XMLSerializer } = await import('@xmldom/xmldom');

  const parser = new DOMParser({
    // Errors must throw with a fixed message: no worksheet XML in the log.
    onError: (level) => {
      if (level !== 'warning') throw new Error(`Invalid worksheet XML (${level}).`);
    },
  });
  const serializer = new XMLSerializer();

  // An exact view of the given bytes: a Node Buffer may own more memory than
  // its byte range, and JSZip would read all of it.
  const zip = await JSZip.loadAsync(new Uint8Array(data));

  const sheetPaths = Object.keys(zip.files).filter((path) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(path));
  let changed = false;
  for (const path of sheetPaths) {
    const entry = zip.file(path);
    if (!entry) continue;
    const xml = await entry.async('string');
    const declaration = /^\s*<\?xml[^?]*\?>/.exec(xml)?.[0] ?? '';

    let document: Document;
    try {
      document = parser.parseFromString(xml, 'application/xml');
    } catch {
      // Never log or rethrow the source XML.
      throw new Error('Invalid worksheet XML.');
    }

    const containers = Array.from(document.getElementsByTagName('mergeCells'));
    if (containers.length === 0) continue;

    // Collect every merge reference in document order.
    const refs: string[] = [];
    let duplicate = false;
    for (const container of containers) {
      for (const node of Array.from(container.getElementsByTagName('mergeCell'))) {
        const ref = node.getAttribute('ref') ?? '';
        if (refs.includes(ref)) duplicate = true;
        else if (ref) refs.push(ref);
      }
    }

    // Group overlapping references; a group with more than one member loses
    // all of its merges. Unparseable refs cannot be tested, so they go too.
    const rects = new Map<string, Rect | null>(refs.map((ref) => [ref, parseRect(ref)]));
    const parent = new Map<string, string>(refs.map((ref) => [ref, ref]));
    const find = (ref: string): string => {
      let root = ref;
      while (parent.get(root) !== root) root = parent.get(root)!;
      return root;
    };
    for (let i = 0; i < refs.length; i++) {
      for (let j = i + 1; j < refs.length; j++) {
        const a = rects.get(refs[i]!);
        const b = rects.get(refs[j]!);
        if (a && b && overlaps(a, b)) parent.set(find(refs[i]!), find(refs[j]!));
      }
    }
    const groupSize = new Map<string, number>();
    for (const ref of refs) {
      const root = rects.get(ref) ? find(ref) : '';
      groupSize.set(root, (groupSize.get(root) ?? 0) + 1);
    }
    const kept = refs.filter((ref) => {
      const rect = rects.get(ref);
      return rect !== undefined && rect !== null && (groupSize.get(find(ref)) ?? 1) === 1;
    });
    if (kept.length !== refs.length || duplicate) changed = true;

    // Rewrite the first container with the survivors; drop the others.
    const [first, ...rest] = containers;
    for (const container of rest) container.parentNode?.removeChild(container);
    const container = first!;
    while (container.firstChild) container.removeChild(container.firstChild);
    if (kept.length === 0) {
      container.parentNode?.removeChild(container);
    } else {
      container.setAttribute('count', String(kept.length));
      for (const ref of kept) {
        const node = document.createElement('mergeCell');
        node.setAttribute('ref', ref);
        container.appendChild(node);
      }
    }

    const serialised = serializer.serializeToString(document);
    const output = declaration && !serialised.startsWith('<?xml') ? `${declaration}${serialised}` : serialised;
    if (output !== xml) {
      zip.file(path, output);
      changed = true;
    }
  }

  if (!changed) return data;
  return (await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' })) as ArrayBuffer;
}
