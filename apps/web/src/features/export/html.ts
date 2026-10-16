/**
 * The read-only page file (plan 012): one self-contained HTML document to
 * send on WhatsApp. No external assets, fonts or URLs of any kind — it
 * works offline as a downloaded file. This is the only export that may
 * carry phones, and only when the Scheduler opted in.
 */
import { PRODUCT_NAME } from '../../brand';
import { HTML_PAGE_COLOURS } from '../../styles/tokens.generated';
import { modelFileName, type HtmlExportModel } from './model';

/** Escapes text and double-quoted attribute values. */
function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

/** A token pair as a CSS `light-dark()` value; the page follows the reader's theme. */
function lightDark({ light, dark }: { light: string; dark: string }): string {
  return `light-dark(${light}, ${dark})`;
}

interface DoctorSchedule {
  name: string;
  entries: string[];
}

/** "By doctor": dates and Slots per doctor, in sheet order. */
function byDoctor(model: HtmlExportModel): DoctorSchedule[] {
  const byName = new Map<string, DoctorSchedule>();
  for (const row of model.rows) {
    model.slotNames.forEach((slotName, slotIndex) => {
      for (const name of row.cellNames?.[slotIndex] ?? (row.cells[slotIndex] ? [row.cells[slotIndex]!] : [])) {
        let doctor = byName.get(name);
        if (!doctor) {
          doctor = { name, entries: [] };
          byName.set(name, doctor);
        }
        doctor.entries.push(`${row.dateLabel} ${row.holiday ? `(${row.holiday})` : ''} — ${slotName}`.replace('  ', ' '));
      }
    });
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The pure page builder. `now` stamps the footer; tests pass it fixed. */
export function buildHtmlPage(model: HtmlExportModel, now: Date = new Date()): string {
  const e = escapeHtml;
  const contactSection = model.includePhones
    ? `<section id="contacts"><h2>Contacts</h2>${model.contacts
        .map(
          (group) => `<h3>${e(group.heading)}</h3><ul>${group.people
            .map((person) => `<li>${e(person.name)}${person.phone ? ` — <span class="phone">${e(person.phone)}</span>` : ''}</li>`)
            .join('')}</ul>`)
        .join('')}</section>`
    : '';
  const revision = model.draft
    ? '<p class="draft-banner" role="note">DRAFT — this is not the published Rota.</p>'
    : `<p class="revision">${e(model.revisionLabel ?? '')} · ${e(model.revisionDate ?? '')}</p>`;
  return `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(model.title)} — ${e(model.monthTitle)}</title>
<style>
:root { color-scheme: light dark; }
body { font-family: system-ui, sans-serif; margin: 0; padding: 1rem; }
h1 { font-size: 1.25rem; margin-block-end: 0.25rem; }
h2 { font-size: 1.05rem; }
.organisation { margin-block: 0; color: inherit; }
.revision, .draft-banner { font-size: 0.9rem; }
.draft-banner { font-weight: 600; }
#find { margin-block: 0.75rem; padding: 0.4rem; inline-size: min(20rem, 100%); }
.scroll { overflow: auto; max-block-size: 80vh; border: 1px solid; margin-block-end: 1rem; }
table { border-collapse: collapse; font-size: 0.85rem; }
th, td { border: 1px solid; padding: 0.2rem 0.45rem; text-align: start; white-space: nowrap; }
thead th { position: sticky; inset-block-start: 0; z-index: 1; background: canvas; }
tbody th { position: sticky; inset-inline-start: 0; background: canvas; }
thead th:first-child { inset-inline-start: 0; z-index: 2; }
.weekend { background: ${lightDark(HTML_PAGE_COLOURS.weekend)}; }
.holiday { background: ${lightDark(HTML_PAGE_COLOURS.holiday)}; }
.n { white-space: normal; overflow-wrap: anywhere; }
mark { background: ${lightDark(HTML_PAGE_COLOURS.mark)}; }
ul { margin-block: 0.25rem; }
li { margin-block: 0.1rem; }
footer { margin-block-start: 1.5rem; font-size: 0.8rem; opacity: 0.75; }
@media print { #find { display: none; } }
</style>
</head>
<body>
<header>
<p class="organisation">${e(model.organisation)}</p>
<h1>${e(model.title)}</h1>
<p class="organisation">${e(model.monthTitle)}</p>
${model.slotLegend ? `<p class="organisation">${e(model.slotLegend.join(' · '))}</p>` : ''}
${revision}
</header>
<label for="find">Find my Calls</label>
<input id="find" type="search" placeholder="Type your name" autocomplete="off">
<div class="scroll">
<table>
<thead><tr><th>Date</th><th>Day</th>${model.slotNames.map((slot) => `<th>${e(slot)}</th>`).join('')}</tr></thead>
<tbody>
${model.rows
  .map(
    (row) => `<tr data-names="${e(row.cells.join(' / '))}"${row.holiday ? ` data-holiday="${e(row.holiday)}"` : ''} class="${row.weekend ? 'weekend' : ''}${row.holiday ? ' holiday' : ''}"><th>${e(row.dateLabel)}</th><td>${e(row.day)}${row.holiday ? ` — ${e(row.holiday)}` : ''}</td>${row.cells
      .map((cell, index) => `<td>${(row.cellNames?.[index] ?? (cell ? [cell] : []))
        .map((name) => `<span class="n">${e(name)}</span>`)
        .join(row.cellNames ? '<br>' : ' / ') || '&nbsp;'}</td>`)
      .join('')}</tr>`,
  )
  .join('\n')}
</tbody>
</table>
</div>
<section id="by-doctor"><h2>By doctor</h2>
${byDoctor(model)
  .map((doctor) => `<details><summary>${e(doctor.name)}</summary><ul>${doctor.entries.map((entry) => `<li>${e(entry)}</li>`).join('')}</ul></details>`)
  .join('\n')}
</section>
${contactSection}
<footer>Read-only copy generated ${e(now.toISOString())}. Works offline. Made with ${e(PRODUCT_NAME)}.</footer>
<script>
(function () {
  var input = document.getElementById('find');
  var rows = Array.prototype.slice.call(document.querySelectorAll('tr[data-names]'));
  var names = Array.prototype.slice.call(document.querySelectorAll('span.n'));
  input.addEventListener('input', function () {
    var q = input.value.trim().toLowerCase();
    rows.forEach(function (row) {
      row.hidden = q !== '' && row.getAttribute('data-names').toLowerCase().indexOf(q) === -1;
    });
    // Each name is a span.n, swapped for a <mark> while it matches; the list
    // keeps whichever element is in the page, so clearing finds the mark.
    names.forEach(function (name, index) {
      var hit = q !== '' && name.textContent.toLowerCase().indexOf(q) !== -1;
      if (hit === (name.nodeName === 'MARK')) return;
      var next = document.createElement(hit ? 'mark' : 'span');
      if (!hit) next.className = 'n';
      next.textContent = name.textContent;
      name.replaceWith(next);
      names[index] = next;
    });
  });
})();
</script>
</body>
</html>
`;
}

/** Builds the page and downloads it as `…-2026-05-1st-revise.html`. */
export async function exportHtml(model: HtmlExportModel): Promise<void> {
  const blob = new Blob([buildHtmlPage(model)], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = modelFileName(model, 'html');
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revoking in the same tick can cancel the download in Safari (plan 011).
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
