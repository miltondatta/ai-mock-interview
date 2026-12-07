"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  CircleCheck,
  CircleX,
  Columns3,
  Download,
  Ellipsis,
  Eye,
  Mail,
  Pencil,
  Play,
  RefreshCw,
  Search,
  SlidersHorizontal,
  UserPlus,
  Upload,
  UserRoundX,
  UserX,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { AdminUserRow } from "@/lib/adminUsers";
import ConfirmDialog from "../ConfirmDialog";
import { StatusBadge } from "../dashboard/OperationalSections";
import { formatDate, relativeTime } from "../../_lib/format";

// All Users directory - approved MagicPath design "solidly-coast-2718".
// Data: GET /api/admin/users (Convex user records merged with Clerk identity),
// plans from Clerk Billing via POST /api/admin/users/plans.

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const FOCUS_CARD =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card";

const PAGE_SIZES = [5, 10, 25];

type ColumnKey =
  | "avatar"
  | "fullName"
  | "email"
  | "userType"
  | "organization"
  | "department"
  | "role"
  | "plan"
  | "status"
  | "registrationDate"
  | "lastLogin";

const COLUMNS: { key: ColumnKey; label: string }[] = [
  { key: "avatar", label: "Avatar" },
  { key: "fullName", label: "Full Name" },
  { key: "email", label: "Email" },
  { key: "userType", label: "User Type" },
  { key: "organization", label: "Organization" },
  { key: "department", label: "Department" },
  { key: "role", label: "Role" },
  { key: "plan", label: "Subscription" },
  { key: "status", label: "Status" },
  { key: "registrationDate", label: "Registration Date" },
  { key: "lastLogin", label: "Last Login" },
];

type SortKey = "fullName" | "registrationDate" | "lastLogin";
type SortDir = "asc" | "desc";

type Filters = { plan: string; status: string; registeredFrom: string; registeredTo: string };
const EMPTY_FILTERS: Filters = { plan: "All", status: "All", registeredFrom: "", registeredTo: "" };

const STATUS_OPTIONS = ["Active", "Suspended", "Pending", "No sign-in account"];
const NO_PLAN = "No plan data";

function initials(name: string, email: string) {
  const parts = (name || email).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function toDateInput(ts: number) {
  const d = new Date(ts);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function activeFilterCount(f: Filters) {
  let n = 0;
  if (f.plan !== "All") n++;
  if (f.status !== "All") n++;
  if (f.registeredFrom) n++;
  if (f.registeredTo) n++;
  return n;
}

function useOutsideClose(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function onDown(e: PointerEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);
  return ref;
}

/* --------------------------------- Pieces --------------------------------- */

function SortHeader({
  label,
  columnKey,
  sortKey,
  sortDir,
  onSort,
}: {
  label: string;
  columnKey: SortKey;
  sortKey: SortKey | null;
  sortDir: SortDir;
  onSort: (k: SortKey) => void;
}) {
  const active = sortKey === columnKey;
  const Icon = active ? (sortDir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <button
      type="button"
      onClick={() => onSort(columnKey)}
      aria-sort={active ? (sortDir === "asc" ? "ascending" : "descending") : undefined}
      className={cn("flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground", FOCUS_CARD)}
    >
      {label}
      <Icon className={cn("size-3", active ? "text-foreground" : "text-muted-foreground/60")} />
    </button>
  );
}

function RowActions({
  user,
  onToggleStatus,
}: {
  user: AdminUserRow;
  onToggleStatus: () => void;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useOutsideClose(open, close);
  const canChangeStatus = Boolean(user.clerkId);
  const suspended = user.status === "Suspended";

  return (
    <div className="relative inline-block" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Actions for ${user.fullName || user.email}`}
        className={cn(
          "flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground",
          FOCUS_CARD
        )}
      >
        <Ellipsis className="size-4" />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-30 mt-1 w-44 overflow-hidden rounded-xl border border-border bg-popover py-1 text-left shadow-xl ring-1 ring-black/5"
        >
          <Link
            href={`/admin/users/${user.id}`}
            role="menuitem"
            className={cn("flex w-full items-center gap-2 px-3 py-2 text-sm text-popover-foreground hover:bg-accent", FOCUS_CARD)}
          >
            <Eye className="size-3.5 text-muted-foreground" /> View Details
          </Link>
          <Link
            href={`/admin/users/${user.id}/edit`}
            role="menuitem"
            className={cn("flex w-full items-center gap-2 px-3 py-2 text-sm text-popover-foreground hover:bg-accent", FOCUS_CARD)}
          >
            <Pencil className="size-3.5 text-muted-foreground" /> Edit
          </Link>
          <button
            type="button"
            role="menuitem"
            disabled={!canChangeStatus}
            title={canChangeStatus ? undefined : "This user has no sign-in account"}
            onClick={() => {
              setOpen(false);
              onToggleStatus();
            }}
            className={cn(
              "flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50",
              FOCUS_CARD,
              suspended ? "text-success" : "text-destructive"
            )}
          >
            {suspended ? <Play className="size-3.5" /> : <UserX className="size-3.5" />}
            {suspended ? "Activate" : "Suspend"}
          </button>
        </div>
      )}
    </div>
  );
}

function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn("rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground", FOCUS)}
      >
        <option value="All">All</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
}

function FiltersPanel({
  filters,
  planOptions,
  onChange,
}: {
  filters: Filters;
  planOptions: string[];
  onChange: (f: Filters) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Filters>(filters);
  const close = useCallback(() => setOpen(false), []);
  const ref = useOutsideClose(open, close);
  const count = activeFilterCount(filters);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => {
          if (!open) setDraft(filters);
          setOpen((v) => !v);
        }}
        aria-expanded={open}
        className={cn(
          "flex items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2 text-sm font-medium text-foreground shadow-xs transition-colors hover:bg-muted",
          FOCUS
        )}
      >
        <SlidersHorizontal className="size-4 text-muted-foreground" />
        Filters
        {count > 0 && (
          <span className="flex size-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">
            {count}
          </span>
        )}
        <ChevronDown className={cn("size-3.5 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="absolute right-0 top-full z-40 mt-2 w-[calc(100vw-2rem)] max-w-[22rem] rounded-2xl border border-border bg-popover p-4 shadow-xl ring-1 ring-black/5">
          <div className="grid grid-cols-2 gap-3">
            <FilterSelect
              label="Subscription"
              value={draft.plan}
              options={planOptions}
              onChange={(v) => setDraft({ ...draft, plan: v })}
            />
            <FilterSelect
              label="Status"
              value={draft.status}
              options={STATUS_OPTIONS}
              onChange={(v) => setDraft({ ...draft, status: v })}
            />
          </div>
          <div className="mt-3">
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">Registration date</p>
            <div className="flex items-center gap-2">
              <input
                type="date"
                aria-label="Registered from"
                value={draft.registeredFrom}
                onChange={(e) => setDraft({ ...draft, registeredFrom: e.target.value })}
                className={cn("w-full rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm text-foreground", FOCUS)}
              />
              <span className="text-xs text-muted-foreground">to</span>
              <input
                type="date"
                aria-label="Registered to"
                value={draft.registeredTo}
                onChange={(e) => setDraft({ ...draft, registeredTo: e.target.value })}
                className={cn("w-full rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm text-foreground", FOCUS)}
              />
            </div>
          </div>
          <p className="mt-3 text-[11px] leading-snug text-muted-foreground">
            Organization and department are shown in the table columns (manage them under Organizations). Role
            filters arrive with roles (M6); all current users are candidate accounts.
          </p>
          <div className="mt-4 flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                setDraft(EMPTY_FILTERS);
                onChange(EMPTY_FILTERS);
              }}
              className={cn("rounded-lg px-2 py-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground", FOCUS)}
            >
              Clear all
            </button>
            <button
              type="button"
              onClick={() => {
                onChange(draft);
                setOpen(false);
              }}
              className={cn(
                "rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90",
                FOCUS
              )}
            >
              Apply filters
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ColumnsMenu({ visible, onChange }: { visible: Set<ColumnKey>; onChange: (v: Set<ColumnKey>) => void }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useOutsideClose(open, close);
  const toggle = (k: ColumnKey) => {
    const next = new Set(visible);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    onChange(next);
  };
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={cn(
          "flex items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2 text-sm font-medium text-foreground shadow-xs transition-colors hover:bg-muted",
          FOCUS
        )}
      >
        <Columns3 className="size-4 text-muted-foreground" />
        Columns
      </button>
      {open && (
        <div className="absolute right-0 top-full z-40 mt-2 w-56 rounded-2xl border border-border bg-popover p-2 shadow-xl ring-1 ring-black/5">
          {COLUMNS.map((c) => (
            <button
              key={c.key}
              type="button"
              role="menuitemcheckbox"
              aria-checked={visible.has(c.key)}
              onClick={() => toggle(c.key)}
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-popover-foreground hover:bg-accent"
            >
              <span
                className={cn(
                  "flex size-4 shrink-0 items-center justify-center rounded border",
                  visible.has(c.key) ? "border-primary bg-primary text-primary-foreground" : "border-border"
                )}
              >
                {visible.has(c.key) && <Check className="size-3" />}
              </span>
              {c.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function BulkBar({
  count,
  onActivate,
  onSuspend,
  onExport,
  onClear,
}: {
  count: number;
  onActivate: () => void;
  onSuspend: () => void;
  onExport: () => void;
  onClear: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3">
      <span className="text-sm font-semibold text-foreground">{count} selected</span>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onActivate}
          className={cn(
            "rounded-lg border border-success/30 bg-success/10 px-3 py-1.5 text-xs font-semibold text-success hover:bg-success/15",
            FOCUS
          )}
        >
          Activate
        </button>
        <button
          type="button"
          onClick={onSuspend}
          className={cn(
            "rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/15",
            FOCUS
          )}
        >
          Suspend
        </button>
        <button
          type="button"
          onClick={onExport}
          className={cn(
            "flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-sm hover:opacity-90",
            FOCUS
          )}
        >
          <Download className="size-3.5" /> Export
        </button>
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear selection"
          className={cn("flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted", FOCUS)}
        >
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}

function LoadingRows() {
  return (
    <div className="flex flex-col gap-2 p-1" aria-busy="true" aria-label="Loading users">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="flex animate-pulse items-center gap-4 rounded-lg px-1 py-3">
          <div className="size-8 shrink-0 rounded-full bg-muted" />
          <div className="h-3 w-32 rounded bg-muted" />
          <div className="h-3 w-40 rounded bg-muted" />
          <div className="h-3 w-20 rounded bg-muted" />
          <div className="ml-auto h-3 w-16 rounded bg-muted" />
        </div>
      ))}
    </div>
  );
}

function EmptyState({ hasUsers, onClear }: { hasUsers: boolean; onClear: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border px-6 py-16 text-center">
      <div className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <UserRoundX className="size-5" />
      </div>
      <div>
        <p className="text-sm font-semibold text-foreground">
          {hasUsers ? "No users match your filters" : "No users yet"}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          {hasUsers ? "Try a different search term or clear your filters." : "Users appear here once they sign up or are created."}
        </p>
      </div>
      {hasUsers && (
        <button
          type="button"
          onClick={onClear}
          className={cn("rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}
        >
          Clear all filters
        </button>
      )}
    </div>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-destructive/40 px-6 py-16 text-center">
      <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
        <CircleX className="size-5" />
      </div>
      <div>
        <p className="text-sm font-semibold text-foreground">Couldn&apos;t load users</p>
        <p className="mt-1 text-sm text-muted-foreground">{message}</p>
      </div>
      <button
        type="button"
        onClick={onRetry}
        className={cn(
          "flex items-center gap-1.5 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted",
          FOCUS
        )}
      >
        <RefreshCw className="size-3.5" /> Try again
      </button>
    </div>
  );
}

function csvEscape(v: string) {
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/* --------------------------------- Screen --------------------------------- */

type Toast = { tone: "success" | "error"; text: string };

export default function AllUsers() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [plans, setPlans] = useState<Record<string, string | null> | null>(null);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [visible, setVisible] = useState<Set<ColumnKey>>(() => new Set(COLUMNS.map((c) => c.key)));
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [confirmSuspend, setConfirmSuspend] = useState<AdminUserRow | null>(null);
  const [confirmBulkSuspend, setConfirmBulkSuspend] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/users", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok) throw new Error(data?.error || "Unable to load users.");
      const list: AdminUserRow[] = data.users ?? [];
      setUsers(list);
      setPlans(null);
      const clerkIds = list.map((u) => u.clerkId).filter((x): x is string => Boolean(x));
      fetch("/api/admin/users/plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clerkIds }),
      })
        .then((r) => (r.ok ? r.json() : { plans: {} }))
        .then((d) => setPlans(d.plans ?? {}))
        .catch(() => setPlans({}));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load users.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    // Initial data load (client-side so the design's loading/error states apply).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const planOf = useCallback(
    (u: AdminUserRow) => {
      if (!u.clerkId) return NO_PLAN;
      if (!plans) return null; // still loading
      return plans[u.clerkId] ?? NO_PLAN;
    },
    [plans]
  );

  const planOptions = useMemo(() => {
    if (!plans) return [];
    const names = new Set<string>();
    users.forEach((u) => {
      const p = planOf(u);
      if (p) names.add(p);
    });
    return [...names].sort();
  }, [plans, users, planOf]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return users.filter((u) => {
      if (term && !u.fullName.toLowerCase().includes(term) && !u.email.toLowerCase().includes(term)) return false;
      if (filters.status !== "All" && u.status !== filters.status) return false;
      if (filters.plan !== "All" && planOf(u) !== filters.plan) return false;
      const reg = toDateInput(u.registeredAt);
      if (filters.registeredFrom && reg < filters.registeredFrom) return false;
      if (filters.registeredTo && reg > filters.registeredTo) return false;
      return true;
    });
  }, [users, query, filters, planOf]);

  const sorted = useMemo(() => {
    if (!sortKey) return filtered;
    const dir = sortDir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortKey === "fullName") return dir * (a.fullName || a.email).localeCompare(b.fullName || b.email);
      if (sortKey === "registrationDate") return dir * (a.registeredAt - b.registeredAt);
      return dir * ((a.lastLoginAt ?? 0) - (b.lastLoginAt ?? 0));
    });
  }, [filtered, sortKey, sortDir]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRows = sorted.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const allOnPageSelected = pageRows.length > 0 && pageRows.every((u) => selected.has(u.id));
  const selectedRows = users.filter((u) => selected.has(u.id));

  const onSort = (k: SortKey) => {
    if (sortKey === k) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(k);
      setSortDir("asc");
    }
  };

  const toggleSelect = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleSelectAll = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) pageRows.forEach((u) => next.delete(u.id));
      else pageRows.forEach((u) => next.add(u.id));
      return next;
    });

  const changeStatus = async (rows: AdminUserRow[], action: "suspend" | "activate") => {
    const clerkIds = rows.map((r) => r.clerkId).filter((x): x is string => Boolean(x));
    if (clerkIds.length === 0) {
      setToast({ tone: "error", text: "None of the selected users has a sign-in account." });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/admin/users/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clerkIds, action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || data?.failed?.[0]?.error || "Request failed.");
      const failedIds = new Set<string>((data.failed ?? []).map((f: { id: string }) => f.id));
      const newStatus = action === "suspend" ? "Suspended" : "Active";
      setUsers((list) =>
        list.map((u) =>
          u.clerkId && clerkIds.includes(u.clerkId) && !failedIds.has(u.clerkId)
            ? { ...u, status: action === "activate" && u.lastLoginAt === null ? "Pending" : newStatus }
            : u
        )
      );
      const verb = action === "suspend" ? "Suspended" : "Activated";
      const n = data.succeeded ?? clerkIds.length;
      const label = rows.length === 1 ? rows[0].fullName || rows[0].email : `${n} user${n === 1 ? "" : "s"}`;
      setToast(
        failedIds.size > 0
          ? { tone: "error", text: `${verb} ${n}; ${failedIds.size} failed.` }
          : { tone: "success", text: `${verb} ${label}.` }
      );
      setSelected(new Set());
    } catch (e) {
      setToast({ tone: "error", text: e instanceof Error ? e.message : "Request failed." });
    } finally {
      setBusy(false);
      setConfirmSuspend(null);
      setConfirmBulkSuspend(false);
    }
  };

  const exportCsv = () => {
    const header = ["Full Name", "Email", "User Type", "Role", "Subscription", "Status", "Registration Date", "Last Login"];
    const lines = selectedRows.map((u) =>
      [
        u.fullName,
        u.email,
        u.userType,
        u.role,
        planOf(u) ?? "",
        u.status,
        toDateInput(u.registeredAt),
        u.lastLoginAt ? new Date(u.lastLoginAt).toISOString() : "Never",
      ]
        .map((v) => csvEscape(String(v)))
        .join(",")
    );
    const blob = new Blob([[header.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "users.csv";
    a.click();
    URL.revokeObjectURL(url);
    setToast({ tone: "success", text: `Exported ${selectedRows.length} user${selectedRows.length === 1 ? "" : "s"} to users.csv.` });
  };

  const show = (k: ColumnKey) => visible.has(k);

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">All Users</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {loading ? "Loading users…" : `${sorted.length} users across individual and enterprise accounts.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* M3 entry points */}
          <Link
            href="/admin/users/invitations"
            className={cn(
              "flex items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground shadow-xs transition-colors hover:bg-muted",
              FOCUS
            )}
          >
            <Mail className="size-4" /> Invitations
          </Link>
          <Link
            href="/admin/users/import"
            className={cn(
              "flex items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground shadow-xs transition-colors hover:bg-muted",
              FOCUS
            )}
          >
            <Upload className="size-4" /> Bulk Import
          </Link>
          <Link
            href="/admin/users/new"
            className={cn(
              "flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90",
              FOCUS
            )}
          >
            <UserPlus className="size-4" /> Add User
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

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <label className="relative flex w-full max-w-sm items-center">
          <span className="sr-only">Search users by name or email</span>
          <Search className="pointer-events-none absolute left-3 size-4 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search by name or email…"
            className={cn(
              "w-full rounded-xl border border-border bg-card py-2 pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground",
              FOCUS
            )}
          />
        </label>
        <div className="flex items-center gap-2">
          <FiltersPanel
            filters={filters}
            planOptions={planOptions}
            onChange={(f) => {
              setFilters(f);
              setPage(1);
            }}
          />
          <ColumnsMenu visible={visible} onChange={setVisible} />
        </div>
      </div>

      {selected.size > 0 && (
        <BulkBar
          count={selected.size}
          onActivate={() => changeStatus(selectedRows, "activate")}
          onSuspend={() => setConfirmBulkSuspend(true)}
          onExport={exportCsv}
          onClear={() => setSelected(new Set())}
        />
      )}

      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
        {loading ? (
          <LoadingRows />
        ) : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : pageRows.length === 0 ? (
          <EmptyState
            hasUsers={users.length > 0}
            onClear={() => {
              setQuery("");
              setFilters(EMPTY_FILTERS);
            }}
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th className="w-10 py-3 pl-1">
                      <input
                        type="checkbox"
                        checked={allOnPageSelected}
                        onChange={toggleSelectAll}
                        aria-label="Select all users on this page"
                        className="size-4 rounded border-border accent-[var(--primary)]"
                      />
                    </th>
                    {show("avatar") && <th className="w-12 py-3" />}
                    {show("fullName") && (
                      <th className="py-3 pr-3">
                        <SortHeader label="Full Name" columnKey="fullName" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
                      </th>
                    )}
                    {show("email") && <th className="py-3 pr-3 text-xs font-medium text-muted-foreground">Email</th>}
                    {show("userType") && <th className="py-3 pr-3 text-xs font-medium text-muted-foreground">User Type</th>}
                    {show("organization") && (
                      <th className="py-3 pr-3 text-xs font-medium text-muted-foreground">Organization</th>
                    )}
                    {show("department") && (
                      <th className="py-3 pr-3 text-xs font-medium text-muted-foreground">Department</th>
                    )}
                    {show("role") && <th className="py-3 pr-3 text-xs font-medium text-muted-foreground">Role</th>}
                    {show("plan") && <th className="py-3 pr-3 text-xs font-medium text-muted-foreground">Subscription</th>}
                    {show("status") && <th className="py-3 pr-3 text-xs font-medium text-muted-foreground">Status</th>}
                    {show("registrationDate") && (
                      <th className="whitespace-nowrap py-3 pr-3">
                        <SortHeader
                          label="Registration Date"
                          columnKey="registrationDate"
                          sortKey={sortKey}
                          sortDir={sortDir}
                          onSort={onSort}
                        />
                      </th>
                    )}
                    {show("lastLogin") && (
                      <th className="whitespace-nowrap py-3 pr-3">
                        <SortHeader label="Last Login" columnKey="lastLogin" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
                      </th>
                    )}
                    <th className="w-12 py-3 text-right text-xs font-medium text-muted-foreground">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {pageRows.map((u) => {
                    const plan = planOf(u);
                    return (
                      <tr key={u.id} className={selected.has(u.id) ? "bg-primary/5" : undefined}>
                        <td className="py-2.5 pl-1">
                          <input
                            type="checkbox"
                            checked={selected.has(u.id)}
                            onChange={() => toggleSelect(u.id)}
                            aria-label={`Select ${u.fullName || u.email}`}
                            className="size-4 rounded border-border accent-[var(--primary)]"
                          />
                        </td>
                        {show("avatar") && (
                          <td className="py-2.5">
                            <div className="flex size-8 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-xs font-semibold text-primary">
                              {u.imageUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={u.imageUrl} alt="" className="size-full object-cover" />
                              ) : (
                                initials(u.fullName, u.email)
                              )}
                            </div>
                          </td>
                        )}
                        {show("fullName") && (
                          <td className="max-w-[200px] truncate py-2.5 pr-3 font-medium text-foreground">
                            <Link href={`/admin/users/${u.id}`} className={cn("hover:text-primary", FOCUS_CARD)}>
                              {u.fullName || "Unnamed user"}
                            </Link>
                          </td>
                        )}
                        {show("email") && <td className="max-w-[240px] truncate py-2.5 pr-3 text-foreground/80">{u.email}</td>}
                        {show("userType") && <td className="py-2.5 pr-3 text-foreground/80">{u.userType}</td>}
                        {show("organization") && <td className="py-2.5 pr-3 text-foreground/80">{u.organization ?? "—"}</td>}
                        {show("department") && <td className="py-2.5 pr-3 text-foreground/80">{u.department ?? "—"}</td>}
                        {show("role") && <td className="py-2.5 pr-3 text-foreground/80">{u.role}</td>}
                        {show("plan") && (
                          <td className="py-2.5 pr-3 text-foreground/80">
                            {plan === null ? (
                              <span className="inline-block h-3 w-12 animate-pulse rounded bg-muted" aria-label="Loading plan" />
                            ) : plan === NO_PLAN ? (
                              <span className="text-muted-foreground" title="No Clerk Billing subscription found">
                                —
                              </span>
                            ) : (
                              plan
                            )}
                          </td>
                        )}
                        {show("status") && (
                          <td className="py-2.5 pr-3">
                            <StatusBadge status={u.status} />
                          </td>
                        )}
                        {show("registrationDate") && (
                          <td className="whitespace-nowrap py-2.5 pr-3 text-foreground/80">{formatDate(u.registeredAt)}</td>
                        )}
                        {show("lastLogin") && (
                          <td className="whitespace-nowrap py-2.5 pr-3 text-muted-foreground">
                            {u.clerkId ? (u.lastLoginAt ? relativeTime(u.lastLoginAt) : "Never") : "—"}
                          </td>
                        )}
                        <td className="py-2.5 text-right">
                          <RowActions
                            user={u}
                            onToggleStatus={() =>
                              u.status === "Suspended" ? changeStatus([u], "activate") : setConfirmSuspend(u)
                            }
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mt-4 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                Showing {(currentPage - 1) * pageSize + 1}-{Math.min(currentPage * pageSize, sorted.length)} of{" "}
                {sorted.length}
                <select
                  value={pageSize}
                  aria-label="Rows per page"
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  className={cn("rounded-lg border border-border bg-card px-2 py-1 text-xs text-foreground", FOCUS_CARD)}
                >
                  {PAGE_SIZES.map((n) => (
                    <option key={n} value={n}>
                      {n} / page
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={currentPage === 1}
                  onClick={() => setPage(currentPage - 1)}
                  className={cn(
                    "rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-40",
                    FOCUS_CARD
                  )}
                >
                  Previous
                </button>
                <span className="px-2 text-xs text-muted-foreground">
                  Page {currentPage} of {pageCount}
                </span>
                <button
                  type="button"
                  disabled={currentPage === pageCount}
                  onClick={() => setPage(currentPage + 1)}
                  className={cn(
                    "rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-40",
                    FOCUS_CARD
                  )}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {confirmSuspend && (
        <ConfirmDialog
          title={`Suspend ${confirmSuspend.fullName || confirmSuspend.email}?`}
          description="They will immediately lose access to their account until reactivated."
          tone="destructive"
          confirmLabel="Suspend user"
          busy={busy}
          onCancel={() => setConfirmSuspend(null)}
          onConfirm={() => changeStatus([confirmSuspend], "suspend")}
        />
      )}
      {confirmBulkSuspend && (
        <ConfirmDialog
          title={`Suspend ${selectedRows.length} users?`}
          description="They will all immediately lose access to their accounts until reactivated."
          tone="destructive"
          confirmLabel="Suspend users"
          busy={busy}
          onCancel={() => setConfirmBulkSuspend(false)}
          onConfirm={() => changeStatus(selectedRows, "suspend")}
        />
      )}
    </div>
  );
}
