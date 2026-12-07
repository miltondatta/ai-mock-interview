"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, ChevronLeft, ChevronRight, Info, Loader2, Plus, RefreshCw, Search, SlidersHorizontal, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { TICKET_CATEGORIES, TICKET_CHANNELS, TICKET_PRIORITIES, TICKET_STATUSES } from "@/convex/platformCatalog";
import { postJson } from "../roles/rbacClient";
import { ToastBanner, type Toast } from "../roles/RoleBadges";
import { FOCUS, PriorityBadge, TicketStatusBadge, ticketDate } from "./supportShared";

// Support Management (M9) - approved MagicPath design `peacefully-wave-1055`.
// Tickets are logged by administrators on a requester's behalf ("Log Ticket"),
// because VivaLoops has no customer support form or email integration.

const FIELD = `rounded-lg border border-border bg-card px-2.5 py-2 text-sm text-foreground ${FOCUS}`;

type TicketRow = {
  _id: string;
  ticketNumber: string;
  subject: string;
  requesterName: string;
  organizationName: string | null;
  category: string;
  priority: string;
  status: string;
  assigneeLabel: string | null;
  createdAt: number;
  updatedAt: number;
};

type ListResponse = {
  tickets: TicketRow[];
  total: number;
  page: number;
  pageCount: number;
  statusCounts: Record<string, number>;
  facets: { assignees: { key: string; label: string }[]; organizations: { _id: string; name: string }[] };
  access: { canCreate: boolean };
};

export default function SupportManagement() {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [status, setStatus] = useState("All");
  const [priority, setPriority] = useState("All");
  const [category, setCategory] = useState("All");
  const [assignee, setAssignee] = useState("All");
  const [org, setOrg] = useState("All");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState("updated");
  const [page, setPage] = useState(1);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [data, setData] = useState<ListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const query = useMemo(() => {
    const sp = new URLSearchParams();
    if (debounced) sp.set("search", debounced);
    if (status !== "All") sp.set("status", status);
    if (priority !== "All") sp.set("priority", priority);
    if (category !== "All") sp.set("category", category);
    if (assignee !== "All") sp.set("assignee", assignee);
    if (org !== "All") sp.set("org", org);
    if (from) sp.set("from", from);
    if (to) sp.set("to", to);
    if (sort !== "updated") sp.set("sort", sort);
    return sp;
  }, [debounced, status, priority, category, assignee, org, from, to, sort]);

  useEffect(() => setPage(1), [query]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const sp = new URLSearchParams(query);
      sp.set("page", String(page));
      const res = await fetch(`/api/admin/support?${sp.toString()}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok) throw new Error(json?.error || "Unable to load support tickets.");
      setData(json as ListResponse);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load support tickets.");
    } finally {
      setLoading(false);
    }
  }, [query, page, router]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtersActive = status !== "All" || priority !== "All" || category !== "All" || assignee !== "All" || org !== "All" || from || to || debounced;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Support Management</h1>
          <p className="mt-1 text-sm text-muted-foreground">Every customer support ticket, triaged and tracked in one place.</p>
        </div>
        {data?.access.canCreate && (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className={cn("flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90", FOCUS)}
          >
            <Plus className="size-4" /> Log Ticket
          </button>
        )}
      </div>

      <ToastBanner toast={toast} />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {TICKET_STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatus(status === s ? "All" : s)}
            aria-pressed={status === s}
            className={cn(
              "rounded-xl border p-3 text-left shadow-sm transition-colors",
              status === s ? "border-primary bg-primary/5" : "border-border bg-card hover:bg-muted/40",
              FOCUS
            )}
          >
            <p className="text-xs text-muted-foreground">{s}</p>
            <p className="mt-1 text-lg font-bold text-foreground">{data ? (data.statusCounts[s] ?? 0).toLocaleString() : "—"}</p>
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by ticket ID, customer or subject…"
            className={`w-full rounded-xl border border-border bg-card py-2.5 pl-9 pr-3 text-sm text-foreground ${FOCUS}`}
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
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-card p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Status
            <select value={status} onChange={(e) => setStatus(e.target.value)} className={FIELD}>
              <option>All</option>
              {TICKET_STATUSES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Priority
            <select value={priority} onChange={(e) => setPriority(e.target.value)} className={FIELD}>
              <option>All</option>
              {TICKET_PRIORITIES.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Category
            <select value={category} onChange={(e) => setCategory(e.target.value)} className={FIELD}>
              <option>All</option>
              {TICKET_CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Assigned to
            <select value={assignee} onChange={(e) => setAssignee(e.target.value)} className={FIELD}>
              <option value="All">All</option>
              <option value="unassigned">Unassigned</option>
              {(data?.facets.assignees ?? []).map((a) => (
                <option key={a.key} value={a.key}>
                  {a.label}
                </option>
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
            Created from
            <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={FIELD} />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Created to
            <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={FIELD} />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Sort by
            <select value={sort} onChange={(e) => setSort(e.target.value)} className={FIELD}>
              <option value="updated">Last updated</option>
              <option value="created">Newest created</option>
              <option value="priority">Priority (highest first)</option>
              <option value="status">Status</option>
            </select>
          </label>
        </div>
      )}

      <div className="rounded-2xl border border-border bg-card shadow-sm">
        {loading && !data ? (
          <div className="flex flex-col gap-3 p-6">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-11 w-full animate-pulse rounded-lg bg-muted/60" />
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
        ) : !data || data.tickets.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
            <p className="text-sm font-semibold text-foreground">{filtersActive ? "No tickets match your filters" : "No support tickets yet"}</p>
            <p className="text-xs text-muted-foreground">
              {filtersActive
                ? "Try clearing the status filter, priority filter, or search."
                : "Log a ticket when a customer contacts support by email, phone or chat."}
            </p>
          </div>
        ) : (
          <>
            <div className={cn("overflow-x-auto transition-opacity", loading && "opacity-60")}>
              <table className="w-full min-w-[1000px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                    <th className="px-4 py-3">Ticket ID</th>
                    <th className="px-3 py-3">Customer</th>
                    <th className="px-3 py-3">Organization</th>
                    <th className="px-3 py-3">Subject</th>
                    <th className="px-3 py-3">Category</th>
                    <th className="px-3 py-3">Priority</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-3 py-3">Agent</th>
                    <th className="whitespace-nowrap px-3 py-3">Updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.tickets.map((t) => (
                    <tr key={t._id} className="cursor-pointer hover:bg-muted/20" onClick={() => router.push(`/admin/support/${t._id}`)}>
                      <td className="px-4 py-3">
                        <Link
                          href={`/admin/support/${t._id}`}
                          onClick={(e) => e.stopPropagation()}
                          className={cn("inline-flex items-center gap-1 font-mono text-xs font-semibold text-primary hover:underline", FOCUS)}
                        >
                          {t.ticketNumber} <ArrowUpRight className="size-3" />
                        </Link>
                      </td>
                      <td className="px-3 py-3 font-medium text-foreground">{t.requesterName}</td>
                      <td className="px-3 py-3 text-foreground/80">{t.organizationName ?? "—"}</td>
                      <td className="max-w-[220px] truncate px-3 py-3 text-foreground/80" title={t.subject}>
                        {t.subject}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-foreground/80">{t.category}</td>
                      <td className="px-3 py-3">
                        <PriorityBadge priority={t.priority} />
                      </td>
                      <td className="px-3 py-3">
                        <TicketStatusBadge status={t.status} />
                      </td>
                      <td className="px-3 py-3 text-foreground/80">{t.assigneeLabel ?? "Unassigned"}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">{ticketDate(t.updatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground">
              <span>
                {data.total.toLocaleString()} ticket{data.total === 1 ? "" : "s"} · page {data.page} of {data.pageCount}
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

      <div className="flex items-start gap-2 rounded-xl border border-border bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-3.5 shrink-0" />
        <span>
          VivaLoops has no customer support form or email integration yet, so tickets are logged here by administrators. Responses are saved to the ticket
          but are not emailed to the customer.
        </span>
      </div>

      {creating && (
        <LogTicketDialog
          onClose={() => setCreating(false)}
          onCreated={(id, number) => {
            setCreating(false);
            setToast({ tone: "success", text: `${number} created.` });
            router.push(`/admin/support/${id}`);
          }}
        />
      )}
    </div>
  );
}

type Requester = { _id: string; name: string; email: string; organizationName: string | null };

function LogTicketDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string, number: string) => void }) {
  const router = useRouter();
  const [mode, setMode] = useState<"registered" | "manual">("registered");
  const [lookup, setLookup] = useState("");
  const [results, setResults] = useState<Requester[]>([]);
  const [requester, setRequester] = useState<Requester | null>(null);
  const [form, setForm] = useState({
    requesterName: "",
    requesterEmail: "",
    subject: "",
    description: "",
    category: "Other",
    priority: "Medium",
    channel: "Email",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (mode !== "registered" || requester || lookup.trim().length < 2) {
      setResults([]);
      return;
    }
    const t = setTimeout(async () => {
      const res = await fetch(`/api/admin/support/requesters?search=${encodeURIComponent(lookup.trim())}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (res.ok) setResults(json.users ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [lookup, mode, requester]);

  async function submit() {
    const fe: Record<string, string> = {};
    if (mode === "registered" && !requester) fe.requester = "Select the requester.";
    if (mode === "manual" && !form.requesterName.trim()) fe.requesterName = "Requester name is required.";
    if (mode === "manual" && !form.requesterEmail.trim()) fe.requesterEmail = "Requester email is required.";
    if (!form.subject.trim()) fe.subject = "Subject is required.";
    if (!form.description.trim()) fe.description = "Describe the request.";
    setErrors(fe);
    if (Object.keys(fe).length > 0) return;
    setBusy(true);
    setFormError(null);
    const { res, data } = await postJson("/api/admin/support", {
      ...form,
      requesterUserId: mode === "registered" ? requester?._id : undefined,
      requesterName: mode === "manual" ? form.requesterName : undefined,
      requesterEmail: mode === "manual" ? form.requesterEmail : undefined,
    });
    setBusy(false);
    if (res.status === 401) return router.replace("/admin/login");
    if (!res.ok) {
      setErrors(data?.fieldErrors ?? {});
      setFormError(data?.error || "Unable to create the ticket.");
      return;
    }
    onCreated(data.ticketId, data.ticketNumber);
  }

  const err = (k: string) => errors[k] && <span className="text-xs text-destructive">{errors[k]}</span>;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 px-4" role="dialog" aria-modal="true" aria-labelledby="log-ticket-title">
      <button type="button" aria-label="Close" className="absolute inset-0" onClick={busy ? undefined : onClose} />
      <div className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-card p-6 shadow-xl">
        <div className="mb-4 flex items-start justify-between">
          <div>
            <h2 id="log-ticket-title" className="text-base font-bold text-foreground">
              Log Ticket
            </h2>
            <p className="text-xs text-muted-foreground">Record a request received by email, phone or chat.</p>
          </div>
          <button type="button" onClick={onClose} className={cn("flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted", FOCUS)}>
            <X className="size-4" />
          </button>
        </div>

        {formError && <p className="mb-3 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{formError}</p>}

        <div className="flex flex-col gap-4">
          <div className="flex gap-1 rounded-xl border border-border bg-muted/30 p-1 text-xs font-semibold">
            {(["registered", "manual"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={cn("flex-1 rounded-lg px-2.5 py-1.5", mode === m ? "bg-card text-foreground shadow-sm" : "text-muted-foreground")}
              >
                {m === "registered" ? "Registered user" : "Not registered"}
              </button>
            ))}
          </div>

          {mode === "registered" ? (
            <div className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
              Requester
              {requester ? (
                <div className="flex items-center justify-between rounded-lg border border-border bg-muted/20 px-3 py-2 text-sm">
                  <span>
                    <span className="font-medium text-foreground">{requester.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {requester.email}
                      {requester.organizationName ? ` · ${requester.organizationName}` : ""}
                    </span>
                  </span>
                  <button type="button" onClick={() => setRequester(null)} className="text-xs font-semibold text-primary hover:underline">
                    Change
                  </button>
                </div>
              ) : (
                <>
                  <input value={lookup} onChange={(e) => setLookup(e.target.value)} placeholder="Search by name or email…" className={FIELD} />
                  {results.length > 0 && (
                    <ul className="max-h-48 overflow-y-auto rounded-lg border border-border">
                      {results.map((u) => (
                        <li key={u._id}>
                          <button
                            type="button"
                            onClick={() => setRequester(u)}
                            className="w-full px-3 py-2 text-left text-sm hover:bg-muted"
                          >
                            <span className="font-medium text-foreground">{u.name}</span>
                            <span className="block text-xs text-muted-foreground">
                              {u.email}
                              {u.organizationName ? ` · ${u.organizationName}` : ""}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
              {err("requester")}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                Requester name
                <input value={form.requesterName} onChange={(e) => setForm({ ...form, requesterName: e.target.value })} className={FIELD} />
                {err("requesterName")}
              </label>
              <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                Requester email
                <input type="email" value={form.requesterEmail} onChange={(e) => setForm({ ...form, requesterEmail: e.target.value })} className={FIELD} />
                {err("requesterEmail")}
              </label>
            </div>
          )}

          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Subject
            <input value={form.subject} maxLength={200} onChange={(e) => setForm({ ...form, subject: e.target.value })} className={FIELD} />
            {err("subject")}
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Issue description
            <textarea
              rows={4}
              value={form.description}
              maxLength={5000}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className={FIELD}
            />
            {err("description")}
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
              Category
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={FIELD}>
                {TICKET_CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
              Priority
              <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className={FIELD}>
                {TICKET_PRIORITIES.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
              Received via
              <select value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })} className={FIELD}>
                {TICKET_CHANNELS.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className={cn("rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={busy}
            className={cn(
              "flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-60",
              FOCUS
            )}
          >
            {busy && <Loader2 className="size-4 animate-spin" />} Create Ticket
          </button>
        </div>
      </div>
    </div>
  );
}
