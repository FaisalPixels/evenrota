import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '../../routes';
import { useAppStore } from '../../state/store';
import { parseRotaGrid } from '../../import/rota/parse';
import { readRotaPdf, type PdfRota } from '../../import/rota/pdf';

// The PDF reader itself is covered in Node (import/rota/pdf.test.ts); here it
// is replaced so the wizard's handling of its per-month result is tested in
// jsdom without pdf.js.
vi.mock('../../import/rota/pdf', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../import/rota/pdf')>();
  return { ...actual, readRotaPdf: vi.fn() };
});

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

function monthRota(month: '04' | '05', pages: number[]): PdfRota {
  const days = month === '04' ? 30 : 31;
  const grid = [['Date', 'Day', 'Consultant'], ...Array.from({ length: days }, (_, i) => [`2026-${month}-${String(i + 1).padStart(2, '0')}`, 'Wed', 'Dr Test'])];
  return { ...parseRotaGrid(grid), pages };
}

function choosePdfs(names: string[]) {
  const input = screen.getByLabelText('Choose one or more .xlsx or .pdf rota files') as HTMLInputElement;
  const files = names.map((name) => new File([new Uint8Array([37, 80, 68, 70])], name, { type: 'application/pdf' }));
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  fireEvent.change(input);
}

describe('ImportRotaWizard with PDFs', () => {
  it('lists each month of one PDF with its pages and rejects a month only when another file brought it', async () => {
    vi.mocked(readRotaPdf).mockImplementation(async (file: File) =>
      file.name === 'spring.pdf' ? [monthRota('04', [1, 2]), monthRota('05', [3])] : [monthRota('04', [1])],
    );
    await useAppStore.getState().load();
    useAppStore.getState().createDepartment('PDF Wizard Department', 'saudi-scfhs');
    render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/setup'] })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start from an existing rota' }));

    choosePdfs(['spring.pdf', 'april-copy.pdf']);
    expect(await screen.findByText('spring.pdf (pages 1, 2)')).not.toBeNull();
    expect(screen.getByText('spring.pdf (pages 3)')).not.toBeNull();
    expect(screen.getByText('2026-04: 30 days, 30 Calls')).not.toBeNull();
    expect(screen.getByText('2026-05: 31 days, 31 Calls')).not.toBeNull();
    expect(screen.getByText('april-copy.pdf: a file for 2026-04 was already added. One file per month.')).not.toBeNull();
  });
});
