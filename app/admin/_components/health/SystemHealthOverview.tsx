"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, CircleDashed, CircleX, Info, RefreshCw, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import type { HealthState, SystemHealthData } from "@/lib/systemHealth";
import { ToastBanner, type Toast } from "../roles/RoleBadges";
import { StatusBadge } from "../dashboard/OperationalSections";
import { formatDateTime, relativeTime } from "../../_lib/format";

// System Health Overview (M9) - approved MagicPath design `fine-rock-6126`.
// Every state shown comes from a live check or a recorded run; services
// without a reliable signal say so instead of claiming to be healthy.

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const ICON: Record<HealthState, typeof CircleCheck> = {
  Operational: CircleCheck,
  Degraded: TriangleAlert,
  Down: CircleX,
  "Not monitored": CircleDashed,
  "Not configured": CircleDashed,
};
const ICON_CLASS: Record<HealthState, string> = {
  Operational: "text-success",
  Degraded: "text-warning-foreground",
  Down: "text-destructive",
  "Not monitored": "text-muted-foreground",
  "Not configured": "text-muted-foreground",
};
const TONE: Record<HealthState, "success" | "warning" | "destructive" | "neutral"> = {
  Operational: "success",
  Degraded: "warning",
  Down: "destructive",
  "Not monitored": "neutral",
  "Not configured": "neutral",
};

const SYNC_LABEL: Record<string, string> = { success: "Succeeded", partial: "Partial", failed: "Failed", running: "Running" };
const SYNC_TONE: Record<string, "success" | "warning" | "destructive" | "neutral"> = {
  success: "success",
  partial: "warning",
  failed: "destructive",
  running: "neutral",
};
const PROVIDER: Record<string, string> = { himalayas: "Himalayas job sync", jobicy: "Jobicy job sync" };
const TRIGGER: Record<string, string> = { daily_cycle: "Daily candidate matching", profile_update: "Profile-update matching" };

export default function SystemHealthOverview() {
  const router = useRouter();
  const [data, setData] = useState<SystemHealthData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);

  const load = useCallback(
    async (refresh: boolean) => {
      setError(null);
      if (refresh) setRefreshing(true);
      try {
        const res = await fetch("/api/admin/system-health", { method: refresh ? "POST" : "GET", cache: "no-store" });
        const json = await res.json().catch(() => ({}));
        if (res.status === 401) {
          router.replace("/admin/login");
          return;
        }
        if (!res.ok) throw new Error(json?.error || "Unable to check system health.");
        const next = json as SystemHealthData;
        setData(next);
        if (refresh) {
          const wait = Math.max(1, Math.ceil((next.nextRefreshAt - Date.now()) / 1000));
          const text = next.cached
            ? `Showing the checks from ${relativeTime(next.checkedAt)}. A new live check is available in ${wait} s.`
            : "Status refreshed with live checks.";
          setToast({ tone: "success", text });
          setTimeout(() => setToast(null), 3200);
        }
      } catch (e) {
        if (refresh) {
          setToast({ tone: "error", text: e instanceof Error ? e.message : "Unable to refresh status." });
          setTimeout(() => setToast(null), 3200);
        } else setError(e instanceof Error ? e.message : "Unable to check system health.");
      } finally {
        setRefreshing(false);
      }
    },
    [router]
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  const monitored = (data?.services ?? []).filter((s) => s.state === "Operational" || s.state === "Degraded" || s.state === "Down");
  const operational = monitored.filter((s) => s.state === "Operational").length;
  const overall: HealthState = monitored.some((s) => s.state === "Down") ? "Down" : monitored.some((s) => s.state === "Degraded") ? "Degraded" : "Operational";
  const OverallIcon = ICON[overall];

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">System Health Overview</h1>
          <p className="mt-1 text-sm text-muted-foreground">Operational status of every VivaLoops service, at a glance.</p>
        </div>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={refreshing || !data}
          className={cn(
            "flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-60",
            FOCUS
          )}
        >
          <RefreshCw className={cn("size-4", refreshing && "animate-spin")} /> {refreshing ? "Refreshing…" : "Refresh Status"}
        </button>
      </div>

      <div className="flex items-start gap-2 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-xs text-foreground/80">
        <Info className="mt-0.5 size-4 shrink-0 text-primary" />
        <span>
          <span className="font-semibold text-foreground">Live checks, not continuous monitoring.</span> Each service is checked with one read-only request
          when this page is opened or refreshed (results are reused for 60 seconds). &quot;Checks passed&quot; counts only checks recorded from this screen
          over the last 30 days - it is not an uptime figure.
        </span>
      </div>

      <ToastBanner toast={toast} />

      {error ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card p-10 text-center">
          <p className="text-sm text-destructive">{error}</p>
          <button
            type="button"
            onClick={() => void load(false)}
            className={cn("flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold hover:bg-muted", FOCUS)}
          >
            <RefreshCw className="size-4" /> Try again
          </button>
        </div>
      ) : !data ? (
        <>
          <div className="h-[76px] animate-pulse rounded-2xl bg-muted/60" />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-[132px] animate-pulse rounded-xl bg-muted/60" />
            ))}
          </div>
        </>
      ) : (
        <>
          <div
            className={cn(
              "flex items-center gap-3 rounded-2xl border p-5 shadow-sm",
              overall === "Operational" ? "border-success/30 bg-success/5" : overall === "Degraded" ? "border-warning/30 bg-warning/5" : "border-destructive/30 bg-destructive/5"
            )}
          >
            <OverallIcon className={cn("size-8 shrink-0", ICON_CLASS[overall])} />
            <div>
              <p className="text-sm font-bold text-foreground">
                {overall === "Operational"
                  ? "All monitored systems operational"
                  : overall === "Degraded"
                    ? "Some systems experiencing degraded performance"
                    : "One or more systems are down"}
              </p>
              <p className="text-xs text-muted-foreground">
                {operational} of {monitored.length} checked services fully operational · {data.services.length - monitored.length} not monitored or not
                configured · checked {formatDateTime(data.checkedAt)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {data.services.map((s) => {
              const Icon = ICON[s.state];
              return (
                <div key={s.id} className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <Icon className={cn("mt-0.5 size-5 shrink-0", ICON_CLASS[s.state])} />
                      <div>
                        <p className="text-sm font-semibold text-foreground">{s.name}</p>
                        <p className="text-xs text-muted-foreground">{s.description}</p>
                      </div>
                    </div>
                    <StatusBadge status={s.state} tone={TONE[s.state]} />
                  </div>
                  <p className={cn("text-xs", s.error ? "text-destructive" : "text-muted-foreground")}>
                    {s.detail}
                    {s.error ? ` · ${s.error}` : ""}
                  </p>
                  <div className="mt-1 grid grid-cols-3 gap-2 border-t border-border pt-2.5 text-xs">
                    <div>
                      <p className="text-muted-foreground">Checks passed (30d)</p>
                      <p className="font-semibold text-foreground">{s.checks30d ? `${s.checks30d.passed} / ${s.checks30d.total}` : "—"}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Response</p>
                      <p className="font-semibold text-foreground">{s.responseMs === null ? "—" : `${s.responseMs.toLocaleString()} ms`}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Last failure</p>
                      <p className="font-semibold text-foreground" title={s.lastFailure?.error ?? undefined}>
                        {s.lastFailure ? formatDateTime(s.lastFailure.at) : s.checks30d ? "None recorded" : "—"}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <h2 className="mb-3 text-sm font-bold text-foreground">Background Jobs &amp; Workflows</h2>
            <div className="divide-y divide-border">
              {(data.jobSync ?? []).map((j) => (
                <div key={j.provider} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <div>
                    <p className="font-medium text-foreground">{PROVIDER[j.provider] ?? j.provider}</p>
                    <p className="text-xs text-muted-foreground">
                      {j.startedAt ? `Last run ${relativeTime(j.startedAt)}` : "No runs recorded"}
                      {j.lastSuccessAt ? ` · last successful sync ${relativeTime(j.lastSuccessAt)}` : ""} · {j.runs7d} run(s), {j.failures7d} failed in 7 days
                    </p>
                  </div>
                  <StatusBadge status={j.status ? SYNC_LABEL[j.status] ?? j.status : "No runs"} tone={j.status ? SYNC_TONE[j.status] ?? "neutral" : "neutral"} />
                </div>
              ))}
              {(data.matching ?? []).map((m) => (
                <div key={m.trigger} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <div>
                    <p className="font-medium text-foreground">{TRIGGER[m.trigger] ?? m.trigger}</p>
                    <p className="text-xs text-muted-foreground">
                      {m.startedAt ? `Last run ${relativeTime(m.startedAt)}` : "No runs in the last 7 days"} · {m.runs7d} run(s), {m.failures7d} failed in 7 days
                    </p>
                  </div>
                  <StatusBadge status={m.status ? SYNC_LABEL[m.status] ?? m.status : "No runs"} tone={m.status ? SYNC_TONE[m.status] ?? "neutral" : "neutral"} />
                </div>
              ))}
              {!data.jobSync && <p className="py-2.5 text-xs text-muted-foreground">Background job records couldn&apos;t be read.</p>}
            </div>
          </section>

          <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <h2 className="mb-3 text-sm font-bold text-foreground">Recent Failures (7 days)</h2>
            {data.recentFailures.length === 0 ? (
              <p className="text-xs text-muted-foreground">No failures recorded in the last 7 days.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {data.recentFailures.map((f, i) => (
                  <li key={`${f.source}-${i}`} className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-border bg-muted/20 px-3.5 py-2.5 text-xs">
                    <div>
                      <p className="font-semibold text-foreground">{f.source}</p>
                      <p className="text-muted-foreground">{f.detail}</p>
                    </div>
                    <span className="whitespace-nowrap text-muted-foreground">{formatDateTime(f.at)}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-[11px] text-muted-foreground">
              Sources: recorded health checks, job sync and candidate matching runs, and failed admin actions. Application error logs and incident reports
              aren&apos;t collected by VivaLoops yet.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
