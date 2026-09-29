import { beforeAll, describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '../../routes';
import { useAppStore } from '../../state/store';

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
  const input = screen.getByLabelText('Choose one or more .xlsx rota files') as HTMLInputElement;
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  fireEvent.change(input);
}

/** A small valid April 2026 workbook the parser accepts. */
async function goodFile(name: string): Promise<File> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('APRIL 2026');
  sheet.addRow(['Date', 'Day', 'Consultant ', 'Senior ']);
  for (let day = 1; day <= 30; day++) sheet.addRow([46112 + day, 'Wed', day % 2 ? 'Dr Test' : 'Dr Other', 'Dr Third']);
  const buffer = (await workbook.xlsx.writeBuffer()) as ArrayBuffer;
  return new File([buffer], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

function badFile(name: string): File {
  return new File([new Uint8Array([1, 2, 3, 4])], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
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
});
