import React from "react";
import Link from "next/link";
import { Activity, ArrowRight, Building2, Plug } from "lucide-react";
import { cn } from "@/lib/utils";
import { relativeTime } from "../../_lib/format";

// Operational sections from the approved Admin Dashboard design, fed only by
// data that exists today. Sections without a data source show an empty state
// that says so.

type StatusTone = "success" | "warning" | "destructive" | "neutral";

const TONE_CLASS: Record<StatusTone, string> = {
  success: "bg-success/15 text-success",
  warning: "bg-warning/15 text-warning-foreground",
  destructive: "bg-destructive/10 text-destructive",
  neutral: "bg-muted text-muted-foreground",
};

const STATUS_TONE: Record<string, StatusTone> = {
  Active: "success",
  Operational: "success",
  Connected: "success",
  Configured: "success",
  Pending: "warning",
  Degraded: "warning",
  Running: "warning",
  Suspended: "destructive",
  Down: "destructive",
  Disconnected: "destructive",
  "Not configured": "destructive",
};

export function StatusBadge({ status, tone }: { status: string; tone?: StatusTone }) {
  const t = tone ?? STATUS_TONE[status] ?? "neutral";
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold",
        TONE_CLASS[t]
      )}
    >
      <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
      {status}
    </span>
  );
}

function SectionCard({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </div>
  );
}

function ViewAll({ href }: { href: string }) {
  return (
    <Link
      href={href}
      className="inline-flex shrink-0 items-center gap-0.5 rounded text-xs font-semibold text-primary hover:text-primary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
    >
      View all <ArrowRight className="size-3.5" />
    </Link>
  );
}

function EmptyState({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
      {children}
    </p>
  );
}

/* ------------------------- Recent User Registrations ------------------------ */

export type RecentUser = {
  _id: string;
  name: string;
  email: string;
  joinedAt: number;
  interviews: number;
};

export function RecentUserRegistrations({ users }: { users: RecentUser[] }) {
  return (
    <SectionCard
      title="Recent User Registrations"
      subtitle="Latest signups across users and organizations"
      action={<ViewAll href="/admin/users" />}
    >
      {users.length === 0 ? (
        <EmptyState>No users have registered yet.</EmptyState>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-left text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th className="pb-2 font-medium">Name</th>
                {/* Plan data lives in Clerk Billing and is not available here yet. */}
                <th className="pb-2 font-medium">Plan</th>
                <th className="pb-2 font-medium">Joined</th>
                <th className="pb-2 font-medium">Interviews</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {users.map((u) => (
                <tr key={u._id}>
                  <td className="max-w-[220px] py-2.5 pr-3">
                    <p className="truncate font-medium text-foreground">{u.name || "Unnamed user"}</p>
                    <p className="truncate text-xs text-muted-foreground">{u.email}</p>
                  </td>
                  <td className="py-2.5 pr-3 text-muted-foreground" title="Plan data not available yet">
                    —
                  </td>
                  <td className="whitespace-nowrap py-2.5 pr-3 text-muted-foreground">{relativeTime(u.joinedAt)}</td>
                  <td className="py-2.5 text-foreground/80">{u.interviews}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  );
}

/* ---------------------- Recent Administrative Activities --------------------- */

export type AdminActivity = {
  _id: string;
  actor: string;
  settingKey: string;
  previousValue: unknown;
  newValue: unknown;
  changedAt: number;
};

function formatValue(v: unknown) {
  if (v === null || v === undefined) return "—";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

export function RecentAdministrativeActivities({ activities }: { activities: AdminActivity[] }) {
  return (
    <SectionCard
      title="Recent Administrative Activities"
      subtitle="Actions performed by admins and the system"
      action={<ViewAll href="/admin/audit-logs" />}
    >
      {activities.length === 0 ? (
        <EmptyState>No administrative activity has been recorded yet.</EmptyState>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {activities.map((a) => (
            <li key={a._id} className="flex items-start gap-3 py-2.5">
              <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Activity className="size-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm text-foreground">
                  <span className="font-semibold">{a.actor}</span> updated job matching setting{" "}
                  <span className="font-medium">{a.settingKey}</span> from {formatValue(a.previousValue)} to{" "}
                  {formatValue(a.newValue)}
                </p>
                <p className="text-xs text-muted-foreground">{relativeTime(a.changedAt)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-[11px] text-muted-foreground">
        Currently sourced from the Job Matching configuration audit trail - the only admin audit log available today.
      </p>
    </SectionCard>
  );
}

/* ------------------------ Pending Enterprise Requests ----------------------- */

// No enterprise request data or approval backend exists yet, so this renders
// the design's empty state without Approve/Reject actions.
export function PendingEnterpriseRequests() {
  return (
    <div className="flex flex-col rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
      <div>
        <h3 className="text-sm font-semibold text-foreground">Pending Enterprise Requests</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">Organization and education accounts awaiting approval</p>
      </div>
      <div className="mt-4 flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-4 py-8 text-center">
        <span className="flex size-9 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          <Building2 className="size-4" />
        </span>
        <p className="text-sm text-muted-foreground">No pending enterprise requests.</p>
        <p className="max-w-xs text-xs text-muted-foreground/80">
          Enterprise requests are not available yet. New requests will appear here once the workflow exists.
        </p>
      </div>
    </div>
  );
}

/* ------------------------------- System Health ------------------------------ */

export type HealthItem = {
  id: string;
  name: string;
  status: string;
  detail: string;
};

export function SystemHealth({ items }: { items: HealthItem[] }) {
  return (
    <SectionCard title="System Health" subtitle="Live status of core platform services">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {items.map((s) => (
          <div
            key={s.id}
            className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 px-4 py-3"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">{s.name}</p>
              <p className="truncate text-xs text-muted-foreground">{s.detail}</p>
            </div>
            <StatusBadge status={s.status} />
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

/* ---------------------------- Integration Status ---------------------------- */

export type IntegrationItem = {
  id: string;
  name: string;
  status: string;
  detail: string;
};

export function IntegrationStatus({ items }: { items: IntegrationItem[] }) {
  return (
    <SectionCard title="Integration Status" subtitle="Connected third-party services">
      <ul className="flex flex-col divide-y divide-border">
        {items.map((i) => (
          <li key={i.id} className="flex items-center justify-between gap-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <Plug className="size-3.5" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground">{i.name}</p>
                <p className="truncate text-xs text-muted-foreground">{i.detail}</p>
              </div>
            </div>
            <StatusBadge status={i.status} />
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[11px] text-muted-foreground">
        Shows configuration status only. Credentials are never displayed.
      </p>
    </SectionCard>
  );
}
