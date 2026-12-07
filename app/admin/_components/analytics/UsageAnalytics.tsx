"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Download, Filter, Minus, RefreshCw, TrendingDown, TrendingUp, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Granularity, Kpi, UsageAnalyticsData } from "@/lib/adminAnalytics";
import { ToastBanner, type Toast } from "../roles/RoleBadges";
import { formatDate, formatDateTime } from "../../_lib/format";
import { ComparisonBarChart, DistributionDonut, EmptyChart, TrendLineChart } from "./UsageCharts";

// Usage Analytics (M9) - approved MagicPath design `wise-sand-4666`.
// Every figure comes from /api/admin/analytics (server-side aggregation of
// application records). Metrics the application doesn't collect are shown
// as unavailable.

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const SELECT = `rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground disabled:opacity-50 ${FOCUS}`;

const RANGE_OPTIONS = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "ytd", label: "Year to date" },
  { value: "custom", label: "Custom range" },
];
const SEGMENT_OPTIONS = [
  { value: "all", label: "All Users" },
  { value: "individual", label: "Individual Users" },
  { value: "organization", label: "Organization Members" },
  { value: "seat_holders", label: "Seat Holders" },
];
const TABS = ["Organization-wise", "Department-wise", "User-wise", "Subscription-wise"] as const;
type Tab = (typeof TABS)[number];
const CHART_COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-5)", "var(--chart-3)", "var(--chart-4)", "var(--primary)", "var(--muted-foreground)"];

function bucketLabel(start: number, g: Granularity) {
  const d = new Date(start);
  if (g === "month") return d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

function delta(k: Kpi): { text: string; trend: "up" | "down" | "flat" } | null {
  if (k.value === null || k.prior === null) return null;
  if (k.prior === 0) return k.value === 0 ? { text: "0%", trend: "flat" } : { text: "New", trend: "up" };
  const pct = Math.round(((k.value - k.prior) / k.prior) * 1000) / 10;
  if (pct === 0) return { text: "0%", trend: "flat" };
  return { text: `${pct > 0 ? "+" : ""}${pct}%`, trend: pct > 0 ? "up" : "down" };
}

type Filters = {
  range: string;
  from: string;
  to: string;
  org: string;
  department: string;
  plan: string;
  segment: string;
};

export default function UsageAnalytics() {
  const router = useRouter();
  const [filters, setFilters] = useState<Filters>({ range: "30d", from: "", to: "", org: "", department: "", plan: "", segment: "all" });
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState<Tab>("Organization-wise");
  const [data, setData] = useState<UsageAnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  // Custom ranges are only requested once both dates are chosen.
  const customIncomplete = filters.range === "custom" && (!filters.from || !filters.to);

  const query = useMemo(() => {
    const sp = new URLSearchParams();
    sp.set("range", filters.range);
    if (filters.range === "custom") {
      sp.set("from", filters.from);
      sp.set("to", filters.to);
    }
    if (filters.org) sp.set("org", filters.org);
    if (filters.department) sp.set("department", filters.department);
    if (filters.plan) sp.set("plan", filters.plan);
    if (filters.segment !== "all") sp.set("segment", filters.segment);
    if (debouncedSearch) sp.set("search", debouncedSearch);
    return sp;
  }, [filters, debouncedSearch]);

  const load = useCallback(async () => {
    if (customIncomplete) return;
    setLoading(true);
    setError(null);
    try {
      const sp = new URLSearchParams(query);
      sp.set("page", String(page));
      const res = await fetch(`/api/admin/analytics?${sp.toString()}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok) throw new Error(json?.error || "Unable to load usage analytics.");
      setData(json as UsageAnalyticsData);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load usage analytics.");
    } finally {
      setLoading(false);
    }
  }, [query, page, customIncomplete, router]);

  useEffect(() => {
    void load();
  }, [load]);

  function setFilter(patch: Partial<Filters>) {
    setFilters((f) => ({ ...f, ...patch }));
    setPage(1);
  }

  async function exportReport() {
    setExporting(true);
    try {
      const res = await fetch(`/api/admin/analytics/export?${query.toString()}`, { cache: "no-store" });
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json?.error || "Unable to export the usage report.");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `vivaloops-usage-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      flash({ tone: "success", text: "Usage report downloaded." });
    } catch (e) {
      flash({ tone: "error", text: e instanceof Error ? e.message : "Unable to export the usage report." });
    } finally {
      setExporting(false);
    }
  }

  function flash(t: Toast) {
    setToast(t);
    setTimeout(() => setToast(null), 3200);
  }

  const departments = useMemo(
    () => (data?.options.departments ?? []).filter((d) => filters.org && d.organizationId === filters.org),
    [data, filters.org]
  );
  const g = data?.period.granularity ?? "day";
  const trend = (keys: string[]) =>
    (data?.trends ?? []).map((t) => ({
      label: bucketLabel(t.start, g),
      values: Object.fromEntries(keys.map((k) => [k, (t as unknown as Record<string, number>)[k] ?? 0])),
    }));

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Usage Analytics</h1>
          <p className="mt-1 text-sm text-muted-foreground">Platform-wide and segmented consumption, at a glance.</p>
        </div>
        <button
          type="button"
          onClick={() => void exportReport()}
          disabled={!data?.access.canExport || exporting || customIncomplete}
          title={data && !data.access.canExport ? "Requires the analytics.export permission" : undefined}
          className={cn(
            "flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-50",
            FOCUS
          )}
        >
          <Download className="size-4" /> {exporting ? "Exporting…" : "Export Reports"}
        </button>
      </div>

      <ToastBanner toast={toast} />

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3 shadow-sm">
        <Filter className="size-4 shrink-0 text-muted-foreground" />
        <select aria-label="Date range" value={filters.range} onChange={(e) => setFilter({ range: e.target.value })} className={SELECT}>
          {RANGE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        {filters.range === "custom" && (
          <>
            <input aria-label="From date" type="date" value={filters.from} onChange={(e) => setFilter({ from: e.target.value })} className={SELECT} />
            <input aria-label="To date" type="date" value={filters.to} onChange={(e) => setFilter({ to: e.target.value })} className={SELECT} />
          </>
        )}
        <select
          aria-label="Organization"
          value={filters.org}
          onChange={(e) => setFilter({ org: e.target.value, department: "" })}
          className={SELECT}
        >
          <option value="">{data?.options.platform === false ? "All My Organizations" : "All Organizations"}</option>
          {(data?.options.organizations ?? []).map((o) => (
            <option key={o._id} value={o._id}>
              {o.name}
              {o.status === "Archived" ? " (Archived)" : ""}
            </option>
          ))}
        </select>
        <select
          aria-label="Department"
          value={filters.department}
          onChange={(e) => setFilter({ department: e.target.value })}
          disabled={departments.length === 0}
          className={SELECT}
        >
          <option value="">All Departments</option>
          {departments.map((d) => (
            <option key={d._id} value={d._id}>
              {d.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Plan"
          value={filters.plan}
          onChange={(e) => setFilter({ plan: e.target.value })}
          disabled={!data?.options.plans}
          title={data?.planInfo.reason ?? undefined}
          className={SELECT}
        >
          <option value="">All Plans</option>
          {(data?.options.plans ?? []).map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <select aria-label="User segment" value={filters.segment} onChange={(e) => setFilter({ segment: e.target.value })} className={SELECT}>
          {SEGMENT_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <input
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Search user…"
          className={`min-w-[160px] flex-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs text-foreground ${FOCUS}`}
        />
      </div>

      {customIncomplete ? (
        <p className="rounded-xl border border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">
          Choose a start and end date to view the custom range.
        </p>
      ) : error ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card p-10 text-center">
          <p className="text-sm text-destructive">{error}</p>
          <button
            type="button"
            onClick={() => void load()}
            className={cn("flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold hover:bg-muted", FOCUS)}
          >
            <RefreshCw className="size-4" /> Try again
          </button>
        </div>
      ) : !data ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 9 }).map((_, i) => (
            <div key={i} className="h-[86px] animate-pulse rounded-xl bg-muted/60" />
          ))}
        </div>
      ) : (
        <div className={cn("flex flex-col gap-5 transition-opacity", loading && "opacity-60")}>
          <p className="text-xs text-muted-foreground">
            {formatDate(data.period.from)} – {formatDate(data.period.to)}
            {data.period.hasPrior ? " · changes compare with the previous period of equal length" : ""} · generated {formatDateTime(data.generatedAt)}
          </p>
          {data.truncated && (
            <div className="flex items-center gap-2 rounded-xl border border-warning/30 bg-warning/10 px-4 py-2.5 text-sm font-medium text-warning">
              <TriangleAlert className="size-4 shrink-0" /> This period has more records than one report can read; figures may be incomplete. Choose a shorter range.
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.kpis.map((k) => {
              const d = delta(k);
              return (
                <div key={k.id} className="rounded-xl border border-border bg-card p-4 shadow-sm">
                  <p className="text-xs text-muted-foreground">{k.label}</p>
                  <div className="mt-1.5 flex items-end justify-between gap-2">
                    <p className={cn("text-xl font-bold", k.value === null ? "text-muted-foreground" : "text-foreground")}>
                      {k.value === null ? "—" : k.display ?? k.value.toLocaleString()}
                    </p>
                    {d && (
                      <span
                        className={cn(
                          "flex items-center gap-0.5 text-xs font-semibold",
                          d.trend === "up" ? "text-success" : d.trend === "down" ? "text-destructive" : "text-muted-foreground"
                        )}
                      >
                        {d.trend === "up" ? <TrendingUp className="size-3" /> : d.trend === "down" ? <TrendingDown className="size-3" /> : <Minus className="size-3" />}
                        {d.text}
                      </span>
                    )}
                  </div>
                  {(k.unavailableReason || k.note) && (
                    <p className="mt-1 text-[11px] text-muted-foreground">{k.unavailableReason ? `Unavailable · ${k.unavailableReason}` : k.note}</p>
                  )}
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <h2 className="mb-3 text-sm font-bold text-foreground">Interview Volume Trend</h2>
              <TrendLineChart
                ariaLabel="Interview volume trend, total versus completed"
                data={trend(["totalInterviews", "completedInterviews"])}
                series={[
                  { key: "totalInterviews", label: "Total Interviews", color: "var(--chart-1)" },
                  { key: "completedInterviews", label: "Completed Interviews", color: "var(--chart-4)" },
                ]}
              />
            </section>
            <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <h2 className="mb-3 text-sm font-bold text-foreground">
                {data.comparison.by === "department" ? "Department-wise Usage Comparison" : "Organization-wise Usage Comparison"}
              </h2>
              {data.comparison.rows.length === 0 ? (
                <EmptyChart message="No interviews in this period." />
              ) : (
                <ComparisonBarChart data={data.comparison.rows.map((r) => ({ label: r.group, value: r.interviews }))} />
              )}
              <p className="mt-3 text-[11px] text-muted-foreground">Interviews started in the period.</p>
            </section>
          </div>

          <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <h2 className="mb-3 text-sm font-bold text-foreground">Question Bank Usage Distribution</h2>
            {data.questionBankDistribution.every((d) => d.count === 0) ? (
              <EmptyChart message="No question bank collections were created in this period." />
            ) : (
              <DistributionDonut
                data={data.questionBankDistribution.map((d, i) => ({
                  label: d.label,
                  value: d.count,
                  color: ["var(--chart-1)", "var(--chart-2)", "var(--chart-5)"][i],
                }))}
              />
            )}
            <p className="mt-3 text-[11px] text-muted-foreground">Collections created in the period, by difficulty.</p>
          </section>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <h2 className="mb-3 text-sm font-bold text-foreground">User Registrations &amp; Organization Growth</h2>
              <TrendLineChart
                ariaLabel="New user registrations and new organizations"
                data={trend(["registrations", "newOrganizations"])}
                series={[
                  { key: "registrations", label: "New Registrations", color: "var(--chart-1)" },
                  { key: "newOrganizations", label: "New Organizations", color: "var(--chart-5)" },
                ]}
              />
            </section>
            <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <h2 className="mb-3 text-sm font-bold text-foreground">Feature Usage Trend</h2>
              <TrendLineChart
                ariaLabel="Feature usage trend"
                data={trend(["studyRoomSessions", "questionBank", "studyPlans", "resumeMatches"])}
                series={[
                  { key: "studyRoomSessions", label: "Study Room Sessions", color: "var(--chart-1)" },
                  { key: "questionBank", label: "Question Bank", color: "var(--chart-2)" },
                  { key: "studyPlans", label: "Study Plans", color: "var(--chart-5)" },
                  { key: "resumeMatches", label: "Resume Match", color: "var(--chart-4)" },
                ]}
              />
            </section>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <h2 className="mb-3 text-sm font-bold text-foreground">Feature Adoption</h2>
              <ComparisonBarChart data={data.featureAdoption.map((f) => ({ label: f.feature, value: f.share }))} color="var(--chart-2)" suffix="%" />
              <p className="mt-3 text-[11px] text-muted-foreground">Share of users in scope who used each feature in the period.</p>
            </section>
            <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <h2 className="mb-3 text-sm font-bold text-foreground">Plan Distribution</h2>
              {!data.planDistribution ? (
                <EmptyChart message={`Plan data unavailable. ${data.planInfo.reason ?? ""}`} />
              ) : data.planDistribution.length === 0 ? (
                <EmptyChart message="No users in scope." />
              ) : (
                <DistributionDonut
                  data={data.planDistribution.map((p, i) => ({ label: p.plan, value: p.users, color: CHART_COLORS[i % CHART_COLORS.length] }))}
                />
              )}
              {data.planInfo.available && (
                <p className="mt-3 text-[11px] text-muted-foreground">
                  Current Clerk plan per user (snapshot {formatDateTime(data.planInfo.snapshotAt)})
                  {data.planInfo.complete ? "." : " · not every Clerk user could be read, so some users show as unknown."}
                </p>
              )}
            </section>
          </div>

          <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <h2 className="mb-3 text-sm font-bold text-foreground">Consumption Tables</h2>
            <div className="mb-3 flex flex-wrap gap-1 rounded-xl border border-border bg-muted/30 p-1">
              {TABS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                    tab === t ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {t}
                </button>
              ))}
            </div>
            <ConsumptionTable tab={tab} data={data} onPage={setPage} />
          </section>

          <div className="rounded-xl border border-border bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
            Not collected by the application yet: AI token usage, storage consumption, page views and sign-in activity. &quot;Active users&quot; means users
            who started an interview or used another tracked feature in the period. Seat utilization and organization counts are current values.
          </div>
        </div>
      )}
    </div>
  );
}

function ConsumptionTable({ tab, data, onPage }: { tab: Tab; data: UsageAnalyticsData; onPage: (p: number) => void }) {
  const th = "px-3 py-2.5";
  const td = "px-3 py-2.5 text-foreground/80";
  const empty = (cols: number, text: string) => (
    <tr>
      <td colSpan={cols} className="px-4 py-8 text-center text-sm text-muted-foreground">
        {text}
      </td>
    </tr>
  );
  const users = data.tables.users;
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      {tab === "Organization-wise" && (
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead>
            <tr className="border-b border-border text-xs font-medium text-muted-foreground">
              <th className="px-4 py-2.5">Organization</th>
              <th className={th}>Members</th>
              <th className={th}>Active Users</th>
              <th className={th}>Interviews (Period)</th>
              <th className={th}>Seats Used</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {data.tables.organizations.length === 0
              ? empty(5, "No organizations in scope.")
              : data.tables.organizations.map((r) => (
                  <tr key={r.organization}>
                    <td className="px-4 py-2.5 font-medium text-foreground">
                      {r.organization}
                      {r.status !== "Active" && <span className="ml-1.5 text-xs font-normal text-muted-foreground">({r.status})</span>}
                    </td>
                    <td className={td}>{r.members.toLocaleString()}</td>
                    <td className={td}>{r.activeUsers.toLocaleString()}</td>
                    <td className={td}>{r.interviews.toLocaleString()}</td>
                    <td className={td}>{r.seatCapacity === null ? "Not configured" : `${r.seatsAssigned} / ${r.seatCapacity}`}</td>
                  </tr>
                ))}
          </tbody>
        </table>
      )}
      {tab === "Department-wise" && (
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead>
            <tr className="border-b border-border text-xs font-medium text-muted-foreground">
              <th className="px-4 py-2.5">Department</th>
              <th className={th}>Organization</th>
              <th className={th}>Members</th>
              <th className={th}>Active Users</th>
              <th className={th}>Interviews (Period)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {data.tables.departments.length === 0
              ? empty(5, "No departments in scope.")
              : data.tables.departments.map((r) => (
                  <tr key={`${r.organization}-${r.department}`}>
                    <td className="px-4 py-2.5 font-medium text-foreground">{r.department}</td>
                    <td className={td}>{r.organization}</td>
                    <td className={td}>{r.members.toLocaleString()}</td>
                    <td className={td}>{r.activeUsers.toLocaleString()}</td>
                    <td className={td}>{r.interviews.toLocaleString()}</td>
                  </tr>
                ))}
          </tbody>
        </table>
      )}
      {tab === "User-wise" && (
        <>
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                <th className="px-4 py-2.5">User</th>
                <th className={th}>Organization</th>
                <th className={th}>Plan</th>
                <th className={th}>Interviews (Period)</th>
                <th className={th}>Last Active</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {users.rows.length === 0
                ? empty(5, "No users match the current filters.")
                : users.rows.map((r, i) => (
                    <tr key={`${r.user}-${i}`}>
                      <td className="px-4 py-2.5 font-medium text-foreground">{r.user}</td>
                      <td className={td}>{r.organization}</td>
                      <td className={td}>{r.plan ?? "—"}</td>
                      <td className={td}>{r.interviews.toLocaleString()}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">{r.lastActive ? formatDate(r.lastActive) : "No activity"}</td>
                    </tr>
                  ))}
            </tbody>
          </table>
          {users.total > 0 && (
            <div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
              <span>
                {users.total.toLocaleString()} user{users.total === 1 ? "" : "s"} · page {users.page} of {users.pageCount}
              </span>
              <div className="flex gap-1">
                <button
                  type="button"
                  aria-label="Previous page"
                  disabled={users.page <= 1}
                  onClick={() => onPage(users.page - 1)}
                  className={cn("rounded-lg border border-border p-1.5 hover:bg-muted disabled:opacity-40", FOCUS)}
                >
                  <ChevronLeft className="size-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Next page"
                  disabled={users.page >= users.pageCount}
                  onClick={() => onPage(users.page + 1)}
                  className={cn("rounded-lg border border-border p-1.5 hover:bg-muted disabled:opacity-40", FOCUS)}
                >
                  <ChevronRight className="size-3.5" />
                </button>
              </div>
            </div>
          )}
        </>
      )}
      {tab === "Subscription-wise" &&
        (data.tables.plans === null ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">Plan data unavailable. {data.planInfo.reason}</p>
        ) : (
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                <th className="px-4 py-2.5">Plan</th>
                <th className={th}>Subscribers</th>
                <th className={th}>Interviews (Period)</th>
                <th className={th}>Avg / User</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.tables.plans.length === 0
                ? empty(4, "No users in scope.")
                : data.tables.plans.map((r) => (
                    <tr key={r.plan}>
                      <td className="px-4 py-2.5 font-medium text-foreground">{r.plan}</td>
                      <td className={td}>{r.subscribers.toLocaleString()}</td>
                      <td className={td}>{r.interviews.toLocaleString()}</td>
                      <td className={td}>{r.avgPerUser.toLocaleString()}</td>
                    </tr>
                  ))}
            </tbody>
          </table>
        ))}
    </div>
  );
}
