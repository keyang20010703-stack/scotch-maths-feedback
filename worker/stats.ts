export type CohortBand = 'Top 15%' | 'Middle 70%' | 'Bottom 15%' | '';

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
  const frac = pos - lo;
  return round1(sorted[lo] + frac * (sorted[hi] - sorted[lo]));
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
