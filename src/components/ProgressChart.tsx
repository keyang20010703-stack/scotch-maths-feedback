import React from 'react';
import { formatDayMonth } from '../utils/format';

export interface ProgressPoint {
  label: string;
  date: string;
  percentage: number;
}

export const ProgressChart: React.FC<{ points: ProgressPoint[] }> = ({ points }) => {
  if (points.length < 2) return null;

  const width = 620;
  const height = 168;
  const padL = 44;
  const padR = 24;
  const insetX = 24;
  const padT = 22;
  const padB = 30;
  const plotW = width - padL - padR - insetX * 2;
  const plotH = height - padT - padB;

  const coords = points.map((pt, i) => {
    const x =
      padL + insetX + (points.length === 1 ? plotW / 2 : (i / (points.length - 1)) * plotW);
    const clamped = Math.max(0, Math.min(100, pt.percentage));
    const y = padT + (1 - clamped / 100) * plotH;
    return { ...pt, x, y };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full min-w-[360px]"
        role="img"
        aria-label="Score progression over time"
      >
        <defs>
          <linearGradient id="scoreAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#9B1C2E" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#9B1C2E" stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {/* Reference lines */}
        {[100, 75, 50, 25].map((pct) => {
          const y = padT + (1 - pct / 100) * plotH;
          return (
            <g key={pct}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                className="stroke-slate-200 dark:stroke-slate-700"
                strokeDasharray={pct === 50 ? '3 3' : undefined}
                strokeWidth="1"
              />
              <text
                x={padL - 8}
                y={y + 3.5}
                textAnchor="end"
                className="fill-slate-400 text-[10px]"
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {pct}%
              </text>
            </g>
          );
        })}

        {/* Area & Line */}
        <path d={areaPath} fill="url(#scoreAreaGrad)" />
        <path
          d={linePath}
          fill="none"
          className="stroke-[#9B1C2E] dark:stroke-[#FB7185]"
          strokeWidth="2.25"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Points & Labels */}
        {coords.map((c, idx) => (
          <g key={`${c.label}-${idx}`}>
            <circle
              cx={c.x}
              cy={c.y}
              r="4.5"
              className="fill-white stroke-[#9B1C2E] dark:fill-[#131D31] dark:stroke-[#FB7185]"
              strokeWidth="2.25"
            />
            <text
              x={c.x}
              y={Math.max(12, c.y - 9)}
              textAnchor="middle"
              className="fill-slate-800 text-[10.5px] font-semibold"
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {Math.round(c.percentage)}%
            </text>
            <text
              x={c.x}
              y={height - 8}
              textAnchor="middle"
              className="fill-slate-400 text-[10px]"
            >
              {formatDayMonth(c.date)}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
};
