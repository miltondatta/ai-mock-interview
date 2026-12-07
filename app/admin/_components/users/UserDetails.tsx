"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Building2,
  ChartColumn,
  Check,
  CircleCheck,
  CircleX,
  CreditCard,
  KeyRound,
  Laptop,
  Monitor,
  Pencil,
  Play,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  UserCog,
  UserX,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { AdminUserDetail, AdminUserSession } from "@/lib/adminUsers";
import ConfirmDialog from "../ConfirmDialog";
import { SetBreadcrumbLabel } from "../breadcrumbStore";
import { StatusBadge } from "../dashboard/OperationalSections";
import { formatDate, formatDateTime, relativeTime } from "../../_lib/format";

// User Details - approved MagicPath design "keenly-storm-2595".
// Every value shown comes from Clerk (identity, sign-in, sessions, billing) or
// Convex (profile phone, usage, activity records). Missing data is labelled.

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const TABS = ["Overview", "Organization", "Roles & Permissions", "Subscription", "Usage", "Activity", "Security"] as const;
type Tab = (typeof TABS)[number];

function initials(name: string, email: string) {
  const parts = (name || email).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function Card({ title, action, children }: { title?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
      {title && (
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          {action}
        </div>
      )}
      {children}
    </div>
  );
}

function InfoItem({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 py-2.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <span className="break-words text-sm font-medium text-foreground">{value}</span>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 px-4 py-3">
      <span className="text-sm text-foreground">{label}</span>
      <span className="text-right text-sm font-medium text-foreground">{children}</span>
    </div>
  );
}

function Unavailable({ icon: Icon, title, message }: { icon: React.ElementType; title: string; message: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-4 py-8 text-center">
      <span className="flex size-9 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        <Icon className="size-4" />
      </span>
      <p className="text-sm font-medium text-muted-foreground">{title}</p>
      <p className="max-w-sm text-xs text-muted-foreground/80">{message}</p>
    </div>
  );
}

/* ---------------------------------- Tabs ---------------------------------- */

function OverviewTab({ user }: { user: AdminUserDetail }) {
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <Card title="Personal Information">
        <div className="grid grid-cols-1 gap-x-4 divide-y divide-border sm:grid-cols-2 sm:[&>*:nth-last-child(-n+2)]:border-b-0">
          <InfoItem label="Full Name" value={user.fullName || "—"} />
          <InfoItem label="Email" value={user.email || "—"} />
          <InfoItem label="Phone" value={user.phone || "—"} />
          <InfoItem label="User Type" value={user.organization ? "Organization" : "Individual"} />
          <InfoItem label="Registered" value={formatDate(user.registeredAt)} />
          <InfoItem
            label="Last Login"
            value={user.clerkId ? (user.lastLoginAt ? relativeTime(user.lastLoginAt) : "Never") : "Not available"}
          />
        </div>
      </Card>
      <Card title="Account Status">
        <div className="flex flex-col gap-3">
          <Row label="Current status">
            <StatusBadge status={user.status} />
          </Row>
          <Row label="Organization">{user.organization?.organizationName ?? "—"}</Row>
          <Row label="Role">Candidate</Row>
        </div>
      </Card>
    </div>
  );
}

function OrganizationTab({ user }: { user: AdminUserDetail }) {
  const m = user.organization;
  if (!m) {
    return (
      <Card title="Organization Association">
        <Unavailable
          icon={Building2}
          title="Not part of an organization"
          message="This user isn't a member of any organization. Members are added from an organization's Members tab."
        />
      </Card>
    );
  }
  return (
    <Card title="Organization Association">
      <div className="flex flex-col gap-3">
        <Row label="Organization">
          <Link href={`/admin/organizations/${m.organizationId}`} className="font-medium text-primary hover:underline">
            {m.organizationName ?? "Organization"}
          </Link>
        </Row>
        {m.organizationCode && <Row label="Code">{m.organizationCode}</Row>}
        {m.organizationStatus && (
          <Row label="Organization status">
            <StatusBadge status={m.organizationStatus} />
          </Row>
        )}
        <Row label="Department">{m.departmentName ?? "—"}</Row>
        <Row label="Team">{m.teamName ?? "—"}</Row>
        <Row label="Member since">{formatDate(m.joinedAt)}</Row>
      </div>
    </Card>
  );
}

function RolesTab() {
  const capabilities = [
    { label: "Use candidate features (interviews, resumes, study tools)", granted: true },
    { label: "Features gated by subscription plan", granted: true, note: "Per Clerk Billing plan" },
    { label: "Admin panel access", granted: false },
  ];
  return (
    <div className="flex flex-col gap-5">
      <Card title="Assigned Role — Candidate">
        <ul className="flex flex-col divide-y divide-border">
          {capabilities.map((c) => (
            <li key={c.label} className="flex items-center justify-between gap-3 py-2.5">
              <span className="text-sm text-foreground">
                {c.label}
                {c.note && <span className="ml-1.5 text-xs text-muted-foreground">({c.note})</span>}
              </span>
              {c.granted ? (
                <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-success">
                  <Check className="size-3.5" /> Granted
                </span>
              ) : (
                <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-muted-foreground">
                  <X className="size-3.5" /> Not granted
                </span>
              )}
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-muted-foreground">
          Candidate is the only user role today. The admin panel uses separate administrator credentials, so user accounts
          can never be granted admin access here. Custom roles and permissions arrive with RBAC (M6).
        </p>
      </Card>
    </div>
  );
}

function SubscriptionTab({ user }: { user: AdminUserDetail }) {
  const sub = user.subscription;
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <Card title="Plan Entitlement">
        {sub && sub.plan ? (
          <>
            <div className="flex items-center justify-between rounded-xl border border-primary/30 bg-primary/5 px-4 py-3">
              <div>
                <p className="text-sm font-semibold text-foreground">{sub.plan} Plan</p>
                <p className="text-xs text-muted-foreground">
                  {sub.billingCycle ? `${sub.billingCycle} billing` : "Billing cycle not available"}
                  {sub.renewalAt ? ` · renews ${formatDate(sub.renewalAt)}` : ""}
                </p>
              </div>
              <ShieldCheck className="size-5 text-primary" />
            </div>
            <div className="mt-4 flex flex-col gap-3">
              <Row label="Subscription status">
                <span className="capitalize">{sub.status?.replace(/_/g, " ") ?? "—"}</span>
              </Row>
              <Row label="Billing cycle">{sub.billingCycle ?? "—"}</Row>
              <Row label="Renewal date">{sub.renewalAt ? formatDate(sub.renewalAt) : "—"}</Row>
              <Row label="Price">{sub.amount ?? "Free"}</Row>
            </div>
          </>
        ) : (
          <Unavailable
            icon={CreditCard}
            title="No subscription data"
            message={
              user.clerkId
                ? "No Clerk Billing subscription could be read for this user."
                : "This user has no sign-in account, so there is no subscription."
            }
          />
        )}
        <p className="mt-4 text-xs text-muted-foreground">
          Subscriptions are managed by the user through Clerk Billing (Upgrade page).
        </p>
      </Card>
      <Card title="Monthly Interview Quota">
        <Unavailable
          icon={ChartColumn}
          title="Quota usage not tracked"
          message="Per-user quota consumption isn't recorded yet. Seat and quota entitlements arrive in a later milestone."
        />
      </Card>
    </div>
  );
}

function UsageTab({ user }: { user: AdminUserDetail }) {
  const usage = user.usage;
  if (!usage) {
    return (
      <Card title="Usage Summary">
        <Unavailable
          icon={ChartColumn}
          title="No usage data"
          message="This user hasn't used the application yet, so there is no activity record."
        />
      </Card>
    );
  }
  const tiles = [
    { label: "Interview Sessions", value: usage.interviewSessions },
    { label: "Completed Interviews", value: usage.completedInterviews },
    { label: "Resume Uploads", value: usage.resumeUploads },
    { label: "Study Plans", value: usage.studyPlans },
    { label: "Study Rooms", value: usage.studyRooms },
    { label: "Study Room Sessions", value: usage.studyRoomSessions },
  ];
  const max = Math.max(...usage.weeklyInterviews.map((w) => w.value), 1);
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <Card title="Usage Summary">
        <div className="grid grid-cols-2 gap-4">
          {tiles.map((t) => (
            <div key={t.label} className="rounded-xl border border-border bg-muted/40 p-4">
              <p className="text-xl font-bold text-foreground">{t.value.toLocaleString()}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{t.label}</p>
            </div>
          ))}
        </div>
      </Card>
      <Card title="Interview Activity — Last 6 Weeks">
        <div className="flex h-32 items-end gap-3">
          {usage.weeklyInterviews.map((w, i) => (
            <div key={i} className="flex flex-1 flex-col items-center gap-2">
              <div className="flex h-24 w-full items-end">
                <div
                  className="w-full rounded-t-md bg-primary"
                  style={{ height: `${Math.max((w.value / max) * 100, 6)}%` }}
                  title={`Week of ${formatDate(w.start)}: ${w.value} interview${w.value === 1 ? "" : "s"}`}
                />
              </div>
              <span className="text-[11px] text-muted-foreground">W{i + 1}</span>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Interview sessions started per week (W6 = this week).</p>
      </Card>
    </div>
  );
}

function ActivityTab({ user }: { user: AdminUserDetail }) {
  return (
    <Card title="Activity Timeline">
      {user.activity.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">No activity recorded yet.</p>
      ) : (
        <ol className="relative flex flex-col gap-5 border-l border-border pl-5">
          {user.activity.map((a) => (
            <li key={a.id} className="relative">
              <span className="absolute -left-[26px] top-1 size-2.5 rounded-full bg-primary ring-4 ring-primary/15" />
              <p className="text-sm text-foreground">{a.text}</p>
              <p className="mt-0.5 text-xs text-muted-foreground" title={formatDateTime(a.at)}>
                {relativeTime(a.at)}
              </p>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-5 text-xs text-muted-foreground">
        Built from existing records (account, sign-in, profile, interviews, resumes, study tools). Subscription and admin
        change history isn&apos;t recorded yet.
      </p>
    </Card>
  );
}

function SessionIcon({ s }: { s: AdminUserSession }) {
  if (s.isMobile) return <Smartphone className="size-4 shrink-0 text-muted-foreground" />;
  return /mac|windows|linux/i.test(s.device) ? (
    <Laptop className="size-4 shrink-0 text-muted-foreground" />
  ) : (
    <Monitor className="size-4 shrink-0 text-muted-foreground" />
  );
}

function SecurityTab({
  user,
  onRevokeSession,
}: {
  user: AdminUserDetail;
  onRevokeSession: (s: AdminUserSession) => void;
}) {
  const sec = user.security;
  const active = user.sessions.filter((s) => s.status === "active");
  const recent = user.sessions.slice(0, 5);

  if (!sec) {
    return (
      <Card title="Security Overview">
        <Unavailable
          icon={KeyRound}
          title="No sign-in account"
          message="This user record has no matching Clerk account, so there is no authentication or session information."
        />
      </Card>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <Card title="Security Overview">
        <div className="flex flex-col gap-3">
          <Row label="Account status">
            <StatusBadge status={user.status} />
          </Row>
          <Row label="Two-factor authentication">
            <span
              className={cn(
                "rounded-full px-2.5 py-1 text-xs font-semibold",
                sec.twoFactorEnabled ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"
              )}
            >
              {sec.twoFactorEnabled ? "Enabled" : "Not enabled"}
            </span>
          </Row>
          <Row label="Password set">{sec.passwordEnabled ? "Yes" : "No"}</Row>
          <Row label="Sign-in methods">{sec.signInMethods.join(", ") || "—"}</Row>
          <Row label="Last sign-in">{user.lastLoginAt ? formatDateTime(user.lastLoginAt) : "Never"}</Row>
          {sec.locked && <Row label="Lockout">Locked (too many failed attempts)</Row>}
        </div>
        <h4 className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Recent Sessions</h4>
        {recent.length === 0 ? (
          <p className="py-3 text-sm text-muted-foreground">No sessions recorded.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {recent.map((s) => (
              <li key={s.id} className="flex items-center gap-3 py-2.5">
                <SessionIcon s={s} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-foreground">{s.device}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {s.location} · <span className="capitalize">{s.status}</span>
                  </p>
                </div>
                <span className="shrink-0 text-xs text-muted-foreground">{relativeTime(s.lastActiveAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Active Sessions">
        {active.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No active sessions.</p>}
        <ul className="flex flex-col divide-y divide-border">
          {active.map((s) => (
            <li key={s.id} className="flex items-center gap-3 py-2.5">
              <SessionIcon s={s} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-foreground">{s.device}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {s.location} · {relativeTime(s.lastActiveAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onRevokeSession(s)}
                className={cn(
                  "shrink-0 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/15",
                  FOCUS
                )}
              >
                Revoke
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-muted-foreground">Passwords and session tokens are never shown.</p>
      </Card>
    </div>
  );
}

/* --------------------------------- Screen --------------------------------- */

type Confirm =
  | { type: "suspend" }
  | { type: "activate" }
  | { type: "revokeSessions" }
  | { type: "revokeSession"; session: AdminUserSession };

type Toast = { tone: "success" | "error"; text: string };

export default function UserDetails({ user }: { user: AdminUserDetail }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("Overview");
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const name = user.fullName || user.email || "User";
  const hasClerk = Boolean(user.clerkId);
  const suspended = user.status === "Suspended";

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const run = async (url: string, body: unknown, success: string) => {
    setBusy(true);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok || data.ok === false) throw new Error(data?.error || data?.failed?.[0]?.error || "Request failed.");
      setToast({ tone: "success", text: success });
      router.refresh();
    } catch (e) {
      setToast({ tone: "error", text: e instanceof Error ? e.message : "Request failed." });
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  const onConfirm = () => {
    if (!confirm || !user.clerkId) return;
    if (confirm.type === "suspend" || confirm.type === "activate") {
      void run(
        "/api/admin/users/status",
        { clerkIds: [user.clerkId], action: confirm.type },
        confirm.type === "suspend" ? `Suspended ${name}.` : `Activated ${name}.`
      );
    } else if (confirm.type === "revokeSessions") {
      void run(`/api/admin/users/${user.clerkId}/sessions`, {}, "All sessions revoked.");
    } else {
      void run(`/api/admin/users/${user.clerkId}/sessions`, { sessionId: confirm.session.id }, "Session revoked.");
    }
  };

  const btn =
    "flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <SetBreadcrumbLabel label={name} />

      {toast && (
        <div
          role="status"
          className={cn(
            "flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium",
            toast.tone === "success"
              ? "border-success/30 bg-success/10 text-success"
              : "border-destructive/30 bg-destructive/10 text-destructive"
          )}
        >
          {toast.tone === "success" ? <CircleCheck className="size-4 shrink-0" /> : <CircleX className="size-4 shrink-0" />}
          {toast.text}
        </div>
      )}

      {/* Header card */}
      <div className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex min-w-0 items-center gap-4">
          <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-lg font-bold text-primary">
            {user.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={user.imageUrl} alt="" className="size-full object-cover" />
            ) : (
              initials(user.fullName, user.email)
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-bold text-foreground">{name}</h1>
              <StatusBadge status={user.status} />
            </div>
            <p className="truncate text-sm text-muted-foreground">{user.email}</p>
            <p className="text-xs text-muted-foreground">Candidate · Individual</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/admin/users/${user.id}/edit`} className={cn(btn, "border-border bg-card text-foreground hover:bg-muted", FOCUS)}>
            <Pencil className="size-3.5" /> Edit
          </Link>
          <button
            type="button"
            disabled
            title="Role management arrives with RBAC (M6)"
            className={cn(btn, "border-border bg-card text-foreground", FOCUS)}
          >
            <UserCog className="size-3.5" /> Change Role
          </button>
          <button
            type="button"
            disabled
            title="Subscriptions are managed by the user in Clerk Billing"
            className={cn(btn, "border-border bg-card text-foreground", FOCUS)}
          >
            <CreditCard className="size-3.5" /> Change Subscription
          </button>
          {suspended ? (
            <button
              type="button"
              onClick={() => setConfirm({ type: "activate" })}
              className={cn(btn, "border-success/30 bg-success/10 text-success hover:bg-success/15", FOCUS)}
            >
              <Play className="size-3.5" /> Activate
            </button>
          ) : (
            <button
              type="button"
              disabled={!hasClerk}
              title={hasClerk ? undefined : "This user has no sign-in account"}
              onClick={() => setConfirm({ type: "suspend" })}
              className={cn(btn, "border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/15", FOCUS)}
            >
              <UserX className="size-3.5" /> Suspend
            </button>
          )}
          <button
            type="button"
            disabled={!hasClerk}
            title={hasClerk ? undefined : "This user has no sign-in account"}
            onClick={() => setConfirm({ type: "revokeSessions" })}
            className={cn(btn, "border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/15", FOCUS)}
          >
            <ShieldAlert className="size-3.5" /> Revoke Sessions
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div role="tablist" aria-label="User details" className="flex gap-1 overflow-x-auto border-b border-border">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={cn(
              "shrink-0 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-sm font-semibold transition-colors",
              FOCUS,
              tab === t ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {t}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {tab === "Overview" && <OverviewTab user={user} />}
        {tab === "Organization" && <OrganizationTab user={user} />}
        {tab === "Roles & Permissions" && <RolesTab />}
        {tab === "Subscription" && <SubscriptionTab user={user} />}
        {tab === "Usage" && <UsageTab user={user} />}
        {tab === "Activity" && <ActivityTab user={user} />}
        {tab === "Security" && (
          <SecurityTab user={user} onRevokeSession={(s) => setConfirm({ type: "revokeSession", session: s })} />
        )}
      </div>

      {confirm?.type === "suspend" && (
        <ConfirmDialog
          title={`Suspend ${name}?`}
          description="They will immediately lose access to their account until reactivated."
          tone="destructive"
          confirmLabel="Suspend user"
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={onConfirm}
        />
      )}
      {confirm?.type === "activate" && (
        <ConfirmDialog
          title={`Reactivate ${name}?`}
          description="They will immediately regain access to their account."
          confirmLabel="Activate user"
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={onConfirm}
        />
      )}
      {confirm?.type === "revokeSessions" && (
        <ConfirmDialog
          title="Revoke all sessions?"
          description="This signs the user out of every device immediately. They will need to log in again."
          tone="destructive"
          confirmLabel="Revoke all sessions"
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={onConfirm}
        />
      )}
      {confirm?.type === "revokeSession" && (
        <ConfirmDialog
          title="Revoke this session?"
          description={`${confirm.session.device} (${confirm.session.location}) will be signed out immediately.`}
          tone="destructive"
          confirmLabel="Revoke session"
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={onConfirm}
        />
      )}
    </div>
  );
}
