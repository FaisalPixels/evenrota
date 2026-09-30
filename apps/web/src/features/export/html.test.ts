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
    expect(draft).toContain('Read-only copy generated 2026-05-04T09:30:00.000Z. Works offline.');
  });

  it('ships the Find-my-Calls search and the by-doctor index', () => {
    const html = page({ includePhones: false });
    expect(html).toContain('<input id="find" type="search"');
    expect(html).toContain('data-names=');
    expect(html).toContain('id="by-doctor"');
    expect(html).toContain('12-May-26 — Consultant');
  });
});
