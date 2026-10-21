import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import ExcelJS from 'exceljs';
import { ImportDirectoryDialog } from './ImportDirectoryDialog';
import { createHospital } from './ops';
import { useAppStore } from '../../state/store';
import { sampleDepartmentRecord } from '../../state/factory';
import type { HospitalRecord } from './types';

// jsdom has the <dialog> element but no showModal(), which Dialog needs.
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

function seedHospital(withEntries: HospitalRecord['entries'] = []): HospitalRecord {
  const [hospital] = createHospital([], { name: 'Ward A Hospital' }, { newId: () => 'hospital-1', today: () => '2026-04-01' });
  const record = { ...hospital!, entries: withEntries };
  useAppStore.setState((s) => ({ state: { ...s.state, hospitals: [record] } }));
  return record;
}

function seedDepartmentWithDoctors() {
  const record = sampleDepartmentRecord({ newId: () => `doc-${Math.random()}` });
  useAppStore.setState((s) => ({ state: { ...s.state, departments: [record], activeDepartmentId: record.department.id } }));
  return record;
}

function hospitals(): HospitalRecord[] {
  return useAppStore.getState().state.hospitals;
}

function valueOf(element: HTMLElement): string {
  return (element as HTMLInputElement | HTMLSelectElement).value;
}

/** Walks the paste path to the columns stage and returns its dialog scope. */
async function pasteToColumns(text: string) {
  render(<ImportDirectoryDialog hospital={hospitals()[0]!} onClose={() => {}} />);
  fireEvent.change(screen.getByLabelText('Paste from a spreadsheet'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy());
  return screen.getByRole('dialog');
}

beforeEach(() => {
  useAppStore.setState((s) => ({ state: { ...s.state, departments: [], activeDepartmentId: null, hospitals: [] } }));
});

describe('ImportDirectoryDialog: paste journey', () => {
  it('reviews detected pairs and confirmed rows land as suggested excel entries', async () => {
    seedHospital();
    const dialog = await pasteToColumns('Department\tExt\tDepartment\tExt\nKitchen\t0123\tLab\t0456');
    // The columns stage shows both detected pairs before anything is saved.
    expect(valueOf(within(dialog).getByLabelText('Pair 1: Service column'))).toBe('0');
    expect(valueOf(within(dialog).getByLabelText('Pair 2: Service column'))).toBe('2');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));

    expect(within(dialog).getByText('2 services will be added as unverified suggestions.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Import' }));

    await waitFor(() => expect(within(dialog).getByText('2 entries added as unverified suggestions.')).toBeTruthy());
    const entries = hospitals()[0]!.entries;
    expect(entries.map((e) => [e.service, e.number, e.status, e.provenance])).toEqual([
      ['Kitchen', '0123', 'suggested', 'excel'],
      ['Lab', '0456', 'suggested', 'excel'],
    ]);
  });

  it('keeps focus in a Service field while the user types (the row is not rebuilt per keystroke)', async () => {
    seedHospital();
    const dialog = await pasteToColumns('Department\tExt\nKitchen\t0123');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
    const field = within(dialog).getByDisplayValue('Kitchen');
    field.focus();
    fireEvent.change(field, { target: { value: 'Kitchens' } });
    expect(document.activeElement).toBe(field);
    expect(within(dialog).getByDisplayValue('Kitchens')).toBe(field);
  });

  it('keeps the column mapping when the user goes Back to the source and Continues', async () => {
    seedHospital();
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Directory');
    sheet.addRow(['Department', 'Ext']);
    sheet.addRow(['Kitchen', '0123']);
    const file = new File([await workbook.xlsx.writeBuffer()], 'directory.xlsx');
    render(<ImportDirectoryDialog hospital={hospitals()[0]!} onClose={() => {}} />);
    const dialog = screen.getByRole('dialog');
    const input = dialog.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect((within(dialog).getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
    const header = within(dialog).getByRole('checkbox', { name: /header/i }) as HTMLInputElement;
    fireEvent.click(header);
    expect(header.checked).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Back' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
    expect((within(dialog).getByRole('checkbox', { name: /header/i }) as HTMLInputElement).checked).toBe(false);
  });

  it('saves nothing before Confirm: cancelling at review leaves the directory empty', async () => {
    seedHospital();
    const dialog = await pasteToColumns('Department\tExt\nKitchen\t0123');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
    // The later stages offer Back, not Cancel; backing out to the source
    // and cancelling there saves nothing.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Back' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Back' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(hospitals()[0]!.entries).toEqual([]);
  });

  it('counts marker cells and unticks in-file duplicates in the review', async () => {
    seedHospital();
    const dialog = await pasteToColumns('Department\tExt\nKitchen\t0123\nRadiology\t-\nkitchen\t0123');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));

    expect(within(dialog).getByText('1 marker or blank cell was skipped.')).toBeTruthy();
    expect(within(dialog).getByText('Same service and number as row 1')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Import' }));
    await waitFor(() => expect(within(dialog).getByText('1 entry added as unverified suggestions.')).toBeTruthy());
    expect(hospitals()[0]!.entries.map((e) => e.service)).toEqual(['Kitchen']);
  });

  it('edits in review: an unticked row stays out and an edited number lands exactly', async () => {
    seedHospital();
    const dialog = await pasteToColumns('Department\tExt\nKitchen\t0123\nLab\t0456');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
    fireEvent.click(within(dialog).getByLabelText('Import Lab'));
    fireEvent.change(within(dialog).getByLabelText('Number for row 1'), { target: { value: '٠١٢٣' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Import' }));

    await waitFor(() => expect(within(dialog).getByText('1 entry added as unverified suggestions.')).toBeTruthy());
    expect(hospitals()[0]!.entries.map((e) => [e.service, e.number])).toEqual([['Kitchen', '0123']]);
  });

  it('refuses an invalid hand edit instead of saving it', async () => {
    seedHospital();
    const dialog = await pasteToColumns('Department\tExt\nKitchen\t0123');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
    fireEvent.change(within(dialog).getByLabelText('Number for row 1'), { target: { value: 'ask the desk' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Import' }));

    expect(within(dialog).getByText(/Fix the highlighted rows/)).toBeTruthy();
    expect(hospitals()[0]!.entries).toEqual([]);
  });
});

describe('ImportDirectoryDialog: never-staff regressions', () => {
  it('importing a directory-shaped file changes no department\'s doctors', async () => {
    seedHospital();
    const record = seedDepartmentWithDoctors();
    const doctorsBefore = record.department.doctors.map((d) => ({ ...d }));

    const dialog = await pasteToColumns('Department\tExt\nKitchen\t0123\nLab\t0456');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Import' }));
    await waitFor(() => expect(within(dialog).getByText('2 entries added as unverified suggestions.')).toBeTruthy());

    const after = useAppStore.getState().state.departments[0]!;
    expect(after.department.doctors).toEqual(doctorsBefore);
    expect(after.department.units).toEqual(record.department.units);
    expect(hospitals()[0]!.entries).toHaveLength(2);
  });

  it('imports a Name/Grade/Phone sheet as zero entries with the refusal shown', async () => {
    seedHospital();
    const record = seedDepartmentWithDoctors();
    const dialog = await pasteToColumns('Name\tGrade\tMobile\nTest Resident A\tJunior Resident\t0500000001');

    expect(within(dialog).getByRole('alert').textContent).toContain('No service/number pairs found.');
    expect((within(dialog).getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(true);
    expect(hospitals()[0]!.entries).toEqual([]);
    expect(useAppStore.getState().state.departments[0]!.department.doctors).toEqual(record.department.doctors);
  });
});

describe('ImportDirectoryDialog: re-import is a reviewed diff', () => {
  it('unticks verbatim rows and keeps changed numbers for the user', async () => {
    seedHospital([
      { id: 'e-1', service: 'Kitchen', serviceAr: 'المطبخ', contactType: 'extension', number: '0123', provenance: 'manual', status: 'confirmed' },
    ]);
    const dialog = await pasteToColumns('Department\tExt\nKitchen\t0123\nKitchen\t0456\nLab\t0333');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));

    expect(within(dialog).getByText('Already in the directory')).toBeTruthy();
    expect(within(dialog).getByText(/The existing entry has 0123/)).toBeTruthy();
    expect(within(dialog).getByText('2 services will be added as unverified suggestions.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Import' }));

    await waitFor(() => expect(within(dialog).getByText('2 entries added as unverified suggestions.')).toBeTruthy());
    const entries = hospitals()[0]!.entries;
    // The manual Kitchen is untouched; no second copy of Kitchen 0123 exists.
    expect(entries.map((e) => [e.service, e.number, e.provenance])).toEqual([
      ['Kitchen', '0123', 'manual'],
      ['Kitchen', '0456', 'excel'],
      ['Lab', '0333', 'excel'],
    ]);
  });
});

describe('ImportDirectoryDialog: file sources', () => {
  it('loads an .xlsx file through the shared reader and imports its pairs', async () => {
    seedHospital();
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Directory');
    sheet.addRow(['Department', 'Ext', 'Department', 'Ext']);
    sheet.addRow(['Kitchen', '0123', 'Lab', '0456']);
    const file = new File([await workbook.xlsx.writeBuffer()], 'directory.xlsx');

    render(<ImportDirectoryDialog hospital={hospitals()[0]!} onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText('Choose a .xlsx, .csv or .txt file'), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByText('Loaded directory.xlsx.')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    const dialog = screen.getByRole('dialog');
    expect(valueOf(within(dialog).getByLabelText('Pair 1: Service column'))).toBe('0');
    expect(valueOf(within(dialog).getByLabelText('Pair 2: Service column'))).toBe('2');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Import' }));
    await waitFor(() => expect(within(dialog).getByText('2 entries added as unverified suggestions.')).toBeTruthy());
    expect(hospitals()[0]!.entries.map((e) => [e.service, e.number])).toEqual([
      ['Kitchen', '0123'],
      ['Lab', '0456'],
    ]);
  });
});
