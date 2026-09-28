import {
  WEEKDAY_LONG,
  addDays,
  datesInMonth,
  formatHour,
  monthLabel,
  weekdayOf,
  type MonthKey,
} from '../dates';
import {
  displayName,
  isHoliday,
  isOnLeave,
  isOpdDay,
  isOrDay,
  isWeekendDay,
  indexForMonth,
  rotaForMonth,
} from '../calendar';
import { validateMonth } from '../validator';
import { fairnessReport } from '../fairness';
import { GRADE_LABELS, type AppState } from '../types';

function esc(value: string | undefined, fallback = '—'): string {
  const text = (value ?? '').trim();
  const safe = text.length ? text : fallback;
  return safe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * A self-contained printable page: the ward can put this on the wall or turn it
 * into a PDF from the browser's print dialog (and the iOS app reuses the same
 * HTML through expo-print, so both produce the same document).
 */
export function buildRotaPrintHtml(state: AppState, month: MonthKey, departmentName = 'Department'): string {
  const index = indexForMonth(state, month);
  const rota = rotaForMonth(state, month);
  const validation = validateMonth(state, month);
  const fairness = fairnessReport(state, month);
  const startHour = state.settings.callStartHour;

  const rows = datesInMonth(month)
    .map((date) => {
      const day = rota.assignments[date] ?? {};
      const previous = rota.assignments[addDays(date, -1)] ?? {};
      const orTeams = state.teams.filter((team) => isOrDay(index, team.id, date)).map((t) => t.name);
      const opdTeams = state.teams.filter((team) => isOpdDay(index, team.id, date)).map((t) => t.name);
      const leave = state.leaves.filter((l) => isOnLeave(index, l.personId, date));
      const violations = validation.byDate[date] ?? [];
      const resident = day.residentId ? index.residents.get(day.residentId) : undefined;
      const gradeTag = resident?.grade
        ? `<span class="tag grade">${esc(GRADE_LABELS[resident.grade])}</span>`
        : '';
      const classes = [
        isWeekendDay(index, date) ? 'weekend' : '',
        isHoliday(index, date) ? 'holiday' : '',
      ]
        .filter(Boolean)
        .join(' ');

      return `<tr class="${classes}">
        <td class="date"><strong>${date.slice(8)}</strong><span>${WEEKDAY_LONG[weekdayOf(date)].slice(0, 3)}</span></td>
        <td>${esc(displayName(index, day.residentId, 'Not covered'))} ${gradeTag}</td>
        <td>${esc(displayName(index, day.consultantId, 'Not covered'))}</td>
        <td class="muted">${esc(displayName(index, previous.residentId, ''), '')}</td>
        <td>${orTeams.map((t) => `<span class="tag or">${esc(t)} OR</span>`).join(' ')}</td>
        <td>${opdTeams.map((t) => `<span class="tag opd">${esc(t)} OPD</span>`).join(' ')}</td>
        <td class="muted">${leave.map((l) => esc(displayName(index, l.personId))).join(', ')}</td>
        <td class="warn">${violations.map((v) => esc(v.message)).join('<br>')}</td>
      </tr>`;
    })
    .join('\n');

  const fairnessRows = fairness.residents
    .map((r) => {
      const grade = index.residents.get(r.personId)?.grade;
      return `<tr><td>${esc(r.name)}${
        grade ? ` <span class="tag grade">${esc(GRADE_LABELS[grade])}</span>` : ''
      }</td><td>${r.total}</td><td>${r.weekend}</td><td>${r.holiday}</td><td>${
        r.avgGapDays ?? '—'
      }</td></tr>`;
    })
    .join('\n');

  const consultantRows = fairness.consultants
    .map((r) => `<tr><td>${esc(r.name)}</td><td>${r.total}</td><td>${r.weekend}</td><td>${r.holiday}</td></tr>`)
    .join('\n');

  const hardCount = validation.hardCount;
  const status =
    rota.publishedAt === null
      ? 'DRAFT — not published'
      : rota.isRevised
        ? `REVISED since publication (${rota.publishedAt.slice(0, 10)})`
        : `Published ${rota.publishedAt.slice(0, 10)}`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${esc(departmentName)} — on-call rota ${esc(monthLabel(month))}</title>
<style>
  @page { size: A4 landscape; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
         color: #0f172a; margin: 0; font-size: 11px; }
  header { display: flex; justify-content: space-between; align-items: flex-end;
           border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 12px; }
  h1 { font-size: 18px; margin: 0 0 2px; letter-spacing: -0.01em; }
  .sub { color: #475569; font-size: 11px; }
  .status { font-weight: 600; font-size: 11px; }
  .status.draft { color: #b45309; }
  .status.revised { color: #b91c1c; }
  table { width: 100%; border-collapse: collapse; }
  th { text-align: left; font-size: 9px; text-transform: uppercase; letter-spacing: 0.06em;
       color: #64748b; border-bottom: 1px solid #cbd5e1; padding: 4px 6px; }
  td { padding: 4px 6px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
  tr.weekend td { background: #f8fafc; }
  tr.holiday td { background: #fef9c3; }
  td.date { white-space: nowrap; }
  td.date span { color: #94a3b8; margin-left: 4px; }
  .muted { color: #94a3b8; }
  .tag { display: inline-block; font-size: 9px; padding: 1px 5px; border-radius: 999px; margin: 0 2px 2px 0; }
  .tag.or { background: #fee2e2; color: #991b1b; }
  .tag.opd { background: #e0e7ff; color: #3730a3; }
  .tag.grade { background: #dcfce7; color: #166534; }
  .warn { color: #b91c1c; font-size: 10px; }
  .cols { display: flex; gap: 20px; margin-top: 16px; }
  .cols > section { flex: 1; }
  h2 { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: #475569;
       margin: 0 0 6px; }
  .note { margin-top: 12px; font-size: 10px; color: #64748b; }
</style>
</head>
<body>
<header>
  <div>
    <h1>${esc(departmentName)} — on-call rota</h1>
    <div class="sub">${esc(monthLabel(month))} · ${formatHour(startHour)} handover · 24-hour calls
      · weekend ${esc(state.settings.weekendDays.map((d) => WEEKDAY_LONG[d].slice(0, 3)).join(' & '))}
      · min ${state.settings.minGapDays} clear nights</div>
  </div>
  <div class="status ${rota.publishedAt === null ? 'draft' : rota.isRevised ? 'revised' : ''}">
    ${esc(status)}<br />
    <span class="sub">${hardCount === 0 ? 'No hard conflicts' : `${hardCount} conflict(s) to resolve`}${
      validation.softCount ? ` · ${validation.softCount} soft` : ''
    }</span>
  </div>
</header>

<table>
  <thead>
    <tr>
      <th>Date</th><th>On-call resident</th><th>On-call consultant</th>
      <th>Post-call</th><th>Theatre</th><th>Clinic</th><th>On leave</th><th>Warnings</th>
    </tr>
  </thead>
  <tbody>
${rows}
  </tbody>
</table>

<div class="cols">
  <section>
    <h2>Resident call counts</h2>
    <table>
      <thead><tr><th>Resident</th><th>Calls</th><th>Weekend</th><th>Holiday</th><th>Avg gap</th></tr></thead>
      <tbody>${fairnessRows}</tbody>
    </table>
  </section>
  <section>
    <h2>Consultant call counts</h2>
    <table>
      <thead><tr><th>Consultant</th><th>Calls</th><th>Weekend</th><th>Holiday</th></tr></thead>
      <tbody>${consultantRows}</tbody>
    </table>
  </section>
</div>

<p class="note">Generated from the on-call rota app${state.settings.currentUserId ? '' : ''} ·
post-call day is the day after a 24-hour call. Public holidays in this rota:
${esc(state.holidays.filter((h) => h.startsWith(month)).join(', '), 'none listed')}.</p>
</body>
</html>`;
}
