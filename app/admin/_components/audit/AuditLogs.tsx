"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, ChevronLeft, ChevronRight, Download, Eye, Globe, RefreshCw, Search, SlidersHorizontal, Target, TriangleAlert, User, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { ToastBanner, type Toast } from "../roles/RoleBadges";
import { StatusBadge } from "../dashboard/OperationalSections";
import { formatDateTime } from "../../_lib/format";

// Activity & Audit Logs (M9) - approved MagicPath design `zealous-cave-4949`.
// Read-only: there is no way to edit or delete an audit record.

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const FIELD = `rounded-lg border border-border bg-card px-2.5 py-2 text-sm text-foreground ${FOCUS}`;

type AuditEvent = {
  id: string;
  occurredAt: number;
  actor: string;
  module: string;
  action: string;
  summary: string;
  target: string;
  organizationId: string | null;
  organizationName: string | null;
  result: "Success" | "Failure";
  origin: string;
  hasChanges: boolean;
};

type ListResponse = {
  events: AuditEvent[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
  truncated: boolean;
  facets: { actors: string[]; modules: string[]; organizations: { _id: string; name: string }[] };
  canExport: boolean;
  ipCollected: boolean;
};

type Detail = {
  event: AuditEvent;
  changes: { field: string; from?: string | null; to?: string | null }[];
  metadata: { label: string; value: string }[];
  ipAddress: string | null;
};

const resultTone = (r: string) => (r === "Success" ? "success" : "destructive") as "success" | "destructive";

export default function AuditLogs() {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [module, setModule] = useState("All");
  const [result, setResult] = useState("All");
  const [actor, setActor] = useState("All");
  const [org, setOrg] = useState("All");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [data, setData] = useState<ListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const query = useMemo(() => {
    const sp = new URLSearchParams();
    if (debounced) sp.set("search", debounced);
    if (module !== "All") sp.set("module", module);
    if (result !== "All") sp.set("result", result);
    if (actor !== "All") sp.set("actor", actor);
    if (org !== "All") sp.set("org", org);
    if (from) sp.set("from", from);
    if (to) sp.set("to", to);
    if (sort !== "newest") sp.set("sort", sort);
    return sp;
  }, [debounced, module, result, actor, org, from, to, sort]);

  useEffect(() => setPage(1), [query]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const sp = new URLSearchParams(query);
      sp.set("page", String(page));
      const res = await fetch(`/api/admin/audit-logs?${sp.toString()}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok) throw new Error(json?.error || "Unable to load audit events.");
      setData(json as ListResponse);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load audit events.");
    } finally {
      setLoading(false);
    }
  }, [query, page, router]);

  useEffect(() => {
    void load();
  }, [load]);

  function flash(t: Toast) {
    setToast(t);
    setTimeout(() => setToast(null), 3200);
  }

  async function exportCsv() {
    setExporting(true);
    try {
      const res = await fetch(`/api/admin/audit-logs/export?${query.toString()}`, { cache: "no-store" });
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json?.error || "Unable to export audit events.");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `vivaloops-audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      flash({ tone: "success", text: `Exported ${data?.total.toLocaleString() ?? ""} log entries.` });
    } catch (e) {
      flash({ tone: "error", text: e instanceof Error ? e.message : "Unable to export audit events." });
    } finally {
      setExporting(false);
    }
  }

  const filtersActive = module !== "All" || result !== "All" || actor !== "All" || org !== "All" || from || to || debounced;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Activity &amp; Audit Logs</h1>
          <p className="mt-1 text-sm text-muted-foreground">A centralized, searchable record of every administrative action.</p>
        </div>
        <button
          type="button"
          onClick={() => void exportCsv()}
          disabled={!data?.canExport || exporting || !data?.total}
          title={data && !data.canExport ? "Requires the audit_logs.export permission" : undefined}
          className={cn(
            "flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-50",
            FOCUS
          )}
        >
          <Download className="size-4" /> {exporting ? "Exporting…" : "Export"}
        </button>
      </div>

      <ToastBanner toast={toast} />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by action, administrator or target…"
            className={`w-full rounded-xl border border-border bg-card py-2.5 pl-9 pr-3 text-sm text-foreground ${FOCUS}`}
          />
        </div>
        <button
          type="button"
          onClick={() => setFiltersOpen((o) => !o)}
          aria-expanded={filtersOpen}
          className={cn("flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}
        >
          <SlidersHorizontal className="size-4" /> Advanced Filters
        </button>
      </div>

      {filtersOpen && (
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-card p-4 shadow-sm sm:grid-cols-4">
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Category
            <select value={module} onChange={(e) => setModule(e.target.value)} className={FIELD}>
              <option>All</option>
              {(data?.facets.modules ?? []).map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Result
            <select value={result} onChange={(e) => setResult(e.target.value)} className={FIELD}>
              <option>All</option>
              <option>Success</option>
              <option>Failure</option>
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            From
            <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={FIELD} />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            To
            <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={FIELD} />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Administrator
            <select value={actor} onChange={(e) => setActor(e.target.value)} className={FIELD}>
              <option>All</option>
              {(data?.facets.actors ?? []).map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Organization
            <select value={org} onChange={(e) => setOrg(e.target.value)} className={FIELD}>
              <option value="All">All</option>
              {(data?.facets.organizations ?? []).map((o) => (
                <option key={o._id} value={o._id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Sort by
            <select value={sort} onChange={(e) => setSort(e.target.value)} className={FIELD}>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="actor">Administrator (A–Z)</option>
              <option value="module">Category (A–Z)</option>
            </select>
          </label>
          <div className="flex items-end">
            <button
              type="button"
              disabled={!filtersActive}
              onClick={() => {
                setSearch("");
                setModule("All");
                setResult("All");
                setActor("All");
                setOrg("All");
                setFrom("");
                setTo("");
                setSort("newest");
              }}
              className={cn("w-full rounded-lg border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-50", FOCUS)}
            >
              Clear filters
            </button>
          </div>
        </div>
      )}

      {data?.truncated && (
        <div className="flex items-center gap-2 rounded-xl border border-warning/30 bg-warning/10 px-4 py-2.5 text-sm font-medium text-warning">
          <TriangleAlert className="size-4 shrink-0" /> Too many events to search at once; only the most recent 5,000 per log are included. Narrow the date range.
        </div>
      )}

      <div className="rounded-2xl border border-border bg-card shadow-sm">
        {loading && !data ? (
          <div className="flex flex-col gap-3 p-6">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-10 w-full animate-pulse rounded-lg bg-muted/60" />
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
            <p className="text-sm text-destructive">{error}</p>
            <button
              type="button"
              onClick={() => void load()}
              className={cn("flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold hover:bg-muted", FOCUS)}
            >
              <RefreshCw className="size-4" /> Try again
            </button>
          </div>
        ) : !data || data.events.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
            <p className="text-sm font-semibold text-foreground">{filtersActive ? "No audit events match your filters" : "No audit events recorded yet"}</p>
            <p className="text-xs text-muted-foreground">
              {filtersActive ? "Try a broader date range, or clear search and filters." : "Administrative actions appear here as they happen."}
            </p>
          </div>
        ) : (
          <>
            <div className={cn("overflow-x-auto transition-opacity", loading && "opacity-60")}>
              <table className="w-full min-w-[1040px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                    <th className="whitespace-nowrap px-4 py-3">Timestamp</th>
                    <th className="px-3 py-3">Administrator</th>
                    <th className="px-3 py-3">Action</th>
                    <th className="px-3 py-3">Category</th>
                    <th className="px-3 py-3">Target</th>
                    <th className="px-3 py-3">IP Address</th>
                    <th className="px-3 py-3">Result</th>
                    <th className="px-3 py-3 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.events.map((e) => (
                    <tr key={e.id}>
                      <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{formatDateTime(e.occurredAt)}</td>
                      <td className="px-3 py-3 font-medium text-foreground">{e.actor}</td>
                      <td className="px-3 py-3 text-foreground/80">{e.action}</td>
                      <td className="px-3 py-3">
                        <span className="whitespace-nowrap rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">{e.module}</span>
                      </td>
                      <td className="max-w-[240px] px-3 py-3 text-foreground/80">
                        <span className="block truncate" title={e.target}>
                          {e.target}
                        </span>
                        {e.organizationName && <span className="block truncate text-xs text-muted-foreground">{e.organizationName}</span>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-muted-foreground" title="IP addresses aren't collected">
                        —
                      </td>
                      <td className="px-3 py-3">
                        <StatusBadge status={e.result} tone={resultTone(e.result)} />
                      </td>
                      <td className="px-3 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setSelected(e.id)}
                          className={cn("inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-primary/10", FOCUS)}
                        >
                          <Eye className="size-3.5" /> View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground">
              <span>
                {data.total.toLocaleString()} event{data.total === 1 ? "" : "s"} · page {data.page} of {data.pageCount}
              </span>
              <div className="flex gap-1">
                <button
                  type="button"
                  aria-label="Previous page"
                  disabled={data.page <= 1}
                  onClick={() => setPage(data.page - 1)}
                  className={cn("rounded-lg border border-border p-1.5 hover:bg-muted disabled:opacity-40", FOCUS)}
                >
                  <ChevronLeft className="size-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Next page"
                  disabled={data.page >= data.pageCount}
                  onClick={() => setPage(data.page + 1)}
                  className={cn("rounded-lg border border-border p-1.5 hover:bg-muted disabled:opacity-40", FOCUS)}
                >
                  <ChevronRight className="size-3.5" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        Includes user, organization, seat, role, plan, subscription, contract, configuration and support actions. Audit records are read-only. IP addresses
        aren&apos;t collected by the admin panel.
      </p>

      {selected && <AuditEventDialog id={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

function AuditEventDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const router = useRouter();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch(`/api/admin/audit-logs/${encodeURIComponent(id)}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (cancelled) return;
      if (res.status === 401) return router.replace("/admin/login");
      if (!res.ok) setError(json?.error || "Unable to load the audit event.");
      else setDetail(json as Detail);
    })();
    return () => {
      cancelled = true;
    };
  }, [id, router]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const e = detail?.event;
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 px-4" role="dialog" aria-modal="true">
      <button type="button" aria-label="Close" className="absolute inset-0" onClick={onClose} />
      <div className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-card p-6 shadow-xl">
        <div className="mb-4 flex items-start justify-between">
          <div>
            <h2 className="text-base font-bold text-foreground">{e?.action ?? "Audit event"}</h2>
            {e && (
              <p className="text-xs text-muted-foreground">
                {e.id} · {formatDateTime(e.occurredAt)}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className={cn("flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted", FOCUS)}
          >
            <X className="size-4" />
          </button>
        </div>

        {error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : !e || !detail ? (
          <div className="flex flex-col gap-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-10 animate-pulse rounded-lg bg-muted/60" />
            ))}
          </div>
        ) : (
          <>
            <div className="mb-4 flex items-center gap-2">
              <StatusBadge status={e.result} tone={resultTone(e.result)} />
              <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground">{e.module}</span>
            </div>
            <div className="mb-4 grid grid-cols-1 gap-3 rounded-xl border border-border bg-muted/20 p-4 text-xs sm:grid-cols-2">
              <div className="flex items-start gap-2">
                <User className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                <div>
                  <p className="text-muted-foreground">Administrator</p>
                  <p className="font-semibold text-foreground">{e.actor}</p>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Target className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                <div>
                  <p className="text-muted-foreground">Target</p>
                  <p className="break-words font-semibold text-foreground">{e.target}</p>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Building2 className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                <div>
                  <p className="text-muted-foreground">Organization</p>
                  <p className="font-semibold text-foreground">{e.organizationName ?? "—"}</p>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Globe className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                <div>
                  <p className="text-muted-foreground">IP Address</p>
                  <p className="font-semibold text-foreground">{detail.ipAddress ?? "Not recorded"}</p>
                </div>
              </div>
            </div>
            <div>
              <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-muted-foreground">Details</h3>
              <p className="rounded-xl border border-border bg-muted/10 px-3.5 py-3 text-sm text-foreground/90">{e.summary}</p>
            </div>
            {detail.changes.length > 0 && (
              <div className="mt-4">
                <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-muted-foreground">Changes</h3>
                <div className="overflow-hidden rounded-xl border border-border">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border bg-muted/30 text-muted-foreground">
                        <th className="px-3 py-2 font-medium">Field</th>
                        <th className="px-3 py-2 font-medium">Previous value</th>
                        <th className="px-3 py-2 font-medium">New value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {detail.changes.map((c, i) => (
                        <tr key={`${c.field}-${i}`}>
                          <td className="px-3 py-2 font-medium text-foreground">{c.field}</td>
                          <td className="break-words px-3 py-2 text-muted-foreground">{c.from ?? "—"}</td>
                          <td className="break-words px-3 py-2 text-foreground/90">{c.to ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            {detail.metadata.length > 0 && (
              <dl className="mt-4 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                {detail.metadata.map((m, i) => (
                  <div key={`${m.label}-${i}`}>
                    <dt className="text-muted-foreground">{m.label}</dt>
                    <dd className="break-words font-medium text-foreground">{m.value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </>
        )}
        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className={cn("rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
