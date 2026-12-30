export function calcPercentage(score: number | null, maxScore: number): number | null {
  if (score === null || !Number.isFinite(score) || !Number.isFinite(maxScore) || maxScore <= 0) {
    return null;
  }
  return Math.round((score / maxScore) * 1000) / 10;
}

export function formatScore(score: number | null): string {
  if (score === null || !Number.isFinite(score)) return '—';
  return Number.isInteger(score) ? String(score) : String(Math.round(score * 100) / 100);
}

export function formatPercent(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return '—';
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(1)}%`;
}

export function getGradeBand(pct: number | null): string | null {
  if (pct === null) return null;
  if (pct >= 90) return 'A+';
  if (pct >= 80) return 'A';
  if (pct >= 75) return 'B+';
  if (pct >= 70) return 'B';
  if (pct >= 65) return 'C+';
  if (pct >= 60) return 'C';
  if (pct >= 50) return 'D';
  return 'E';
}

export function getScoreColorClass(pct: number | null): string {
  if (pct === null) return 'text-slate-400';
  if (pct >= 80) return 'text-emerald-700';
  if (pct >= 65) return 'text-slate-900';
  if (pct >= 50) return 'text-amber-700';
  return 'text-rose-700';
}

export function getScoreBarColor(pct: number | null): string {
  if (pct === null) return 'bg-slate-200';
  if (pct >= 80) return 'bg-emerald-500';
  if (pct >= 65) return 'bg-[#9B1C2E]';
  if (pct >= 50) return 'bg-amber-500';
  return 'bg-rose-500';
}

export function formatShortDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const normalized = dateStr.length === 10 ? `${dateStr}T00:00:00` : dateStr;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDayMonth(dateStr: string | null | undefined): string {
  if (!dateStr) return '';
  const normalized = dateStr.length === 10 ? `${dateStr}T00:00:00` : dateStr;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>) {
  const escapeCell = (val: string | number | null | undefined): string => {
    const str = val === null || val === undefined ? '' : String(val);
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
