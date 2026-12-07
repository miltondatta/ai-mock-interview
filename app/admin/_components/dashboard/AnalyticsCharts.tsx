import React from "react";
import { ChartNoAxesColumn } from "lucide-react";
import { cn } from "@/lib/utils";

// Analytics charts from the approved Admin Dashboard design. The project has
// no chart library, so these are the same lightweight SVG/CSS charts the
// design itself uses. Charts without a backing data source render an
// "unavailable" state of the same size instead of sample numbers.

export type ChartPoint = { label: string; value: number };

export function ChartCard({
  title,
  subtitle,
  className,
  children,
}: {
  title: string;
  subtitle?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex flex-col rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6", className)}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
        </div>
      </div>
      <div className="mt-5 flex-1">{children}</div>
    </div>
  );
}

export function ChartUnavailable({ message }: { message: string }) {
  return (
    <div className="flex h-36 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted/30 px-4 text-center">
      <ChartNoAxesColumn className="size-5 text-muted-foreground" />
      <p className="text-sm font-medium text-muted-foreground">Data not available</p>
      <p className="max-w-xs text-xs text-muted-foreground/80">{message}</p>
    </div>
  );
}

function scalePoints(values: number[], width: number, height: number, pad: number) {
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = Math.max(max - min, 1);
  const step = values.length > 1 ? (width - pad * 2) / (values.length - 1) : 0;
  return values.map((v, i) => ({
    x: values.length > 1 ? pad + i * step : width / 2,
    y: pad + (height - pad * 2) * (1 - (v - min) / span),
  }));
}

export function LineAreaChart({
  data,
  color,
  areaId,
  label,
}: {
  data: ChartPoint[];
  color: string;
  areaId: string;
  label: string;
}) {
  const pts = scalePoints(
    data.map((d) => d.value),
    320,
    150,
    10
  );
  const line = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const area = pts.length
    ? `${line} L${pts[pts.length - 1].x.toFixed(1)},140 L${pts[0].x.toFixed(1)},140 Z`
    : "";

  return (
    <div>
      <svg viewBox="0 0 320 150" className="h-36 w-full" preserveAspectRatio="none" role="img" aria-label={label}>
        <defs>
          <linearGradient id={areaId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.28" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {area && <path d={area} fill={`url(#${areaId})`} />}
        {line && (
          <path d={line} fill="none" stroke={color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
        )}
        {pts.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r={3} fill={color}>
            <title>{`${data[i].label}: ${data[i].value.toLocaleString()}`}</title>
          </circle>
        ))}
      </svg>
      <div className="mt-2 flex justify-between gap-1 text-[11px] font-medium text-muted-foreground">
        {data.map((d, i) => (
          <span key={`${d.label}-${i}`} className="truncate">
            {d.label}
          </span>
        ))}
      </div>
    </div>
  );
}

export function BarChart({ data, color }: { data: ChartPoint[]; color: string }) {
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <div className="flex h-36 items-end gap-2 sm:gap-3">
      {data.map((d, i) => (
        <div key={`${d.label}-${i}`} className="flex min-w-0 flex-1 flex-col items-center gap-2">
          <div className="flex h-28 w-full items-end">
            <div
              className="w-full rounded-t-md transition-[height]"
              style={{ height: `${Math.max((d.value / max) * 100, 4)}%`, backgroundColor: color }}
              title={`${d.label}: ${d.value.toLocaleString()}`}
            />
          </div>
          <span className="w-full truncate text-center text-[11px] font-medium text-muted-foreground">{d.label}</span>
        </div>
      ))}
    </div>
  );
}

export type AnalyticsData = {
  registrationTrend: ChartPoint[];
  interviewActivity: ChartPoint[];
};

// Colors follow the design's tokens. The design's --chart-1 equals --primary;
// the app's own --chart-1 token is grey, so --primary is referenced directly
// rather than changing the global theme used elsewhere in the app.
export default function AnalyticsCharts({ data }: { data: AnalyticsData }) {
  return (
    <section aria-label="Analytics" className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <ChartCard title="User Registration Trend" subtitle="New sign-ups across the selected period">
        <LineAreaChart
          data={data.registrationTrend}
          color="var(--primary)"
          areaId="registrationArea"
          label="User registration trend"
        />
      </ChartCard>
      <ChartCard title="Interview Activity" subtitle="Completed mock interviews across the selected period">
        <BarChart data={data.interviewActivity} color="var(--primary)" />
      </ChartCard>
      <ChartCard title="Subscription Distribution" subtitle="Share of active subscriptions by plan">
        <ChartUnavailable message="Subscription records are managed in Clerk Billing and are not stored in the application database yet." />
      </ChartCard>
      <ChartCard title="Organization Growth" subtitle="Cumulative organizations over time">
        <ChartUnavailable message="Organizations are not part of the current data model yet." />
      </ChartCard>
      <ChartCard title="Plan-wise Usage" subtitle="Average quota consumption by plan" className="lg:col-span-2">
        <ChartUnavailable message="Per-plan quota usage is not tracked yet." />
      </ChartCard>
    </section>
  );
}
