/**
 * Turns PDF.js text items into the rota grid the shared parser reads
 * (plan 008). The parser stays untouched: this rebuilds the same rectangular
 * shape the Excel reader produces, with one difference — rows are
 * date-anchored logical rows, not one row per text baseline. Real exports
 * draw a row's names a few points below its date (the May file's last day
 * sits 4 pt low), so a naive same-y grouping loses whole rows.
 *
 * Geometry measured on the department's real May 2026 export:
 * - every table column is centre-aligned, so cells are assigned to columns
 *   by their centre x (a cell's left edge drifts with its text length);
 * - the header is three lines ("Assitant" above, "Consultant" below the
 *   Date/Day line — together one merged cell);
 * - whitespace-only items are Excel merge artifacts, not cells;
 * - the contact/Units tables sit right of the main table and share its row
 *   pitch; a slash-ending cell continues on the next line;
 * - signature name/title pairs trail below the tables after a blank gap.
 *
 * A month table can run onto further pages. A page without its own header
 * continues the previous page's table: its rows are placed in that page's
 * columns by x-position, and the reader appends them to the same table.
 */
import { looksLikeDateCell } from './parse';

export interface TextItem {
  text: string;
  /** Page-top coordinates: x from the left edge, y from the top edge. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Same line when y differs by at most this fraction of the median height. */
const LINE_TOLERANCE = 0.35;
/** Neighbours closer than this fraction of the median height are one cell. */
const MERGE_GAP = 0.9;
/** Header band: lines within this many median heights of the Date line. */
const BAND_HEIGHTS = 1.6;
/**
 * Main-table text joins the date row whose vertical centre is nearest; the
 * legacy minimum reach preserves bottom/top-aligned wrapped count-one names.
 */
const ROW_REACH = 2.5;
/** Side columns split when centre gaps exceed this many median heights. */
const SIDE_COLUMN_GAP = 3;
/** A slash-continuation may come this many median heights below. */
const CONTINUATION_HEIGHTS = 1.6;
/** The side region begins this many median heights left of the first NAME header. */
const SIDE_BOUNDARY_HEIGHTS = 3;
/** A blank gap taller than this fraction of the row pitch starts the signature region. */
const SIGNATURE_GAP = 1.5;
/** Cells wider than this many median heights are merged labels; they join columns, never seed them. */
const WIDE_SEED_HEIGHTS = 5;

interface Cell {
  text: string;
  x0: number;
  x1: number;
  centre: number;
  /** The item's own y, not the line's: row ownership uses it. */
  y: number;
  /** The item's height; with y it gives the vertical centre rows are matched on. */
  h: number;
}

interface Line {
  y: number;
  cells: Cell[];
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * A page's table geometry, handed to the next page: a page without its own
 * header continues this table, its text placed into these columns by
 * x-position.
 */
export interface GridLayout {
  /** Main-table column centres, left to right (Date, Day, Slots …). */
  columns: number[];
  /** Cells centred at or right of this x belong to the side tables. */
  sideBound: number;
  /** Side-table column centres, left to right. */
  sideColumns: number[];
  /** Date-row pitch, retained for a continuation page with only one date. */
  rowPitch?: number;
}

export interface PageGrid {
  /** The header row first (own-header pages only), then one row per line. */
  grid: string[][];
  top: string[];
  bottom: string[];
  /** The page has its own Date/Day header row. */
  hasHeader: boolean;
  /** The layout this page's table used (its own, or the continued one); null when the page has no table. */
  layout: GridLayout | null;
  /**
   * Text cells that landed nowhere: not in the header, a date row, a side
   * table, the top lines or the signatures. The reader warns about them.
   */
  unplaced: number;
}

/**
 * Turns one page's text items into grid rows. With its own Date/Day header
 * the page starts a table; without one, `previous` (the last page's layout)
 * makes it a continuation of that table — its rows use the same columns and
 * carry no header row. A page with neither has no table.
 */
export function itemsToGrid(items: TextItem[], pageWidth: number, previous?: GridLayout): PageGrid {
  // Whitespace-only items are Excel merge artifacts with huge widths; they
  // would fuse unrelated cells. Real text never is whitespace-only.
  const textItems = items.filter((item) => item.text.trim() !== '');
  if (textItems.length === 0) return { grid: [], top: [], bottom: [], hasHeader: false, layout: null, unplaced: 0 };
  const h = median(textItems.map((item) => item.height));

  // 1. Lines and cells.
  const lines: Line[] = [];
  for (const item of [...textItems].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const line = lines.at(-1);
    if (!line || item.y - line.y > LINE_TOLERANCE * h) lines.push({ y: item.y, cells: [] });
    const x1 = item.x + item.width;
    lines.at(-1)!.cells.push({ text: item.text.trim(), x0: item.x, x1, centre: (item.x + x1) / 2, y: item.y, h: item.height });
  }
  for (const line of lines) {
    const merged: Cell[] = [];
    for (const cell of line.cells.sort((a, b) => a.x0 - b.x0)) {
      const prev = merged.at(-1);
      if (prev && cell.x0 - prev.x1 < MERGE_GAP * h) {
        prev.text = `${prev.text} ${cell.text}`;
        prev.x1 = Math.max(prev.x1, cell.x1);
        prev.centre = (prev.x0 + prev.x1) / 2;
        prev.h = Math.max(prev.h, cell.h);
      } else {
        merged.push({ ...cell });
      }
    }
    line.cells = merged;
  }

  // 2. Header line and regions — the page's own, or the continued layout.
  const headerIndex = lines.findIndex((line) => {
    const dateCell = line.cells.find((cell) => /^date$/i.test(cell.text));
    return dateCell !== undefined && line.cells.slice(line.cells.indexOf(dateCell) + 1).some((cell) => /^day$/i.test(cell.text));
  });
  const cellCount = lines.reduce((sum, line) => sum + line.cells.length, 0);
  if (headerIndex === -1 && !previous) return { grid: [], top: [], bottom: [], hasHeader: false, layout: null, unplaced: cellCount };
  const headerLine = headerIndex === -1 ? undefined : lines[headerIndex]!;
  // A continuation page has no header: every line is table content.
  const yH = headerLine ? headerLine.y : -Infinity;

  // The first NAME header in the band marks where the side tables begin; the
  // boundary sits a few heights to its left, inside the gap after the main
  // table (main data centres end ~46 pt short of the first side column).
  let sideBound = previous?.sideBound ?? pageWidth;
  if (headerLine) {
    const firstNameCentre = Math.min(
      ...lines
        .filter((line) => Math.abs(line.y - yH) <= 2 * h)
        .flatMap((line) => line.cells.filter((cell) => /^name$/i.test(cell.text)).map((cell) => cell.centre)),
    );
    sideBound = Number.isFinite(firstNameCentre) ? firstNameCentre - SIDE_BOUNDARY_HEIGHTS * h : pageWidth;
  }
  const isMain = (cell: Cell): boolean => cell.centre < sideBound;
  const isSide = (cell: Cell): boolean => cell.centre >= sideBound;

  // Header anchors: the main cells on the Date line, with band cells above
  // and below folded in — line above first. The fold matches by x-range: a
  // wrapped header fragment ("Assitant") overlaps no Date-line anchor and
  // becomes one, so "Assitant" + "Consultant" build their merged cell. A
  // continuation page takes the previous page's columns instead.
  interface Anchor {
    above: string;
    onLine: string;
    below: string;
    x0: number;
    x1: number;
    centre: number;
  }
  const anchors: Anchor[] = headerLine
    ? headerLine.cells.filter(isMain).map((cell) => ({ above: '', onLine: cell.text, below: '', x0: cell.x0, x1: cell.x1, centre: cell.centre }))
    : previous!.columns.map((centre) => ({ above: '', onLine: '', below: '', x0: centre, x1: centre, centre }));
  const foldBandLine = (line: Line, part: 'above' | 'below'): void => {
    for (const cell of line.cells.filter(isMain)) {
      const target = anchors.find((anchor) => cell.x0 < anchor.x1 && cell.x1 > anchor.x0);
      if (target) {
        target[part] = target[part] === '' ? cell.text : `${target[part]} ${cell.text}`;
      } else {
        anchors.push({ above: part === 'above' ? cell.text : '', onLine: '', below: part === 'below' ? cell.text : '', x0: cell.x0, x1: cell.x1, centre: cell.centre });
        anchors.sort((a, b) => a.x0 - b.x0);
      }
    }
  };
  const bandAboveLines = headerLine ? lines.filter((line) => line.y < yH && yH - line.y <= BAND_HEIGHTS * h) : [];
  const bandBelowLines = headerLine ? lines.filter((line) => line.y > yH && line.y - yH <= BAND_HEIGHTS * h) : [];
  bandAboveLines.forEach((line) => foldBandLine(line, 'above'));
  bandBelowLines.forEach((line) => foldBandLine(line, 'below'));
  const headerTexts = anchors.map((anchor) => [anchor.above, anchor.onLine, anchor.below].filter((text) => text !== '').join(' '));

  // The signature region trails the tables after a blank gap; its lines hold
  // side cells too, so it must be cut out before the side rows are built.
  // Grouping splits at gaps; only a trailing group with a "Dr" line counts.
  const candidateLines = lines.filter((line) => line.y > yH && line.cells.some((cell) => isMain(cell) || isSide(cell)));
  const pitch = median(
    candidateLines.slice(1).map((line, index) => line.y - candidateLines[index]!.y).filter((delta) => delta > 0),
  );
  const groups: Line[][] = [];
  for (const line of candidateLines) {
    const group = groups.at(-1);
    if (!group || line.y - group.at(-1)!.y > SIGNATURE_GAP * pitch) groups.push([line]);
    else group.push(line);
  }
  const lastGroup = groups.at(-1) ?? [];
  // A trailing group is signatures only when it names a "Dr" and carries no
  // date row of its own (a lone table line with a contact "Dr …" name must
  // stay a table row).
  const firstMainIsDate = (line: Line): boolean => {
    const first = line.cells.find(isMain);
    // Date-shaped, real or not: an impossible date still owns its row and
    // the parser drops that row with a warning.
    return first !== undefined && looksLikeDateCell(first.text);
  };
  const signatureLines =
    lastGroup.some((line) => line.cells.some((cell) => /^dr/i.test(cell.text))) && !lastGroup.some(firstMainIsDate)
      ? lastGroup
      : [];
  const signatureLineSet = new Set(signatureLines);
  const tableLines = candidateLines.filter((line) => !signatureLineSet.has(line));

  // 3. Date rows: date-anchored logical rows. Every main-table cell below
  // the header band joins the date row whose vertical centre is nearest:
  // a wrapped name's first line drawn above its (bottom-aligned) date, or
  // its second line below a top-aligned one, stays with that date, and the
  // names drawn ~4 pt below their date still land on it. Cells in one
  // column of one row join in reading order — one wrapped name.
  const anchorLines = tableLines.filter(firstMainIsDate);
  const vCentre = (cell: Cell): number => cell.y + cell.h / 2;
  const rowCentres = anchorLines.map((line) => vCentre(line.cells.find(isMain)!));
  const rowPitches = rowCentres.slice(1).map((centre, i) => centre - rowCentres[i]!).filter(delta => delta > 0);
  const rowPitch = rowPitches.length ? median(rowPitches) : previous?.rowPitch;
  // Interior ownership already ends at the midpoint between date centres.
  // Extend that geometry to the outside edges, retaining the old wrapped-name
  // allowance for tightly spaced legacy tables. Header-band and signature
  // removal still bound the table; prose beyond these edges is never a name.
  const firstReach = Math.max(ROW_REACH * h, (rowPitches[0] ?? rowPitch ?? 0) / 2);
  const lastReach = Math.max(ROW_REACH * h, (rowPitches.at(-1) ?? rowPitch ?? 0) / 2);
  const bandBelowSet = new Set(bandBelowLines);
  const mainCellsBelow = tableLines.filter((line) => !bandBelowSet.has(line)).flatMap((line) => line.cells.filter(isMain));
  /** The nearest date row by vertical centre, or -1 beyond the first or last row's reach. */
  const nearestRow = (cell: Cell): number => {
    const centre = vCentre(cell);
    let best = -1;
    let bestDist = Infinity;
    rowCentres.forEach((rowCentre, k) => {
      const dist = Math.abs(centre - rowCentre);
      if (dist < bestDist) {
        bestDist = dist;
        best = k;
      }
    });
    if (best === -1) return -1;
    if (centre < rowCentres[0]! - firstReach || centre > rowCentres.at(-1)! + lastReach) return -1;
    return best;
  };
  const nearestAnchor = (cell: Cell): number => {
    let best = 0;
    let bestDist = Infinity;
    anchors.forEach((anchor, index) => {
      const dist = Math.abs(cell.centre - anchor.centre);
      if (dist < bestDist) {
        bestDist = dist;
        best = index;
      }
    });
    return best;
  };
  const rowValues = anchorLines.map(() => anchors.map(() => ''));
  let unplaced = 0;
  for (const cell of [...mainCellsBelow].sort((a, b) => a.y - b.y || a.x0 - b.x0)) {
    const k = nearestRow(cell);
    if (k === -1) {
      // Main-table text no date row reaches: counted, never guessed at.
      unplaced += 1;
      continue;
    }
    const cols = rowValues[k]!;
    const col = nearestAnchor(cell);
    cols[col] = cols[col] === '' ? cell.text : `${cols[col]} ${cell.text}`;
  }
  const anchorIndexByLine = new Map<Line, number>();
  anchorLines.forEach((line, k) => anchorIndexByLine.set(line, k));

  // 4. Side region: columns from cell centres (the tables are centre-
  // aligned), then per-line rows with slash continuation. The header band's
  // side cells seed the columns so headers alone still form them; a
  // continuation page keeps the previous page's side columns.
  const sideByLine = [...bandAboveLines, ...(headerLine ? [headerLine] : []), ...tableLines]
    .map((line) => ({ line, cells: line.cells.filter(isSide).sort((a, b) => a.centre - b.centre) }))
    .filter((entry) => entry.cells.length > 0);
  const columnReps: number[] = [];
  if (headerLine || !previous) {
    for (const centre of sideByLine
      .flatMap((entry) => entry.cells.filter((cell) => cell.x1 - cell.x0 <= WIDE_SEED_HEIGHTS * h).map((cell) => cell.centre))
      .sort((a, b) => a - b)) {
      if (columnReps.length === 0 || centre - columnReps.at(-1)! > SIDE_COLUMN_GAP * h) columnReps.push(centre);
    }
  } else {
    columnReps.push(...previous.sideColumns);
  }
  const sideColumn = (cell: Cell): number => {
    let best = 0;
    let bestDist = Infinity;
    columnReps.forEach((rep, index) => {
      const dist = Math.abs(cell.centre - rep);
      if (dist < bestDist) {
        bestDist = dist;
        best = index;
      }
    });
    return best;
  };
  const sideRowsByLine = new Map<Line, string[]>();
  const openContinuations: { row: string[]; col: number; y: number }[] = [];
  for (const { line, cells } of sideByLine) {
    const row = columnReps.map(() => '');
    for (const cell of cells) {
      if (columnReps.length === 0) {
        // Side text with no side table to hold it (a continued page whose
        // first page had none).
        unplaced += 1;
        continue;
      }
      const col = sideColumn(cell);
      const open = openContinuations.find((entry) => entry.col === col);
      if (open && cell.y - open.y <= CONTINUATION_HEIGHTS * h) {
        // "Fawwaz /" with "Jumana" below it is one cell; the continuation is
        // removed from its own line.
        open.row[col] = `${open.row[col]} ${cell.text}`;
        if (cell.text.endsWith('/')) open.y = cell.y;
        else openContinuations.splice(openContinuations.indexOf(open), 1);
        continue;
      }
      const stale = openContinuations.findIndex((entry) => entry.col === col);
      if (stale !== -1) openContinuations.splice(stale, 1);
      row[col] = cell.text;
      if (cell.text.endsWith('/')) openContinuations.push({ row, col, y: cell.y });
    }
    sideRowsByLine.set(line, row);
  }

  // 5. Assemble. The header row carries the merged header texts plus the
  // side headers from the band above it (Excel keeps NAME/MOBILE on the
  // header row itself); band cells below keep their own row, like the
  // spreadsheet's section-label row. A continuation page has no header row.
  const grid: string[][] = [];
  if (headerLine) {
    const headerSide = columnReps.map(() => '');
    for (const line of [...bandAboveLines, headerLine]) {
      for (const cell of line.cells.filter(isSide)) {
        const col = sideColumn(cell);
        headerSide[col] = headerSide[col] === '' ? cell.text : `${headerSide[col]} ${cell.text}`;
      }
    }
    grid.push([...headerTexts, '', ...headerSide]);
  }
  for (const line of tableLines) {
    if (line.y <= yH) continue; // top matter, band above, the header line itself
    const k = anchorIndexByLine.get(line);
    const side = sideRowsByLine.get(line) ?? [];
    if (k === undefined && side.every((text) => text === '')) continue; // bare header fragments
    grid.push([...(k === undefined ? anchors.map(() => '') : rowValues[k]!), '', ...side]);
  }

  // 6. Top and bottom. Prose above the band goes to `top` cell by cell (the
  // Excel reader feeds the parser cells, not joined line texts, so the
  // revision line next to the organisation line must stay separate). In the
  // signature region each "Dr" line emits together with its own title line
  // so the parser pairs them.
  const top: string[] = [];
  for (const line of lines) {
    if (line.y >= yH - BAND_HEIGHTS * h) break;
    for (const cell of line.cells) top.push(cell.text);
  }
  const bottomCells = signatureLines
    .flatMap((line) => line.cells)
    .sort((a, b) => a.y - b.y || a.x0 - b.x0);
  const consumed = new Set<Cell>();
  const bottom: string[] = [];
  for (const cell of bottomCells) {
    if (consumed.has(cell)) continue;
    bottom.push(cell.text);
    if (/^dr/i.test(cell.text)) {
      const title = bottomCells
        .filter((candidate) => candidate !== cell && !consumed.has(candidate) && candidate.y > cell.y)
        .sort((a, b) => Math.abs(a.centre - cell.centre) - Math.abs(b.centre - cell.centre))[0];
      if (title) {
        bottom.push(title.text);
        consumed.add(title);
      }
    }
  }

  return {
    grid,
    top,
    bottom,
    hasHeader: headerLine !== undefined,
    layout: { columns: anchors.map((anchor) => anchor.centre), sideBound, sideColumns: columnReps, ...(rowPitch === undefined ? {} : { rowPitch }) },
    unplaced,
  };
}
