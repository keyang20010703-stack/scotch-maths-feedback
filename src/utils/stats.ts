import type { AssessmentQuestion, CohortBand, MarkingEntryRow, QuestionScoreRow } from '../types';

export interface CohortStats {
  count: number;
  mean: number | null;
  median: number | null;
  sd: number | null;
  q1: number | null;
  q2: number | null;
  q3: number | null;
  p15: number | null;
  p85: number | null;
  min: number | null;
  max: number | null;
}

export interface StudentCohortStanding {
  percentile: number | null;
  band: CohortBand;
  zScore: number | null;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function percentileInc(sorted: number[], p: number): number | null {
  const n = sorted.length;
  if (n === 0) return null;
  if (n === 1) return round1(sorted[0]);
  const pos = p * (n - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return round1(sorted[lo]);
  return round1(sorted[lo] + (pos - lo) * (sorted[hi] - sorted[lo]));
}

export function computeCohortStats(values: number[]): CohortStats {
  const clean = values.filter((v) => Number.isFinite(v));
  const n = clean.length;
  if (n === 0) {
    return {
      count: 0,
      mean: null,
      median: null,
      sd: null,
      q1: null,
      q2: null,
      q3: null,
      p15: null,
      p85: null,
      min: null,
      max: null,
    };
  }
  const sorted = [...clean].sort((a, b) => a - b);
  const meanRaw = clean.reduce((sum, v) => sum + v, 0) / n;
  const variance = clean.reduce((sum, v) => sum + (v - meanRaw) ** 2, 0) / n;
  const sdRaw = Math.sqrt(variance);
  const median = percentileInc(sorted, 0.5);

  return {
    count: n,
    mean: round1(meanRaw),
    median,
    sd: n >= 2 ? round2(sdRaw) : null,
    q1: percentileInc(sorted, 0.25),
    q2: median,
    q3: percentileInc(sorted, 0.75),
    p15: percentileInc(sorted, 0.15),
    p85: percentileInc(sorted, 0.85),
    min: round1(sorted[0]),
    max: round1(sorted[n - 1]),
  };
}

export function computeStudentStanding(
  value: number | null,
  cohortValues: number[]
): StudentCohortStanding {
  if (value === null || !Number.isFinite(value)) {
    return { percentile: null, band: '', zScore: null };
  }
  const clean = cohortValues.filter((v) => Number.isFinite(v));
  const n = clean.length;
  if (n < 2) {
    return { percentile: null, band: '', zScore: null };
  }

  let below = 0;
  let equal = 0;
  for (const v of clean) {
    if (v < value) below++;
    else if (v === value) equal++;
  }

  const pct = round1(((below + 0.5 * equal) / n) * 100);
  const band: CohortBand = pct >= 85 ? 'Top 15%' : pct <= 15 ? 'Bottom 15%' : 'Middle 70%';

  const meanRaw = clean.reduce((sum, v) => sum + v, 0) / n;
  const variance = clean.reduce((sum, v) => sum + (v - meanRaw) ** 2, 0) / n;
  const sdRaw = Math.sqrt(variance);
  const zScore = sdRaw > 1e-9 ? round2((value - meanRaw) / sdRaw) : null;

  return { percentile: pct, band, zScore };
}

export function getLastNameSortKey(fullName: string): string {
  const trimmed = fullName.trim().toLowerCase();
  if (!trimmed) return '';
  if (trimmed.includes(',')) {
    const [last, first] = trimmed.split(',').map((s) => s.trim());
    return `${last} ${first ?? ''}`.trim();
  }
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) return parts[0];
  const last = parts[parts.length - 1];
  const rest = parts.slice(0, -1).join(' ');
  return `${last} ${rest}`;
}

export function formatZScore(z: number | null): string {
  if (z === null || !Number.isFinite(z)) return '—';
  const fixed = z.toFixed(2);
  return z > 0 ? `+${fixed}` : fixed;
}

export function formatOrdinal(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return '—';
  const rounded = Math.round(pct);
  const mod100 = rounded % 100;
  let suffix = 'th';
  if (mod100 < 11 || mod100 > 13) {
    if (rounded % 10 === 1) suffix = 'st';
    else if (rounded % 10 === 2) suffix = 'nd';
    else if (rounded % 10 === 3) suffix = 'rd';
  }
  return `${rounded}${suffix}`;
}

export function getHeatmapInputClass(marks: number | null, maxMarks: number): string {
  if (marks === null || !Number.isFinite(marks) || maxMarks <= 0) {
    return 'bg-slate-50 text-slate-800 ring-slate-200 focus:bg-white';
  }
  const pct = (marks / maxMarks) * 100;
  if (pct < 50) {
    return 'bg-rose-100 text-rose-900 ring-rose-300 font-bold focus:bg-rose-50';
  }
  if (pct < 75) {
    return 'bg-amber-100/90 text-amber-950 ring-amber-300 font-semibold focus:bg-amber-50';
  }
  if (pct < 100) {
    return 'bg-emerald-50 text-emerald-800 ring-emerald-200 font-semibold focus:bg-white';
  }
  return 'bg-emerald-200/85 text-emerald-950 ring-emerald-400 font-bold focus:bg-emerald-100';
}

export interface QuestionAnalyticsRow {
  questionId: number;
  label: string;
  maxMarks: number;
  skillTag: string;
  attempted: number;
  fullMarksCount: number;
  fullMarksPct: number | null;
  avgPct: number | null;
  zone: 'strong' | 'zpd' | 'reteach' | 'none';
  below50Students: Array<{
    studentId: number;
    studentName: string;
    marks: number;
    maxMarks: number;
    pct: number;
  }>;
}

export interface SkillAnalyticsRow {
  skill: string;
  questionLabels: string[];
  attemptedStudents: number;
  fullMarksStudents: number;
  fullMarksPct: number | null;
  avgPct: number | null;
  zone: 'strong' | 'zpd' | 'reteach' | 'none';
  below50Students: Array<{
    studentId: number;
    studentName: string;
    earned: number;
    possible: number;
    pct: number;
  }>;
}

function classifyZone(avgPct: number | null): 'strong' | 'zpd' | 'reteach' | 'none' {
  if (avgPct === null) return 'none';
  if (avgPct >= 80) return 'strong';
  if (avgPct >= 50) return 'zpd';
  return 'reteach';
}

export function computeQuestionSkillAnalytics(
  questions: AssessmentQuestion[],
  entries: MarkingEntryRow[],
  scoreLookup: Map<string, number | null>
): { byQuestion: QuestionAnalyticsRow[]; bySkill: SkillAnalyticsRow[]; hasAnyMarks: boolean } {
  const studentNameMap = new Map(entries.map((e) => [e.student_id, e.student_name]));
  const absentStudents = new Set(entries.filter((e) => e.absent === 1).map((e) => e.student_id));
  let hasAnyMarks = false;

  const byQuestion: QuestionAnalyticsRow[] = questions.map((q) => {
    let attempted = 0;
    let fullMarksCount = 0;
    let pctSum = 0;
    const below50Students: QuestionAnalyticsRow['below50Students'] = [];

    for (const entry of entries) {
      if (absentStudents.has(entry.student_id)) continue;
      const m = scoreLookup.get(`${q.id}:${entry.student_id}`);
      if (m === null || m === undefined || !Number.isFinite(m)) continue;
      hasAnyMarks = true;
      attempted++;
      const pct = q.max_marks > 0 ? round1((m / q.max_marks) * 100) : 0;
      pctSum += pct;
      if (m >= q.max_marks - 1e-6) fullMarksCount++;
      if (pct < 50) {
        below50Students.push({
          studentId: entry.student_id,
          studentName: studentNameMap.get(entry.student_id) ?? 'Student',
          marks: m,
          maxMarks: q.max_marks,
          pct,
        });
      }
    }

    const avgPct = attempted > 0 ? round1(pctSum / attempted) : null;
    const fullMarksPct = attempted > 0 ? round1((fullMarksCount / attempted) * 100) : null;
    below50Students.sort((a, b) => a.pct - b.pct);

    return {
      questionId: q.id,
      label: q.label,
      maxMarks: q.max_marks,
      skillTag: q.skill_tag,
      attempted,
      fullMarksCount,
      fullMarksPct,
      avgPct,
      zone: classifyZone(avgPct),
      below50Students,
    };
  });

  // Group questions by Skill Tag (fallback to question label if skill_tag is empty)
  const skillGroups = new Map<string, AssessmentQuestion[]>();
  for (const q of questions) {
    const key = q.skill_tag.trim() || q.label;
    const list = skillGroups.get(key) ?? [];
    list.push(q);
    skillGroups.set(key, list);
  }

  const bySkill: SkillAnalyticsRow[] = Array.from(skillGroups.entries()).map(([skill, qList]) => {
    let attemptedStudents = 0;
    let fullMarksStudents = 0;
    let pctSum = 0;
    const below50Students: SkillAnalyticsRow['below50Students'] = [];

    for (const entry of entries) {
      if (absentStudents.has(entry.student_id)) continue;
      let earned = 0;
      let possible = 0;
      let loggedCount = 0;

      for (const q of qList) {
        const m = scoreLookup.get(`${q.id}:${entry.student_id}`);
        if (m !== null && m !== undefined && Number.isFinite(m)) {
          earned += m;
          possible += q.max_marks;
          loggedCount++;
        }
      }
      if (loggedCount === 0 || possible <= 0) continue;
      attemptedStudents++;
      const pct = round1((earned / possible) * 100);
      pctSum += pct;
      if (earned >= possible - 1e-6) fullMarksStudents++;
      if (pct < 50) {
        below50Students.push({
          studentId: entry.student_id,
          studentName: entry.student_name,
          earned: round2(earned),
          possible: round2(possible),
          pct,
        });
      }
    }

    const avgPct = attemptedStudents > 0 ? round1(pctSum / attemptedStudents) : null;
    const fullMarksPct =
      attemptedStudents > 0 ? round1((fullMarksStudents / attemptedStudents) * 100) : null;
    below50Students.sort((a, b) => a.pct - b.pct);

    return {
      skill,
      questionLabels: qList.map((q) => q.label),
      attemptedStudents,
      fullMarksStudents,
      fullMarksPct,
      avgPct,
      zone: classifyZone(avgPct),
      below50Students,
    };
  });

  return { byQuestion, bySkill, hasAnyMarks };
}

export function buildQuestionScoreMap(rows: QuestionScoreRow[]): Map<string, number | null> {
  const map = new Map<string, number | null>();
  for (const r of rows) {
    map.set(`${r.question_id}:${r.student_id}`, r.marks);
  }
  return map;
}
