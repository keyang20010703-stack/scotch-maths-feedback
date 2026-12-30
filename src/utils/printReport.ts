import type { StudentResultItem } from '../types';
import { calcPercentage, formatPercent, formatScore, formatShortDate, getGradeBand } from './format';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatLinesHtml(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return '';
  if (lines.every((l) => l.startsWith('•') || l.startsWith('-') || l.startsWith('*'))) {
    return `<ul>${lines
      .map((l) => `<li>${escapeHtml(l.replace(/^[•\-*]\s*/, ''))}</li>`)
      .join('')}</ul>`;
  }
  return lines.map((l) => `<p>${escapeHtml(l)}</p>`).join('');
}

export interface PrintableReportData {
  schoolName: string;
  portalName: string;
  studentName: string;
  studentCode: string;
  className: string;
  term: string;
  title: string;
  summary: string;
  strengths: string;
  growthAreas: string;
  recommendations: string;
  effortRating: string;
  homeworkRating: string;
  participationRating: string;
  showGradeBands: boolean;
  results: StudentResultItem[];
}

export function openPrintableReport(data: PrintableReportData): void {
  const numericPcts = data.results
    .filter((r) => !r.absent && r.score !== null)
    .map((r) => calcPercentage(r.score, r.max_score) ?? 0);
  const avgPct =
    numericPcts.length > 0
      ? Math.round((numericPcts.reduce((a, b) => a + b, 0) / numericPcts.length) * 10) / 10
      : null;
  const avgGrade = data.showGradeBands ? getGradeBand(avgPct) : null;

  const habits = [
    data.effortRating ? { label: 'Effort', value: data.effortRating } : null,
    data.homeworkRating ? { label: 'Homework', value: data.homeworkRating } : null,
    data.participationRating ? { label: 'Participation', value: data.participationRating } : null,
  ].filter((h): h is { label: string; value: string } => h !== null);

  const assessmentRows = data.results
    .map((r) => {
      const pct = r.absent ? null : calcPercentage(r.score, r.max_score);
      const grade = data.showGradeBands ? getGradeBand(pct) : null;
      return `
        <tr>
          <td><strong>${escapeHtml(r.title)}</strong>${
            r.topic_focus ? `<div class="sub">${escapeHtml(r.topic_focus)}</div>` : ''
          }</td>
          <td>${escapeHtml(r.category)}</td>
          <td>${escapeHtml(formatShortDate(r.assessment_date))}</td>
          <td class="num">${
            r.absent ? 'Absent' : `${formatScore(r.score)} / ${formatScore(r.max_score)}`
          }</td>
          <td class="num">${
            r.absent ? '—' : `${formatPercent(pct)}${grade ? ` (${grade})` : ''}`
          }</td>
        </tr>
      `;
    })
    .join('');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(data.studentName)} — ${escapeHtml(data.title)}</title>
  <style>
    @page { margin: 16mm; size: A4; }
    * { box-sizing: border-box; }
    body {
      font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      color: #0F172A;
      margin: 0;
      padding: 28px;
      background: #FFFFFF;
      line-height: 1.55;
      font-size: 13px;
    }
    .sheet { max-width: 760px; margin: 0 auto; }
    .header {
      border-top: 5px solid #9B1C2E;
      padding-top: 18px;
      padding-bottom: 16px;
      border-bottom: 1px solid #E2E8F0;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 16px;
    }
    .school { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #9B1C2E; }
    h1 { margin: 4px 0 0; font-size: 22px; font-weight: 800; letter-spacing: -0.02em; }
    .meta { text-align: right; font-size: 12px; color: #475569; }
    .meta strong { color: #0F172A; font-size: 14px; display: block; }
    .kpi-row {
      display: flex;
      gap: 12px;
      margin: 18px 0;
      flex-wrap: wrap;
    }
    .kpi {
      flex: 1;
      min-width: 120px;
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      border-radius: 10px;
      padding: 10px 14px;
    }
    .kpi-label { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #64748B; }
    .kpi-val { font-size: 16px; font-weight: 700; margin-top: 2px; color: #0F172A; }
    .section { margin-top: 20px; }
    .section-title {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.07em;
      color: #64748B;
      margin: 0 0 8px;
    }
    .narrative {
      background: #F8FAFC;
      border-left: 3px solid #9B1C2E;
      padding: 14px 16px;
      border-radius: 0 10px 10px 0;
      font-size: 13.5px;
      color: #1E293B;
      white-space: pre-line;
    }
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 16px; }
    .box {
      border: 1px solid #E2E8F0;
      border-radius: 10px;
      padding: 12px 14px;
    }
    .box.green { background: #F0FDF4; border-color: #BBF7D0; }
    .box.amber { background: #FFFBEB; border-color: #FDE68A; }
    .box h3 { margin: 0 0 6px; font-size: 12px; font-weight: 700; color: #0F172A; }
    .box ul { margin: 0; padding-left: 16px; }
    .box li { margin-bottom: 4px; font-size: 12.5px; }
    .box p { margin: 0 0 4px; font-size: 12.5px; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 12px; }
    th {
      text-align: left;
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #64748B;
      padding: 8px 10px;
      border-bottom: 1px solid #CBD5E1;
      background: #F8FAFC;
    }
    td { padding: 8px 10px; border-bottom: 1px solid #E2E8F0; vertical-align: top; }
    td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .sub { font-size: 11px; color: #64748B; margin-top: 2px; }
    .footer {
      margin-top: 28px;
      padding-top: 12px;
      border-top: 1px solid #E2E8F0;
      display: flex;
      justify-content: space-between;
      font-size: 11px;
      color: #94A3B8;
    }
    .no-print {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-bottom: 16px;
    }
    .btn {
      border: none;
      background: #9B1C2E;
      color: #FFF;
      font-weight: 600;
      font-size: 12px;
      padding: 8px 16px;
      border-radius: 8px;
      cursor: pointer;
    }
    @media print {
      body { padding: 0; }
      .no-print { display: none; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="no-print">
      <button class="btn" onclick="window.print()">Print / Save as PDF</button>
    </div>

    <div class="header">
      <div>
        <div class="school">${escapeHtml(data.schoolName)}</div>
        <h1>${escapeHtml(data.title)}</h1>
      </div>
      <div class="meta">
        <strong>${escapeHtml(data.studentName)}</strong>
        ${escapeHtml(data.className)} · ${escapeHtml(data.studentCode)}<br />
        ${escapeHtml(data.term)}
      </div>
    </div>

    <div class="kpi-row">
      <div class="kpi">
        <div class="kpi-label">Overall Average</div>
        <div class="kpi-val">${avgPct !== null ? `${formatPercent(avgPct)}${avgGrade ? ` · ${avgGrade}` : ''}` : '—'}</div>
      </div>
      ${habits
        .map(
          (h) => `
        <div class="kpi">
          <div class="kpi-label">${escapeHtml(h.label)}</div>
          <div class="kpi-val" style="font-size: 14px;">${escapeHtml(h.value)}</div>
        </div>`
        )
        .join('')}
    </div>

    <div class="section">
      <div class="section-title">Teacher Report Summary</div>
      <div class="narrative">${escapeHtml(data.summary)}</div>
    </div>

    ${
      data.strengths || data.growthAreas
        ? `<div class="grid-2">
            ${
              data.strengths
                ? `<div class="box green"><h3>Key Strengths</h3>${formatLinesHtml(data.strengths)}</div>`
                : ''
            }
            ${
              data.growthAreas
                ? `<div class="box amber"><h3>Areas for Growth</h3>${formatLinesHtml(data.growthAreas)}</div>`
                : ''
            }
          </div>`
        : ''
    }

    ${
      data.recommendations
        ? `<div class="section">
            <div class="section-title">Recommendations for Next Term</div>
            <div class="box">${formatLinesHtml(data.recommendations)}</div>
          </div>`
        : ''
    }

    ${
      data.results.length > 0
        ? `<div class="section">
            <div class="section-title">Assessment Summary</div>
            <table>
              <thead>
                <tr>
                  <th>Assessment</th>
                  <th>Type</th>
                  <th>Date</th>
                  <th class="num">Score</th>
                  <th class="num">Result</th>
                </tr>
              </thead>
              <tbody>${assessmentRows}</tbody>
            </table>
          </div>`
        : ''
    }

    <div class="footer">
      <span>${escapeHtml(data.portalName)} · Confidential Student Report</span>
      <span>Generated ${escapeHtml(formatShortDate(new Date().toISOString()))}</span>
    </div>
  </div>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=900,height=820');
  if (!win) {
    window.alert('Please allow pop-ups to print or save the PDF report.');
    return;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
}
