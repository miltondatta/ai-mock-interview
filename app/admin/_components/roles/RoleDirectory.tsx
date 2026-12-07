"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  CircleX,
  Copy,
  Eye,
  Grid3x3,
  Lock,
  Pause,
  PenLine,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldQuestion,
  Trash2,
  UserCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { summarizePermissions } from "@/convex/rbacCatalog";
import ConfirmDialog from "../ConfirmDialog";
import { StatusBadge } from "../dashboard/OperationalSections";
import { KindBadge, ScopeBadge, ToastBanner, type Toast } from "./RoleBadges";
import { FOCUS, postJson, roleContext, useRbacOverview, type RoleRow } from "./rbacClient";

// Role Directory - approved MagicPath design "steadily-city-1031".
// System roles are code-defined and read-only (lock icon instead of Edit);
// custom roles can be edited, duplicated, activated/deactivated and deleted
// while unassigned.

const PAGE_SIZE = 10;
type ScopeFilter = "All" | "Platform" | "Organization";
type SortKey = "name" | "users" | "permissions";
type Confirm = { action: "activate" | "deactivate" | "delete"; role: RoleRow };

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

export default function RoleDirectory() {
  const router = useRouter();
  const { data, loading, error, reload } = useRbacOverview();
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState<ScopeFilter>("All");
  const [kind, setKind] = useState<"" | "System" | "Custom">("");
  const [status, setStatus] = useState<"" | "Active" | "Inactive">("");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" } | null>(null);
  const [page, setPage] = useState(1);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const can = useMemo(() => new Set(data?.viewer.permissions ?? []), [data]);
  const roles = useMemo(() => data?.roles ?? [], [data]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = roles.filter((r) => {
      if (scope !== "All" && (r.scope === "platform" ? "Platform" : "Organization") !== scope) return false;
      if (kind && r.kind !== kind) return false;
      if (status && r.status !== status) return false;
      if (term && !`${r.name} ${r.description}`.toLowerCase().includes(term)) return false;
      return true;
    });
    if (!sort) return list;
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...list].sort((a, b) =>
      sort.key === "name"
        ? dir * a.name.localeCompare(b.name)
        : sort.key === "users"
          ? dir * ((a.assignedUsers ?? -1) - (b.assignedUsers ?? -1))
          : dir * (a.permissions.length - b.permissions.length)
    );
  }, [roles, search, scope, kind, status, sort]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  const pageRows = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const onSort = (k: SortKey) =>
    setSort((s) => (s?.key === k ? { key: k, dir: s.dir === "asc" ? "desc" : "asc" } : { key: k, dir: "asc" }));

  const run = async (c: Confirm) => {
    setBusy(true);
    try {
      const url = `/api/admin/roles/${encodeURIComponent(c.role.key)}`;
      const { res, data: json } =
        c.action === "delete"
          ? await postJson(url, undefined, "DELETE")
          : await postJson(url, { action: "status", status: c.action === "activate" ? "Active" : "Inactive" }, "PATCH");
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok) throw new Error(json?.error || "Request failed.");
      setToast({
        tone: "success",
        text:
          c.action === "delete"
            ? `Deleted "${c.role.name}".`
            : `${c.role.name} ${c.action === "activate" ? "activated" : "deactivated"}.`,
      });
      await reload();
    } catch (e) {
      setToast({ tone: "error", text: e instanceof Error ? e.message : "Request failed." });
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  const iconBtn = cn("flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground", FOCUS);
  const filterSelect = cn("rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground", FOCUS);

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Role Directory</h1>
          <p className="mt-1 text-sm text-muted-foreground">Platform roles and organization roles are kept strictly separate.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/roles/permissions"
            className={cn(
              "flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted",
              FOCUS
            )}
          >
            <Grid3x3 className="size-4" /> Permission Matrix
          </Link>
          <Link
            href="/admin/roles/assignments"
            className={cn(
              "flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted",
              FOCUS
            )}
          >
            <UserCheck className="size-4" /> Role Assignment
          </Link>
          {can.has("roles.create") && (
            <Link
              href="/admin/roles/new"
              className={cn(
                "flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90",
                FOCUS
              )}
            >
              <Plus className="size-4" /> Create Role
            </Link>
          )}
        </div>
      </div>

      <ToastBanner toast={toast} />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search roles by name or description…"
            aria-label="Search roles"
            className={cn(
              "w-full rounded-xl border border-border bg-card py-2.5 pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground",
              FOCUS
            )}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-border bg-card p-1 text-xs font-semibold" role="group" aria-label="Role scope">
            {(["All", "Platform", "Organization"] as ScopeFilter[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setScope(s);
                  setPage(1);
                }}
                aria-pressed={scope === s}
                className={cn(
                  "rounded-lg px-3 py-1.5 transition-colors",
                  FOCUS,
                  scope === s ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {s}
              </button>
            ))}
          </div>
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as typeof kind);
              setPage(1);
            }}
            aria-label="Role type"
            className={filterSelect}
          >
            <option value="">All types</option>
            <option value="System">System</option>
            <option value="Custom">Custom</option>
          </select>
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as typeof status);
              setPage(1);
            }}
            aria-label="Role status"
            className={filterSelect}
          >
            <option value="">All statuses</option>
            <option value="Active">Active</option>
            <option value="Inactive">Inactive</option>
          </select>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-card shadow-sm">
        {loading && !data ? (
          <div className="flex flex-col gap-3 p-6" aria-busy="true" aria-label="Loading roles">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-12 w-full animate-pulse rounded-xl bg-muted/60" />
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <CircleX className="size-5" />
            </span>
            <p className="text-sm font-semibold text-foreground">Couldn&apos;t load roles</p>
            <p className="text-sm text-muted-foreground">{error}</p>
            <button
              type="button"
              onClick={reload}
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
              <ShieldQuestion className="size-5" />
            </span>
            <p className="text-sm font-semibold text-foreground">No roles match your search</p>
            <p className="text-sm text-muted-foreground">Try a different term or clear the filters.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                  <th className="px-4 py-3">
                    <SortButton label="Role Name" k="name" sort={sort} onSort={onSort} />
                  </th>
                  <th className="px-3 py-3">Scope</th>
                  <th className="px-3 py-3">Description</th>
                  <th className="px-3 py-3">
                    <SortButton label="Permissions" k="permissions" sort={sort} onSort={onSort} />
                  </th>
                  <th className="px-3 py-3">
                    <SortButton label="Assigned Users" k="users" sort={sort} onSort={onSort} />
                  </th>
                  <th className="px-3 py-3">Type</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pageRows.map((r) => {
                  const summary = summarizePermissions(r.permissions);
                  const custom = r.kind === "Custom";
                  return (
                    <tr key={r.key}>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-foreground">{r.name}</p>
                        {r.scope === "organization" && <p className="text-xs text-muted-foreground">{roleContext(r)}</p>}
                      </td>
                      <td className="px-3 py-3">
                        <ScopeBadge scope={r.scope} />
                      </td>
                      <td className="max-w-xs px-3 py-3 text-foreground/70">{r.description}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-foreground/80">
                        {summary.permissions === 0 ? (
                          <span className="text-muted-foreground">None</span>
                        ) : (
                          <>
                            {summary.permissions} <span className="text-muted-foreground">in {summary.categories} categories</span>
                          </>
                        )}
                      </td>
                      <td className="px-3 py-3 text-foreground/80">
                        {r.assignedUsers ?? <span className="text-xs text-muted-foreground">{r.holderNote}</span>}
                      </td>
                      <td className="px-3 py-3">
                        <KindBadge kind={r.kind} />
                      </td>
                      <td className="px-3 py-3">
                        <StatusBadge status={r.status} tone={r.status === "Active" ? "success" : "neutral"} />
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <Link
                            href={`/admin/roles/permissions?role=${encodeURIComponent(r.key)}`}
                            title="View Permissions"
                            aria-label={`View permissions for ${r.name}`}
                            className={iconBtn}
                          >
                            <Eye className="size-4" />
                          </Link>
                          {custom && can.has("roles.update") ? (
                            <Link
                              href={`/admin/roles/${encodeURIComponent(r.key)}/edit`}
                              title="Edit Role"
                              aria-label={`Edit ${r.name}`}
                              className={iconBtn}
                            >
                              <PenLine className="size-4" />
                            </Link>
                          ) : (
                            <span
                              title={custom ? "You can't edit roles" : "System roles cannot be edited"}
                              className="flex size-8 items-center justify-center rounded-lg text-muted-foreground/40"
                            >
                              <Lock className="size-4" />
                            </span>
                          )}
                          {can.has("roles.create") && (
                            <Link
                              href={`/admin/roles/new?from=${encodeURIComponent(r.key)}`}
                              title="Duplicate Role"
                              aria-label={`Duplicate ${r.name}`}
                              className={iconBtn}
                            >
                              <Copy className="size-4" />
                            </Link>
                          )}
                          {custom && can.has("roles.manage") && (
                            <button
                              type="button"
                              onClick={() => setConfirm({ action: r.status === "Active" ? "deactivate" : "activate", role: r })}
                              title={r.status === "Active" ? "Deactivate" : "Activate"}
                              aria-label={`${r.status === "Active" ? "Deactivate" : "Activate"} ${r.name}`}
                              className={cn(
                                "flex size-8 items-center justify-center rounded-lg",
                                FOCUS,
                                r.status === "Active" ? "text-destructive hover:bg-destructive/10" : "text-success hover:bg-success/10"
                              )}
                            >
                              {r.status === "Active" ? <Pause className="size-4" /> : <Play className="size-4" />}
                            </button>
                          )}
                          {custom && can.has("roles.delete") && (
                            <button
                              type="button"
                              disabled={(r.assignedUsers ?? 0) > 0}
                              onClick={() => setConfirm({ action: "delete", role: r })}
                              title={(r.assignedUsers ?? 0) > 0 ? "Assigned roles can't be deleted – deactivate instead" : "Delete Role"}
                              aria-label={`Delete ${r.name}`}
                              className={cn(
                                "flex size-8 items-center justify-center rounded-lg text-destructive hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent",
                                FOCUS
                              )}
                            >
                              <Trash2 className="size-4" />
                            </button>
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
        {!error && pageRows.length > 0 && (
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
            confirm.action === "delete"
              ? "Delete this role?"
              : confirm.action === "deactivate"
                ? "Deactivate this role?"
                : "Activate this role?"
          }
          description={
            confirm.action === "delete" ? (
              <span>
                <span className="font-medium text-foreground">{confirm.role.name}</span> will be permanently deleted. It has no
                assignments.
              </span>
            ) : confirm.action === "deactivate" ? (
              <span>
                <span className="font-medium text-foreground">{confirm.role.name}</span> will stop granting permissions to its{" "}
                {confirm.role.assignedUsers ?? 0} assigned user{confirm.role.assignedUsers === 1 ? "" : "s"} immediately.
                Assignments are kept and apply again if the role is reactivated.
              </span>
            ) : (
              <span>
                <span className="font-medium text-foreground">{confirm.role.name}</span> will grant its permissions to its{" "}
                {confirm.role.assignedUsers ?? 0} assigned user{confirm.role.assignedUsers === 1 ? "" : "s"} again.
              </span>
            )
          }
          tone={confirm.action === "activate" ? "default" : "destructive"}
          confirmLabel={confirm.action === "delete" ? "Delete role" : confirm.action === "deactivate" ? "Deactivate role" : "Activate role"}
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => run(confirm)}
        />
      )}
    </div>
  );
}
