"use client";

import { useState } from "react";
import Link from "next/link";
import { Building2, Eye, Gift, Grid3x3, Pencil, Plus, Power, RefreshCw, Sparkles, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import ConfirmDialog from "../ConfirmDialog";
import { StatusBadge } from "../dashboard/OperationalSections";
import { ToastBanner, type Toast } from "../roles/RoleBadges";
import { formatDate } from "../../_lib/format";
import { FOCUS, postJson, priceLabel, usePlans, type AdminPlan } from "./planClient";

// Subscription Plan Directory (M7) - design `clever-evening-4397`.
// Clerk Billing plans (read-only billing fields) + custom app-defined plans.

const TYPE_BADGE: Record<string, { icon: typeof Gift; className: string }> = {
  "Free Tier": { icon: Gift, className: "bg-muted text-muted-foreground" },
  Paid: { icon: Sparkles, className: "bg-primary/10 text-primary" },
  Enterprise: { icon: Building2, className: "bg-foreground text-background" },
};

export function PlanTypeBadge({ type }: { type: string }) {
  const b = TYPE_BADGE[type] ?? TYPE_BADGE.Paid;
  const Icon = b.icon;
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold", b.className)}>
      <Icon className="size-3" />
      {type}
    </span>
  );
}

const statusTone = (s: string) => (s === "Active" ? "success" : "neutral");

export default function PlanDirectory() {
  const { data, loading, error, reload } = usePlans();
  const [toggle, setToggle] = useState<AdminPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);

  function flash(t: Toast) {
    setToast(t);
    setTimeout(() => setToast(null), 3200);
  }

  async function confirmToggle() {
    if (!toggle) return;
    setBusy(true);
    const next = toggle.status === "Active" ? "Disabled" : "Active";
    const { res, data: json } = await postJson(
      `/api/admin/subscription-plans/${encodeURIComponent(toggle.key)}`,
      { action: "status", status: next },
      "PATCH"
    );
    setBusy(false);
    setToggle(null);
    if (!res.ok) {
      flash({ tone: "error", text: json?.error || "Unable to change the plan status." });
      return;
    }
    flash({ tone: "success", text: `${toggle.name} ${next === "Disabled" ? "disabled" : "re-enabled"}.` });
    void reload();
  }

  const plans = data?.plans ?? [];

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Subscription Plan Directory</h1>
          <p className="mt-1 text-sm text-muted-foreground">Manage the plans candidates and organizations can subscribe to.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/admin/subscription/entitlements"
            className={cn("flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}
          >
            <Grid3x3 className="size-4" /> Entitlement Matrix
          </Link>
          <Link
            href="/admin/subscription/new"
            className={cn("flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90", FOCUS)}
          >
            <Plus className="size-4" /> Create Plan
          </Link>
        </div>
      </div>

      <ToastBanner toast={toast} />

      {data?.clerkError && (
        <div className="flex items-center gap-2 rounded-xl border border-warning/30 bg-warning/10 px-4 py-2.5 text-sm font-medium text-warning">
          <TriangleAlert className="size-4 shrink-0" /> {data.clerkError}
        </div>
      )}

      <div className="rounded-2xl border border-border bg-card shadow-sm">
        {loading && !data ? (
          <div className="flex flex-col gap-3 p-6">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-14 w-full animate-pulse rounded-xl bg-muted/60" />
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-3 p-10 text-center">
            <p className="text-sm text-destructive">{error}</p>
            <button
              type="button"
              onClick={() => void reload()}
              className={cn("flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold hover:bg-muted", FOCUS)}
            >
              <RefreshCw className="size-4" /> Try again
            </button>
          </div>
        ) : plans.length === 0 ? (
          <p className="p-10 text-center text-sm text-muted-foreground">No subscription plans found in Clerk Billing, and no custom plans yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                  <th className="px-4 py-3">Plan Name</th>
                  <th className="px-3 py-3">Type</th>
                  <th className="px-3 py-3">Price</th>
                  <th className="px-3 py-3">Billing Cycle</th>
                  <th className="px-3 py-3">Subscribers</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="whitespace-nowrap px-3 py-3">Last Updated</th>
                  <th className="px-3 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {plans.map((p) => {
                  const href = `/admin/subscription/${encodeURIComponent(p.key)}/edit`;
                  const custom = p.source === "custom";
                  return (
                    <tr key={`${p.source}:${p.key}`}>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-foreground">{p.name}</p>
                        <p className="max-w-xs text-xs text-muted-foreground">{p.description || "—"}</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground/80">
                          {custom ? "Custom plan (not billed through Clerk)" : p.missingInClerk ? "Configuration only — not in Clerk" : "Clerk Billing"}
                          {!custom && !p.missingInClerk && !p.configured && " · entitlements not configured"}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <PlanTypeBadge type={p.planType} />
                      </td>
                      <td className="px-3 py-3 font-medium text-foreground">{priceLabel(p)}</td>
                      <td className="px-3 py-3 text-foreground/80">{p.billingCycle}</td>
                      <td className="px-3 py-3 text-muted-foreground" title="Subscriber counts aren't available from Clerk Billing's API.">
                        —
                      </td>
                      <td className="px-3 py-3">
                        <StatusBadge status={p.status} tone={statusTone(p.status)} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">{formatDate(p.updatedAt)}</td>
                      <td className="px-3 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <Link
                            href={`${href}?view=1`}
                            title="View"
                            aria-label={`View ${p.name}`}
                            className={cn("flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground", FOCUS)}
                          >
                            <Eye className="size-4" />
                          </Link>
                          {!p.missingInClerk && (
                            <Link
                              href={href}
                              title="Edit"
                              aria-label={`Edit ${p.name}`}
                              className={cn("flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground", FOCUS)}
                            >
                              <Pencil className="size-4" />
                            </Link>
                          )}
                          {custom ? (
                            <button
                              type="button"
                              onClick={() => setToggle(p)}
                              title={p.status === "Active" ? "Disable" : "Enable"}
                              aria-label={`${p.status === "Active" ? "Disable" : "Enable"} ${p.name}`}
                              className={cn(
                                "flex size-8 items-center justify-center rounded-lg",
                                p.status === "Active" ? "text-destructive hover:bg-destructive/10" : "text-success hover:bg-success/10",
                                FOCUS
                              )}
                            >
                              <Power className="size-4" />
                            </button>
                          ) : (
                            <span
                              title="Clerk plans are published or hidden in the Clerk Dashboard."
                              className="flex size-8 cursor-not-allowed items-center justify-center rounded-lg text-muted-foreground/40"
                            >
                              <Power className="size-4" />
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-border bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
        Subscription plans control feature entitlements and billing only. They are separate from RBAC roles (Roles & Permissions) and from
        per-organization seat counts (Organizations → Seat Allocation). Prices, billing cycles, trials and subscriptions of Clerk plans are managed
        in the Clerk Dashboard and shown here read-only.
      </div>

      {toggle && (
        <ConfirmDialog
          title={toggle.status === "Active" ? "Disable this plan?" : "Re-enable this plan?"}
          description={
            toggle.status === "Active" ? (
              <span>
                <span className="font-medium text-foreground">{toggle.name}</span> will no longer be available for new subscriptions. Existing
                subscribers are not affected.
              </span>
            ) : (
              <span>
                <span className="font-medium text-foreground">{toggle.name}</span> will become available for new subscriptions again.
              </span>
            )
          }
          tone={toggle.status === "Active" ? "destructive" : "default"}
          confirmLabel={toggle.status === "Active" ? "Disable plan" : "Enable plan"}
          busy={busy}
          onCancel={() => setToggle(null)}
          onConfirm={() => void confirmToggle()}
        />
      )}
    </div>
  );
}
