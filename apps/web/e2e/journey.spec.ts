import { expect, type Download, type Page, test } from '@playwright/test';
import ExcelJS from 'exceljs';
import * as fs from 'node:fs/promises';
import { makeRotaXlsx } from './fixtures/make-rota-xlsx';
import { waitForSaved } from './helpers/seed';
import type { AppState } from '../src/state/types';

/**
 * Plan 015, Step 1: one UI-only deterministic journey over the whole phase-1
 * product — Setup → doctor/rota import → Inputs → Generate → edit/undo →
 * Publish → Find cover → Revision/backup → all exports → Compare → Fairness →
 * backup restore. Fabricated data, real engine, real downloads, real
 * IndexedDB. It runs in Chromium and WebKit, and again under an
 * America/New_York clock (gate c).
 *
 * Every assertion is substantive: coverage counts, a Leave that the engine
 * really respected, a backup payload that really contains the new Revision,
 * exports whose bytes parse. A broken step is a follow-up plan, never a
 * weaker assertion.
 */

/** The month the journey schedules: the next month, from today's date. */
function nextMonthKey(from = new Date()): string {
  const y = from.getFullYear();
  const m = from.getMonth() + 1;
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

const FIRST = nextMonthKey();
const [FY, FM] = [Number(FIRST.slice(0, 4)), Number(FIRST.slice(5, 7))];
const DAYS = new Date(FY, FM, 0).getDate();
const MONTH_NAME = new Intl.DateTimeFormat('en', { month: 'long' }).format(new Date(FY, FM - 1, 1));
const MONTH_UPPER = MONTH_NAME.toUpperCase();

/** Invented people. Every phone is from the reserved 05000000xx test range. */
const CONSULTANTS = [
  { name: 'Mazen Alharbi', unit: 'Team A', orDay: 'Sunday' },
  { name: 'Hind Alqhtani', unit: 'Team A', orDay: 'Monday' },
  { name: 'Turki Alshammari', unit: 'Team B', orDay: 'Tuesday' },
  { name: 'Reem Aldossari', unit: 'Team B', orDay: 'Wednesday' },
  { name: 'Sultan Almutairi', unit: 'Team B', orDay: 'Thursday' },
];
const SENIORS = [
  { name: 'Lena Qasim', unit: 'Team A' },
  { name: 'Omar Haddad', unit: 'Team A' },
  { name: 'Lama Nasser', unit: 'Team A' },
  { name: 'Yaser Barakat', unit: 'Team B' },
  { name: 'Noura Fadel', unit: 'Team B' },
  { name: 'Nabil Sarraf', unit: 'Team B' },
];
const JUNIORS = [
  { name: 'Danah Asiri', unit: 'Team A' },
  { name: 'Munir Qasem', unit: 'Team A' },
  { name: 'Huda Marwan', unit: 'Team A' },
  { name: 'Tariq Zahrani', unit: 'Team A' },
  { name: 'Maya Halabi', unit: 'Team A' },
  { name: 'Ziad Nofal', unit: 'Team A' },
  { name: 'Rania Saeed', unit: 'Team B' },
  { name: 'Salem Amri', unit: 'Team B' },
  { name: 'Dina Qadi', unit: 'Team B' },
  { name: 'Waleed Tash', unit: 'Team B' },
  { name: 'Farah Dawood', unit: 'Team B' },
  { name: 'Basil Hamdan', unit: 'Team B' },
];
const RESIDENTS = [...SENIORS, ...JUNIORS];
const LEAVE_JUNIOR = JUNIORS[0]!;
const DAYOFF_JUNIOR = JUNIORS[1]!;
const LEAVE_FROM = `${FIRST}-10`;
const LEAVE_TO = `${FIRST}-12`;
const DAY_OFF_DATE = `${FIRST}-15`;
const DEPARTMENT = 'Journey Surgery';

function pasteText(): string {
  /** Alternate digit families through the phone parser (gate b): consultants ASCII, seniors Eastern Arabic-Indic, juniors Arabic-Indic. */
  const phone = (n: number, family: 'ascii' | 'arabic' | 'eastern') => {
    const digits = `05000000${String(n).padStart(2, '0')}`;
    if (family === 'ascii') return digits;
    const zero = family === 'arabic' ? '٠' : '۰';
    const toArabic = (text: string) => text.replace(/\d/g, (d) => String.fromCodePoint(d.charCodeAt(0) + (family === 'arabic' ? 0x0660 - 48 : 0x06f0 - 48)));
    return zero + toArabic(digits.slice(1));
  };
  const rows = [...CONSULTANTS, ...RESIDENTS].map((p, i) => {
    const grade = 'orDay' in p ? 'Consultant' : i < CONSULTANTS.length + SENIORS.length ? 'Senior Resident' : 'Junior Resident';
    const level = grade === 'Consultant' ? '' : grade === 'Senior Resident' ? 'R4' : 'R2';
    const family = grade === 'Consultant' ? 'ascii' : grade === 'Senior Resident' ? 'eastern' : 'arabic';
    return [p.name, grade, level, phone(i + 1, family), p.unit].join('\t');
  });
  return ['Name\tGrade\tLevel\tMobile\tUnit', ...rows].join('\n');
}

/** Reads the persisted app document straight out of the browser's IndexedDB. */
async function readStoredState(page: Page): Promise<AppState> {
  return page.evaluate(async () => {
    const open = indexedDB.open('keyval-store');
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const tx = db.transaction('keyval', 'readonly');
    const req = tx.objectStore('keyval').get('rota:state');
    const value = await new Promise<unknown>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return value as AppState;
  });
}

async function journeyRecord(page: Page): Promise<AppState['departments'][number]> {
  const state = await readStoredState(page);
  const record = state.departments.find((r) => r.department.name === DEPARTMENT);
  if (!record) throw new Error(`${DEPARTMENT} not persisted`);
  return record;
}

function cell(page: Page, date: string, slotId: string) {
  return page.getByTestId(`cell-${date}-${slotId}`);
}

async function readDownload(download: Download): Promise<Buffer> {
  return fs.readFile(await download.path());
}

interface BackupPayload {
  app: string;
  state: AppState;
}

async function readBackup(download: Download): Promise<BackupPayload> {
  return JSON.parse((await readDownload(download)).toString('utf8')) as BackupPayload;
}

function journeyMonthOf(payload: BackupPayload) {
  const record = payload.state.departments.find((r) => r.department.name === DEPARTMENT);
  if (!record) throw new Error(`${DEPARTMENT} missing from backup`);
  return record.months[FIRST]!;
}

async function slotIdsByName(page: Page): Promise<Map<string, string>> {
  const record = await journeyRecord(page);
  return new Map(record.department.slots.map((slot) => [slot.name, slot.id]));
}

async function doctorIdByName(page: Page, name: string): Promise<string> {
  const record = await journeyRecord(page);
  const doctor = record.department.doctors.find((doc) => doc.name === name);
  if (!doctor) throw new Error(`doctor ${name} not persisted`);
  return doctor.id;
}

/** Waits for a whole-month generate to finish and cover every Slot. */
async function waitGenerated(page: Page): Promise<void> {
  await expect(page.getByTestId('generating-indicator')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('generating-indicator')).toHaveCount(0, { timeout: 90_000 });
  await expect(page.getByTestId('rota-status')).toContainText(/Best possible|Good, not proven best/, { timeout: 15_000 });
  await expect(page.getByTestId('status-counts')).toContainText('0 empty Slots', { timeout: 15_000 });
}

async function publishAndDownload(page: Page, confirmTestId: string): Promise<BackupPayload> {
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId(confirmTestId).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^rota-backup-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
  return readBackup(download);
}

function setupSteps(page: Page) {
  return page.getByRole('navigation', { name: 'Set-up steps' });
}

async function runJourney({ page }: { page: Page }): Promise<void> {
  test.setTimeout(1_200_000);

  // ── Step 1: Home — create the department on the Saudi Preset.
  await page.goto('/');
  await page.getByLabel('Name').fill(DEPARTMENT);
  await page.getByLabel('Preset').selectOption({ label: 'Saudi Arabia (SCFHS)' });
  await page.getByRole('button', { name: 'Create department' }).click();
  await expect(page).toHaveURL(/\/setup$/);

  // ── Step 2: Setup — Department: weekend defaults, Unit label "Team".
  await expect(page.getByLabel('Department name')).toHaveValue(DEPARTMENT);
  // The select's label spells the current unit word: "Unit label", then "Team label".
  await page.getByRole('combobox', { name: 'Unit label' }).selectOption('Team');
  await waitForSaved(page);

  // ── Step 3: Setup — People: paste 5 consultants, 6 seniors, 12 juniors.
  await setupSteps(page).getByRole('button', { name: /and consultants$/ }).click();
  await page.getByRole('button', { name: 'Import doctors' }).click();
  await page.getByLabel('Paste from a spreadsheet').fill(pasteText());
  await page.getByRole('button', { name: 'Continue' }).click(); // column mapping (prefilled)
  await page.getByRole('button', { name: 'Continue' }).click(); // review
  await expect(page.getByText('23 doctors will be added, 2 new Units.')).toBeVisible();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText('23 doctors added.')).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await waitForSaved(page);

  // Each consultant gets one OR weekday (Sun–Thu, all different) and one PM clinic.
  for (const consultant of CONSULTANTS) {
    await page.getByRole('row', { name: new RegExp(consultant.name) }).getByRole('button', { name: 'Edit' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('group', { name: 'OR Days' }).getByRole('checkbox', { name: consultant.orDay }).check();
    await dialog.getByRole('button', { name: 'Add session' }).click();
    await dialog.getByLabel('Weekday', { exact: true }).selectOption({ label: 'Monday' });
    await dialog.getByLabel('Part of day', { exact: true }).selectOption({ label: 'PM' });
    await dialog.getByRole('button', { name: 'Save' }).click();
    const row = page.getByRole('row', { name: new RegExp(consultant.name) });
    await expect(row).toContainText(consultant.orDay.slice(0, 3));
    await expect(row).toContainText('Mon PM');
  }

  // Gate b: the Arabic-digit mobiles were parsed, not stored as text — every
  // phone lands as the same ASCII Saudi mobile shape, leading zero kept.
  await waitForSaved(page);
  const pasted = await journeyRecord(page);
  for (const [name, expected] of [
    ['Lena Qasim', '0500000006'],
    ['Danah Asiri', '0500000012'],
  ] as const) {
    const doctor = pasted.department.doctors.find((doc) => doc.name === name);
    expect(doctor?.phone, `${name} mobile`).toBe(expected);
  }

  // ── Step 4: Setup — Residents: attach each resident to a consultant for the quarter (quick-fill).
  await setupSteps(page).getByRole('button', { name: 'Residents' }).click();
  for (const [index, resident] of RESIDENTS.entries()) {
    const consultant = CONSULTANTS[index % CONSULTANTS.length]!;
    await page.getByRole('row', { name: new RegExp(resident.name) }).getByRole('button', { name: 'Edit' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Add Attachment' }).click();
    await dialog.getByRole('combobox', { name: 'Consultant' }).selectOption({ label: consultant.name });
    await dialog.getByRole('button', { name: 'This quarter' }).click();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('row', { name: new RegExp(resident.name) })).toContainText(`Dr ${consultant.name}`);
  }

  // ── Step 5: Setup — Slots: the three templates.
  await setupSteps(page).getByRole('button', { name: 'Slots and Call Hours' }).click();
  // "Start from a template" is a disclosure (<summary>): applying a template
  // closes the menu, so reopen it before each pick.
  for (const template of ['Consultant (24 h, Weekend Block)', 'Senior', 'Junior Ward + Junior ER (balanced)']) {
    await page.getByText('Start from a template', { exact: true }).click();
    await page.getByRole('button', { name: template }).click();
  }
  const slotRows = page.getByRole('table').getByRole('row');
  await expect(slotRows).toHaveCount(5); // header + the four template Slots
  for (const [index, name] of ['Consultant', 'Senior', 'Junior Ward', 'Junior ER'].entries()) {
    await expect(slotRows.nth(index + 1).getByRole('cell').first()).toContainText(name);
  }

  // ── Step 6: Setup — Rules: Academic-Day Post-call ships Soft on the Saudi Preset; Call Gap 3.
  await setupSteps(page).getByRole('button', { name: 'Rules' }).click();
  await expect(page.getByRole('combobox', { name: 'Post-call on the Academic Day — Strength' })).toHaveValue('soft');
  await page.getByLabel('Minimum days between Calls').fill('3');
  await page.getByLabel('Minimum days between Calls').blur();
  await expect(page.getByLabel('Minimum days between Calls')).toHaveValue('3');
  await waitForSaved(page);

  // ── Step 7: Setup — Opening Balance: first month = next month; one previous-month cell.
  await setupSteps(page).getByRole('button', { name: 'Opening Balance' }).click();
  const firstMonthInput = page.getByLabel('First month to schedule');
  await expect(firstMonthInput).toHaveValue(/^\d{4}-(0[1-9]|1[0-2])$/);
  await firstMonthInput.fill('');
  await expect(firstMonthInput).toHaveValue('');
  await firstMonthInput.fill(FIRST);
  await expect(firstMonthInput).toHaveValue(FIRST);
  await page.getByLabel(/^Consultant — [A-Z][a-z]{2} \d{4}-\d{2}-\d{2}$/).last().selectOption({ label: CONSULTANTS[0]!.name });
  await waitForSaved(page);
  expect((await journeyRecord(page)).firstMonth).toBe(FIRST);

  // ── Step 8: Finish setup → Inputs.
  await expect(page.getByRole('button', { name: 'Finish setup' })).toBeEnabled();
  await page.getByRole('button', { name: 'Finish setup' }).click();
  await expect(page).toHaveURL(new RegExp(`/inputs/${FIRST}$`));

  // ── Step 9: Rota import — the in-memory April workbook through the actual wizard.
  await page.goto('/setup');
  await page.getByRole('button', { name: 'Start from an existing rota' }).click();
  await page.getByLabel('Choose one or more .xlsx or .pdf rota files').setInputFiles({
    name: 'april-2026.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: await makeRotaXlsx(),
  });
  await expect(page.getByText('2026-04: 30 days, 150 Calls')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click(); // Slots
  await expect(page.getByText('Check the Call Hours', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click(); // Doctors
  await page.getByRole('button', { name: 'Continue' }).click(); // Units
  await page.getByLabel(/Attachment end for/).first().waitFor({ state: 'visible' });
  await expect(page.getByLabel(/Attachment end for/).first()).toHaveValue('2026-07-31');
  await page.getByRole('button', { name: 'Continue' }).click(); // Units
  // Summary: keep the department's chosen first month; April 2026 becomes history.
  await page.getByLabel('Start scheduling in').fill(FIRST);
  await expect(page.getByText('2026-04: history (counts for Call Gap and fairness).')).toBeVisible();
  await page.getByRole('button', { name: 'Confirm import' }).click();
  await expect(page.getByText('The import was applied.')).toBeVisible();
  await page.getByRole('button', { name: 'Check the Slots' }).click();
  await expect(page).toHaveURL(/step=slots/);
  await waitForSaved(page);
  // The import shared the four existing Slot names and added Assistant Consultant only.
  const slots = await journeyRecord(page).then((r) => r.department.slots.map((slot) => slot.name));
  expect(slots).toEqual(['Consultant', 'Senior', 'Junior Ward', 'Junior ER', 'Assistant Consultant']);
  // The imported month exists in the store with its 150 Calls, and never as a phantom month.
  const imported = (await journeyRecord(page)).months['2026-04'];
  expect(imported?.revisions).toHaveLength(1);
  expect(imported!.revisions[0]!.calls).toHaveLength(150);

  // ── Step 10: Inputs — Leave, approved Day-off, Preference, Saudi holidays.
  await page.goto(`/inputs/${FIRST}`);
  await page.getByRole('tab', { name: 'Leave' }).click();
  await page.getByRole('button', { name: 'Add Leave' }).click();
  await page.getByRole('combobox', { name: 'Doctor' }).selectOption({ label: LEAVE_JUNIOR.name });
  await page.getByLabel('From', { exact: true }).fill(LEAVE_FROM);
  await page.getByLabel('To', { exact: true }).fill(LEAVE_TO);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('row', { name: new RegExp(LEAVE_JUNIOR.name) })).toContainText(MONTH_NAME.slice(0, 3));
  await waitForSaved(page);

  await page.getByRole('tab', { name: 'Day-off Requests' }).click();
  await page.getByRole('button', { name: 'Add request' }).click();
  await page.getByRole('combobox', { name: 'Doctor' }).selectOption({ label: DAYOFF_JUNIOR.name });
  await page.getByLabel('Date', { exact: true }).fill(DAY_OFF_DATE);
  await page.getByLabel('Note', { exact: true }).fill('Family event');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('row', { name: new RegExp(DAYOFF_JUNIOR.name) }).getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByRole('row', { name: new RegExp(DAYOFF_JUNIOR.name) })).toContainText('Approved');
  await waitForSaved(page);

  await page.getByRole('tab', { name: 'Preferences' }).click();
  await page.getByRole('button', { name: 'Add preference' }).click();
  await page.getByRole('combobox', { name: 'Kind' }).selectOption({ label: 'Avoid a weekday' });
  await page.getByRole('combobox', { name: 'Weekday' }).selectOption({ label: 'Friday' });
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('row', { name: /Avoid a weekday/ })).toBeVisible();
  await waitForSaved(page);

  await page.getByRole('tab', { name: 'Holidays' }).click();
  await page.getByRole('button', { name: `Add Saudi holidays for ${FY}` }).click();
  await expect(page.getByRole('row', { name: /Eid al-Fitr/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /National Day/ })).toContainText('23 Sep');
  await waitForSaved(page);

  // ── Step 11: Rota — Generate: full coverage, and the Hard inputs really bind.
  await page.goto(`/rota/${FIRST}`);
  await page.getByTestId('generate').click();
  await waitGenerated(page);
  // The store read below must see the generated Draft: wait for autosave.
  await waitForSaved(page);
  const ids = await slotIdsByName(page);
  const allCells = page.locator(`[data-testid^="cell-${FIRST}-"]`);
  expect(await allCells.count()).toBe(ids.size * DAYS);
  await expect(page.locator(`[data-testid^="cell-${FIRST}-"]:has-text("Empty")`)).toHaveCount(0);
  const leaveId = await doctorIdByName(page, LEAVE_JUNIOR.name);
  const dayOffId = await doctorIdByName(page, DAYOFF_JUNIOR.name);
  const record = await journeyRecord(page);
  const draft = record.months[FIRST]!.draft;
  for (const day of [10, 11, 12]) {
    expect(draft.some((c) => c.doctorId === leaveId && c.date === `${FIRST}-${String(day).padStart(2, '0')}`)).toBe(false);
  }
  expect(draft.some((c) => c.doctorId === dayOffId && c.date === DAY_OFF_DATE)).toBe(false);
  // Intended coverage held: every Slot filled on every day of the month.
  for (const slotId of ids.values()) {
    const filled = draft.filter((c) => c.slotId === slotId);
    expect(filled).toHaveLength(DAYS);
  }

  // ── Step 12: Edit — a "Would break" candidate raises the Strict count with its
  // explanation; Undo restores the exact previous state.
  const countsBefore = (await page.getByTestId('status-counts').textContent())!.trim();
  const strictBefore = Number(countsBefore.match(/(\d+) Strict/)?.[1] ?? '0');
  let assigned = false;
  for (const day of ['02', '03', '04']) {
    if (assigned) break;
    for (const slotId of ids.values()) {
      const date = `${FIRST}-${day}`;
      await cell(page, date, slotId).click();
      const panel = page.getByTestId('slot-panel');
      await expect(panel).toBeVisible();
      // The candidate list loads asynchronously; read it only once it has.
      await expect(panel.getByText('Checking rules…')).toHaveCount(0, { timeout: 20_000 });
      const wouldBreak = panel.getByText('Would break', { exact: true });
      if ((await wouldBreak.count()) > 0) {
        await wouldBreak.locator('xpath=following-sibling::button[1]').first().click();
        assigned = true;
        break;
      }
    }
  }
  expect(assigned).toBe(true);
  // Applying runs the panel's aggregate guard (a real worker validation)
  // before committing, so poll for the change instead of reading once.
  await expect(page.getByTestId('status-counts')).not.toHaveText(countsBefore, { timeout: 15_000 });
  const countsAfter = (await page.getByTestId('status-counts').textContent())!.trim();
  const strictAfter = Number(countsAfter.match(/(\d+) Strict/)?.[1] ?? '0');
  expect(strictAfter).toBeGreaterThan(strictBefore);
  await expect(page.locator(`[data-testid^="cell-${FIRST}-"][aria-label*="pinned"][aria-label*="Strict break"]`).first()).toBeVisible();
  await page.getByTestId('undo').click();
  await expect(page.getByTestId('status-counts')).toHaveText(countsBefore);

  // ── Step 13: Publish → read-only → Find cover → Publish 1st revise.
  await page.getByTestId('publish').click();
  const dialog = page.getByTestId('publish-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('publish-counts')).toContainText('0 empty Slots');
  await expect(dialog.getByText('A backup file will be downloaded automatically.')).toBeVisible();
  const firstBackup = await publishAndDownload(page, 'publish-confirm');
  const firstMonth = journeyMonthOf(firstBackup);
  expect(firstMonth.revisions).toHaveLength(1);
  expect(firstMonth.revisions[0]!.number).toBe(0);
  expect(firstMonth.revisions[0]!.calls).toHaveLength(ids.size * DAYS);
  expect(firstMonth.revisions[0]!.changes).toEqual([]);
  expect(firstMonth.pinned).toEqual([]);
  await expect(page.getByTestId('published-badge')).toContainText(/^Published · \d{1,2} [A-Z][a-z]{2} \d{4}$/);
  await expect(page.getByTestId('make-changes')).toBeVisible();
  await expect(page.getByTestId('generate')).toHaveCount(0);
  await waitForSaved(page);

  await page.getByTestId('make-changes').click();
  let covered = false;
  for (const day of ['02', '03', '04']) {
    if (covered) break;
    for (const slotId of ids.values()) {
      const date = `${FIRST}-${day}`;
      await cell(page, date, slotId).click();
      const panel = page.getByTestId('slot-panel');
      await expect(panel.getByText('Find cover')).toBeVisible();
      const holder = (await cell(page, date, slotId).getAttribute('aria-label'))!;
      const candidate = /, (Free|Would break)$/;
      for (let attempt = 0; attempt < 4 && !covered; attempt++) {
        const current = panel.getByRole('button', { name: candidate }).first();
        try {
          await current.click({ timeout: 3_000 });
        } catch {
          continue; // detached by a refetch; re-resolve and retry
        }
        try {
          await expect(cell(page, date, slotId)).not.toHaveAttribute('aria-label', holder, { timeout: 6_000 });
          covered = true;
        } catch {
          if ((await panel.getByTestId('guard-rejected').count()) > 0) break;
        }
      }
      if (covered) break;
    }
  }
  expect(covered).toBe(true);
  await waitForSaved(page);
  await expect(page.getByTestId('unpublished-banner')).toContainText(/Unpublished changes: [1-9]\d* Call\(s\) changed, affecting/);
  await page.getByTestId('publish-next').click();
  const revisionDialog = page.getByTestId('publish-dialog');
  await expect(revisionDialog).toBeVisible();
  await expect(revisionDialog.getByRole('heading')).toContainText('Publish 1st revise?');
  await expect(revisionDialog.getByTestId('publish-changes')).toContainText('Cover');
  const secondBackup = await publishAndDownload(page, 'publish-confirm');
  const secondMonth = journeyMonthOf(secondBackup);
  expect(secondMonth.revisions).toHaveLength(2);
  expect(secondMonth.revisions[1]!.number).toBe(1);
  expect(secondMonth.revisions[1]!.changes.filter((c) => c.kind === 'cover')).toHaveLength(1);
  expect(secondMonth.draft).toEqual(secondMonth.revisions[1]!.calls);
  await waitForSaved(page);

  // ── Step 14: Share — the three exports carry real content.
  // After the 1st revise, exports carry the revision label, not "published".
  const revisionSuffix = new RegExp(`-${FIRST}-1st-revise\\.(pdf|xlsx|html)$`);
  const pdfDownload = page.waitForEvent('download');
  await page.getByTestId('export-pdf').click();
  const pdf = await pdfDownload;
  expect(pdf.suggestedFilename()).toMatch(revisionSuffix);
  const pdfBytes = await readDownload(pdf);
  expect(pdfBytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');

  const excelDownload = page.waitForEvent('download');
  await page.getByTestId('export-excel').click();
  const excel = await excelDownload;
  expect(excel.suggestedFilename()).toMatch(revisionSuffix);
  const excelBytes = await readDownload(excel);
  expect(excelBytes.subarray(0, 2).toString('latin1')).toBe('PK'); // a real zip
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(excelBytes.buffer.slice(excelBytes.byteOffset, excelBytes.byteOffset + excelBytes.byteLength) as ArrayBuffer);
  const sheet = workbook.worksheets[0]!;
  expect(sheet.name).toBe(`${MONTH_NAME} ${FY}`);
  let dayRows = 0;
  for (let row = 6; row <= 45; row++) {
    if (sheet.getCell(row, 1).value instanceof Date) dayRows += 1;
  }
  expect(dayRows).toBe(DAYS);

  const htmlDownload = page.waitForEvent('download');
  await page.getByTestId('export-html').click();
  const html = await htmlDownload;
  expect(html.suggestedFilename()).toMatch(revisionSuffix);
  const htmlText = (await readDownload(html)).toString('utf8');
  expect(htmlText).toContain(`${MONTH_UPPER} ${FY}`);
  expect(htmlText).toContain('Works offline.');
  await waitForSaved(page);

  // ── Step 15: Fairness — no Calls cell is marked hard.
  await page.goto(`/fairness/${FIRST}`);
  const fairnessCells = page.locator('[data-testid^="fairness-calls-"]');
  await expect(fairnessCells.first()).toBeVisible();
  expect(await fairnessCells.count()).toBeGreaterThan(0);
  await expect(page.locator('[data-testid^="fairness-calls-"].text-hard')).toHaveCount(0);

  // ── Step 16: Compare — the engine covers the month too.
  await page.goto(`/compare/${FIRST}`);
  // The month is on its 1st revise, so the real side is that revision's Calls.
  await expect(page.getByTestId('compare-using')).toHaveText('Real side: 1st revise');
  await expect(page.getByTestId('compare-real-empty')).toHaveText('0');
  await page.getByTestId('compare-run').click();
  await expect(page.getByTestId('compare-engine-meta')).toBeVisible({ timeout: 120_000 });
  await expect(page.getByTestId('compare-engine-empty')).toHaveText('0');
  await expect(page.getByTestId('compare-differences-summary')).toContainText(/cells are the same; \d+ differ/);
  await waitForSaved(page);

  // ── Step 17: Settings — backup → delete → restore brings everything back.
  await waitForSaved(page);
  await page.goto('/settings');
  const [backupDownload] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()]);
  const manualBackup = await readBackup(backupDownload);
  expect(journeyMonthOf(manualBackup).revisions).toHaveLength(2);

  await page.goto('/');
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByLabel('Department name').fill(DEPARTMENT);
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('main').getByText(DEPARTMENT, { exact: true })).toHaveCount(0);
  await waitForSaved(page);

  await page.goto('/settings');
  await page.getByLabel('Backup file').setInputFiles(await backupDownload.path());
  await page.getByRole('dialog').getByRole('button', { name: 'Restore' }).click();
  await waitForSaved(page);
  await page.goto('/');
  await expect(page.getByRole('main').getByText(DEPARTMENT, { exact: true })).toHaveCount(1);

  // The department, its Calls and its "1st revise" Revision came back.
  await page.goto(`/rota/${FIRST}`);
  await expect(page.getByTestId('published-badge')).toContainText(/1st revise/);
  await page.getByTestId('history').click();
  await expect(page.getByTestId('history-panel').getByTestId('history-revision-1')).toContainText('1st revise');
  await expect(page.locator(`[data-testid^="cell-${FIRST}-"]:has-text("Empty")`)).toHaveCount(0);
}

test.describe('journey', () => {
  test('setup → import → inputs → generate → edit → publish → cover → exports → compare → fairness → restore', async ({ page }) => {
    await runJourney({ page });
  });
});

test.describe('journey (America/New_York clock)', () => {
  test.use({ timezoneId: 'America/New_York' });
  test('the same journey under a western time zone', async ({ page }) => {
    await runJourney({ page });
  });
});
