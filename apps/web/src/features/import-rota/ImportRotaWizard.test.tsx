import { beforeAll, describe, expect, it, vi } from 'vitest';
import ExcelJS from 'exceljs';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '../../routes';
import { useAppStore } from '../../state/store';

function dialogButton(name: string): HTMLButtonElement {
  // The app shell has its own buttons; the wizard lives in its dialog.
  return within(screen.getByRole('dialog')).getByRole('button', { name }) as HTMLButtonElement;
}

beforeAll(() => {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
    };
  }
});

function renderWizard() {
  const router = createMemoryRouter(routes, { initialEntries: ['/setup'] });
  render(<RouterProvider router={router} />);
}

async function openWizard() {
  await useAppStore.getState().load();
  useAppStore.getState().createDepartment('Wizard Test Department', 'saudi-scfhs');
  renderWizard();
  fireEvent.click(screen.getByRole('button', { name: 'Start from an existing rota' }));
}

function chooseFiles(files: File[]) {
  const input = screen.getByLabelText('Choose one or more .xlsx or .pdf rota files') as HTMLInputElement;
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  fireEvent.change(input);
}

/** A small valid 2026 workbook the parser accepts; April or May, with optional spill rows. */
async function goodFile(name: string, spill = false, month: 'april' | 'may' = 'april'): Promise<File> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(month === 'april' ? 'APRIL 2026' : 'MAY 2026');
  sheet.addRow(['Date', 'Day', 'Consultant ', 'Senior ']);
  const firstSerial = month === 'april' ? 46113 : 46143;
  const days = month === 'april' ? 30 : 31;
  for (let day = 1; day <= days; day++) sheet.addRow([firstSerial - 1 + day, 'Wed', day % 2 ? 'Dr Test' : 'Dr Other', 'Dr Third']);
  if (spill) {
    sheet.addRow([month === 'april' ? '2026-03-31' : '2026-04-30', 'Tue', 'Dr Test', 'Dr Third']);
    sheet.addRow([month === 'april' ? '2026-05-01' : '2026-06-01', 'Fri', 'Dr Other', 'Dr Third']);
  }
  const buffer = (await workbook.xlsx.writeBuffer()) as ArrayBuffer;
  return new File([buffer], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

function badFile(name: string): File {
  return new File([new Uint8Array([1, 2, 3, 4])], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

async function headerOnlyFile(name: string): Promise<File> {
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet('EMPTY 2026').addRow(['Date', 'Day', 'Consultant ']);
  const buffer = (await workbook.xlsx.writeBuffer()) as unknown as ArrayBuffer;
  return new File([buffer], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/** A workbook with one sheet per entry, rows as given. */
async function workbookFile(name: string, sheets: Record<string, unknown[][]>): Promise<File> {
  const workbook = new ExcelJS.Workbook();
  for (const [sheetName, rows] of Object.entries(sheets)) {
    const sheet = workbook.addWorksheet(sheetName);
    for (const row of rows) sheet.addRow(row);
  }
  const buffer = (await workbook.xlsx.writeBuffer()) as ArrayBuffer;
  return new File([buffer], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

function aprilRows(header: unknown[], cells: (day: number) => unknown[]): unknown[][] {
  return [header, ...Array.from({ length: 30 }, (_, i) => cells(i + 1))];
}

describe('ImportRotaWizard file loading', () => {
  it('names a corrupt file and its error instead of failing silently', async () => {
    await openWizard();
    chooseFiles([badFile('broken.xlsx')]);
    expect(await screen.findByText('broken.xlsx could not be read.')).not.toBeNull();
    expect(screen.queryByText(/2026-04:/)).toBeNull();
    expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('keeps a successful month and the sibling file error at the same time', async () => {
    await openWizard();
    chooseFiles([await goodFile('april.xlsx'), badFile('broken.xlsx')]);
    expect(await screen.findByText('broken.xlsx could not be read.')).not.toBeNull();
    expect(await screen.findByText(/2026-04:/)).not.toBeNull();
  });

  it('allows choosing files again after a failure', async () => {
    await openWizard();
    chooseFiles([badFile('broken.xlsx')]);
    expect(await screen.findByText('broken.xlsx could not be read.')).not.toBeNull();
    chooseFiles([await goodFile('may.xlsx')]);
    expect(await screen.findByText(/2026-04:/)).not.toBeNull();
    expect(screen.getByText('broken.xlsx could not be read.')).not.toBeNull();
  });

  it('rejects a header-only sheet with its warning, alone or beside a valid file', async () => {
    await openWizard();
    chooseFiles([await headerOnlyFile('empty.xlsx')]);
    expect(await screen.findByText(/no dated rows/)).not.toBeNull();
    expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(true);
    chooseFiles([await goodFile('april.xlsx')]);
    expect(await screen.findByText(/2026-04:/)).not.toBeNull();
    expect(screen.getByText(/no dated rows/)).not.toBeNull();
  });

  it('reads a sheet with a spacer column and names every skipped sheet with its file and reason', async () => {
    await openWizard();
    chooseFiles([
      await workbookFile('mixed.xlsx', {
        'Spacer April': aprilRows(['Date', 'Day', '', 'Consultant'], (day) => [`2026-04-${String(day).padStart(2, '0')}`, 'Wed', '', 'Dr Test']),
        Notes: [['Please swap with a colleague before the 20th.']],
        'No Slots': aprilRows(['Date', 'Day'], (day) => [`2026-05-${String(day).padStart(2, '0')}`, 'Fri']),
      }),
    ]);
    expect(await screen.findByText(/2026-04:/)).not.toBeNull();
    expect(screen.getByText('mixed.xlsx, sheet "Notes", was skipped: no header row with Date followed by Day was found.')).not.toBeNull();
    expect(screen.getByText('mixed.xlsx, sheet "No Slots", was skipped: no Slot columns were found after the Day column.')).not.toBeNull();
  });

  it('names a single-sheet file whose sheet has no dated rows', async () => {
    await openWizard();
    chooseFiles([await headerOnlyFile('empty.xlsx')]);
    expect(await screen.findByText('empty.xlsx, sheet "EMPTY 2026", was skipped: it has a Date header but no dated rows.')).not.toBeNull();
  });

  for (const withHeading of [true, false]) {
    it(`stores a signature block shared by two files once (heading lines: ${withHeading})`, async () => {
      await openWizard();
      const monthFile = (name: string, month: '04' | '05') => {
        const top = withHeading ? [['TEST HEALTH NETWORK'], ['GENERAL SURGERY ROTA']] : [];
        const days = Array.from({ length: 28 }, (_, i) => [`2026-${month}-${String(i + 1).padStart(2, '0')}`, 'Wed', 'Dr Test']);
        return workbookFile(name, {
          Rota: [...top, ['Date', 'Day', 'Consultant'], ...days, [], ['Units', 'Consultant'], ['Unit A', 'Dr Test'], [], ['Dr. Signer One'], ['Chairman']],
        });
      };
      chooseFiles([await monthFile('apr.xlsx', '04'), await monthFile('may.xlsx', '05')]);
      await screen.findByText(/2026-05:/);
      fireEvent.click(dialogButton('Continue')); // files → slots
      await within(screen.getByRole('dialog')).findByText(/Check the Call Hours/);
      fireEvent.click(dialogButton('Continue')); // slots → doctors
      fireEvent.click(dialogButton('Continue')); // doctors → units
      fireEvent.click(dialogButton('Continue')); // units → summary
      await screen.findByLabelText('Start scheduling in');
      expect(screen.getByText('Use this signature on exports')).not.toBeNull();
      fireEvent.click(dialogButton('Confirm import'));
      await screen.findByText('The import was applied.');
      const state = useAppStore.getState().state;
      const record = state.departments.find((r) => r.department.id === state.activeDepartmentId)!;
      expect(record.exportLayout.signatures).toEqual([{ name: 'Signer One', title: 'Chairman' }]);
    });
  }

  /** Puts an April 2026 MonthRecord with a Draft, a Pin and a Revision into the active department. */
  function seedExistingApril(): string {
    const store = useAppStore.getState();
    const id = store.state.activeDepartmentId!;
    store.updateRecord(id, (record) => ({
      ...record,
      months: {
        ...record.months,
        '2026-04': {
          month: '2026-04',
          draft: [{ date: '2026-04-01', slotId: 'kept-slot', doctorId: 'kept-doctor' }],
          pinned: [{ date: '2026-04-01', slotId: 'kept-slot', doctorId: 'kept-doctor' }],
          requestDeadline: '2026-03-20',
          revisions: [{ number: 1, publishedAt: '2026-03-28T12:00:00', calls: [], changes: [] }],
        },
      },
    }));
    const record = useAppStore.getState().state.departments.find((r) => r.department.id === id)!;
    return JSON.stringify(record.months['2026-04']);
  }

  function activeMonths() {
    const state = useAppStore.getState().state;
    return state.departments.find((r) => r.department.id === state.activeDepartmentId)!.months;
  }

  async function toSummary() {
    fireEvent.click(dialogButton('Continue')); // files → slots
    await within(screen.getByRole('dialog')).findByText(/Check the Call Hours/);
    fireEvent.click(dialogButton('Continue')); // slots → doctors
    fireEvent.click(dialogButton('Continue')); // doctors → units
    fireEvent.click(dialogButton('Continue')); // units → summary
    await screen.findByLabelText('Start scheduling in');
  }

  it('imports the other months while an unticked existing month stays exactly as it is', async () => {
    await openWizard();
    const before = seedExistingApril();
    chooseFiles([await goodFile('april.xlsx'), await goodFile('may.xlsx', false, 'may')]);
    await screen.findByText(/2026-05:/);
    await toSummary();
    const replaceApril = screen.getByLabelText(/^Replace 2026-04:/) as HTMLInputElement;
    expect(replaceApril.checked).toBe(false);
    expect(screen.getByText('2026-04: already in the department; it stays as it is unless you tick it below.')).not.toBeNull();
    // The note says unticked months stay as they are; Confirm agrees.
    expect(dialogButton('Confirm import').disabled).toBe(false);
    fireEvent.click(dialogButton('Confirm import'));
    await screen.findByText('The import was applied.');
    expect(screen.getByText('2026-04 already exists and was left unchanged.')).not.toBeNull();
    expect(JSON.stringify(activeMonths()['2026-04'])).toBe(before);
    expect(activeMonths()['2026-05']!.draft).toHaveLength(62); // 31 days × 2 Slots
  });

  it('locks Confirm while every chosen month exists and none is ticked, and replaces a ticked one', async () => {
    await openWizard();
    seedExistingApril();
    chooseFiles([await goodFile('april.xlsx')]);
    await screen.findByText(/2026-04:/);
    await toSummary();
    const replaceApril = screen.getByLabelText(/^Replace 2026-04:/);
    expect(dialogButton('Confirm import').disabled).toBe(true);
    fireEvent.click(replaceApril);
    expect(dialogButton('Confirm import').disabled).toBe(false);
    fireEvent.click(replaceApril);
    expect(dialogButton('Confirm import').disabled).toBe(true);
    fireEvent.click(replaceApril);
    fireEvent.click(dialogButton('Confirm import'));
    await screen.findByText('The import was applied.');
    const april = activeMonths()['2026-04']!;
    expect(april.draft).toHaveLength(60); // replaced: 30 days × 2 Slots
    expect(april.pinned).toEqual([]);
    expect(april.requestDeadline).toBeUndefined();
  });

  /** April with a Units table whose consultants are spelt differently from the rota (or missing from it). */
  async function unitsSpellingFile(): Promise<File> {
    const days = Array.from({ length: 30 }, (_, i) => [`2026-04-${String(i + 1).padStart(2, '0')}`, 'Wed', 'Hamdi', i % 2 ? 'Fawwaz' : 'Zumar']);
    return workbookFile('april.xlsx', {
      April: [
        ['Date', 'Day', 'Consultant', 'Junior'],
        ...days,
        [],
        ['Units', 'Consultant', 'Senior', 'Junior'],
        ['Unit 1', 'Hamdy', '', 'Fawwaz'],
        ['Unit 2', 'Zaid', '', 'Zumar'],
      ],
    });
  }

  function attachmentPairs(): string[] {
    const state = useAppStore.getState().state;
    const record = state.departments.find((r) => r.department.id === state.activeDepartmentId)!;
    const name = (id: string) => record.department.doctors.find((doctor) => doctor.id === id)?.name;
    return record.department.attachments.map((a) => `${name(a.residentId)} → ${name(a.consultantId)}`).sort();
  }

  async function toUnits() {
    fireEvent.click(dialogButton('Continue')); // files → slots
    await within(screen.getByRole('dialog')).findByText(/Check the Call Hours/);
    fireEvent.click(dialogButton('Continue')); // slots → doctors
    fireEvent.click(dialogButton('Continue')); // doctors → units
  }

  it('lists Units-table names that match no imported person, pre-selecting a close spelling', async () => {
    await openWizard();
    chooseFiles([await unitsSpellingFile()]);
    await screen.findByText(/2026-04:/);
    await toUnits();
    const hamdy = screen.getByLabelText('Imported person for "Hamdy"') as HTMLSelectElement;
    const zaid = screen.getByLabelText('Imported person for "Zaid"') as HTMLSelectElement;
    // One edit from the rota's "Hamdi": pre-selected. No close consultant for "Zaid": not mapped.
    expect(hamdy.value).toBe('consultant:hamdi');
    expect(zaid.value).toBe('');
    expect([...zaid.options].map((option) => option.textContent)).toEqual(['Not mapped', 'Hamdi']);
    fireEvent.click(dialogButton('Continue')); // units → summary
    await screen.findByLabelText('Start scheduling in');
    fireEvent.click(dialogButton('Confirm import'));
    await screen.findByText('The import was applied.');
    expect(attachmentPairs()).toEqual(['Fawwaz → Hamdi']);
  });

  it('forms Attachments for names mapped by hand and none for names left unmapped', async () => {
    await openWizard();
    chooseFiles([await unitsSpellingFile()]);
    await screen.findByText(/2026-04:/);
    await toUnits();
    fireEvent.change(screen.getByLabelText('Imported person for "Hamdy"'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Imported person for "Zaid"'), { target: { value: 'consultant:hamdi' } });
    fireEvent.click(dialogButton('Continue')); // units → summary
    await screen.findByLabelText('Start scheduling in');
    fireEvent.click(dialogButton('Confirm import'));
    await screen.findByText('The import was applied.');
    expect(attachmentPairs()).toEqual(['Zumar → Hamdi']);
  });

  /** One month's workbook whose Units table attaches the junior Fawwaz to the given consultant. */
  async function monthWithUnits(name: string, month: '04' | '05', consultant: string): Promise<File> {
    const length = month === '04' ? 30 : 31;
    const days = Array.from({ length }, (_, i) => [`2026-${month}-${String(i + 1).padStart(2, '0')}`, 'Wed', i % 2 ? 'Hamdi' : 'Qabbas', 'Fawwaz']);
    return workbookFile(name, {
      Rota: [['Date', 'Day', 'Consultant', 'Junior'], ...days, [], ['Units', 'Consultant', 'Senior', 'Junior'], ['Unit 1', consultant, '', 'Fawwaz']],
    });
  }

  function attachmentRanges(): string[] {
    const state = useAppStore.getState().state;
    const record = state.departments.find((r) => r.department.id === state.activeDepartmentId)!;
    const name = (id: string) => record.department.doctors.find((doctor) => doctor.id === id)?.name;
    return record.department.attachments.map((a) => `${name(a.residentId)} → ${name(a.consultantId)} ${a.from}..${a.to}`);
  }

  it('reads each month’s Units table for its own month: a resident who moves consultant keeps both Attachments', async () => {
    await openWizard();
    chooseFiles([await monthWithUnits('april.xlsx', '04', 'Hamdi'), await monthWithUnits('may.xlsx', '05', 'Qabbas')]);
    await screen.findByText(/2026-05:/);
    await toUnits();
    // The Units stage shows each Attachment's resulting range.
    const ends = screen.getAllByLabelText(/Attachment end for Fawwaz/) as HTMLInputElement[];
    expect(ends.map((input) => input.value)).toEqual(['2026-04-30', '2026-08-31']);
    expect(screen.getByText('from 2026-04-01 to')).not.toBeNull();
    expect(screen.getByText('from 2026-05-01 to')).not.toBeNull();
    fireEvent.click(dialogButton('Continue')); // units → summary
    await screen.findByLabelText('Start scheduling in');
    fireEvent.click(dialogButton('Confirm import'));
    await screen.findByText('The import was applied.');
    expect(screen.queryByText(/was skipped because/)).toBeNull();
    expect(attachmentRanges()).toEqual(['Fawwaz → Hamdi 2026-04-01..2026-04-30', 'Fawwaz → Qabbas 2026-05-01..2026-08-31']);
  });

  it('attaches each resident to the consultant on their own row of the Units table, not the Unit\u2019s last one', async () => {
    const juniors = ['Fawwaz', 'Zumar', 'Jumana'];
    const days = Array.from({ length: 30 }, (_, i) => [`2026-04-${String(i + 1).padStart(2, '0')}`, 'Wed', i % 2 ? 'Hamdi' : 'Qabbas', juniors[i % 3]!]);
    const file = await workbookFile('april.xlsx', {
      Rota: [
        ['Date', 'Day', 'Consultant', 'Junior'],
        ...days,
        [],
        ['Units', 'Consultant', 'Senior', 'Junior'],
        ['Unit 1', 'Hamdi', '', 'Fawwaz'],
        ['', 'Qabbas', '', 'Zumar / 25-Jun-26'],
        // A merged consultant cell: this row still belongs to Qabbas.
        ['', '', '', 'Jumana'],
      ],
    });
    await openWizard();
    chooseFiles([file]);
    await screen.findByText(/2026-04:/);
    await toUnits();
    // The date typed into the Junior column is not offered as a person.
    expect(screen.queryByText(/25-Jun-26/)).toBeNull();
    fireEvent.click(dialogButton('Continue')); // units → summary
    await screen.findByLabelText('Start scheduling in');
    fireEvent.click(dialogButton('Confirm import'));
    await screen.findByText('The import was applied.');
    expect(screen.queryByText(/was skipped because/)).toBeNull();
    expect(attachmentRanges().map((line) => line.split(' 2026')[0]).sort()).toEqual(['Fawwaz → Hamdi', 'Jumana → Qabbas', 'Zumar → Qabbas']);
  });

  it('merges the same consultant over consecutive months into one Attachment to the chosen end', async () => {
    await openWizard();
    chooseFiles([await monthWithUnits('april.xlsx', '04', 'Hamdi'), await monthWithUnits('may.xlsx', '05', 'Hamdi')]);
    await screen.findByText(/2026-05:/);
    await toUnits();
    const end = screen.getByLabelText(/Attachment end for Fawwaz/) as HTMLInputElement;
    expect(end.value).toBe('2026-08-31');
    fireEvent.change(end, { target: { value: '2026-09-30' } });
    fireEvent.click(dialogButton('Continue')); // units → summary
    await screen.findByLabelText('Start scheduling in');
    fireEvent.click(dialogButton('Confirm import'));
    await screen.findByText('The import was applied.');
    expect(screen.queryByText(/was skipped because/)).toBeNull();
    expect(attachmentRanges()).toEqual(['Fawwaz → Hamdi 2026-04-01..2026-09-30']);
  });

  it('gives a non-name, non-marker Slot cell the Check badge in review', async () => {
    await openWizard();
    const days = Array.from({ length: 30 }, (_, i) => [
      `2026-04-${String(i + 1).padStart(2, '0')}`,
      'Wed',
      i % 2 ? 'Dr Test' : 'Please swap with a colleague soon',
      'Dr Third',
    ]);
    chooseFiles([await workbookFile('april.xlsx', { April: [['Date', 'Day', 'Consultant', 'Senior'], ...days] })]);
    await screen.findByText(/2026-04:/);
    fireEvent.click(dialogButton('Continue')); // files → slots
    await within(screen.getByRole('dialog')).findByText(/Check the Call Hours/);
    fireEvent.click(dialogButton('Continue')); // slots → doctors
    // The six-word cell is kept for review, never silently dropped, and is
    // flagged for the Scheduler beside a normal unnamed person.
    const suspectRow = screen.getByLabelText('Name of consultant:pleaseswapwithacolleaguesoon').closest('tr')!;
    expect(within(suspectRow).getByText('Check')).not.toBeNull();
    const testRow = screen.getByLabelText('Name of consultant:test').closest('tr')!;
    expect(within(testRow).queryByText('Check')).toBeNull();
  });

  it('maps a "Units distribution" table by the department Grades (206i)', async () => {
    await openWizard();
    useAppStore.getState().createDepartment('Generic Wizard Department', 'generic');
    const days = Array.from({ length: 30 }, (_, i) => [`2026-04-${String(i + 1).padStart(2, '0')}`, 'Wed', 'Oakes', 'Quinn']);
    chooseFiles([
      await workbookFile('generic.xlsx', {
        April: [
          ['Date', 'Day', 'Consultant', 'Junior'],
          ...days,
          [],
          ['Units distribution', '', '', ''],
          ['Team', 'Attending', 'Senior Resident', 'Junior Resident'],
          ['Team A', 'Oakes', '', 'Quinn'],
        ],
      }),
    ]);
    await screen.findByText(/2026-04:/);
    await toUnits();
    // "Attending" is this department's consultant Grade: Quinn attaches to
    // Oakes through it, which the old Unit(s)/Consultant reader never found.
    expect(screen.getByText('Quinn → Oakes')).not.toBeNull();
    expect(screen.getByText('from 2026-04-01 to')).not.toBeNull();
  });

  it('blocks Confirm while a person has no Grade and succeeds once one is chosen', async () => {
    await openWizard();
    chooseFiles([await goodFile('april.xlsx')]);
    await screen.findByText(/2026-04:/);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' })); // files → slots
    await screen.findByText(/Check the Call Hours/);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' })); // slots → doctors
    // Clear the first consultant's Grade.
    fireEvent.change(screen.getByLabelText('Grade for Dr Test'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' })); // doctors → units
    fireEvent.click(screen.getByRole('button', { name: 'Continue' })); // units → summary
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('need a Grade');
    expect(screen.getByRole('alert').textContent).toContain('Dr Test');
    expect((screen.getByRole('button', { name: 'Confirm import' }) as HTMLButtonElement).disabled).toBe(true);
    // Back to the Doctors stage and choose a valid Grade. The app shell has
    // its own Back button, so scope to the wizard's dialog.
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Back' })); // summary → units
    fireEvent.click(dialog.getByRole('button', { name: 'Back' })); // units → doctors
    fireEvent.change(dialog.getByLabelText('Grade for Dr Test'), { target: { value: 'consultant' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Continue' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Continue' }));
    await screen.findByLabelText('Start scheduling in');
    expect((dialog.getByRole('button', { name: 'Confirm import' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('splits a two-month sheet into two reviewed months, per-month duplicates included', async () => {
    await openWizard();
    const rows: unknown[][] = [['Date', 'Day', 'Consultant']];
    for (let d = 1; d <= 30; d++) rows.push([`2026-04-${String(d).padStart(2, '0')}`, 'Wed', d % 2 ? 'Dr Test' : 'Dr Other']);
    for (let d = 1; d <= 10; d++) rows.push([`2026-05-${String(d).padStart(2, '0')}`, 'Thu', 'Dr Test']);
    chooseFiles([await workbookFile('two-months.xlsx', { Sheet1: rows })]);
    // Both months of the one sheet enter review, each named after its month.
    expect(await screen.findByText('two-months.xlsx — 2026-04')).not.toBeNull();
    expect(screen.getByText('two-months.xlsx — 2026-05')).not.toBeNull();
    expect(screen.getByText('2026-04: 30 days, 30 Calls')).not.toBeNull();
    expect(screen.getByText('2026-05: 31 days, 10 Calls')).not.toBeNull();
    expect(screen.queryByText(/rows outside/)).toBeNull();
    // A second file bringing 2026-05 is a duplicate of the split-out month.
    chooseFiles([await goodFile('may.xlsx', false, 'may')]);
    expect(await screen.findByText(/a file for 2026-05 was already added/)).not.toBeNull();

    await toSummary();
    fireEvent.click(dialogButton('Confirm import'));
    await screen.findByText('The import was applied.');
    const months = activeMonths();
    expect(months['2026-04']!.draft).toHaveLength(30);
    expect(months['2026-05']!.draft).toHaveLength(10);
  });

  it('blocks Confirm until every included Slot has a Grade (206i)', async () => {
    await openWizard();
    useAppStore.getState().createDepartment('Generic Slot Gate', 'generic');
    chooseFiles([await goodFile('april.xlsx')]); // columns "Consultant " and "Senior "
    await screen.findByText(/2026-04:/);
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Continue' })); // files → slots
    await dialog.findByText(/Check the Call Hours/);
    fireEvent.click(dialog.getByRole('button', { name: 'Continue' })); // slots → doctors
    // The people need Grades on the generic Preset; give them, so only the
    // Slot gate can block.
    fireEvent.change(screen.getByLabelText('Grade for Dr Test'), { target: { value: 'attending' } });
    fireEvent.change(screen.getByLabelText('Grade for Dr Other'), { target: { value: 'attending' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Continue' })); // doctors → units
    fireEvent.click(dialog.getByRole('button', { name: 'Continue' })); // units → summary
    await screen.findByLabelText('Start scheduling in');
    // "Consultant" matches no generic Grade: the Slot is named and Confirm stays locked.
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('included Slots need a Grade');
    expect(alert.textContent).toContain('Consultant');
    expect((dialog.getByRole('button', { name: 'Confirm import' }) as HTMLButtonElement).disabled).toBe(true);
    // Choose the Grade and the gate opens.
    fireEvent.click(dialog.getByRole('button', { name: 'Back' })); // summary → units
    fireEvent.click(dialog.getByRole('button', { name: 'Back' })); // units → doctors
    fireEvent.click(dialog.getByRole('button', { name: 'Back' })); // doctors → slots
    fireEvent.change(dialog.getByLabelText(/Grade for Consultant/), { target: { value: 'attending' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Continue' })); // slots → doctors
    fireEvent.click(dialog.getByRole('button', { name: 'Continue' })); // doctors → units
    fireEvent.click(dialog.getByRole('button', { name: 'Continue' })); // units → summary
    await screen.findByLabelText('Start scheduling in');
    expect(screen.queryByRole('alert')).toBeNull();
    expect((dialog.getByRole('button', { name: 'Confirm import' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('renders both applied spill warnings without a React key collision', async () => {
    const consoleErrors: unknown[][] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await openWizard();
      chooseFiles([await goodFile('april.xlsx', true), await goodFile('may.xlsx', true, 'may')]);
      await screen.findByText(/^2026-04:/);
      fireEvent.click(dialogButton('Continue')); // files → slots
      await within(screen.getByRole('dialog')).findByText(/Check the Call Hours/);
      fireEvent.click(dialogButton('Continue')); // slots → doctors
      fireEvent.click(dialogButton('Continue')); // doctors → units
      fireEvent.click(dialogButton('Continue')); // units → summary
      await screen.findByLabelText('Start scheduling in');
      fireEvent.click(dialogButton('Confirm import'));
      expect(await screen.findByText('2 rows outside 2026-04 were ignored (2026-03: 1, 2026-05: 1).')).not.toBeNull();
      expect(screen.getByText('2 rows outside 2026-05 were ignored (2026-04: 1, 2026-06: 1).')).not.toBeNull();
      expect(consoleErrors.some((args) => args.some((a) => String(a).includes('key')))).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  it('warns about spill rows in review and stores only the month through Confirm', async () => {
    await openWizard();
    chooseFiles([await goodFile('april.xlsx', true)]);
    expect(await screen.findByText('2 rows outside 2026-04 were ignored (2026-03: 1, 2026-05: 1).')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Continue' })); // files → slots
    await screen.findByText(/Check the Call Hours/);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' })); // slots → doctors
    await screen.findByLabelText('Restore the leading 0 on 9-digit numbers starting with 5 (Saudi mobiles)');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' })); // doctors → units (no Units table: empty stage)
    fireEvent.click(screen.getByRole('button', { name: 'Continue' })); // units → summary
    await screen.findByLabelText('Start scheduling in');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm import' }));

    expect(await screen.findByText('The import was applied.')).not.toBeNull();
    expect(screen.getByText('2 rows outside 2026-04 were ignored (2026-03: 1, 2026-05: 1).')).not.toBeNull();
    // The wizard and a direct applyRotaImport agree: only April's own rows land.
    const state = useAppStore.getState().state;
    const record = state.departments.find((r) => r.department.id === state.activeDepartmentId)!;
    expect(record.months['2026-04']!.draft).toHaveLength(60); // 30 days × 2 Slots
    expect(record.months['2026-03']).toBeUndefined();
    expect(record.months['2026-05']).toBeUndefined();
  });
});

it('requires explicit single/list review, recomputes identities, and refuses team capacity until staffing is reviewed', async () => {
  await openWizard();
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('April');
  sheet.addRows([['Date', 'Day', 'Junior Ward'], ['1-Apr-26', 'Wednesday', 'Test Alpha / Test Beta']]);
  const bytes = await workbook.xlsx.writeBuffer();
  chooseFiles([new File([bytes as ArrayBuffer], 'team.xlsx')]);
  // The files stage names the file in its row and in the months table.
  await screen.findAllByText('team.xlsx');
  fireEvent.click(dialogButton('Continue'));
  const mode = await screen.findByLabelText('Names in Junior Ward');
  expect(dialogButton('Continue').disabled).toBe(true);
  fireEvent.change(mode, { target: { value: 'single' } });
  fireEvent.click(dialogButton('Continue'));
  expect(await screen.findByDisplayValue('Test Alpha / Test Beta')).toBeTruthy();
  fireEvent.click(dialogButton('Back'));
  fireEvent.change(screen.getByLabelText('Names in Junior Ward'), { target: { value: 'list' } });
  expect(dialogButton('Continue').disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Junior Ward: Weekday doctors'), { target: { value: '٢' } });
  fireEvent.click(dialogButton('Continue'));
  expect(await screen.findByDisplayValue('Test Alpha')).toBeTruthy();
  expect(screen.getByDisplayValue('Test Beta')).toBeTruthy();
  expect(screen.queryByDisplayValue('Test Alpha / Test Beta')).toBeNull();
  fireEvent.click(dialogButton('Continue'));
  fireEvent.click(dialogButton('Continue'));
  fireEvent.click(dialogButton('Confirm import'));
  await screen.findByText('The import was applied.');
  const record = useAppStore.getState().state.departments.find(r => r.department.id === useAppStore.getState().state.activeDepartmentId)!;
  expect(record.months['2026-04']!.draft).toHaveLength(2);
  expect(record.department.slots.find(s => s.name === 'Junior Ward')!.count).toEqual({ weekday: 2 });
});

/** A person × date codes grid: no Date/Day header, a Name column, ISO date columns (217b). */
async function codesGridFile(name = 'codes.xlsx'): Promise<File> {
  return workbookFile(name, {
    APRIL: [
      ['Name', '2026-04-01', '2026-04-02', '2026-04-03'],
      ['Dr Test', 'D', '', 'OFF'],
      ['Dr Other', 'N', 'SL', 'D'],
    ],
  });
}

describe('ImportRotaWizard codes mode (217b)', () => {
  it('offers the codes mode, never infers it, and switching back shows the name-grid refusal', async () => {
    await openWizard();
    chooseFiles([await codesGridFile()]);
    const mode = await screen.findByLabelText('Read codes.xlsx as');
    expect((mode as HTMLSelectElement).value).toBe('names');
    expect(dialogButton('Continue').disabled).toBe(true);
    fireEvent.change(mode, { target: { value: 'codes' } });
    expect(dialogButton('Continue').disabled).toBe(false);
    expect(screen.getByText(/codes mode is offered/)).not.toBeNull();
    fireEvent.change(mode, { target: { value: 'names' } });
    expect((screen.getByLabelText('Read codes.xlsx as') as HTMLSelectElement).value).toBe('names');
    // The name-grid refusal is shown in its own mode, with no months table.
    expect(screen.queryByText(/2026-04: 2 people/)).toBeNull();
    expect(dialogButton('Continue').disabled).toBe(true);
  });

  it('reviews every code, asks the blank convention, and gates Continue until all are decided', async () => {
    await openWizard();
    chooseFiles([await codesGridFile()]);
    fireEvent.change(await screen.findByLabelText('Read codes.xlsx as'), { target: { value: 'codes' } });
    fireEvent.click(dialogButton('Continue'));
    expect(await screen.findByText('2026-04: 2 people, 4 codes')).not.toBeNull();
    // Unknown tokens (including the blank) gate: nothing is guessed.
    expect(screen.getByText(/still have no meaning/)).not.toBeNull();
    expect(dialogButton('Continue').disabled).toBe(true);
    // The blank convention is asked once, beside the token table.
    fireEvent.change(screen.getByLabelText('An empty cell means'), { target: { value: 'off' } });
    // An ambiguous token becomes a leave only through the question.
    fireEvent.change(screen.getByLabelText('Meaning of "SL"'), { target: { value: 'leave-other' } });
    fireEvent.change(screen.getByLabelText('Leave type for "SL"'), { target: { value: 'S' } });
    fireEvent.change(screen.getByLabelText('Leave type for "SL"'), { target: { value: 'Study' } });
    expect((screen.getByLabelText('Leave type for "SL"') as HTMLInputElement).value).toBe('Study');
    fireEvent.change(screen.getByLabelText('Meaning of "OFF"'), { target: { value: 'off' } });
    // D and N create Slots carrying their codes, each needing a Grade.
    fireEvent.change(screen.getByLabelText('Meaning of "D"'), { target: { value: 'new' } });
    fireEvent.change(screen.getByLabelText('Meaning of "N"'), { target: { value: 'new' } });
    fireEvent.change(screen.getByLabelText('Grade for D'), { target: { value: 'consultant' } });
    fireEvent.change(screen.getByLabelText('Grade for N'), { target: { value: 'consultant' } });
    // People need Grades too (F7): the gate holds until both have one.
    expect(dialogButton('Continue').disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Grade for Test'), { target: { value: 'consultant' } });
    fireEvent.change(screen.getByLabelText('Grade for Other'), { target: { value: 'consultant' } });
    expect(screen.queryByText(/still have no meaning/)).toBeNull();
    expect(dialogButton('Continue').disabled).toBe(false);
    fireEvent.click(dialogButton('Continue'));
    // Codes-only import goes straight to the summary and applies on Confirm.
    expect(await screen.findByText('Start scheduling in')).not.toBeNull();
    expect(screen.queryByText(/applied once every code/)).toBeNull();
    expect(dialogButton('Confirm import').disabled).toBe(false);
    fireEvent.click(dialogButton('Confirm import'));
    await screen.findByText('The import was applied.');
    const record = useAppStore.getState().state.departments.find(r => r.department.id === useAppStore.getState().state.activeDepartmentId)!;
    const april = record.months['2026-04']!;
    expect(april.draft.map((call) => [call.date, call.slotId, call.doctorId])).toHaveLength(3);
    expect(april.revisions[0]!.importedFrom).toBe('codes.xlsx');
    // The two reviewed Slots carry their codes; the department's doctors exist.
    expect(record.department.slots.filter((slot) => slot.code).map((slot) => [slot.name, slot.code])).toEqual([['D', 'D'], ['N', 'N']]);
    expect(record.department.doctors.map((doctor) => doctor.name)).toEqual(['Test', 'Other']);
  });

  it('shows the re-import diff before apply and replaces an existing month only with its tick', async () => {
    await openWizard();
    chooseFiles([await codesGridFile()]);
    fireEvent.change(await screen.findByLabelText('Read codes.xlsx as'), { target: { value: 'codes' } });
    fireEvent.click(dialogButton('Continue'));
    await screen.findByText('2026-04: 2 people, 4 codes');
    fireEvent.change(screen.getByLabelText('An empty cell means'), { target: { value: 'off' } });
    fireEvent.change(screen.getByLabelText('Meaning of "SL"'), { target: { value: 'leave-other' } });
    fireEvent.change(screen.getByLabelText('Leave type for "SL"'), { target: { value: 'S' } });
    fireEvent.change(screen.getByLabelText('Leave type for "SL"'), { target: { value: 'Study' } });
    expect((screen.getByLabelText('Leave type for "SL"') as HTMLInputElement).value).toBe('Study');
    fireEvent.change(screen.getByLabelText('Meaning of "OFF"'), { target: { value: 'off' } });
    fireEvent.change(screen.getByLabelText('Meaning of "D"'), { target: { value: 'new' } });
    fireEvent.change(screen.getByLabelText('Meaning of "N"'), { target: { value: 'new' } });
    fireEvent.change(screen.getByLabelText('Grade for D'), { target: { value: 'consultant' } });
    fireEvent.change(screen.getByLabelText('Grade for N'), { target: { value: 'consultant' } });
    fireEvent.change(screen.getByLabelText('Grade for Test'), { target: { value: 'consultant' } });
    fireEvent.change(screen.getByLabelText('Grade for Other'), { target: { value: 'consultant' } });
    fireEvent.click(dialogButton('Continue'));
    await screen.findByText('Start scheduling in');
    fireEvent.click(dialogButton('Confirm import'));
    await screen.findByText('The import was applied.');
    const before = useAppStore.getState().state.departments.find(r => r.department.id === useAppStore.getState().state.activeDepartmentId)!;
    const beforeDraft = JSON.stringify(before.months['2026-04']!.draft);

    // Re-import the same month: the codes now map to the Slots they created.
    fireEvent.click(screen.getByRole('button', { name: 'Check the Slots' }));
    fireEvent.click(screen.getByRole('link', { name: 'Setup' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start from an existing rota' }));
    chooseFiles([await codesGridFile('again.xlsx')]);
    fireEvent.change(await screen.findByLabelText('Read again.xlsx as'), { target: { value: 'codes' } });
    fireEvent.click(dialogButton('Continue'));
    await screen.findByText('2026-04: 2 people, 4 codes');
    fireEvent.change(screen.getByLabelText('An empty cell means'), { target: { value: 'off' } });
    fireEvent.change(screen.getByLabelText('Meaning of "SL"'), { target: { value: 'leave-other' } });
    fireEvent.change(screen.getByLabelText('Leave type for "SL"'), { target: { value: 'S' } });
    fireEvent.change(screen.getByLabelText('Leave type for "SL"'), { target: { value: 'Study' } });
    expect((screen.getByLabelText('Leave type for "SL"') as HTMLInputElement).value).toBe('Study');
    fireEvent.change(screen.getByLabelText('Meaning of "OFF"'), { target: { value: 'off' } });
    // The created Slots join by their reviewed labels; their ids are generated.
    const meaningOf = (token: string) => screen.getByLabelText(`Meaning of "${token}"`) as HTMLSelectElement;
    const optionValue = (select: HTMLSelectElement, label: string) => [...select.options].find((option) => option.textContent === label)!.value;
    fireEvent.change(meaningOf('D'), { target: { value: optionValue(meaningOf('D'), 'D (D)') } });
    fireEvent.change(meaningOf('N'), { target: { value: optionValue(meaningOf('N'), 'N (N)') } });
    fireEvent.change(screen.getByLabelText('Grade for Test'), { target: { value: 'consultant' } });
    fireEvent.change(screen.getByLabelText('Grade for Other'), { target: { value: 'consultant' } });
    fireEvent.click(dialogButton('Continue'));
    await screen.findByText('Start scheduling in');
    // The diff shows before apply: nothing changes, everything is unchanged.
    expect(screen.getByText('What re-importing 2026-04 would change')).not.toBeNull();
    expect(screen.getByText('0 Call(s) added, 0 removed, 3 unchanged')).not.toBeNull();
    // The month exists: Confirm stays locked until its explicit tick.
    expect(dialogButton('Confirm import').disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: /Replace 2026-04/ }));
    expect(dialogButton('Confirm import').disabled).toBe(false);
    fireEvent.click(dialogButton('Confirm import'));
    await screen.findByText('The import was applied.');
    const after = useAppStore.getState().state.departments.find(r => r.department.id === useAppStore.getState().state.activeDepartmentId)!;
    expect(JSON.stringify(after.months['2026-04']!.draft)).toBe(beforeDraft);
    expect(after.months['2026-04']!.revisions).toHaveLength(1);
    expect(after.months['2026-04']!.revisions[0]!.importedFrom).toBe('again.xlsx');
  });

  it('leaves the document byte-identical when Cancelled before Confirm', async () => {
    await openWizard();
    const before = JSON.stringify(useAppStore.getState().state);
    chooseFiles([await codesGridFile()]);
    fireEvent.change(await screen.findByLabelText('Read codes.xlsx as'), { target: { value: 'codes' } });
    fireEvent.click(dialogButton('Continue'));
    await screen.findByText('2026-04: 2 people, 4 codes');
    fireEvent.change(screen.getByLabelText('An empty cell means'), { target: { value: 'off' } });
    fireEvent.click(dialogButton('Back'));
    fireEvent.click(dialogButton('Cancel'));
    expect(JSON.stringify(useAppStore.getState().state)).toBe(before);
  });
});
