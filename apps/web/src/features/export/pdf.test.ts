import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { TDocumentDefinitions } from 'pdfmake/interfaces';
import { emptyMonth } from '../../state/factory';
import { buildExportModel } from './model';
import { BODY_FONT_SIZE, FONT_FAMILY, MIN_FONT_SIZE, buildPdfDefinition, tableFontSize } from './pdf';
import { department } from './test-fixtures';
import { PRODUCT_NAME } from '../../brand';
import { PDF_FILLS } from '../../styles/tokens.generated';

/** A narrowed view of the definition's table nodes, for structural assertions. */
interface TableNode {
  text?: string;
  bold?: boolean;
  fill?: string;
  stack?: { text?: string }[];
  table?: {
    body: TableNode[][];
    widths?: unknown[];
  };
  fontSize?: number;
  alignment?: string;
  watermark?: { text: string; font: string };
}

const content = (def: TDocumentDefinitions): TableNode[] => def.content as TableNode[];

describe('tableFontSize', () => {
  it('keeps 7 pt up to six Slots and drops to the 6 pt minimum beyond', () => {
    expect(tableFontSize(6)).toBe(BODY_FONT_SIZE);
    expect(tableFontSize(7)).toBe(MIN_FONT_SIZE);
    expect(tableFontSize(8)).toBe(MIN_FONT_SIZE);
  });
});

describe('buildPdfDefinition', () => {
  it('is A4 landscape with the Droid font as the default', () => {
    const def = buildPdfDefinition(buildExportModel(department(), '2026-05'));
    expect(def.pageSize).toBe('A4');
    expect(def.pageOrientation).toBe('landscape');
    expect(def.defaultStyle!.font).toBe(FONT_FAMILY);
    // Header, body (month table + contact rail), units, signatures.
    expect(def.content).toHaveLength(4);
  });

  it('carries the revision label and calendar date, and the three title lines', () => {
    const def = buildPdfDefinition(buildExportModel(department(), '2026-05'));
    const header = content(def)[0]!;
    const cells = header.table!.body![0]!;
    const revision = cells[0]!.stack!;
    expect(revision.map((line) => line.text)).toEqual(['1st revise', '04/05/2026']);
    const centre = cells[1]!.stack!.map((line) => line.text);
    expect(centre).toEqual(['TEST HEALTH NETWORK', 'GENERAL SURGERY ROTA', 'MAY 2026']);
    expect(cells[1]!.alignment).toBe('center');
  });

  it('builds the month table with a header row plus one row per day in Slot order', () => {
    const model = buildExportModel(department(), '2026-05');
    const def = buildPdfDefinition(model);
    const body = content(def)[1]!.table!.body![0]!;
    const table = body[0]!.table!;
    expect(table.body).toHaveLength(32); // header + 31 days
    expect(table.widths).toHaveLength(2 + model.slotNames.length);
    expect(table.body[0]!.map((cell) => cell.text)).toEqual(['Date', 'Day', 'Consultant', 'Junior Ward']);
    const friday = table.body[1]!;
    expect(friday[0]!.text).toBe('1-May-26');
    expect(friday[1]!.text).toBe('Friday');
    expect(friday[0]!.fill).toBe('#eceff3'); // weekend shading
    const monday = table.body[4]!;
    expect(monday[0]!.fill).toBeUndefined();
    const eid = table.body[27]!;
    const dayStack = eid[1]!.stack!;
    expect(dayStack.map((line) => line.text)).toEqual(['Wednesday', 'Eid Adha']);
    expect(eid[0]!.fill).toBe('#fdf3e3'); // holiday tint
  });

  it('stacks the contact tables to the right and the units table below', () => {
    const def = buildPdfDefinition(buildExportModel(department(), '2026-05'));
    const right = content(def)[1]!.table!.body![0]![1]!.stack!;
    const headings = right
      .flatMap((node) => [(node as TableNode).table?.body?.[0]?.[0]?.text])
      .filter(Boolean);
    expect(headings).toEqual(['Consultant', 'Assistant Consultant', 'Senior Resident', 'Junior Resident']);
    const units = content(def)[2]!.table!;
    expect(units.body![0]!.map((cell) => cell.text)).toEqual(['Unit', 'Consultant', 'Assistant Consultant', 'Senior Resident', 'Junior Resident']);
    expect(units.body![1]!.map((cell) => cell.text)).toEqual(['Alpha', 'Dr. Cons One', 'Dr. Ass One', 'Dr. Sen One', 'Dr. Jun One / Dr. Jun Two']);
  });

  it('shows a name over title block per signature', () => {
    const def = buildPdfDefinition(buildExportModel(department(), '2026-05'));
    const signatures = content(def)[3]!.table!.body![0]!;
    expect(signatures).toHaveLength(1);
    expect(signatures[0]!.stack!.map((line) => line.text)).toEqual(['Dr. A. B. Sample', 'Chairman']);
  });

  it('omits the signature table when there are no signatures (206i)', () => {
    const none = department((r) => {
      r.exportLayout = { ...r.exportLayout, signatures: [] };
    });
    const def = buildPdfDefinition(buildExportModel(none, '2026-05'));
    // Header, body, units — no empty fourth table.
    expect(content(def)).toHaveLength(3);
  });

  it('watermarks a Draft and labels the revision block instead', () => {
    const unpublished = department((r) => {
      r.months['2026-05'] = { ...emptyMonth('2026-05'), draft: [] };
    });
    const def = buildPdfDefinition(buildExportModel(unpublished, '2026-05'));
    expect(def.watermark).toMatchObject({ text: 'DRAFT', font: FONT_FAMILY });
    expect(content(def)[0]!.table!.body![0]![0]!.text).toBe('DRAFT');

    const published = buildPdfDefinition(buildExportModel(department(), '2026-05'));
    expect(published.watermark).toBeUndefined();
  });
});

/**
 * The product name in small print only (plan 202): the department's own
 * heading stays the hero. The hashes are of the whole definition as plan 202
 * found it (before the footer and metadata), so anything else that changes
 * fails here.
 */
describe('the Evenrota small print', () => {
  const unpublished = () =>
    department((record) => {
      record.months['2026-05'] = { month: '2026-05', draft: [], pinned: [], revisions: [] };
    });
  const arabic = () =>
    department((record) => {
      record.department.name = '\u0627\u0644\u062c\u0631\u0627\u062d\u0629 \u0627\u0644\u0639\u0627\u0645\u0629';
      record.exportLayout.organisation = '\u0634\u0628\u0643\u0629 \u0627\u0644\u0635\u062d\u0629 \u0661\u0662\u0663';
      record.exportLayout.title = '\u062c\u062f\u0648\u0644 \u0627\u0644\u0645\u0646\u0627\u0648\u0628\u0627\u062a \u06f2\u06f0\u06f2\u06f6';
    });
  const withoutSmallPrint = (def: TDocumentDefinitions) => {
    const { footer: _footer, info: _info, ...rest } = def;
    return createHash('sha256').update(JSON.stringify(rest)).digest('hex');
  };

  it('adds a 6 pt "Made with Evenrota" footer in the muted export grey, at the end edge', () => {
    const def = buildPdfDefinition(buildExportModel(department(), '2026-05'));
    expect(def.footer).toMatchObject({ text: `Made with ${PRODUCT_NAME}`, fontSize: 6, color: PDF_FILLS.draftLabel, alignment: 'right' });
    expect((def.footer as { text: string }).text).toBe('Made with Evenrota');
  });

  it('names Evenrota as the creator and producer', () => {
    const def = buildPdfDefinition(buildExportModel(department(), '2026-05'));
    expect(def.info).toEqual({ creator: 'Evenrota', producer: 'Evenrota' });
  });

  it('leaves the heading, table, signatures and DRAFT watermark exactly as before', () => {
    expect(withoutSmallPrint(buildPdfDefinition(buildExportModel(department(), '2026-05')))).toBe('70c4923526533e0f2e3d6e4d291fb24f7b4b3f3d617267270327024c16dcbce3');
    const draft = buildPdfDefinition(buildExportModel(unpublished(), '2026-05'));
    expect(withoutSmallPrint(draft)).toBe('c416804b091fbeada8962aa1c28ea6c4ec9e87fc9db944094df3d2ca504a8dd0');
    expect(draft.watermark).toMatchObject({ text: 'DRAFT' });
    expect(draft.footer).toMatchObject({ text: 'Made with Evenrota' });
  });

  it('keeps an Arabic heading with both Arabic digit families intact (gate b)', () => {
    const def = buildPdfDefinition(buildExportModel(arabic(), '2026-05'));
    expect(withoutSmallPrint(def)).toBe('628a05465f5112cc673a9f7323fbef10e4d56f6ba87552f38dd146e75dc1da76');
    expect(def.footer).toMatchObject({ text: 'Made with Evenrota' });
  });
});

it('uses a paginated full-name table for structured teams with equal row centres', () => {
  const model = buildExportModel(department(), '2026-05');
  model.rows[0]!.cellNames = [['A very long invented name', 'Another invented name', 'Third invented name'], ['One holder']];
  model.rows[0]!.cells = model.rows[0]!.cellNames.map(names => names.join(' / '));
  const def = buildPdfDefinition(model);
  const teamTable = content(def)[1]!.table! as unknown as { dontBreakRows?: boolean; heights?: number[] };
  expect(teamTable.dontBreakRows).toBe(true);
  expect(new Set(teamTable.heights!.slice(1)).size).toBe(1);
  expect(JSON.stringify(def.content)).toContain('A very long invented name');
});
