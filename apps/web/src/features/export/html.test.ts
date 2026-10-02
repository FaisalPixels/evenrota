import { describe, expect, it } from 'vitest';
import { buildHtmlExportModel } from './model';
import { buildHtmlPage } from './html';
import { department } from './test-fixtures';

const FIXED_NOW = new Date('2026-05-04T09:30:00Z');

function page(opts: { includePhones: boolean }): string {
  return buildHtmlPage(buildHtmlExportModel(department(), '2026-05', opts), FIXED_NOW);
}

describe('buildHtmlPage', () => {
  it('is self-contained: no external URLs and no src attributes', () => {
    const html = page({ includePhones: true });
    expect(html).toMatch(/^<!DOCTYPE html>/);
    expect(html).toContain('<html lang="en" dir="ltr">');
    expect(html).toContain('<meta name="viewport"');
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).not.toMatch(/\ssrc=/i);
    expect(html).not.toMatch(/<link|<img|<iframe|<object|@import|url\(/);
  });

  it('renders injection-shaped names as escaped text', () => {
    const html = page({ includePhones: false }).replace('Dr. Cons One', '<script>alert(1)</script>');
    const rebuilt = buildHtmlPage(
      buildHtmlExportModel(department((record) => {
        record.department.doctors[0]!.name = '<script>alert(1)</script>';
      }), '2026-05', { includePhones: false }),
      FIXED_NOW,
    );
    expect(rebuilt).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(rebuilt).not.toContain('<script>alert(1)</script>');
    void html;
  });

  it('carries phones only when opted in, with the contact section', () => {
    const off = page({ includePhones: false });
    expect(off).not.toContain('0500000001');
    expect(off).not.toContain('id="contacts"');

    const on = page({ includePhones: true });
    expect(on).toContain('0500000001');
    expect(on).toContain('id="contacts"');
    expect(on).toContain('Dr. Jun One — <span class="phone">0500000001</span>');
  });

  it('marks a Draft, labels a revision, and stamps the footer', () => {
    const published = page({ includePhones: false });
    expect(published).toContain('1st revise · 04/05/2026');
    expect(published).not.toContain('class="draft-banner"');

    const unpublished = department((record) => {
      record.months['2026-05'] = { month: '2026-05', draft: [], pinned: [], revisions: [] };
    });
    const draft = buildHtmlPage(buildHtmlExportModel(unpublished, '2026-05', { includePhones: false }), FIXED_NOW);
    expect(draft).toContain('DRAFT — this is not the published Rota.');
    expect(draft).toContain('<footer>Read-only copy generated 2026-05-04T09:30:00.000Z. Works offline. Made with Evenrota.</footer>');
  });

  it('ships the Find-my-Calls search and the by-doctor index', () => {
    const html = page({ includePhones: false });
    expect(html).toContain('<input id="find" type="search"');
    expect(html).toContain('data-names=');
    expect(html).toContain('id="by-doctor"');
    expect(html).toContain('12-May-26 — Consultant');
  });

  it('highlights a search in Find my Calls and clears the highlight when the search is cleared', () => {
    // Run the page's own script against its own markup in this jsdom
    // document (markup set through innerHTML never runs scripts by itself).
    const parsed = new DOMParser().parseFromString(page({ includePhones: false }), 'text/html');
    document.body.innerHTML = parsed.body.innerHTML;
    try {
      new Function(parsed.querySelector('script')!.textContent!)();
      const input = document.getElementById('find') as HTMLInputElement;
      const search = (text: string) => {
        input.value = text;
        input.dispatchEvent(new Event('input'));
      };
      search('Cons One');
      expect(document.querySelectorAll('table mark')).toHaveLength(1);
      expect(document.querySelector('table mark')!.textContent).toBe('Dr. Cons One');
      search('Cons On'); // still a hit while typing: stays highlighted once
      expect(document.querySelectorAll('table mark')).toHaveLength(1);
      search('Jun One'); // another name: the first highlight goes
      expect([...document.querySelectorAll('table mark')].map((mark) => mark.textContent)).toEqual(['Dr. Jun One']);
      search('');
      expect(document.querySelectorAll('table mark')).toHaveLength(0);
      expect(document.querySelectorAll('table span.n')).toHaveLength(2);
      expect([...document.querySelectorAll('tr[data-names]')].every((row) => !(row as HTMLElement).hidden)).toBe(true);
    } finally {
      document.body.innerHTML = '';
    }
  });

  it('sticks the header row to the top and only the first column to the inline start', () => {
    const style = page({ includePhones: false }).match(/<style>([\s\S]*?)<\/style>/)![1]!;
    /** The declarations of every rule whose selector list names `selector`. */
    const declarations = (selector: string): string =>
      [...style.matchAll(/([^{}]+)\{([^}]*)\}/g)]
        .filter((rule) => rule[1]!.split(',').map((part) => part.trim()).includes(selector))
        .map((rule) => rule[2]!)
        .join(';');
    expect(declarations('thead th')).toMatch(/position:\s*sticky/);
    expect(declarations('thead th')).toMatch(/inset-block-start:\s*0/);
    expect(declarations('thead th')).not.toMatch(/inset-inline-start/);
    // The date column (row headers) and its header cell stick to the start edge.
    expect(declarations('tbody th')).toMatch(/position:\s*sticky/);
    expect(declarations('tbody th')).toMatch(/inset-inline-start:\s*0/);
    expect(declarations('thead th:first-child')).toMatch(/inset-inline-start:\s*0/);
    // The table scrolls in its own box, so the sticky header has a block axis to stick in.
    expect(declarations('.scroll')).toMatch(/max-block-size/);
  });
});
