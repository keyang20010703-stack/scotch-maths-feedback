import React from 'react';
import type { MasteryLevel } from '../types';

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

export const PublishBadge: React.FC<{ published: boolean }> = ({ published }) => (
  <span
    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
      published
        ? 'bg-emerald-50 text-emerald-700 ring-emerald-200/80'
        : 'bg-slate-100 text-slate-600 ring-slate-200/80'
    }`}
  >
    <span
      className={`h-1.5 w-1.5 rounded-full ${published ? 'bg-emerald-500' : 'bg-slate-400'}`}
    />
    {published ? 'Published' : 'Draft'}
  </span>
);
