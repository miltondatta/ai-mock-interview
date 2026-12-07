"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowUpDown, ChevronLeft, ChevronRight, Eye, FileText, RefreshCw, Search, SlidersHorizontal, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { StatusBadge } from "../dashboard/OperationalSections";
import { ToastBanner, type Toast } from "../roles/RoleBadges";
import { formatDate, formatDateTime } from "../../_lib/format";
import SubscriptionDrawer from "./SubscriptionDrawer";
import { FOCUS, STATUS_TONE, SUBSCRIPTION_TABS, useJson, type SubscriptionOverview, type SubscriptionRow, type SubscriptionTab } from "./billingClient";

// Subscription Management (M8) - design `deeply-breeze-7123`.
// Clerk Billing subscriptions (read live) + enterprise contract rows.
// The summary cards are an addition required by the M8 brief (the design has
// tab counts only); they reuse the KPI card style of `fiercely-shore-3485`.

const PAGE_SIZE = 10;
type SortKey = "subscriber" | "startDate" | "renewalDate";

function Kpi({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-sm" title={hint}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1.5 text-lg font-bold text-foreground">{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

const select = "rounded-lg border border-border bg-card px-2.5 py-2 text-sm text-foreground";

export default function SubscriptionManagement() {
  const params = useSearchParams();
  const { data, loading, error, reload } = useJson<SubscriptionOverview>("/api/admin/billing/subscriptions", "Unable to load subscriptions.");
  const [tab, setTab] = useState<SubscriptionTab>("Active");
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [plan, setPlan] = useState("All");
  const [org, setOrg] = useState("All");
  const [cycle, setCycle] = useState("All");
  const [type, setType] = useState("All");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "renewalDate", dir: 1 });
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<SubscriptionRow | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);

  const rows = useMemo(() => data?.rows ?? [], [data]);
  const options = useMemo(
    () => ({
      plans: [...new Set(rows.map((r) => r.plan))].sort(),
      orgs: [...new Set(rows.flatMap((r) => r.organizations))].sort(),
      cycles: [...new Set(rows.map((r) => r.billingCycle))].sort(),
    }),
    [rows]
  );
  const counts = useMemo(() => Object.fromEntries(SUBSCRIPTION_TABS.map((t) => [t, rows.filter((r) => r.tab === t).length])), [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const fromTs = from ? Date.parse(`${from}T00:00:00`) : null;
    const toTs = to ? Date.parse(`${to}T23:59:59`) : null;
    const list = rows.filter((r) => {
      if (r.tab !== tab) return false;
      if (
        q &&
        ![r.subscriber, r.email ?? "", r.id, r.providerId ?? "", ...r.organizations].some((v) => v.toLowerCase().includes(q))
      )
        return false;
      if (plan !== "All" && r.plan !== plan) return false;
      if (org !== "All" && !r.organizations.includes(org)) return false;
      if (cycle !== "All" && r.billingCycle !== cycle) return false;
      if (type !== "All" && r.subscriberType !== type) return false;
      if (fromTs && (!r.startDate || r.startDate < fromTs)) return false;
      if (toTs && (!r.startDate || r.startDate > toTs)) return false;
      return true;
    });
    return list.sort((a, b) => {
      if (sort.key === "subscriber") return a.subscriber.localeCompare(b.subscriber) * sort.dir;
      const av = a[sort.key] ?? Number.MAX_SAFE_INTEGER;
      const bv = b[sort.key] ?? Number.MAX_SAFE_INTEGER;
      return (av - bv) * sort.dir;
    });
  }, [rows, tab, search, plan, org, cycle, type, from, to, sort]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const visible = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  function toggleSort(key: SortKey) {
    setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: 1 }));
  }
  function SortHead({ k, children }: { k: SortKey; children: React.ReactNode }) {
    return (
      <button type="button" onClick={() => toggleSort(k)} className={cn("inline-flex items-center gap-1 hover:text-foreground", FOCUS)}>
        {children}
        <ArrowUpDown className={cn("size-3", sort.key === k ? "text-foreground" : "opacity-50")} />
      </button>
    );
  }

  const m = data?.metrics;
  const cov = data?.coverage;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Subscription Management</h1>
          <p className="mt-1 text-sm text-muted-foreground">Track and manage every individual and organization subscription.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/admin/billing/enterprise"
            className={cn("flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}
          >
            <FileText className="size-4" /> Enterprise Contracts &amp; Billing
          </Link>
          <button
            type="button"
            onClick={() => void reload("?fresh=1")}
            disabled={loading}
            className={cn("flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-50", FOCUS)}
          >
            <RefreshCw className={cn("size-4", loading && "animate-spin")} /> Refresh from Clerk
          </button>
        </div>
      </div>

      <ToastBanner toast={toast} />

      {m && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Kpi label="Total subscriptions" value={m.total.toLocaleString()} />
            <Kpi label="Active" value={m.active.toLocaleString()} />
            <Kpi label="Trial" value={m.trial.toLocaleString()} />
            <Kpi label="Pending" value={m.pending.toLocaleString()} />
            <Kpi label="Past due (payment failed)" value={m.pastDue.toLocaleString()} />
            <Kpi label="Expired" value={m.expired.toLocaleString()} />
            <Kpi label="Cancelled" value={m.cancelled.toLocaleString()} />
            <Kpi label="Suspended" value="—" hint="Not supported by Clerk Billing" />
            <Kpi label="Monthly recurring revenue" value={m.mrr ?? "Unavailable"} hint={m.mrr ? "Clerk subscription amounts, before discounts and tax" : m.mrrUnavailableReason ?? undefined} />
            <Kpi label="Annual recurring revenue" value={m.arr ?? "Unavailable"} hint={m.arr ? "MRR × 12" : undefined} />
            <Kpi label="Renewals due in 30 days" value={m.upcomingRenewals.toLocaleString()} />
            <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
              <p className="text-xs text-muted-foreground">Active by plan</p>
              {m.distribution.length === 0 ? (
                <p className="mt-1.5 text-sm text-muted-foreground">—</p>
              ) : (
                <ul className="mt-1.5 flex flex-col gap-1">
                  {m.distribution.slice(0, 4).map((d) => (
                    <li key={d.plan} className="flex items-center gap-2 text-xs">
                      <span className="w-20 truncate text-foreground/80" title={d.plan}>
                        {d.plan}
                      </span>
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                        <span className="block h-full rounded-full bg-primary" style={{ width: `${(d.count / Math.max(1, m.active + m.trial + m.pastDue)) * 100}%` }} />
                      </span>
                      <span className="w-8 text-right font-semibold text-foreground">{d.count}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          {cov && (
            <p className={cn("flex items-start gap-2 text-xs", cov.complete ? "text-muted-foreground" : "text-warning")}>
              {!cov.complete && <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />}
              <span>
                Read from Clerk Billing {formatDateTime(cov.snapshotAt)}: {cov.scannedUsers.toLocaleString()}
                {cov.totalUsers !== null ? ` of ${cov.totalUsers.toLocaleString()}` : ""} users
                {cov.failed > 0 ? `, ${cov.failed} couldn't be read` : ""}
                {cov.contracts !== null ? ` · ${cov.contracts} enterprise contract${cov.contracts === 1 ? "" : "s"}` : ""}.
                {!cov.complete && " Figures cover only the subscriptions that were read."}
              </span>
            </p>
          )}
        </>
      )}

      <div className="flex flex-wrap gap-1 rounded-xl border border-border bg-muted/30 p-1">
        {SUBSCRIPTION_TABS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => {
              setTab(t);
              setPage(1);
            }}
            className={cn(
              "flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors",
              tab === t ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              FOCUS
            )}
          >
            {t}
            <span className={cn("rounded-full px-1.5 py-0.5 text-[11px]", tab === t ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground")}>
              {counts[t] ?? 0}
            </span>
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by subscriber, organization or subscription ID…"
            className={cn("w-full rounded-xl border border-border bg-card py-2.5 pl-9 pr-3 text-sm text-foreground", FOCUS)}
          />
        </div>
        <button
          type="button"
          onClick={() => setFiltersOpen((o) => !o)}
          aria-expanded={filtersOpen}
          className={cn("flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}
        >
          <SlidersHorizontal className="size-4" /> Filters
        </button>
      </div>

      {filtersOpen && (
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-card p-4 shadow-sm sm:grid-cols-3">
          {[
            { label: "Plan", value: plan, set: setPlan, opts: options.plans },
            { label: "Organization", value: org, set: setOrg, opts: options.orgs },
            { label: "Billing Cycle", value: cycle, set: setCycle, opts: options.cycles },
            { label: "Subscription Type", value: type, set: setType, opts: ["Individual", "Organization"] },
          ].map((f) => (
            <label key={f.label} className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
              {f.label}
              <select
                value={f.value}
                onChange={(e) => {
                  f.set(e.target.value);
                  setPage(1);
                }}
                className={cn(select, FOCUS)}
              >
                <option>All</option>
                {f.opts.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            </label>
          ))}
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Started from
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={cn(select, FOCUS)} />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Started to
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={cn(select, FOCUS)} />
          </label>
        </div>
      )}

      <div className="rounded-2xl border border-border bg-card shadow-sm">
        {loading && !data ? (
          <div className="flex flex-col gap-3 p-6">
            <p className="text-xs text-muted-foreground">Reading subscriptions from Clerk Billing…</p>
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-12 w-full animate-pulse rounded-xl bg-muted/60" />
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-3 p-10 text-center">
            <p className="text-sm text-destructive">{error}</p>
            <button type="button" onClick={() => void reload()} className={cn("flex items-center gap-2 rounded-xl border border-border px-4 py-2 text-sm font-semibold hover:bg-muted", FOCUS)}>
              <RefreshCw className="size-4" /> Try again
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
            <p className="text-sm font-semibold text-foreground">No {tab.toLowerCase()} subscriptions match your filters</p>
            <p className="text-xs text-muted-foreground">Try a different tab, or clear search and filters.</p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                    <th className="px-4 py-3">
                      <SortHead k="subscriber">Subscriber</SortHead>
                    </th>
                    <th className="px-3 py-3">Plan</th>
                    <th className="px-3 py-3">Billing Cycle</th>
                    <th className="px-3 py-3">Amount</th>
                    <th className="px-3 py-3">
                      <SortHead k="startDate">Start Date</SortHead>
                    </th>
                    <th className="px-3 py-3">
                      <SortHead k="renewalDate">{tab === "Expired" || tab === "Cancelled" ? "Ended" : "Renewal Date"}</SortHead>
                    </th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-3 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {visible.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-foreground">{r.subscriber}</p>
                        <p className="text-xs text-muted-foreground">
                          {r.subscriberType}
                          {r.kind === "contract" ? " · contract" : r.organizations.length ? ` · ${r.organizations.join(", ")}` : ""}
                        </p>
                      </td>
                      <td className="px-3 py-3 text-foreground/80">{r.plan}</td>
                      <td className="px-3 py-3 text-foreground/80">{r.billingCycle}</td>
                      <td className="px-3 py-3 text-foreground/80">{r.amount ?? (data?.access.canViewBilling ? "—" : "Restricted")}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">{formatDate(r.startDate)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">{formatDate(r.renewalDate ?? r.expiresAt)}</td>
                      <td className="px-3 py-3">
                        <StatusBadge status={r.status} tone={STATUS_TONE[r.status]} />
                        <p className="mt-0.5 text-[11px] text-muted-foreground">{r.paymentStatus}</p>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setSelected(r)}
                          className={cn("inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-primary/10", FOCUS)}
                        >
                          <Eye className="size-3.5" /> Details
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground">
              <span>
                {(current - 1) * PAGE_SIZE + 1}–{Math.min(current * PAGE_SIZE, filtered.length)} of {filtered.length}
              </span>
              <div className="flex gap-1">
                <button
                  type="button"
                  aria-label="Previous page"
                  disabled={current <= 1}
                  onClick={() => setPage(current - 1)}
                  className={cn("flex size-8 items-center justify-center rounded-lg border border-border hover:bg-muted disabled:opacity-40", FOCUS)}
                >
                  <ChevronLeft className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label="Next page"
                  disabled={current >= pages}
                  onClick={() => setPage(current + 1)}
                  className={cn("flex size-8 items-center justify-center rounded-lg border border-border hover:bg-muted disabled:opacity-40", FOCUS)}
                >
                  <ChevronRight className="size-4" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      <div className="rounded-xl border border-border bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
        Individual subscriptions are held in Clerk Billing and read live (no copy is stored). Organization rows come from enterprise contracts, which are
        agreed outside Clerk. Payment methods, invoices and payments aren&apos;t available through Clerk&apos;s server API.
      </div>

      {selected && data && (
        <SubscriptionDrawer
          row={selected}
          access={data.access}
          onClose={() => setSelected(null)}
          onChanged={(text) => {
            setToast({ tone: "success", text });
            setTimeout(() => setToast(null), 3200);
            void reload();
          }}
        />
      )}
    </div>
  );
}
