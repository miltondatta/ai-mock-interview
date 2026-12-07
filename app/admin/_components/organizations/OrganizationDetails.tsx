"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArchiveRestore,
  ArrowUpRight,
  Building2,
  ChevronRight,
  CircleCheck,
  CircleX,
  CreditCard,
  Earth,
  Eye,
  Globe,
  LoaderCircle,
  Mail,
  MapPin,
  Pause,
  PenLine,
  Pencil,
  Phone,
  Play,
  RefreshCw,
  Search,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatOrganizationAddress, type AdminOrganization } from "@/lib/adminOrganizationShared";
import type { AdminOrganizationMember } from "@/lib/adminOrganizations";
import ConfirmDialog from "../ConfirmDialog";
import { SetBreadcrumbLabel } from "../breadcrumbStore";
import { StatusBadge } from "../dashboard/OperationalSections";
import { formatDate, formatDateTime } from "../../_lib/format";
import { OrgLogo } from "./OrganizationDirectory";

// Organization Details - approved MagicPath design "crisp-grass-8464".
// Tabs follow the M4 brief (Overview, Departments & Teams, Members, Roles,
// Subscription & Billing). Seat Allocation, Usage & Analytics, Activity Logs
// and Organization Settings from the design belong to later milestones.

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const TABS = ["Overview", "Departments & Teams", "Members", "Seat Allocation", "Roles", "Subscription & Billing"] as const;
type Tab = (typeof TABS)[number];
const MEMBER_PAGE = 10;

export type StructureTeam = { _id: string; name: string; leadUserId: string | null; leadName: string | null; memberCount: number };
export type StructureDepartment = {
  _id: string;
  organizationId: string;
  name: string;
  managerUserId: string | null;
  managerName: string | null;
  memberCount: number;
  teams: StructureTeam[];
};
type Toast = { tone: "success" | "error"; text: string };

function Card({ title, action, children }: { title?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
      {title && (
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-foreground">{title}</h3>
          {action}
        </div>
      )}
      {children}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-muted/40 p-4 text-center">
      <p className="text-xl font-bold text-foreground">{value}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{label}</p>
    </div>
  );
}

function Empty({ icon: Icon, title, text }: { icon: React.ElementType; title: string; text: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-4 py-10 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Icon className="size-4" />
      </span>
      <p className="text-sm font-semibold text-foreground">{title}</p>
      <p className="max-w-md text-xs text-muted-foreground">{text}</p>
    </div>
  );
}

function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 py-10 text-center">
      <p className="text-sm text-destructive">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className={cn("flex items-center gap-1.5 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}
      >
        <RefreshCw className="size-3.5" /> Try again
      </button>
    </div>
  );
}

/* ----------------------------- Data hooks -------------------------------- */

export function useOrgStructure(orgId: string | null) {
  const [departments, setDepartments] = useState<StructureDepartment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!orgId) return;
    setError(null);
    try {
      const res = await fetch(`/api/admin/organizations/structure?organizationId=${encodeURIComponent(orgId)}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Unable to load departments.");
      setDepartments(data.departments ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load departments.");
    }
  }, [orgId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);
  return { departments, error, reload: load };
}

export function useOrgMembers(orgId: string | null) {
  const [members, setMembers] = useState<AdminOrganizationMember[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!orgId) return;
    setError(null);
    try {
      const res = await fetch(`/api/admin/organizations/${encodeURIComponent(orgId)}/members`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Unable to load members.");
      setMembers(data.members ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load members.");
    }
  }, [orgId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);
  return { members, error, reload: load };
}

export async function postJson(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const field = data?.fieldErrors ? Object.values(data.fieldErrors as Record<string, string>)[0] : null;
    throw new Error(field || data?.error || "Request failed.");
  }
  return data;
}

/* ---------------------------------- Tabs ---------------------------------- */

function OverviewTab({ org, departments, memberCount }: { org: AdminOrganization; departments: StructureDepartment[] | null; memberCount: number }) {
  const rows: [string, React.ReactNode][] = [
    ["Organization Code", org.code],
    ["Type", org.type],
    ["Contact Person", org.contactName],
    ["Email", org.contactEmail],
    ["Phone", org.contactPhone ?? "—"],
    ["Website", org.website ? <a href={org.website} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{org.website}</a> : "—"],
    ["Address", formatOrganizationAddress(org) || "—"],
    ["Created", formatDate(org.createdAt)],
  ];
  const teamCount = departments?.reduce((n, d) => n + d.teams.length, 0);
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
      <div className="flex flex-col gap-5 lg:col-span-2">
        <Card title="Organization Information">
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            {rows.map(([label, value]) => (
              <div key={label} className="flex items-center justify-between gap-3 border-b border-border/70 py-2 text-sm sm:border-0 sm:py-0">
                <dt className="shrink-0 text-muted-foreground">{label}</dt>
                <dd className="min-w-0 truncate text-right font-medium text-foreground">{value}</dd>
              </div>
            ))}
          </dl>
          {org.description && (
            <p className="mt-4 border-t border-border pt-4 text-sm text-foreground/80">{org.description}</p>
          )}
        </Card>
      </div>
      <div className="flex flex-col gap-5">
        <Card title="Status">
          <div className="flex flex-col gap-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Organization status</span>
              <StatusBadge status={org.status} />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Created by</span>
              <span className="font-medium text-foreground">{org.createdBy}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Last updated</span>
              <span className="font-medium text-foreground">{formatDateTime(org.updatedAt)}</span>
            </div>
            {org.archivedAt && (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Archived</span>
                <span className="font-medium text-foreground">{formatDate(org.archivedAt)}</span>
              </div>
            )}
          </div>
        </Card>
        <Card title="Quick Stats">
          <div className="grid grid-cols-3 gap-3">
            <Stat label="Departments" value={departments ? departments.length : "…"} />
            <Stat label="Teams" value={teamCount ?? "…"} />
            <Stat label="Members" value={memberCount} />
          </div>
        </Card>
      </div>
    </div>
  );
}

function DepartmentsTab({ org, departments, error, reload }: { org: AdminOrganization; departments: StructureDepartment[] | null; error: string | null; reload: () => void }) {
  const manage = (
    <Link href={`/admin/organizations/departments?org=${org._id}`} className={cn("flex items-center gap-1 text-xs font-semibold text-primary hover:underline", FOCUS)}>
      Manage Departments & Teams <ArrowUpRight className="size-3.5" />
    </Link>
  );
  if (error) return <Card title="Departments"><LoadError message={error} onRetry={reload} /></Card>;
  if (!departments) return <Card title="Departments"><div className="h-24 animate-pulse rounded-xl bg-muted/60" /></Card>;
  return (
    <div className="flex flex-col gap-5">
      <Card title="Organizational Hierarchy">
        <div className="flex flex-col gap-1 text-sm">
          <div className="flex items-center gap-2 font-semibold text-foreground">
            <Earth className="size-4 text-primary" /> VivaLoops
          </div>
          <div className="ml-3 border-l border-border pl-4">
            <div className="flex items-center gap-2 py-1 font-semibold text-foreground">
              <Building2 className="size-4 text-primary" /> {org.name}
            </div>
            <div className="ml-3 flex flex-col gap-1 border-l border-border pl-4">
              {departments.length === 0 && <span className="py-1 text-xs text-muted-foreground">No departments yet.</span>}
              {departments.map((d) => (
                <div key={d._id}>
                  <div className="flex items-center gap-2 py-1 text-foreground/80">
                    <ChevronRight className="size-3.5 text-muted-foreground" /> {d.name}
                    <span className="text-xs text-muted-foreground">· {d.memberCount} members</span>
                  </div>
                  {d.teams.length > 0 && (
                    <div className="ml-5 flex flex-col border-l border-border pl-3">
                      {d.teams.map((t) => (
                        <span key={t._id} className="py-0.5 text-xs text-muted-foreground">
                          {t.name} · {t.memberCount} members
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </Card>
      <Card title="Departments" action={manage}>
        {departments.length === 0 ? (
          <Empty icon={Building2} title="No departments yet" text="Create departments and teams from the Departments & Teams module." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                  <th className="py-2 pr-3">Department</th>
                  <th className="py-2 pr-3">Manager</th>
                  <th className="py-2 pr-3">Teams</th>
                  <th className="py-2">Members</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {departments.map((d) => (
                  <tr key={d._id}>
                    <td className="py-2.5 pr-3 font-medium text-foreground">{d.name}</td>
                    <td className="py-2.5 pr-3 text-foreground/80">{d.managerName ?? "—"}</td>
                    <td className="py-2.5 pr-3 text-foreground/80">{d.teams.length === 0 ? "—" : d.teams.map((t) => t.name).join(", ")}</td>
                    <td className="py-2.5 text-foreground/80">{d.memberCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function AddMembersDialog({
  org,
  departments,
  onClose,
  onAdded,
}: {
  org: AdminOrganization;
  departments: StructureDepartment[];
  onClose: () => void;
  onAdded: (n: number, skipped: number) => void;
}) {
  const [q, setQ] = useState("");
  const [users, setUsers] = useState<{ _id: string; name: string; email: string }[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [departmentId, setDepartmentId] = useState("");
  const [teamId, setTeamId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/admin/organizations/${org._id}/members?available=1&q=${encodeURIComponent(q)}`, { cache: "no-store" });
        const data = await res.json().catch(() => ({}));
        setUsers(res.ok ? (data.users ?? []) : []);
      } catch {
        setUsers([]);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [q, org._id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const teams = departments.find((d) => d._id === departmentId)?.teams ?? [];
  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      const data = await postJson(`/api/admin/organizations/${org._id}/members`, {
        action: "add",
        userIds: [...picked],
        departmentId: departmentId || undefined,
        teamId: teamId || undefined,
      });
      onAdded(data.added ?? 0, (data.skipped ?? []).length);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to add members.");
    } finally {
      setBusy(false);
    }
  };

  const select = cn("w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground", FOCUS);
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={busy ? undefined : onClose} aria-hidden="true" />
      <div role="dialog" aria-modal="true" aria-labelledby="add-members-title" className="relative flex max-h-[85vh] w-full max-w-lg flex-col rounded-2xl border border-border bg-card p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 id="add-members-title" className="text-base font-bold text-foreground">Add Members to {org.name}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className={cn("flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted", FOCUS)}>
            <X className="size-4" />
          </button>
        </div>
        <label className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3 size-4 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search users by name or email…" aria-label="Search users" className={cn(select, "pl-9")} />
        </label>
        <div className="mt-3 min-h-[8rem] flex-1 overflow-y-auto rounded-xl border border-border">
          {users === null ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" /> Loading users…
            </div>
          ) : users.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No users without an organization match.</p>
          ) : (
            <ul className="divide-y divide-border">
              {users.map((u) => (
                <li key={u._id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-muted/50">
                    <input
                      type="checkbox"
                      checked={picked.has(u._id)}
                      onChange={() =>
                        setPicked((p) => {
                          const n = new Set(p);
                          if (n.has(u._id)) n.delete(u._id);
                          else n.add(u._id);
                          return n;
                        })
                      }
                      className="size-4 accent-[var(--primary)]"
                    />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-foreground">{u.name || "Unnamed user"}</span>
                      <span className="block truncate text-xs text-muted-foreground">{u.email}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Only users with a VivaLoops account record and no organization are listed (a user belongs to one organization).
        </p>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Department (optional)
            <select value={departmentId} onChange={(e) => { setDepartmentId(e.target.value); setTeamId(""); }} className={select}>
              <option value="">No department</option>
              {departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Team (optional)
            <select value={teamId} onChange={(e) => setTeamId(e.target.value)} disabled={teams.length === 0} className={cn(select, "disabled:opacity-60")}>
              <option value="">No team</option>
              {teams.map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
            </select>
          </label>
        </div>
        {error && <p className="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">{error}</p>}
        <div className="mt-5 flex justify-end gap-3">
          <button type="button" onClick={onClose} disabled={busy} className={cn("rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-50", FOCUS)}>
            Cancel
          </button>
          <button
            type="button"
            onClick={add}
            disabled={busy || picked.size === 0}
            className={cn("flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-50", FOCUS)}
          >
            {busy && <LoaderCircle className="size-4 animate-spin" />} Add {picked.size || ""} Member{picked.size === 1 ? "" : "s"}
          </button>
        </div>
      </div>
    </div>
  );
}

function AssignDialog({
  member,
  departments,
  orgId,
  onClose,
  onSaved,
}: {
  member: AdminOrganizationMember;
  departments: StructureDepartment[];
  orgId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [departmentId, setDepartmentId] = useState(member.departmentId ?? "");
  const [teamId, setTeamId] = useState(member.teamId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const teams = departments.find((d) => d._id === departmentId)?.teams ?? [];
  const select = cn("w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground", FOCUS);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await postJson(`/api/admin/organizations/${orgId}/members`, { action: "update", memberId: member.memberId, departmentId: departmentId || null, teamId: teamId || null });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={busy ? undefined : onClose} aria-hidden="true" />
      <div role="dialog" aria-modal="true" className="relative w-full max-w-sm rounded-2xl border border-border bg-card p-6 shadow-2xl">
        <h3 className="text-base font-bold text-foreground">Department & Team</h3>
        <p className="mt-1 text-sm text-muted-foreground">{member.name || member.email}</p>
        <div className="mt-4 flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Department
            <select value={departmentId} onChange={(e) => { setDepartmentId(e.target.value); setTeamId(""); }} className={select}>
              <option value="">No department</option>
              {departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Team
            <select value={teamId} onChange={(e) => setTeamId(e.target.value)} disabled={teams.length === 0} className={cn(select, "disabled:opacity-60")}>
              <option value="">No team</option>
              {teams.map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
            </select>
          </label>
        </div>
        {error && <p className="mt-3 text-xs font-medium text-destructive">{error}</p>}
        <div className="mt-6 flex justify-end gap-3">
          <button type="button" onClick={onClose} disabled={busy} className={cn("rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}>Cancel</button>
          <button type="button" onClick={save} disabled={busy} className={cn("flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60", FOCUS)}>
            {busy && <LoaderCircle className="size-4 animate-spin" />} Save
          </button>
        </div>
      </div>
    </div>
  );
}

function MembersTab({
  org,
  members,
  error,
  reload,
  departments,
  onChanged,
  setToast,
}: {
  org: AdminOrganization;
  members: AdminOrganizationMember[] | null;
  error: string | null;
  reload: () => void;
  departments: StructureDepartment[];
  onChanged: () => void;
  setToast: (t: Toast) => void;
}) {
  const [q, setQ] = useState("");
  const [dept, setDept] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [assigning, setAssigning] = useState<AdminOrganizationMember | null>(null);
  const [removing, setRemoving] = useState<AdminOrganizationMember | null>(null);
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (members ?? []).filter((m) => {
      if (term && !`${m.name} ${m.email}`.toLowerCase().includes(term)) return false;
      if (dept === "none" ? m.departmentId : dept && m.departmentId !== dept) return false;
      if (status && m.status !== status) return false;
      return true;
    });
  }, [members, q, dept, status]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / MEMBER_PAGE));
  const current = Math.min(page, pageCount);
  const rows = filtered.slice((current - 1) * MEMBER_PAGE, current * MEMBER_PAGE);
  const control = cn("rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground", FOCUS);

  const remove = async (m: AdminOrganizationMember) => {
    setBusy(true);
    try {
      await postJson(`/api/admin/organizations/${org._id}/members`, { action: "remove", memberIds: [m.memberId] });
      setToast({ tone: "success", text: `${m.name || m.email} removed from ${org.name}.` });
      onChanged();
    } catch (e) {
      setToast({ tone: "error", text: e instanceof Error ? e.message : "Unable to remove the member." });
    } finally {
      setBusy(false);
      setRemoving(null);
    }
  };

  return (
    <Card
      title={`Members (${members?.length ?? "…"})`}
      action={
        org.status !== "Archived" && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className={cn("flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground shadow-sm hover:opacity-90", FOCUS)}
          >
            <UserPlus className="size-3.5" /> Add Members
          </button>
        )
      }
    >
      <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        <label className="relative flex flex-1 items-center">
          <Search className="pointer-events-none absolute left-3 size-4 text-muted-foreground" />
          <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search members…" aria-label="Search members" className={cn(control, "w-full pl-9")} />
        </label>
        <select value={dept} onChange={(e) => { setDept(e.target.value); setPage(1); }} aria-label="Filter by department" className={control}>
          <option value="">All departments</option>
          <option value="none">No department</option>
          {departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
        </select>
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Filter by account status" className={control}>
          <option value="">All statuses</option>
          <option value="Active">Active</option>
          <option value="Pending">Pending</option>
          <option value="Suspended">Suspended</option>
          <option value="No sign-in account">No sign-in account</option>
        </select>
      </div>
      {error ? (
        <LoadError message={error} onRetry={reload} />
      ) : !members ? (
        <div className="flex flex-col gap-2">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-10 animate-pulse rounded-lg bg-muted/60" />)}</div>
      ) : rows.length === 0 ? (
        <Empty
          icon={Users}
          title={members.length === 0 ? "No members yet" : "No members match your filters"}
          text={members.length === 0 ? "Add existing VivaLoops users to this organization." : "Try a different search or filter."}
        />
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Email</th>
                  <th className="py-2 pr-3">Department</th>
                  <th className="py-2 pr-3">Role</th>
                  <th className="py-2 pr-3">Account Status</th>
                  <th className="whitespace-nowrap py-2 pr-3">Registered</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((m) => (
                  <tr key={m.memberId}>
                    <td className="py-2.5 pr-3 font-medium text-foreground">{m.name || "Unnamed user"}</td>
                    <td className="max-w-[220px] truncate py-2.5 pr-3 text-foreground/80">{m.email}</td>
                    <td className="py-2.5 pr-3 text-foreground/80">
                      {m.departmentName ?? "—"}
                      {m.teamName && <span className="block text-xs text-muted-foreground">{m.teamName}</span>}
                    </td>
                    <td className="py-2.5 pr-3 text-foreground/80">
                      {m.role}
                      {m.position && <span className="block text-xs text-muted-foreground">{m.position}</span>}
                    </td>
                    <td className="py-2.5 pr-3"><StatusBadge status={m.status} /></td>
                    <td className="whitespace-nowrap py-2.5 pr-3 text-muted-foreground">{formatDate(m.registeredAt)}</td>
                    <td className="py-2.5">
                      <div className="flex items-center justify-end gap-1">
                        <Link href={`/admin/users/${m.routeId}`} title="View User" aria-label={`View ${m.email}`} className={cn("flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground", FOCUS)}>
                          <Eye className="size-4" />
                        </Link>
                        <Link href={`/admin/users/${m.routeId}/edit`} title="Edit User" aria-label={`Edit ${m.email}`} className={cn("flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground", FOCUS)}>
                          <Pencil className="size-4" />
                        </Link>
                        {org.status !== "Archived" && (
                          <>
                            <button type="button" onClick={() => setAssigning(m)} title="Department & Team" aria-label={`Change department for ${m.email}`} className={cn("flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground", FOCUS)}>
                              <Building2 className="size-4" />
                            </button>
                            <button type="button" onClick={() => setRemoving(m)} title="Remove from organization" aria-label={`Remove ${m.email}`} className={cn("flex size-8 items-center justify-center rounded-lg text-destructive hover:bg-destructive/10", FOCUS)}>
                              <UserMinus className="size-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
            <span>Showing {(current - 1) * MEMBER_PAGE + 1}–{Math.min(current * MEMBER_PAGE, filtered.length)} of {filtered.length}</span>
            <div className="flex items-center gap-1.5">
              <button type="button" disabled={current === 1} onClick={() => setPage(current - 1)} className={cn("rounded-lg border border-border px-3 py-1.5 font-semibold text-foreground hover:bg-muted disabled:opacity-40", FOCUS)}>Previous</button>
              <span className="px-2">Page {current} of {pageCount}</span>
              <button type="button" disabled={current === pageCount} onClick={() => setPage(current + 1)} className={cn("rounded-lg border border-border px-3 py-1.5 font-semibold text-foreground hover:bg-muted disabled:opacity-40", FOCUS)}>Next</button>
            </div>
          </div>
        </>
      )}
      {adding && (
        <AddMembersDialog
          org={org}
          departments={departments}
          onClose={() => setAdding(false)}
          onAdded={(n, skipped) => {
            setAdding(false);
            setToast({ tone: "success", text: `Added ${n} member${n === 1 ? "" : "s"}${skipped ? `; ${skipped} already belonged to an organization` : ""}.` });
            onChanged();
          }}
        />
      )}
      {assigning && (
        <AssignDialog
          member={assigning}
          departments={departments}
          orgId={org._id}
          onClose={() => setAssigning(null)}
          onSaved={() => {
            setAssigning(null);
            setToast({ tone: "success", text: "Department and team updated." });
            onChanged();
          }}
        />
      )}
      {removing && (
        <ConfirmDialog
          title="Remove this member?"
          description={
            <span>
              <span className="font-medium text-foreground">{removing.name || removing.email}</span> will be removed from {org.name}
              {removing.position ? ` and their ${removing.position} position cleared` : ""}. Their VivaLoops account is not changed.
            </span>
          }
          tone="destructive"
          confirmLabel="Remove member"
          busy={busy}
          onCancel={() => setRemoving(null)}
          onConfirm={() => remove(removing)}
        />
      )}
    </Card>
  );
}

function RolesTab({
  org,
  members,
  departments,
}: {
  org: AdminOrganization;
  members: AdminOrganizationMember[] | null;
  departments: StructureDepartment[] | null;
}) {
  const managers = (departments ?? []).filter((d) => d.managerName).map((d) => ({ who: d.managerName as string, where: d.name }));
  const leads = (departments ?? []).flatMap((d) => d.teams.filter((t) => t.leadName).map((t) => ({ who: t.leadName as string, where: `${t.name} (${d.name})` })));
  const cards = [
    { name: "Candidate", description: "The VivaLoops user role held by every member.", count: members?.length ?? 0, list: [] as { who: string; where: string }[] },
    { name: "Department Manager", description: "Organization structure position (assigned in Departments & Teams).", count: managers.length, list: managers },
    { name: "Team Lead", description: "Organization structure position (assigned in Departments & Teams).", count: leads.length, list: leads },
  ];
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {cards.map((c) => (
          <Card key={c.name}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-foreground">{c.name}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{c.description}</p>
              </div>
              <span className="shrink-0 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">{c.count}</span>
            </div>
            {c.list.length > 0 && (
              <ul className="mt-3 flex flex-col gap-1 border-t border-border pt-3 text-xs">
                {c.list.map((x, i) => (
                  <li key={i} className="flex justify-between gap-2">
                    <span className="truncate font-medium text-foreground">{x.who}</span>
                    <span className="truncate text-muted-foreground">{x.where}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ))}
      </div>
      <div className="flex flex-col gap-2 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <p>Structure positions shown here don&apos;t grant permissions. Organization roles (RBAC) are managed in Role Assignment.</p>
        <Link
          href={`/admin/roles/assignments?org=${encodeURIComponent(org._id)}`}
          className={cn("flex shrink-0 items-center gap-1 font-semibold text-primary hover:underline", FOCUS)}
        >
          Manage organization roles
        </Link>
      </div>
    </div>
  );
}

// Seat summary (M5); full management lives on the Seat Allocation screen.
function SeatsTab({ org }: { org: AdminOrganization }) {
  const [data, setData] = useState<{
    summary: { capacity: number | null; assigned: number; reserved: number; available: number | null; utilization: number | null; status: string };
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch(`/api/admin/organizations/${encodeURIComponent(org._id)}/seats`, { cache: "no-store" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d?.error || "Unable to load seat allocation.");
      setData(d);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load seat allocation.");
    }
  }, [org._id]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);
  const manage = (
    <Link href={`/admin/organizations/seats?org=${org._id}`} className={cn("flex items-center gap-1 text-xs font-semibold text-primary hover:underline", FOCUS)}>
      Manage Seat Allocation <ArrowUpRight className="size-3.5" />
    </Link>
  );
  if (error) return <Card title="Seat Allocation"><LoadError message={error} onRetry={load} /></Card>;
  if (!data) return <Card title="Seat Allocation"><div className="h-24 animate-pulse rounded-xl bg-muted/60" /></Card>;
  const s = data.summary;
  return (
    <Card title="Seat Allocation" action={manage}>
      <div className="mb-4 flex items-center justify-between text-sm">
        <span className="text-muted-foreground">Allocation status</span>
        <StatusBadge status={s.status} tone={s.status === "Available" ? "success" : s.status === "Over capacity" ? "destructive" : s.status === "Not configured" ? "neutral" : "warning"} />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Stat label="Seat Capacity" value={s.capacity ?? "Not configured"} />
        <Stat label="Assigned" value={s.assigned} />
        <Stat label="Reserved" value={s.reserved} />
        <Stat label="Available" value={s.available === null ? "—" : Math.max(0, s.available)} />
        <Stat label="Utilization" value={s.utilization === null ? "—" : `${s.utilization}%`} />
      </div>
      {s.capacity === null && (
        <p className="mt-4 text-xs text-muted-foreground">
          No seat limit exists in subscription or contract records for this organization. Set the capacity on the Seat Allocation screen to start assigning seats.
        </p>
      )}
    </Card>
  );
}

function SubscriptionTab() {
  return (
    <Card title="Subscription & Billing">
      <Empty
        icon={CreditCard}
        title="No organization subscription"
        text="Subscriptions are currently held by individual users through Clerk Billing. Organization plans, invoices and billing history arrive with subscription management (M7/M8)."
      />
    </Card>
  );
}

/* --------------------------------- Screen --------------------------------- */

type StatusAction = "suspend" | "activate" | "archive" | "restore";

export default function OrganizationDetails({ org }: { org: AdminOrganization }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("Overview");
  const [toast, setToast] = useState<Toast | null>(null);
  const [confirm, setConfirm] = useState<StatusAction | null>(null);
  const [busy, setBusy] = useState(false);
  const structure = useOrgStructure(org._id);
  const members = useOrgMembers(org._id);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const changeStatus = async (action: StatusAction) => {
    setBusy(true);
    try {
      const data = await postJson("/api/admin/organizations/status", { ids: [org._id], action });
      if ((data.skipped ?? []).length > 0) throw new Error(`This organization is ${org.status}; that action isn't available.`);
      setToast({ tone: "success", text: `${org.name} ${action === "suspend" ? "suspended" : action === "archive" ? "archived" : action === "restore" ? "restored" : "activated"}.` });
      router.refresh();
    } catch (e) {
      setToast({ tone: "error", text: e instanceof Error ? e.message : "Request failed." });
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  const address = formatOrganizationAddress(org);
  const btn = cn("flex shrink-0 items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold", FOCUS);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <SetBreadcrumbLabel label={org.name} />
      {toast && (
        <div role="status" className={cn("flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium", toast.tone === "success" ? "border-success/30 bg-success/10 text-success" : "border-destructive/30 bg-destructive/10 text-destructive")}>
          {toast.tone === "success" ? <CircleCheck className="size-4 shrink-0" /> : <CircleX className="size-4 shrink-0" />}
          {toast.text}
        </div>
      )}

      <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex min-w-0 items-center gap-4">
          <OrgLogo org={org} size="lg" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-foreground">{org.name}</h1>
              <StatusBadge status={org.status} />
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{org.code} · {org.type}</p>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="flex items-center gap-1"><Mail className="size-3.5" /> {org.contactEmail}</span>
              {org.contactPhone && <span className="flex items-center gap-1"><Phone className="size-3.5" /> {org.contactPhone}</span>}
              {address && <span className="flex items-center gap-1"><MapPin className="size-3.5" /> {address}</span>}
              {org.website && <span className="flex items-center gap-1"><Globe className="size-3.5" /> {org.website}</span>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {org.status !== "Archived" && (
            <Link href={`/admin/organizations/${org._id}/edit`} className={cn(btn, "border-border bg-card text-foreground hover:bg-muted")}>
              <PenLine className="size-4" /> Edit Organization
            </Link>
          )}
          {(org.status === "Active" || org.status === "Pending") && (
            <button type="button" onClick={() => setConfirm("suspend")} className={cn(btn, "border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/15")}>
              <Pause className="size-4" /> Suspend
            </button>
          )}
          {(org.status === "Suspended" || org.status === "Pending") && (
            <button type="button" onClick={() => setConfirm("activate")} className={cn(btn, "border-success/30 bg-success/10 text-success hover:bg-success/15")}>
              <Play className="size-4" /> Activate
            </button>
          )}
          {org.status === "Archived" ? (
            <button type="button" onClick={() => setConfirm("restore")} className={cn(btn, "border-border bg-card text-foreground hover:bg-muted")}>
              <ArchiveRestore className="size-4" /> Restore
            </button>
          ) : (
            <button type="button" onClick={() => setConfirm("archive")} className={cn(btn, "border-border bg-card text-foreground hover:bg-muted")}>
              <Archive className="size-4" /> Archive
            </button>
          )}
        </div>
      </div>

      <div role="tablist" aria-label="Organization details" className="flex gap-1 overflow-x-auto border-b border-border">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={cn("shrink-0 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-sm font-semibold transition-colors", FOCUS, tab === t ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {t}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {tab === "Overview" && <OverviewTab org={org} departments={structure.departments} memberCount={members.members?.length ?? org.memberCount} />}
        {tab === "Departments & Teams" && <DepartmentsTab org={org} departments={structure.departments} error={structure.error} reload={structure.reload} />}
        {tab === "Members" && (
          <MembersTab
            org={org}
            members={members.members}
            error={members.error}
            reload={members.reload}
            departments={structure.departments ?? []}
            onChanged={() => {
              void members.reload();
              void structure.reload();
            }}
            setToast={setToast}
          />
        )}
        {tab === "Seat Allocation" && <SeatsTab org={org} />}
        {tab === "Roles" && <RolesTab org={org} members={members.members} departments={structure.departments} />}
        {tab === "Subscription & Billing" && <SubscriptionTab />}
      </div>

      {confirm && (
        <ConfirmDialog
          title={`${confirm === "suspend" ? "Suspend" : confirm === "archive" ? "Archive" : confirm === "restore" ? "Restore" : "Activate"} this organization?`}
          description={
            confirm === "suspend" ? (
              <span><span className="font-medium text-foreground">{org.name}</span> will be marked Suspended. Members keep their individual accounts; organization-level access control arrives with seat allocation and roles.</span>
            ) : confirm === "archive" ? (
              <span><span className="font-medium text-foreground">{org.name}</span> will be archived. Nothing is deleted and it can be restored later.</span>
            ) : (
              <span><span className="font-medium text-foreground">{org.name}</span> will be marked Active.</span>
            )
          }
          tone={confirm === "suspend" || confirm === "archive" ? "destructive" : "default"}
          confirmLabel={confirm === "suspend" ? "Suspend organization" : confirm === "archive" ? "Archive organization" : confirm === "restore" ? "Restore organization" : "Activate organization"}
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => changeStatus(confirm)}
        />
      )}
    </div>
  );
}
