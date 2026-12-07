"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Building2, CalendarClock, CreditCard, RefreshCw, User, X } from "lucide-react";
import { cn } from "@/lib/utils";
import ConfirmDialog from "../ConfirmDialog";
import { StatusBadge } from "../dashboard/OperationalSections";
import { formatDate } from "../../_lib/format";
import { FOCUS, STATUS_TONE, postJson, type BillingAccess, type SubscriptionRow } from "./billingClient";

// Subscription Details drawer (M8) - design `deeply-breeze-7123` (bg).
// Clerk subscriptions: details read live from Clerk; the only lifecycle
// action Clerk's Backend API supports is cancellation. Renew Now and Change
// Plan are shown unavailable with the reason (no supported operation).

type Detail = {
  subscriber: { clerkUserId: string; name: string; email: string | null };
  subscription: {
    itemId: string;
    subscriptionId: string | null;
    plan: string;
    isDefaultPlan: boolean;
    status: string;
    clerkStatus: string;
    billingCycle: string;
    amount: string | null;
    amountHidden: boolean;
    startDate: number | null;
    periodStart: number | null;
    periodEnd: number | null;
    renewalDate: number | null;
    expiresAt: number | null;
    canceledAt: number | null;
    isFreeTrial: boolean;
    nextPayment: { amount: string | null; date: number } | null;
  } | null;
  history: { date: number; event: string }[];
  adminActions: { action: string; summary: string; outcome: string; actor: string; createdAt: number }[];
  memberships: { organizationName: string; seatAssigned: boolean }[];
  entitlements: { planName: string | null; configured: boolean; items: { feature: string; value: string }[] };
  actions: { cancelAtPeriodEnd: boolean; cancelNow: boolean };
};

function Field({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "col-span-2" : undefined}>
      <p className="text-muted-foreground">{label}</p>
      <p className="mt-0.5 font-semibold text-foreground">{children}</p>
    </div>
  );
}

const UNSUPPORTED_NOTE =
  "Renewals are charged automatically by Clerk Billing, and plan changes are made by the subscriber through checkout (Upgrade page). Clerk's server API doesn't support renewing, changing, reactivating or suspending a subscription for a customer, so these actions aren't available here.";

export default function SubscriptionDrawer({
  row,
  access,
  onClose,
  onChanged,
}: {
  row: SubscriptionRow;
  access: BillingAccess;
  onClose: () => void;
  onChanged: (message: string) => void;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(row.kind === "clerk");
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"period" | "now" | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (row.kind !== "clerk") return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/billing/subscriptions/${encodeURIComponent(row.id)}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || "Unable to load the subscription.");
      setDetail(json as Detail);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load the subscription.");
    } finally {
      setLoading(false);
    }
  }, [row]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !confirm) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirm, onClose]);

  async function cancel(endNow: boolean) {
    if (!detail?.subscription) return;
    setBusy(true);
    const { res, data } = await postJson(`/api/admin/billing/subscriptions/${encodeURIComponent(row.id)}`, {
      action: "cancel",
      itemId: detail.subscription.itemId,
      endNow,
    });
    setBusy(false);
    setConfirm(null);
    if (!res.ok) {
      setError(data?.error || "Unable to cancel the subscription.");
      return;
    }
    onChanged(`${row.subscriber}'s subscription ${endNow ? "cancelled" : "set to cancel at the end of the period"}.`);
    void load();
  }

  const s = detail?.subscription;
  const timeline = [
    ...(detail?.history ?? []).map((h) => ({ date: h.date, event: h.event, by: null as string | null })),
    ...(detail?.adminActions ?? []).map((a) => ({ date: a.createdAt, event: `${a.summary}${a.outcome === "Failed" ? " (failed)" : ""}`, by: a.actor })),
  ].sort((a, b) => b.date - a.date);

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" role="dialog" aria-modal="true" aria-labelledby="subscription-drawer-title">
      <button type="button" aria-label="Close" className="absolute inset-0" onClick={onClose} />
      <div className="relative flex h-full w-full max-w-md flex-col overflow-y-auto border-l border-border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 id="subscription-drawer-title" className="text-base font-bold text-foreground">
            Subscription Details
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className={cn("flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted", FOCUS)}>
            <X className="size-4" />
          </button>
        </div>

        <div className="flex flex-col gap-5 px-5 py-5">
          <div className="flex items-start gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              {row.subscriberType === "Organization" ? <Building2 className="size-5" /> : <User className="size-5" />}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold text-foreground">{row.subscriber}</p>
              <p className="break-all text-xs text-muted-foreground">
                {row.subscriberType} · {row.kind === "clerk" ? row.email ?? row.id : row.providerId}
              </p>
              <div className="mt-1.5">
                <StatusBadge status={s?.status ?? row.status} tone={STATUS_TONE[s?.status ?? row.status]} />
              </div>
            </div>
          </div>

          {row.kind === "contract" ? (
            <>
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-muted/20 p-4 text-xs">
                <Field label="Plan">{row.plan}</Field>
                <Field label="Billing">{row.billingCycle}</Field>
                <Field label="Contract Value">{access.canViewBilling ? row.amount ?? "Not recorded" : "Restricted"}</Field>
                <Field label="Term Start">{formatDate(row.startDate)}</Field>
                <Field label="Term End" wide>
                  {formatDate(row.renewalDate ?? row.expiresAt)}
                </Field>
              </div>
              <p className="rounded-lg border border-border bg-muted/20 px-3.5 py-2.5 text-xs text-muted-foreground">
                This organization&apos;s access comes from an enterprise contract, not a Clerk subscription. Seat holders receive the contract plan&apos;s
                entitlements while the contract is active. Manage the contract under Enterprise Contracts &amp; Billing.
              </p>
              {row.contractId && (
                <Link
                  href={`/admin/billing/enterprise?contract=${encodeURIComponent(row.contractId)}`}
                  className={cn("self-start rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90", FOCUS)}
                >
                  Open contract
                </Link>
              )}
            </>
          ) : loading ? (
            <div className="flex flex-col gap-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-12 w-full animate-pulse rounded-xl bg-muted/60" />
              ))}
            </div>
          ) : error && !detail ? (
            <div className="flex flex-col items-start gap-2">
              <p className="text-sm text-destructive">{error}</p>
              <button type="button" onClick={() => void load()} className={cn("flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted", FOCUS)}>
                <RefreshCw className="size-3.5" /> Try again
              </button>
            </div>
          ) : !s ? (
            <p className="text-sm text-muted-foreground">This user has no Clerk Billing subscription.</p>
          ) : (
            <>
              {error && <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">{error}</p>}
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-muted/20 p-4 text-xs">
                <Field label="Plan">{s.plan}</Field>
                <Field label="Billing Cycle">{s.billingCycle}</Field>
                <Field label="Amount">{s.amount ?? (s.amountHidden ? "Restricted" : "—")}</Field>
                <Field label="Start Date">{formatDate(s.startDate)}</Field>
                <div className="col-span-2 flex items-center gap-1.5 border-t border-border pt-3">
                  <CalendarClock className="size-3.5 text-muted-foreground" />
                  {s.renewalDate ? (
                    <>
                      <span className="text-muted-foreground">Renewal Date:</span>
                      <span className="font-semibold text-foreground">{formatDate(s.renewalDate)}</span>
                      {s.nextPayment?.amount && <span className="text-muted-foreground">({s.nextPayment.amount})</span>}
                    </>
                  ) : (
                    <>
                      <span className="text-muted-foreground">{s.clerkStatus === "ended" ? "Ended:" : "Access until:"}</span>
                      <span className="font-semibold text-foreground">{formatDate(s.expiresAt ?? s.periodEnd)}</span>
                    </>
                  )}
                </div>
                <div className="col-span-2 flex items-center gap-1.5">
                  <CreditCard className="size-3.5 text-muted-foreground" />
                  <span className="text-foreground/80">
                    {row.paymentStatus} · payment method managed in Clerk Billing
                  </span>
                </div>
                <div className="col-span-2 break-all text-[11px] text-muted-foreground">
                  Clerk subscription item: <span className="font-mono">{s.itemId}</span>
                </div>
              </div>

              {detail!.memberships.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">Organization</h3>
                  <ul className="flex flex-col gap-1 text-xs text-foreground/80">
                    {detail!.memberships.map((m) => (
                      <li key={m.organizationName}>
                        {m.organizationName} · {m.seatAssigned ? "holds an enterprise seat" : "no seat assigned"}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div>
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">Renewal Management</h3>
                {detail!.actions.cancelAtPeriodEnd || detail!.actions.cancelNow ? (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled title={UNSUPPORTED_NOTE} className="cursor-not-allowed rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground opacity-40">
                      Renew Now
                    </button>
                    <button type="button" disabled title={UNSUPPORTED_NOTE} className="cursor-not-allowed rounded-lg border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground opacity-40">
                      Change Plan
                    </button>
                    {detail!.actions.cancelAtPeriodEnd && (
                      <button
                        type="button"
                        onClick={() => setConfirm("period")}
                        className={cn("rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-2 text-xs font-semibold text-destructive hover:bg-destructive/10", FOCUS)}
                      >
                        Cancel Subscription
                      </button>
                    )}
                    {detail!.actions.cancelNow && (
                      <button
                        type="button"
                        onClick={() => setConfirm("now")}
                        className={cn("rounded-lg border border-destructive/30 bg-card px-3.5 py-2 text-xs font-semibold text-destructive hover:bg-destructive/10", FOCUS)}
                      >
                        Cancel Immediately
                      </button>
                    )}
                    <p className="w-full text-[11px] text-muted-foreground">{UNSUPPORTED_NOTE}</p>
                  </div>
                ) : (
                  <p className="rounded-lg border border-border bg-muted/20 px-3.5 py-2.5 text-xs text-muted-foreground">
                    {s.clerkStatus === "ended"
                      ? s.canceledAt
                        ? "This subscription is cancelled. No further renewal actions are available."
                        : "This subscription has expired. Offer the subscriber a new plan to reinstate access."
                      : s.isDefaultPlan
                        ? "This subscriber is on the free default plan. There is nothing to renew or cancel."
                        : s.clerkStatus === "upcoming"
                          ? "This subscription starts at the next billing period. It can be managed by the subscriber in their billing settings."
                          : !access.canManageSubscriptions
                            ? "You don't have permission to manage subscriptions."
                            : "No supported actions are available for this subscription."}
                  </p>
                )}
              </div>

              <div>
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  Entitlements{detail!.entitlements.planName ? ` · ${detail!.entitlements.planName}` : ""}
                </h3>
                {!detail!.entitlements.configured ? (
                  <p className="text-xs text-muted-foreground">No entitlements are configured for this plan, so no features are restricted.</p>
                ) : (
                  <ul className="grid grid-cols-1 gap-1 text-xs">
                    {detail!.entitlements.items.map((e) => (
                      <li key={e.feature} className="flex justify-between gap-3">
                        <span className="text-muted-foreground">{e.feature}</span>
                        <span className="text-right font-medium text-foreground">{e.value}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}

          {row.kind === "clerk" && detail && (
            <div>
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">History</h3>
              {timeline.length === 0 ? (
                <p className="text-xs text-muted-foreground">No history recorded.</p>
              ) : (
                <ol className="flex flex-col gap-3 border-l border-border pl-4">
                  {timeline.map((t, i) => (
                    <li key={i} className="relative text-xs">
                      <span className="absolute -left-[21px] top-1 size-2 rounded-full bg-primary" aria-hidden="true" />
                      <p className="font-medium text-foreground">{t.event}</p>
                      <p className="text-muted-foreground">
                        {formatDate(t.date)}
                        {t.by ? ` · by ${t.by}` : ""}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </div>
      </div>

      {confirm && (
        <ConfirmDialog
          title="Cancel this subscription?"
          description={
            <span>
              {confirm === "period" ? (
                <>
                  <span className="font-medium text-foreground">{row.subscriber}</span> keeps {s?.plan} access until{" "}
                  {formatDate(s?.periodEnd)}. It won&apos;t renew, and the subscriber then returns to the free plan&apos;s entitlements.
                </>
              ) : (
                <>
                  <span className="font-medium text-foreground">{row.subscriber}</span> loses {s?.plan} access immediately and returns to the free
                  plan&apos;s entitlements. Refunds aren&apos;t issued from here.
                </>
              )}{" "}
              The change is made in Clerk Billing.
            </span>
          }
          tone="destructive"
          confirmLabel={confirm === "period" ? "Cancel at period end" : "Cancel immediately"}
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => void cancel(confirm === "now")}
        />
      )}
    </div>
  );
}
