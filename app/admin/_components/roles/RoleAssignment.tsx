"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  CircleX,
  Info,
  Lock,
  PenLine,
  RefreshCw,
  Search,
  Trash2,
  TriangleAlert,
  UserCheck,
  UsersRound,
} from "lucide-react";
import { cn } from "@/lib/utils";
import ConfirmDialog from "../ConfirmDialog";
import { formatDate } from "../../_lib/format";
import { EffectivePermissions, ToastBanner, type Toast } from "./RoleBadges";
import { FOCUS, postJson, useRbacOverview, type RoleRow } from "./rbacClient";

// Role Assignment - approved MagicPath design "quietly-leaf-8878".
// One role per user per scope: one platform role, and one role in the
// organization the user is a member of. Organization roles can only be
// assigned to members of that organization. All rules are enforced again in
// convex/adminRbac.ts.

const PAGE_SIZE = 10;
type AssignType = "individual" | "multiple" | "organization";

type Assignment = {
  assignmentId: string;
  userId: string;
  userName: string;
  userEmail: string;
  scope: "platform" | "organization";
  organizationId: string | null;
  organizationName: string | null;
  roleKey: string;
  roleName: string;
  roleKind: "System" | "Custom" | null;
  issue: string | null;
  assignedBy: string;
  assignedAt: number;
  updatedAt: number;
};

type AssignableUser = {
  _id: string;
  name: string;
  email: string;
  organizationId: string | null;
  assignments: { assignmentId: string; scope: string; organizationId: string | null; roleKey: string }[];
};

type PendingConfirm =
  | { kind: "assign"; roleName: string; subject: string; replacing: string | null }
  | { kind: "change"; roleName: string; subject: string };

const ISSUE_TEXT: Record<string, string> = {
  "Role removed": "The role no longer exists – this assignment grants nothing.",
  "Role inactive": "The role is inactive – this assignment grants nothing until it is reactivated.",
  "Scope mismatch": "The role no longer matches this assignment's scope – it grants nothing.",
  "Not a member": "The user is no longer a member of this organization – it grants nothing.",
  "Organization not active": "The organization is not active – this assignment grants nothing.",
};

function userLabel(u: { name: string; email: string }) {
  return u.name ? `${u.name} (${u.email})` : u.email;
}

// Users for the form, searched on the server (debounced). With org: that
// organization's members only.
function useAssignableUsers(term: string, org: string | null, enabled: boolean, version: number) {
  const [users, setUsers] = useState<AssignableUser[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const qs = new URLSearchParams({ q: term });
        if (org) qs.set("org", org);
        const res = await fetch(`/api/admin/roles/users?${qs}`, { cache: "no-store" });
        const json = await res.json().catch(() => ({}));
        if (!cancelled) setUsers(res.ok ? json.users ?? [] : []);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [term, org, enabled, version]);
  return { users, loading };
}

export default function RoleAssignment() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialOrg = searchParams.get("org");
  const { data, loading: rolesLoading, error: rolesError, reload: reloadRoles } = useRbacOverview();

  // Current assignments
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [orgFilter, setOrgFilter] = useState<string>(initialOrg ?? "");
  const [page, setPage] = useState(1);

  // Form
  const [assignType, setAssignType] = useState<AssignType>(initialOrg ? "organization" : "individual");
  const [editing, setEditing] = useState<Assignment | null>(null);
  const [userTerm, setUserTerm] = useState("");
  const [userId, setUserId] = useState("");
  const [userIds, setUserIds] = useState<Set<string>>(() => new Set());
  const [formOrg, setFormOrg] = useState<string>(initialOrg ?? "");
  const [roleKey, setRoleKey] = useState("");
  const [usersVersion, setUsersVersion] = useState(0);

  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const [removeTarget, setRemoveTarget] = useState<Assignment | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);

  const loadAssignments = useCallback(async () => {
    setListLoading(true);
    setListError(null);
    try {
      const res = await fetch("/api/admin/roles/assignments", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok) throw new Error(json?.error || "Unable to load role assignments.");
      setAssignments(json.assignments ?? []);
    } catch (e) {
      setListError(e instanceof Error ? e.message : "Unable to load role assignments.");
    } finally {
      setListLoading(false);
    }
  }, [router]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadAssignments();
  }, [loadAssignments]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const roles = useMemo(() => data?.roles ?? [], [data]);
  const organizations = useMemo(() => (data?.organizations ?? []).filter((o) => o.status === "Active"), [data]);
  const grantable = useMemo(() => new Set(data?.viewer.permissions ?? []), [data]);
  const canAssign = grantable.has("roles.assign");

  const pickerOrg = assignType === "organization" ? formOrg || null : null;
  const pickerEnabled = !editing && (assignType !== "organization" || !!formOrg);
  const { users, loading: usersLoading } = useAssignableUsers(userTerm, pickerOrg, pickerEnabled, usersVersion);

  // Roles offered for the current form state.
  const scopeForForm = editing ? editing.scope : assignType === "organization" ? "organization" : "platform";
  const orgForForm = editing ? editing.organizationId : pickerOrg;
  const roleOptions = useMemo(
    () =>
      roles.filter(
        (r) =>
          r.scope === scopeForForm &&
          (r.status === "Active" || !r.assignable) &&
          (r.scope === "platform" || !r.organizationId || r.organizationId === orgForForm)
      ),
    [roles, scopeForForm, orgForForm]
  );
  const optionDisabledReason = (r: RoleRow) => {
    if (!r.assignable) return r.key === "system:super_admin" ? "restricted" : "implicit";
    if (r.permissions.some((p) => !grantable.has(p))) return "exceeds your permissions";
    return null;
  };
  const selectedRole = roles.find((r) => r.key === roleKey) ?? null;
  const roleValid = !!selectedRole && roleOptions.some((r) => r.key === selectedRole.key) && !optionDisabledReason(selectedRole);

  useEffect(() => {
    // Keep the role selection valid when the scope/organization changes.
    if (roleValid) return;
    const first = roleOptions.find((r) => !optionDisabledReason(r));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRoleKey(editing ? editing.roleKey : first?.key ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roleOptions, roleValid, editing]);

  const selectedUser = users.find((u) => u._id === userId) ?? null;
  const existingInScope =
    selectedUser?.assignments.find(
      (a) => a.scope === scopeForForm && (scopeForForm === "platform" || a.organizationId === pickerOrg)
    ) ?? null;
  const existingRole = existingInScope ? roles.find((r) => r.key === existingInScope.roleKey) ?? null : null;

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return assignments.filter((a) => {
      if (orgFilter === "platform" && a.scope !== "platform") return false;
      if (orgFilter && orgFilter !== "platform" && a.organizationId !== orgFilter) return false;
      if (term && !`${a.userName} ${a.userEmail} ${a.roleName}`.toLowerCase().includes(term)) return false;
      return true;
    });
  }, [assignments, search, orgFilter]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  const pageRows = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  const resetForm = () => {
    setEditing(null);
    setUserId("");
    setUserIds(new Set());
    setUserTerm("");
  };

  const changeType = (t: AssignType) => {
    setAssignType(t);
    resetForm();
  };

  const startEdit = (a: Assignment) => {
    setEditing(a);
    setRoleKey(a.roleKey);
  };

  const formReady =
    canAssign &&
    roleValid &&
    (editing ? selectedRole?.key !== editing.roleKey : assignType === "multiple" ? userIds.size > 0 : !!userId);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formReady || !selectedRole) return;
    if (editing) {
      setPending({ kind: "change", roleName: selectedRole.name, subject: editing.userName || editing.userEmail });
      return;
    }
    const subject =
      assignType === "multiple"
        ? `${userIds.size} selected user${userIds.size === 1 ? "" : "s"}`
        : selectedUser
          ? selectedUser.name || selectedUser.email
          : "the selected user";
    setPending({
      kind: "assign",
      roleName: selectedRole.name,
      subject,
      replacing: assignType !== "multiple" && existingRole && existingRole.key !== selectedRole.key ? existingRole.name : null,
    });
  };

  const run = async () => {
    if (!pending || !selectedRole) return;
    setBusy(true);
    try {
      const body =
        pending.kind === "change" && editing
          ? { action: "change", assignmentId: editing.assignmentId, roleKey: selectedRole.key }
          : {
              action: "assign",
              roleKey: selectedRole.key,
              userIds: assignType === "multiple" ? [...userIds] : [userId],
              organizationId: assignType === "organization" ? formOrg : undefined,
              // Individual / organization assignment replaces the user's role in that scope (confirmed above).
              replaceExisting: assignType !== "multiple",
            };
      const { res, data: json } = await postJson("/api/admin/roles/assignments", body);
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok) throw new Error(json?.error || "Request failed.");
      if (pending.kind === "change") {
        setToast({ tone: "success", text: `Role updated to ${selectedRole.name}.` });
      } else {
        const done = (json.assigned ?? 0) + (json.changed ?? 0);
        const skipped: { name: string; reason: string }[] = json.skipped ?? [];
        const base = `Assigned ${selectedRole.name} to ${done} user${done === 1 ? "" : "s"}.`;
        setToast(
          skipped.length > 0
            ? {
                tone: done > 0 ? "success" : "error",
                text: `${base} ${skipped.length} skipped – ${skipped
                  .slice(0, 3)
                  .map((s) => `${s.name}: ${s.reason}`)
                  .join("; ")}${skipped.length > 3 ? "…" : ""}`,
              }
            : { tone: "success", text: base }
        );
      }
      resetForm();
      setUsersVersion((v) => v + 1);
      await Promise.all([loadAssignments(), reloadRoles()]);
    } catch (e) {
      setToast({ tone: "error", text: e instanceof Error ? e.message : "Request failed." });
    } finally {
      setBusy(false);
      setPending(null);
    }
  };

  const remove = async (a: Assignment) => {
    setBusy(true);
    try {
      const { res, data: json } = await postJson("/api/admin/roles/assignments", { action: "remove", assignmentIds: [a.assignmentId] });
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok) throw new Error(json?.error || "Request failed.");
      setToast({ tone: "success", text: `Removed ${a.roleName} from ${a.userName || a.userEmail}.` });
      if (editing?.assignmentId === a.assignmentId) resetForm();
      setUsersVersion((v) => v + 1);
      await Promise.all([loadAssignments(), reloadRoles()]);
    } catch (e) {
      setToast({ tone: "error", text: e instanceof Error ? e.message : "Request failed." });
    } finally {
      setBusy(false);
      setRemoveTarget(null);
    }
  };

  const field = cn("rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm text-foreground disabled:opacity-60", FOCUS);
  const iconBtn = cn("flex size-8 items-center justify-center rounded-lg", FOCUS);

  const userSearch = (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <input
        value={userTerm}
        onChange={(e) => setUserTerm(e.target.value)}
        placeholder="Search by name or email…"
        aria-label="Search users"
        className={cn("w-full rounded-xl border border-border bg-card py-2 pl-8 pr-3 text-sm text-foreground placeholder:text-muted-foreground", FOCUS)}
      />
    </div>
  );

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Role Assignment</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Assign platform and organization roles, and review effective permissions before confirming.
          </p>
        </div>
        <Link
          href="/admin/roles"
          className={cn("flex shrink-0 items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted", FOCUS)}
        >
          Role Directory
        </Link>
      </div>

      <div className="flex items-start gap-2 rounded-xl border border-border bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-3.5 shrink-0" />
        <span>
          Assignments apply to VivaLoops user accounts and are resolved on the server. Organization roles require membership in that
          organization and stop applying when the member leaves, the organization is not active, or the role is deactivated. The admin
          panel itself is signed in with the administrator account, which holds the protected Super Admin role.
        </span>
      </div>

      <ToastBanner toast={toast} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.1fr_0.9fr]">
        {/* Current assignments */}
        <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-sm font-bold text-foreground">Current Assignments</h2>
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search user or role…"
                  aria-label="Search assignments"
                  className={cn("w-full rounded-lg border border-border bg-card py-1.5 pl-8 pr-2 text-xs text-foreground sm:w-48", FOCUS)}
                />
              </div>
              <select
                value={orgFilter}
                onChange={(e) => {
                  setOrgFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by scope"
                className={cn("rounded-lg border border-border bg-card px-2 py-1.5 text-xs text-foreground", FOCUS)}
              >
                <option value="">All scopes</option>
                <option value="platform">Platform</option>
                {(data?.organizations ?? []).map((o) => (
                  <option key={o._id} value={o._id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {listLoading && assignments.length === 0 ? (
            <div className="flex flex-col gap-2" aria-busy="true">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-11 animate-pulse rounded-xl bg-muted/60" />
              ))}
            </div>
          ) : listError ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center">
              <CircleX className="size-5 text-destructive" />
              <p className="text-sm text-muted-foreground">{listError}</p>
              <button
                type="button"
                onClick={loadAssignments}
                className={cn("flex items-center gap-1.5 rounded-xl border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted", FOCUS)}
              >
                <RefreshCw className="size-3.5" /> Try again
              </button>
            </div>
          ) : pageRows.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center">
              <span className="flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <UserCheck className="size-5" />
              </span>
              <p className="text-sm font-semibold text-foreground">
                {assignments.length === 0 ? "No role assignments yet" : "No assignments match your filters"}
              </p>
              <p className="text-xs text-muted-foreground">
                {assignments.length === 0 ? "Every user has the implicit Candidate role until you assign another one." : "Try a different search."}
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                      <th className="py-2 pr-3">User</th>
                      <th className="py-2 pr-3">Scope</th>
                      <th className="py-2 pr-3">Context</th>
                      <th className="py-2 pr-3">Role</th>
                      <th className="py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {pageRows.map((a) => (
                      <tr key={a.assignmentId} className={editing?.assignmentId === a.assignmentId ? "bg-primary/5" : undefined}>
                        <td className="py-2.5 pr-3">
                          <p className="font-medium text-foreground">{a.userName || "—"}</p>
                          <p className="text-xs text-muted-foreground">{a.userEmail}</p>
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                              a.scope === "platform" ? "bg-foreground text-background" : "bg-primary/10 text-primary"
                            )}
                          >
                            {a.scope === "platform" ? "Platform" : "Organization"}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-foreground/70">
                          {a.scope === "platform" ? "VivaLoops Platform" : a.organizationName ?? "Unknown organization"}
                        </td>
                        <td className="py-2.5 pr-3">
                          <p className="font-medium text-foreground">{a.roleName}</p>
                          {a.issue ? (
                            <p className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-warning-foreground" title={ISSUE_TEXT[a.issue]}>
                              <TriangleAlert className="size-3" /> {a.issue}
                            </p>
                          ) : (
                            <p className="text-[11px] text-muted-foreground">Since {formatDate(a.assignedAt)}</p>
                          )}
                        </td>
                        <td className="py-2.5">
                          {canAssign && (
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => startEdit(a)}
                                disabled={a.issue === "Not a member" || a.issue === "Organization not active"}
                                title="Change Role"
                                aria-label={`Change role for ${a.userName || a.userEmail}`}
                                className={cn(iconBtn, "text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30")}
                              >
                                <PenLine className="size-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setRemoveTarget(a)}
                                title="Remove Assignment"
                                aria-label={`Remove ${a.roleName} from ${a.userName || a.userEmail}`}
                                className={cn(iconBtn, "text-destructive hover:bg-destructive/10")}
                              >
                                <Trash2 className="size-4" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
                <p className="text-xs text-muted-foreground">
                  Showing {(current - 1) * PAGE_SIZE + 1}–{Math.min(current * PAGE_SIZE, filtered.length)} of {filtered.length}
                </p>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={current === 1}
                    onClick={() => setPage(current - 1)}
                    aria-label="Previous page"
                    className={cn("flex size-7 items-center justify-center rounded-lg border border-border hover:bg-muted disabled:opacity-40", FOCUS)}
                  >
                    <ChevronLeft className="size-3.5" />
                  </button>
                  <span className="px-1 text-xs font-medium text-foreground">
                    {current} / {pageCount}
                  </span>
                  <button
                    type="button"
                    disabled={current === pageCount}
                    onClick={() => setPage(current + 1)}
                    aria-label="Next page"
                    className={cn("flex size-7 items-center justify-center rounded-lg border border-border hover:bg-muted disabled:opacity-40", FOCUS)}
                  >
                    <ChevronRight className="size-3.5" />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Assignment form */}
        <div className="flex flex-col gap-5">
          <form onSubmit={submit} className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
            <h2 className="mb-4 text-sm font-bold text-foreground">{editing ? "Change Role" : "New Assignment"}</h2>
            {rolesError ? (
              <p className="text-sm text-destructive">{rolesError}</p>
            ) : rolesLoading && !data ? (
              <div className="h-48 animate-pulse rounded-xl bg-muted/60" />
            ) : !canAssign ? (
              <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <Lock className="size-3.5" /> You don&apos;t have permission to assign roles.
              </p>
            ) : (
              <>
                {!editing && (
                  <div className="mb-4 grid grid-cols-2 gap-2">
                    {(
                      [
                        ["individual", "Individual User"],
                        ["multiple", "Multiple Users"],
                        ["organization", "Organization-level"],
                      ] as [AssignType, string][]
                    ).map(([t, label]) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => changeType(t)}
                        aria-pressed={assignType === t}
                        className={cn(
                          "rounded-xl border px-3 py-2 text-xs font-semibold transition-colors",
                          FOCUS,
                          assignType === t ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:border-primary/40"
                        )}
                      >
                        {label}
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled
                      title="Department-scoped roles aren't supported. Department managers and team leads are set in Departments & Teams."
                      className="cursor-not-allowed rounded-xl border border-dashed border-border px-3 py-2 text-xs font-semibold text-muted-foreground/60"
                    >
                      Department-level
                    </button>
                  </div>
                )}

                <div className="flex flex-col gap-4">
                  {editing && (
                    <div className="rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-sm">
                      <p className="font-medium text-foreground">{editing.userName || editing.userEmail}</p>
                      <p className="text-xs text-muted-foreground">
                        {editing.scope === "platform" ? "VivaLoops Platform" : editing.organizationName} · currently {editing.roleName}
                      </p>
                    </div>
                  )}

                  {!editing && assignType === "organization" && (
                    <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
                      Organization
                      <select
                        value={formOrg}
                        onChange={(e) => {
                          setFormOrg(e.target.value);
                          setUserId("");
                        }}
                        className={field}
                      >
                        <option value="">Select an organization…</option>
                        {organizations.map((o) => (
                          <option key={o._id} value={o._id}>
                            {o.name}
                          </option>
                        ))}
                      </select>
                      {organizations.length === 0 && <span className="text-xs font-normal text-muted-foreground">No active organizations.</span>}
                    </label>
                  )}

                  {!editing && (assignType === "individual" || (assignType === "organization" && formOrg)) && (
                    <div className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
                      {assignType === "organization" ? "Member" : "User"}
                      {userSearch}
                      <select
                        value={userId}
                        onChange={(e) => setUserId(e.target.value)}
                        aria-label={assignType === "organization" ? "Member" : "User"}
                        className={field}
                      >
                        <option value="">{usersLoading ? "Loading…" : users.length === 0 ? "No users found" : "Select a user…"}</option>
                        {users.map((u) => (
                          <option key={u._id} value={u._id}>
                            {userLabel(u)}
                          </option>
                        ))}
                      </select>
                      {assignType === "organization" && (
                        <span className="text-xs font-normal text-muted-foreground">Only members of this organization can hold its roles.</span>
                      )}
                    </div>
                  )}

                  {!editing && assignType === "multiple" && (
                    <div className="flex flex-col gap-1.5">
                      <span className="text-sm font-medium text-foreground">Users ({userIds.size} selected)</span>
                      {userSearch}
                      <div className="flex max-h-48 flex-col gap-1 overflow-y-auto rounded-xl border border-border p-2">
                        {usersLoading && users.length === 0 ? (
                          <p className="px-2 py-1.5 text-xs text-muted-foreground">Loading…</p>
                        ) : users.length === 0 ? (
                          <p className="px-2 py-1.5 text-xs text-muted-foreground">No users found.</p>
                        ) : (
                          users.map((u) => (
                            <label key={u._id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-muted">
                              <input
                                type="checkbox"
                                checked={userIds.has(u._id)}
                                onChange={() =>
                                  setUserIds((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(u._id)) next.delete(u._id);
                                    else next.add(u._id);
                                    return next;
                                  })
                                }
                                className="size-4 rounded border-border accent-[var(--primary)]"
                              />
                              <span className="min-w-0 truncate">{userLabel(u)}</span>
                            </label>
                          ))
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground">Users who already hold a platform role are skipped (change them individually).</span>
                    </div>
                  )}

                  <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
                    Role
                    <select value={roleKey} onChange={(e) => setRoleKey(e.target.value)} className={field} disabled={roleOptions.length === 0}>
                      {roleOptions.length === 0 && <option value="">No roles available</option>}
                      {roleOptions.map((r) => {
                        const reason = optionDisabledReason(r);
                        return (
                          <option key={r.key} value={r.key} disabled={!!reason}>
                            {r.name}
                            {r.kind === "Custom" && r.organizationId ? " (this organization)" : ""}
                            {reason ? ` (${reason})` : ""}
                          </option>
                        );
                      })}
                    </select>
                  </label>
                  {roleOptions.some((r) => r.key === "system:super_admin") && (
                    <p className="-mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Lock className="size-3 shrink-0" /> Super Admin is held by the admin panel administrator account and can&apos;t be
                      granted from this form.
                    </p>
                  )}
                  {!editing && existingRole && assignType !== "multiple" && selectedRole && existingRole.key !== selectedRole.key && (
                    <p className="-mt-2 flex items-start gap-1.5 text-xs text-warning-foreground">
                      <TriangleAlert className="mt-0.5 size-3 shrink-0" /> This user currently has {existingRole.name} in this scope; assigning
                      replaces it.
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={!formReady}
                    className={cn(
                      "mt-2 flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-50",
                      FOCUS
                    )}
                  >
                    {assignType === "multiple" && !editing ? <UsersRound className="size-4" /> : <UserCheck className="size-4" />}
                    {editing ? "Update Assignment" : "Assign Role"}
                  </button>
                  {editing && (
                    <button
                      type="button"
                      onClick={resetForm}
                      className={cn("rounded-xl border border-border bg-card px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted", FOCUS)}
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </>
            )}
          </form>
          {selectedRole && <EffectivePermissions title={selectedRole.name} permissions={selectedRole.permissions} />}
        </div>
      </div>

      {pending && (
        <ConfirmDialog
          title={pending.kind === "change" ? "Change this role assignment?" : "Confirm role assignment"}
          description={
            pending.kind === "change" ? (
              <span>
                <span className="font-medium text-foreground">{pending.subject}</span> will have{" "}
                <span className="font-medium text-foreground">{pending.roleName}</span> instead of {editing?.roleName}.
              </span>
            ) : (
              <span>
                Assign <span className="font-medium text-foreground">{pending.roleName}</span> to{" "}
                <span className="font-medium text-foreground">{pending.subject}</span>.
                {pending.replacing ? ` This replaces their current role (${pending.replacing}).` : ""}
              </span>
            )
          }
          confirmLabel={pending.kind === "change" ? "Update assignment" : "Assign role"}
          busy={busy}
          onCancel={() => setPending(null)}
          onConfirm={run}
        />
      )}
      {removeTarget && (
        <ConfirmDialog
          title="Remove this role assignment?"
          description={
            <span>
              <span className="font-medium text-foreground">{removeTarget.userName || removeTarget.userEmail}</span> will lose{" "}
              {removeTarget.roleName} access immediately.
            </span>
          }
          tone="destructive"
          confirmLabel="Remove assignment"
          busy={busy}
          onCancel={() => setRemoveTarget(null)}
          onConfirm={() => remove(removeTarget)}
        />
      )}
    </div>
  );
}
