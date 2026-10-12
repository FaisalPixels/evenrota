/** Reviewed name-grid codec. Raw parser cells stay strings; no automatic list inference. */
import { isMarkerCell } from '../names';
export type CellNameMode = 'single' | 'list';
export const hasListSeparator = (raw: string | null | undefined): boolean => !!raw && / \/ |[\r\n]/.test(raw);
export function cellTokens(raw: string | null | undefined, mode: CellNameMode = 'single'): string[] {
  if (!raw) return [];
  return (mode === 'list' ? raw.split(/ \/ |\r?\n|\r/) : [raw]).map(s => s.trim()).filter(Boolean);
}
/** Markers are omitted individually, suspect fragments and duplicate tokens remain review evidence. */
export function cellNames(raw: string | null | undefined, mode: CellNameMode = 'single'): string[] {
  return cellTokens(raw, mode).filter(s => !isMarkerCell(s));
}
