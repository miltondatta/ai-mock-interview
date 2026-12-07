"use client";

import { useState } from "react";

// Chart components from the approved Usage Analytics design (`wise-sand-4666`):
// TrendLineChart, ComparisonBarChart and DistributionDonut. They only render
// the data they are given - no sample values.

const W = 640;
const H = 220;
const PAD_L = 36;
const PAD_B = 24;
const PAD_T = 12;

export type Series = { key: string; label: string; color: string };
export type TrendPoint = { label: string; values: Record<string, number> };

function path(points: { x: number; y: number }[]) {
  return points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
}

export function TrendLineChart({ data, series, ariaLabel }: { data: TrendPoint[]; series: Series[]; ariaLabel: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.flatMap((d) => series.map((s) => d.values[s.key] ?? 0))) * 1.15;
  const innerW = W - PAD_L - 12;
  const innerH = H - PAD_T - PAD_B;
  const step = data.length > 1 ? innerW / (data.length - 1) : 0;
  const at = (v: number, i: number) => ({ x: PAD_L + (data.length > 1 ? i * step : innerW / 2), y: PAD_T + innerH - (v / max) * innerH });
  // Thin out x labels when there are many buckets.
  const labelEvery = Math.max(1, Math.ceil(data.length / 10));

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={ariaLabel}>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} x1={PAD_L} x2={W - 12} y1={PAD_T + innerH * f} y2={PAD_T + innerH * f} stroke="var(--border)" strokeWidth={1} />
        ))}
        {series.map((s) => (
          <path
            key={s.key}
            d={path(data.map((d, i) => at(d.values[s.key] ?? 0, i)))}
            fill="none"
            stroke={s.color}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
        {data.map((d, i) => {
          const x = at(0, i).x;
          return (
            <g key={`${d.label}-${i}`}>
              <rect
                x={x - (step || innerW) / 2}
                y={PAD_T}
                width={step || innerW}
                height={innerH}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover((h) => (h === i ? null : h))}
              />
              {series.map((s) => {
                const p = at(d.values[s.key] ?? 0, i);
                return <circle key={s.key} cx={p.x} cy={p.y} r={hover === i ? 5 : 3} fill={s.color} className="transition-all" />;
              })}
              {i % labelEvery === 0 && (
                <text x={x} y={H - 6} textAnchor="middle" className="fill-muted-foreground text-[10px]">
                  {d.label}
                </text>
              )}
              {hover === i && <line x1={x} x2={x} y1={PAD_T} y2={PAD_T + innerH} stroke="var(--border)" strokeDasharray="3,3" />}
            </g>
          );
        })}
      </svg>
      <div className="mt-2 flex flex-wrap items-center gap-5 text-xs text-muted-foreground">
        {series.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-full" style={{ backgroundColor: s.color }} /> {s.label}
          </span>
        ))}
      </div>
      {hover !== null && data[hover] && (
        <div className="mt-2 inline-flex flex-col gap-0.5 rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-sm">
          <span className="font-semibold text-foreground">{data[hover].label}</span>
          {series.map((s) => (
            <span key={s.key} className="text-foreground/80">
              {s.label}: {(data[hover].values[s.key] ?? 0).toLocaleString()}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function ComparisonBarChart({ data, color = "var(--chart-1)", suffix }: { data: { label: string; value: number }[]; color?: string; suffix?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value)) * 1.1;
  return (
    <div className="flex flex-col gap-3">
      {data.map((d, i) => (
        <div
          key={d.label}
          className="flex items-center gap-3"
          onMouseEnter={() => setHover(i)}
          onMouseLeave={() => setHover((h) => (h === i ? null : h))}
        >
          <span className="w-36 shrink-0 truncate text-xs font-medium text-foreground" title={d.label}>
            {d.label}
          </span>
          <div className="relative h-7 flex-1 rounded-md bg-muted/40">
            <div
              className="h-7 rounded-md transition-all"
              style={{ width: `${Math.max(2, (d.value / max) * 100)}%`, backgroundColor: color, opacity: hover === i ? 1 : 0.85 }}
            />
          </div>
          <span className="w-16 shrink-0 text-right text-xs font-semibold text-foreground">
            {d.value.toLocaleString()}
            {suffix}
          </span>
        </div>
      ))}
    </div>
  );
}

export function DistributionDonut({ data }: { data: { label: string; value: number; color: string }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const total = data.reduce((s, d) => s + d.value, 0);
  const r = 54;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="flex items-center gap-6">
      <svg viewBox="0 0 140 140" className="size-36 shrink-0 -rotate-90" role="img" aria-label="Distribution">
        <circle cx={70} cy={70} r={r} fill="none" stroke="var(--muted)" strokeWidth={18} />
        {total > 0 &&
          data.map((d, i) => {
            const len = (d.value / total) * c;
            const el = (
              <circle
                key={d.label}
                cx={70}
                cy={70}
                r={r}
                fill="none"
                stroke={d.color}
                strokeWidth={hover === i ? 22 : 18}
                strokeDasharray={`${len} ${c - len}`}
                strokeDashoffset={-offset}
                className="transition-all"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover((h) => (h === i ? null : h))}
              />
            );
            offset += len;
            return el;
          })}
      </svg>
      <div className="flex flex-col gap-2 text-xs">
        {data.map((d, i) => (
          <div key={d.label} className={`flex items-center gap-2 rounded-md px-1.5 py-1 ${hover === i ? "bg-muted/50" : ""}`}>
            <span className="size-2.5 rounded-full" style={{ backgroundColor: d.color }} />
            <span className="font-medium text-foreground">{d.label}</span>
            <span className="text-muted-foreground">
              {total > 0 ? `${Math.round((d.value / total) * 1000) / 10}%` : "0%"} · {d.value.toLocaleString()}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function EmptyChart({ message }: { message: string }) {
  return <p className="rounded-xl border border-dashed border-border px-4 py-10 text-center text-xs text-muted-foreground">{message}</p>;
}
