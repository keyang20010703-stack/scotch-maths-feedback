import React from 'react';
import type { AssessmentType, CohortBand, MasteryLevel } from '../types';

export const MasteryBadge: React.FC<{ level: MasteryLevel | string }> = ({ level }) => {
  if (!level) return null;
  const styles: Record<string, string> = {
    Exceeding: 'bg-emerald-50 text-emerald-700 ring-emerald-200/80',
    'On Track': 'bg-sky-50 text-sky-700 ring-sky-200/80',
    Developing: 'bg-amber-50 text-amber-700 ring-amber-200/80',
    'Needs Support': 'bg-rose-50 text-rose-700 ring-rose-200/80',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
        styles[level] ?? 'bg-slate-100 text-slate-600 ring-slate-200'
      }`}
    >
      {level}
    </span>
  );
};

export const AssessmentTypeBadge: React.FC<{ type: AssessmentType | string }> = ({ type }) => {
  const isFormative = type === 'formative';
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
        isFormative
          ? 'bg-sky-50 text-sky-700 ring-sky-200/80'
          : 'bg-[#9B1C2E]/10 text-[#9B1C2E] ring-[#9B1C2E]/20'
      }`}
    >
      {isFormative ? 'Formative' : 'Summative'}
    </span>
  );
};

export const CohortBandBadge: React.FC<{ band: CohortBand | string }> = ({ band }) => {
  if (!band) return <span className="text-xs text-slate-300">—</span>;
  const styles: Record<string, string> = {
    'Top 15%': 'bg-emerald-50 text-emerald-700 ring-emerald-200/90',
    'Middle 70%': 'bg-slate-100 text-slate-600 ring-slate-200/80',
    'Bottom 15%': 'bg-rose-50 text-rose-700 ring-rose-200/90',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
        styles[band] ?? 'bg-slate-100 text-slate-600 ring-slate-200'
      }`}
    >
      {band}
    </span>
  );
};
