import React from "react";
import {
  Users,
  UserCheck,
  Building2,
  CreditCard,
  MessagesSquare,
  DollarSign,
  MailPlus,
  Gauge,
  TrendingUp,
  TrendingDown,
  Minus,
  CircleSlash,
} from "lucide-react";
import { cn } from "@/lib/utils";

// KPI cards from the approved Admin Dashboard design. A KPI without a backing
// data source renders a clearly labelled "unavailable" state instead of a value.

export type KpiTone = "success" | "destructive" | "neutral";

export type Kpi = {
  key: "users" | "active" | "orgs" | "subs" | "interviews" | "revenue" | "invites" | "seats";
  label: string;
  value: string | null; // null = no data source
  delta?: string;
  deltaTone?: KpiTone;
  progress?: number;
  unavailableReason?: string;
};

const ICONS: Record<Kpi["key"], React.ElementType> = {
  users: Users,
  active: UserCheck,
  orgs: Building2,
  subs: CreditCard,
  interviews: MessagesSquare,
  revenue: DollarSign,
  invites: MailPlus,
  seats: Gauge,
};

const TONE_TEXT: Record<KpiTone, string> = {
  success: "text-success",
  destructive: "text-destructive",
  neutral: "text-muted-foreground",
};

const TONE_ICON: Record<KpiTone, React.ElementType> = {
  success: TrendingUp,
  destructive: TrendingDown,
  neutral: Minus,
};

function KpiCard({ kpi }: { kpi: Kpi }) {
  const Icon = ICONS[kpi.key] ?? Gauge;
  const unavailable = kpi.value === null;
  const tone = kpi.deltaTone ?? "neutral";
  const DeltaIcon = TONE_ICON[tone];

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 shadow-sm transition-shadow hover:shadow-md">
      <div className="flex items-center justify-between gap-2">
        <div
          className={cn(
            "flex size-10 items-center justify-center rounded-lg",
            unavailable ? "bg-muted text-muted-foreground" : "bg-primary/10 text-primary"
          )}
        >
          <Icon className="size-5" />
        </div>
        {unavailable && (
          <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
            Unavailable
          </span>
        )}
      </div>
      <div>
        <p className={cn("text-2xl font-bold tracking-tight", unavailable ? "text-muted-foreground" : "text-foreground")}>
          {unavailable ? "—" : kpi.value}
        </p>
        <p className="mt-0.5 text-sm text-muted-foreground">{kpi.label}</p>
      </div>
      {unavailable ? (
        <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
          <CircleSlash className="size-3.5 shrink-0" /> {kpi.unavailableReason ?? "No data source yet"}
        </p>
      ) : kpi.progress != null ? (
        <div className="flex items-center gap-2">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary" style={{ width: `${kpi.progress}%` }} />
          </div>
          <span className="shrink-0 text-xs font-medium text-muted-foreground">{kpi.delta}</span>
        </div>
      ) : kpi.delta ? (
        <p className={cn("flex items-center gap-1 text-xs font-semibold", TONE_TEXT[tone])}>
          <DeltaIcon className="size-3.5 shrink-0" /> {kpi.delta}
        </p>
      ) : null}
    </div>
  );
}

export default function KpiCards({ kpis }: { kpis: Kpi[] }) {
  return (
    <section aria-label="Platform pulse" className="grid grid-cols-2 gap-4 sm:gap-5 lg:grid-cols-4">
      {kpis.map((kpi) => (
        <KpiCard key={kpi.key} kpi={kpi} />
      ))}
    </section>
  );
}
