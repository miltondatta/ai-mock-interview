"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArchiveRestore,
  Armchair,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Building2,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleX,
  Eye,
  Network,
  Pause,
  PenLine,
  Play,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ORGANIZATION_TYPES, type AdminOrganization } from "@/lib/adminOrganizationShared";
import ConfirmDialog from "../ConfirmDialog";
import { StatusBadge } from "../dashboard/OperationalSections";
import { formatDate } from "../../_lib/format";

// Organization Directory - approved MagicPath design "boldly-sky-4834".
// Plan, seats and renewal columns from the design are not shown: organization
// subscriptions and seats arrive in M5/M7.

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const PAGE_SIZE = 10;

type Filters = { type: string; status: string; createdFrom: string; createdTo: string };
const EMPTY_FILTERS: Filters = { type: "", status: "", createdFrom: "", createdTo: "" };
type SortKey = "name" | "members" | "created";
type Action = "suspend" | "activate" | "archive" | "restore";

function dateInput(ts: number) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function filterCount(f: Filters) {
  return Object.values(f).filter(Boolean).length;
}

export function OrgLogo({ org, size = "md" }: { org: Pick<AdminOrganization, "name" | "logoUrl">; size?: "md" | "lg" }) {
  const cls = size === "lg" ? "size-14 rounded-2xl text-lg" : "size-9 rounded-lg text-sm";
  return (
    <span className={cn("flex shrink-0 items-center justify-center overflow-hidden bg-primary/10 font-bold text-primary", cls)}>
      {org.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={org.logoUrl} alt="" className="size-full object-cover" />
      ) : size === "lg" ? (
        <Building2 className="size-6" />
      ) : (
        org.name.charAt(0).toUpperCase()
      )}
    </span>
  );
}

function FiltersPanel({ filters, onChange }: { filters: Filters; onChange: (f: Filters) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const n = filterCount(filters);
  const select = "rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm text-foreground";
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={cn(
          "flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted",
          FOCUS
        )}
      >
        <SlidersHorizontal className="size-4" /> Filters
        {n > 0 && (
          <span className="flex size-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">
            {n}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-full z-30 mt-2 w-[min(90vw,340px)] rounded-2xl border border-border bg-card p-4 shadow-xl">
          <div className="mb-3 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <SlidersHorizontal className="size-3.5" /> Filters
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close filters"
              className="flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
            >
              <X className="size-3.5" />
            </button>
          </div>
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              Organization Type
              <select value={filters.type} onChange={(e) => onChange({ ...filters, type: e.target.value })} className={select}>
                <option value="">All types</option>
                {ORGANIZATION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              Status
              <select value={filters.status} onChange={(e) => onChange({ ...filters, status: e.target.value })} className={select}>
                <option value="">All statuses (excluding archived)</option>
                <option value="Active">Active</option>
                <option value="Pending">Pending</option>
                <option value="Suspended">Suspended</option>
                <option value="Archived">Archived</option>
                <option value="any">Any status (including archived)</option>
              </select>
            </label>
            <div className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              Created Date
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  aria-label="Created from"
                  value={filters.createdFrom}
                  onChange={(e) => onChange({ ...filters, createdFrom: e.target.value })}
                  className={cn(select, "w-full")}
                />
                <span>to</span>
                <input
                  type="date"
                  aria-label="Created to"
                  value={filters.createdTo}
                  onChange={(e) => onChange({ ...filters, createdTo: e.target.value })}
                  className={cn(select, "w-full")}
                />
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onChange(EMPTY_FILTERS)}
            className="mt-4 w-full rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted"
          >
            Clear all filters
          </button>
        </div>
      )}
    </div>
  );
}

function SortButton({
  label,
  k,
  sort,
  onSort,
}: {
  label: string;
  k: SortKey;
  sort: { key: SortKey; dir: "asc" | "desc" } | null;
  onSort: (k: SortKey) => void;
}) {
  const active = sort?.key === k;
  const Icon = active ? (sort.dir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <button type="button" onClick={() => onSort(k)} className={cn("flex items-center gap-1 hover:text-foreground", FOCUS)}>
      {label}
      <Icon className={cn("size-3", active ? "text-foreground" : "text-muted-foreground/60")} />
    </button>
  );
}

const ACTION_COPY: Record<Action, { verb: string; done: string; tone: "default" | "destructive" }> = {
  suspend: { verb: "Suspend", done: "suspended", tone: "destructive" },
  activate: { verb: "Activate", done: "activated", tone: "default" },
  archive: { verb: "Archive", done: "archived", tone: "destructive" },
  restore: { verb: "Restore", done: "restored", tone: "default" },
};

function actionDescription(action: Action, orgs: AdminOrganization[]) {
  const subject =
    orgs.length === 1 ? <span className="font-medium text-foreground">{orgs[0].name}</span> : `${orgs.length} organizations`;
  switch (action) {
    case "suspend":
      return (
        <span>
          {subject} will be marked Suspended. Members keep their individual VivaLoops accounts; organization-level access
          control arrives with seat allocation and roles.
        </span>
      );
    case "activate":
      return <span>{subject} will be marked Active.</span>;
    case "archive":
      return (
        <span>
          {subject} will be archived and hidden from the default list. Nothing is deleted: members, departments and teams are
          kept and the organization can be restored.
        </span>
      );
    case "restore":
      return <span>{subject} will be restored as Active.</span>;
  }
}

/* --------------------------------- Screen --------------------------------- */

type Toast = { tone: "success" | "error"; text: string };

export default function OrganizationDirectory() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [orgs, setOrgs] = useState<AdminOrganization[]>([]);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" } | null>(null);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [confirm, setConfirm] = useState<{ action: Action; orgs: AdminOrganization[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/organizations", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok) throw new Error(data?.error || "Unable to load organizations.");
      setOrgs(data.organizations ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load organizations.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    // Initial data load (client-side so the loading and error states apply).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = orgs.filter((o) => {
      if (term && !`${o.name} ${o.code} ${o.contactName} ${o.contactEmail}`.toLowerCase().includes(term)) return false;
      if (filters.type && o.type !== filters.type) return false;
      if (filters.status === "") {
        if (o.status === "Archived") return false;
      } else if (filters.status !== "any" && o.status !== filters.status) return false;
      const created = dateInput(o.createdAt);
      if (filters.createdFrom && created < filters.createdFrom) return false;
      if (filters.createdTo && created > filters.createdTo) return false;
      return true;
    });
    if (!sort) return list;
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...list].sort((a, b) =>
      sort.key === "name"
        ? dir * a.name.localeCompare(b.name)
        : sort.key === "members"
          ? dir * (a.memberCount - b.memberCount)
          : dir * (a.createdAt - b.createdAt)
    );
  }, [orgs, search, filters, sort]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  const pageRows = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const allSelected = pageRows.length > 0 && pageRows.every((o) => selected.has(o._id));
  const selectedOrgs = orgs.filter((o) => selected.has(o._id));

  const onSort = (k: SortKey) =>
    setSort((s) => (s?.key === k ? { key: k, dir: s.dir === "asc" ? "desc" : "asc" } : { key: k, dir: "asc" }));

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const run = async (action: Action, list: AdminOrganization[]) => {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/organizations/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: list.map((o) => o._id), action }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok) throw new Error(data?.error || "Request failed.");
      const skipped: { name: string; status: string }[] = data.skipped ?? [];
      const n: number = data.updated ?? 0;
      const label = list.length === 1 ? list[0].name : `${n} organization${n === 1 ? "" : "s"}`;
      setToast(
        skipped.length > 0
          ? {
              tone: "error",
              text: `${n} ${ACTION_COPY[action].done}; ${skipped.length} skipped (${skipped[0].name} is ${skipped[0].status}).`,
            }
          : { tone: "success", text: `${label} ${ACTION_COPY[action].done}.` }
      );
      setSelected(new Set());
      await load();
    } catch (e) {
      setToast({ tone: "error", text: e instanceof Error ? e.message : "Request failed." });
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  const iconBtn = cn("flex size-8 items-center justify-center rounded-lg", FOCUS);

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Organization Directory</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {loading ? "Loading organizations…" : `${filtered.length} organizations across the platform.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/organizations/departments"
            className={cn(
              "flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted",
              FOCUS
            )}
          >
            <Network className="size-4" /> Departments & Teams
          </Link>
          <Link
            href="/admin/organizations/seats"
            className={cn(
              "flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted",
              FOCUS
            )}
          >
            <Armchair className="size-4" /> Seat Allocation
          </Link>
          <Link
            href="/admin/organizations/new"
            className={cn(
              "flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90",
              FOCUS
            )}
          >
            <Plus className="size-4" /> Create Organization
          </Link>
        </div>
      </div>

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

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by name, code, contact or email…"
            aria-label="Search organizations"
            className={cn(
              "w-full rounded-xl border border-border bg-card py-2.5 pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground",
              FOCUS
            )}
          />
        </div>
        <FiltersPanel
          filters={filters}
          onChange={(f) => {
            setFilters(f);
            setPage(1);
          }}
        />
      </div>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3">
          <span className="text-sm font-semibold text-foreground">{selected.size} selected</span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirm({ action: "activate", orgs: selectedOrgs })}
              className={cn("rounded-lg border border-success/30 bg-success/10 px-3 py-1.5 text-xs font-semibold text-success hover:bg-success/15", FOCUS)}
            >
              Activate
            </button>
            <button
              type="button"
              onClick={() => setConfirm({ action: "suspend", orgs: selectedOrgs })}
              className={cn(
                "rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/15",
                FOCUS
              )}
            >
              Suspend
            </button>
            <button
              type="button"
              onClick={() => setConfirm({ action: "archive", orgs: selectedOrgs })}
              className={cn("rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted", FOCUS)}
            >
              Archive
            </button>
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              aria-label="Clear selection"
              className={cn("flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted", FOCUS)}
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-border bg-card shadow-sm">
        {loading ? (
          <div className="flex flex-col gap-3 p-6" aria-busy="true" aria-label="Loading organizations">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-12 w-full animate-pulse rounded-xl bg-muted/60" />
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <CircleX className="size-5" />
            </span>
            <p className="text-sm font-semibold text-foreground">Couldn&apos;t load organizations</p>
            <p className="text-sm text-muted-foreground">{error}</p>
            <button
              type="button"
              onClick={load}
              className={cn(
                "flex items-center gap-1.5 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted",
                FOCUS
              )}
            >
              <RefreshCw className="size-3.5" /> Try again
            </button>
          </div>
        ) : pageRows.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Building2 className="size-5" />
            </span>
            <p className="text-sm font-semibold text-foreground">
              {orgs.length === 0 ? "No organizations yet" : "No organizations match your filters"}
            </p>
            <p className="text-sm text-muted-foreground">
              {orgs.length === 0 ? "Create the first organization to get started." : "Try clearing your search or filters."}
            </p>
            {orgs.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setFilters(EMPTY_FILTERS);
                }}
                className={cn("rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}
              >
                Clear all filters
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                  <th className="w-10 py-3 pl-4">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={() =>
                        setSelected((prev) => {
                          const next = new Set(prev);
                          if (allSelected) pageRows.forEach((o) => next.delete(o._id));
                          else pageRows.forEach((o) => next.add(o._id));
                          return next;
                        })
                      }
                      aria-label="Select all organizations on this page"
                      className="size-4 rounded border-border accent-[var(--primary)]"
                    />
                  </th>
                  <th className="px-3 py-3">
                    <SortButton label="Organization" k="name" sort={sort} onSort={onSort} />
                  </th>
                  <th className="px-3 py-3">Type</th>
                  <th className="px-3 py-3">Contact</th>
                  <th className="px-3 py-3">Phone</th>
                  <th className="px-3 py-3">Plan</th>
                  <th className="px-3 py-3">
                    <SortButton label="Members" k="members" sort={sort} onSort={onSort} />
                  </th>
                  <th className="px-3 py-3">Status</th>
                  <th className="whitespace-nowrap px-3 py-3">
                    <SortButton label="Created" k="created" sort={sort} onSort={onSort} />
                  </th>
                  <th className="px-3 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pageRows.map((o) => (
                  <tr key={o._id} className={selected.has(o._id) ? "bg-primary/5" : undefined}>
                    <td className="py-3 pl-4">
                      <input
                        type="checkbox"
                        checked={selected.has(o._id)}
                        onChange={() => toggle(o._id)}
                        aria-label={`Select ${o.name}`}
                        className="size-4 rounded border-border accent-[var(--primary)]"
                      />
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-3">
                        <OrgLogo org={o} />
                        <div className="min-w-0">
                          <Link href={`/admin/organizations/${o._id}`} className={cn("block truncate font-semibold text-foreground hover:text-primary", FOCUS)}>
                            {o.name}
                          </Link>
                          <p className="text-xs text-muted-foreground">{o.code}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-foreground/80">{o.type}</td>
                    <td className="px-3 py-3">
                      <p className="text-foreground/80">{o.contactName}</p>
                      <p className="text-xs text-muted-foreground">{o.contactEmail}</p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-foreground/80">{o.contactPhone ?? "—"}</td>
                    <td className="px-3 py-3 text-muted-foreground" title="Organization subscriptions arrive in a later milestone">
                      —
                    </td>
                    <td className="px-3 py-3">
                      <span className="flex items-center gap-2 text-foreground/80">
                        <Users className="size-3.5 text-muted-foreground" /> {o.memberCount}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <StatusBadge status={o.status} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">{formatDate(o.createdAt)}</td>
                    <td className="px-3 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <Link href={`/admin/organizations/${o._id}`} title="View Details" aria-label={`View ${o.name}`} className={cn(iconBtn, "text-muted-foreground hover:bg-muted hover:text-foreground")}>
                          <Eye className="size-4" />
                        </Link>
                        {o.status !== "Archived" && (
                          <Link href={`/admin/organizations/${o._id}/edit`} title="Edit" aria-label={`Edit ${o.name}`} className={cn(iconBtn, "text-muted-foreground hover:bg-muted hover:text-foreground")}>
                            <PenLine className="size-4" />
                          </Link>
                        )}
                        {(o.status === "Active" || o.status === "Pending") && (
                          <button
                            type="button"
                            onClick={() => setConfirm({ action: "suspend", orgs: [o] })}
                            title="Suspend"
                            aria-label={`Suspend ${o.name}`}
                            className={cn(iconBtn, "text-destructive hover:bg-destructive/10")}
                          >
                            <Pause className="size-4" />
                          </button>
                        )}
                        {(o.status === "Suspended" || o.status === "Pending") && (
                          <button
                            type="button"
                            onClick={() => setConfirm({ action: "activate", orgs: [o] })}
                            title="Activate"
                            aria-label={`Activate ${o.name}`}
                            className={cn(iconBtn, "text-success hover:bg-success/10")}
                          >
                            <Play className="size-4" />
                          </button>
                        )}
                        {o.status === "Archived" ? (
                          <button
                            type="button"
                            onClick={() => setConfirm({ action: "restore", orgs: [o] })}
                            title="Restore"
                            aria-label={`Restore ${o.name}`}
                            className={cn(iconBtn, "text-muted-foreground hover:bg-muted hover:text-foreground")}
                          >
                            <ArchiveRestore className="size-4" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirm({ action: "archive", orgs: [o] })}
                            title="Archive"
                            aria-label={`Archive ${o.name}`}
                            className={cn(iconBtn, "text-muted-foreground hover:bg-muted hover:text-foreground")}
                          >
                            <Archive className="size-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!loading && !error && pageRows.length > 0 && (
          <div className="flex items-center justify-between border-t border-border px-4 py-3">
            <p className="text-xs text-muted-foreground">
              Showing {(current - 1) * PAGE_SIZE + 1}–{Math.min(current * PAGE_SIZE, filtered.length)} of {filtered.length}
            </p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={current === 1}
                onClick={() => setPage(current - 1)}
                aria-label="Previous page"
                className={cn("flex size-8 items-center justify-center rounded-lg border border-border text-foreground hover:bg-muted disabled:opacity-40", FOCUS)}
              >
                <ChevronLeft className="size-4" />
              </button>
              <span className="px-2 text-xs font-medium text-foreground">
                Page {current} of {pageCount}
              </span>
              <button
                type="button"
                disabled={current === pageCount}
                onClick={() => setPage(current + 1)}
                aria-label="Next page"
                className={cn("flex size-8 items-center justify-center rounded-lg border border-border text-foreground hover:bg-muted disabled:opacity-40", FOCUS)}
              >
                <ChevronRight className="size-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {confirm && (
        <ConfirmDialog
          title={
            confirm.orgs.length === 1
              ? `${ACTION_COPY[confirm.action].verb} this organization?`
              : `${ACTION_COPY[confirm.action].verb} ${confirm.orgs.length} organizations?`
          }
          description={actionDescription(confirm.action, confirm.orgs)}
          tone={ACTION_COPY[confirm.action].tone}
          confirmLabel={`${ACTION_COPY[confirm.action].verb} organization${confirm.orgs.length === 1 ? "" : "s"}`}
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => run(confirm.action, confirm.orgs)}
        />
      )}
    </div>
  );
}
