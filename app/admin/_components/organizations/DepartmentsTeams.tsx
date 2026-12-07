"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Building2,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleX,
  Earth,
  LoaderCircle,
  PenLine,
  Plus,
  RefreshCw,
  Trash2,
  UserCog,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import ConfirmDialog from "../ConfirmDialog";
import { StatusBadge } from "../dashboard/OperationalSections";
import { postJson, useOrgMembers, type StructureDepartment, type StructureTeam } from "./OrganizationDetails";

// Departments & Teams - approved MagicPath design "proud-brook-3590".
// Managers and team leads are chosen from the organization's members; the
// positions are organization structure only (no RBAC permissions - M6).

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

type StructureOrg = { _id: string; name: string; code: string; status: string; memberCount: number };
type Toast = { tone: "success" | "error"; text: string };

function Modal({ title, onClose, busy, children }: { title: string; onClose: () => void; busy?: boolean; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onClose]);
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={busy ? undefined : onClose} aria-hidden="true" />
      <div role="dialog" aria-modal="true" aria-label={title} className="relative w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-bold text-foreground">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className={cn("flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted", FOCUS)}>
            <X className="size-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

const control = cn("w-full rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm text-foreground disabled:bg-muted/60 disabled:text-muted-foreground", FOCUS);

type MemberOption = { userId: string; name: string; email: string };

function DepartmentDialog({
  mode,
  orgs,
  initialOrgId,
  department,
  onClose,
  onSaved,
}: {
  mode: "create" | "edit";
  orgs: StructureOrg[];
  initialOrgId: string;
  department?: StructureDepartment;
  onClose: () => void;
  onSaved: (id: string, orgId: string) => void;
}) {
  const [orgId, setOrgId] = useState(department?.organizationId ?? initialOrgId);
  const [name, setName] = useState(department?.name ?? "");
  const [managerUserId, setManagerUserId] = useState(department?.managerUserId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const { members } = useOrgMembers(orgId || null);

  const save = async () => {
    setAttempted(true);
    if (!orgId || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      if (mode === "create") {
        const data = await postJson("/api/admin/organizations/structure", {
          action: "createDepartment",
          organizationId: orgId,
          name,
          managerUserId: managerUserId || undefined,
        });
        onSaved(data.id, orgId);
      } else {
        await postJson("/api/admin/organizations/structure", {
          action: "updateDepartment",
          departmentId: department!._id,
          name,
          managerUserId: managerUserId || null,
        });
        onSaved(department!._id, orgId);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save the department.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={mode === "create" ? "Create Department" : "Edit Department"} onClose={onClose} busy={busy}>
      <div className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
          <span>Organization <span className="text-destructive">*</span></span>
          <select value={orgId} onChange={(e) => { setOrgId(e.target.value); setManagerUserId(""); }} disabled={mode === "edit"} className={control}>
            <option value="">Select organization</option>
            {orgs.filter((o) => o.status !== "Archived" || o._id === orgId).map((o) => (
              <option key={o._id} value={o._id}>{o.name}</option>
            ))}
          </select>
          {attempted && !orgId && <span className="text-xs font-normal text-destructive">Select an organization.</span>}
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
          <span>Department Name <span className="text-destructive">*</span></span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="e.g. Engineering" className={control} />
          {attempted && !name.trim() && <span className="text-xs font-normal text-destructive">Department name is required.</span>}
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
          <span>Department Manager</span>
          <select value={managerUserId} onChange={(e) => setManagerUserId(e.target.value)} disabled={!orgId || !members} className={control}>
            <option value="">No manager</option>
            {(members ?? []).map((m) => (
              <option key={m.userId} value={m.userId}>{m.name || m.email}</option>
            ))}
          </select>
          <span className="text-xs font-normal text-muted-foreground">Chosen from the organization&apos;s members.</span>
        </label>
        {error && <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">{error}</p>}
        <div className="mt-2 flex justify-end gap-3">
          <button type="button" onClick={onClose} disabled={busy} className={cn("rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}>Cancel</button>
          <button type="button" onClick={save} disabled={busy} className={cn("flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-60", FOCUS)}>
            {busy && <LoaderCircle className="size-4 animate-spin" />}
            {mode === "create" ? "Create Department" : "Save Changes"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function TeamDialog({
  department,
  team,
  members,
  onClose,
  onSaved,
}: {
  department: StructureDepartment;
  team?: StructureTeam;
  members: MemberOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(team?.name ?? "");
  const [leadUserId, setLeadUserId] = useState(team?.leadUserId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const save = async () => {
    setAttempted(true);
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await postJson(
        "/api/admin/organizations/structure",
        team
          ? { action: "updateTeam", teamId: team._id, name, leadUserId: leadUserId || null }
          : { action: "createTeam", departmentId: department._id, name, leadUserId: leadUserId || undefined }
      );
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save the team.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={team ? "Edit Team" : `Create Team in ${department.name}`} onClose={onClose} busy={busy}>
      <div className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
          <span>Team Name <span className="text-destructive">*</span></span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className={control} />
          {attempted && !name.trim() && <span className="text-xs font-normal text-destructive">Team name is required.</span>}
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
          <span>Team Lead</span>
          <select value={leadUserId} onChange={(e) => setLeadUserId(e.target.value)} className={control}>
            <option value="">No lead</option>
            {members.map((m) => <option key={m.userId} value={m.userId}>{m.name || m.email}</option>)}
          </select>
        </label>
        {error && <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">{error}</p>}
        <div className="mt-2 flex justify-end gap-3">
          <button type="button" onClick={onClose} disabled={busy} className={cn("rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}>Cancel</button>
          <button type="button" onClick={save} disabled={busy} className={cn("flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-60", FOCUS)}>
            {busy && <LoaderCircle className="size-4 animate-spin" />}
            {team ? "Save Changes" : "Create Team"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export default function DepartmentsTeams() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [orgs, setOrgs] = useState<StructureOrg[] | null>(null);
  const [departments, setDepartments] = useState<StructureDepartment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(searchParams.get("org") ? [searchParams.get("org") as string] : []));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [deptDialog, setDeptDialog] = useState<{ mode: "create" | "edit"; orgId: string } | null>(null);
  const [teamDialog, setTeamDialog] = useState<{ team?: StructureTeam } | null>(null);
  const [reassigning, setReassigning] = useState(false);
  const [newManager, setNewManager] = useState("");
  const [confirm, setConfirm] = useState<{ kind: "department" } | { kind: "team"; team: StructureTeam } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/admin/organizations/structure", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok) throw new Error(data?.error || "Unable to load departments and teams.");
      setOrgs(data.organizations ?? []);
      setDepartments(data.departments ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load departments and teams.");
    }
  }, [router]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const selected = departments.find((d) => d._id === selectedId) ?? null;
  const selectedOrg = orgs?.find((o) => o._id === selected?.organizationId) ?? null;
  const { members, reload: reloadMembers } = useOrgMembers(selected?.organizationId ?? null);
  const memberOptions: MemberOption[] = useMemo(() => (members ?? []).map((m) => ({ userId: m.userId, name: m.name, email: m.email })), [members]);
  const deptMembers = useMemo(() => (members ?? []).filter((m) => m.departmentId === selectedId), [members, selectedId]);
  const visibleOrgs = (orgs ?? []).filter((o) => o.status !== "Archived");
  const archivedSelected = selectedOrg?.status === "Archived";

  const refresh = async () => {
    await load();
    void reloadMembers();
  };

  const saveManager = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      await postJson("/api/admin/organizations/structure", { action: "updateDepartment", departmentId: selected._id, managerUserId: newManager || null });
      setToast({ tone: "success", text: "Department manager updated." });
      setReassigning(false);
      await refresh();
    } catch (e) {
      setToast({ tone: "error", text: e instanceof Error ? e.message : "Unable to update the manager." });
    } finally {
      setBusy(false);
    }
  };

  const runDelete = async () => {
    if (!confirm || !selected) return;
    setBusy(true);
    try {
      if (confirm.kind === "department") {
        await postJson("/api/admin/organizations/structure", { action: "deleteDepartment", departmentId: selected._id });
        setToast({ tone: "success", text: `${selected.name} deleted.` });
        setSelectedId(null);
      } else {
        await postJson("/api/admin/organizations/structure", { action: "deleteTeam", teamId: confirm.team._id });
        setToast({ tone: "success", text: `${confirm.team.name} deleted.` });
      }
      await refresh();
    } catch (e) {
      setToast({ tone: "error", text: e instanceof Error ? e.message : "Unable to delete." });
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  const toggleOrg = (id: string) =>
    setExpanded((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const defaultOrgId = selected?.organizationId ?? searchParams.get("org") ?? visibleOrgs[0]?._id ?? "";
  const btnOutline = cn("flex items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-sm font-semibold text-foreground hover:bg-muted", FOCUS);

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Departments & Teams</h1>
          <p className="mt-1 text-sm text-muted-foreground">Manage organizational structure across all tenants.</p>
        </div>
        <button
          type="button"
          onClick={() => setDeptDialog({ mode: "create", orgId: defaultOrgId })}
          disabled={visibleOrgs.length === 0}
          className={cn("flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-50", FOCUS)}
        >
          <Plus className="size-4" /> Create Department
        </button>
      </div>

      {toast && (
        <div role="status" className={cn("flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium", toast.tone === "success" ? "border-success/30 bg-success/10 text-success" : "border-destructive/30 bg-destructive/10 text-destructive")}>
          {toast.tone === "success" ? <CircleCheck className="size-4 shrink-0" /> : <CircleX className="size-4 shrink-0" />}
          {toast.text}
        </div>
      )}

      {error ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card px-6 py-16 text-center shadow-sm">
          <p className="text-sm text-destructive">{error}</p>
          <button type="button" onClick={load} className={btnOutline}><RefreshCw className="size-3.5" /> Try again</button>
        </div>
      ) : orgs === null ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[320px_1fr]">
          <div className="h-80 animate-pulse rounded-2xl bg-muted/60" />
          <div className="h-80 animate-pulse rounded-2xl bg-muted/60" />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[320px_1fr]">
          <aside className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <p className="mb-3 flex items-center gap-2 text-sm font-bold text-foreground">
              <Earth className="size-4 text-primary" /> Hierarchy
            </p>
            {visibleOrgs.length === 0 ? (
              <p className="px-1 py-6 text-center text-xs text-muted-foreground">
                No organizations yet. <Link href="/admin/organizations/new" className="font-semibold text-primary hover:underline">Create one</Link> first.
              </p>
            ) : (
              <ul className="flex flex-col gap-1">
                {visibleOrgs.map((o) => {
                  const open = expanded.has(o._id);
                  const depts = departments.filter((d) => d.organizationId === o._id);
                  return (
                    <li key={o._id}>
                      <button type="button" onClick={() => toggleOrg(o._id)} aria-expanded={open} className={cn("flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}>
                        {open ? <ChevronDown className="size-3.5 text-muted-foreground" /> : <ChevronRight className="size-3.5 text-muted-foreground" />}
                        <Building2 className="size-4 text-primary" />
                        <span className="min-w-0 flex-1 truncate">{o.name}</span>
                        <span className="text-xs font-normal text-muted-foreground">{depts.length}</span>
                      </button>
                      {open && (
                        <ul className="ml-5 mt-0.5 flex flex-col gap-0.5 border-l border-border pl-2">
                          {depts.length === 0 && <li className="px-2 py-1 text-xs text-muted-foreground">No departments yet</li>}
                          {depts.map((d) => (
                            <li key={d._id}>
                              <button
                                type="button"
                                onClick={() => { setSelectedId(d._id); setReassigning(false); }}
                                className={cn("flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-sm", FOCUS, selectedId === d._id ? "bg-primary/10 font-semibold text-primary" : "text-foreground/80 hover:bg-muted")}
                              >
                                <span className="truncate">{d.name}</span>
                                <span className="shrink-0 text-xs text-muted-foreground">{d.memberCount}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>

          <section className="flex min-w-0 flex-col gap-5">
            {!selected ? (
              <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card px-6 py-16 text-center shadow-sm">
                <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground"><Building2 className="size-5" /></span>
                <p className="text-sm font-semibold text-foreground">{departments.length === 0 ? "No departments yet" : "Select a department"}</p>
                <p className="text-sm text-muted-foreground">
                  {departments.length === 0 ? "Create a department to start structuring an organization." : "Choose a department from the hierarchy to manage its teams and members."}
                </p>
              </div>
            ) : (
              <>
                <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">
                        <Link href={`/admin/organizations/${selected.organizationId}`} className="hover:text-foreground hover:underline">{selectedOrg?.name}</Link>
                        {selectedOrg && selectedOrg.status !== "Active" && <span className="ml-2 inline-block align-middle"><StatusBadge status={selectedOrg.status} /></span>}
                      </p>
                      <h2 className="mt-1 text-xl font-bold text-foreground">{selected.name}</h2>
                      <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                        {selected.managerName ? <>Managed by <span className="font-medium text-foreground">{selected.managerName}</span></> : "No manager assigned"}
                        {!archivedSelected && (
                          <button type="button" onClick={() => { setReassigning((v) => !v); setNewManager(selected.managerUserId ?? ""); }} className={cn("flex items-center gap-1 text-xs font-semibold text-primary hover:underline", FOCUS)}>
                            <UserCog className="size-3.5" /> Change
                          </button>
                        )}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {selected.memberCount} members across {selected.teams.length} teams
                      </p>
                    </div>
                    {!archivedSelected && (
                      <div className="flex shrink-0 gap-2">
                        <button type="button" onClick={() => setDeptDialog({ mode: "edit", orgId: selected.organizationId })} className={btnOutline}>
                          <PenLine className="size-4" /> Edit
                        </button>
                        <button type="button" onClick={() => setConfirm({ kind: "department" })} className={cn("flex items-center gap-1.5 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2 text-sm font-semibold text-destructive hover:bg-destructive/15", FOCUS)}>
                          <Trash2 className="size-4" /> Delete
                        </button>
                      </div>
                    )}
                  </div>
                  {reassigning && (
                    <div className="mt-4 flex flex-col gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4 sm:flex-row sm:items-end">
                      <label className="flex flex-1 flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                        Department Manager
                        <select value={newManager} onChange={(e) => setNewManager(e.target.value)} disabled={!members} className={control}>
                          <option value="">No manager</option>
                          {memberOptions.map((m) => <option key={m.userId} value={m.userId}>{m.name || m.email}</option>)}
                        </select>
                      </label>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setReassigning(false)} disabled={busy} className={btnOutline}>Cancel</button>
                        <button type="button" onClick={saveManager} disabled={busy} className={cn("flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60", FOCUS)}>
                          {busy && <LoaderCircle className="size-4 animate-spin" />} Save
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <h3 className="text-sm font-bold text-foreground">Teams ({selected.teams.length})</h3>
                    {!archivedSelected && (
                      <button type="button" onClick={() => setTeamDialog({})} className={cn("flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline", FOCUS)}>
                        <Plus className="size-3.5" /> Add Team
                      </button>
                    )}
                  </div>
                  {selected.teams.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-border py-8 text-center text-sm text-muted-foreground">No teams in this department yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[480px] text-left text-sm">
                        <thead>
                          <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                            <th className="py-2 pr-3">Team</th>
                            <th className="py-2 pr-3">Lead</th>
                            <th className="py-2 pr-3">Members</th>
                            <th className="py-2 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {selected.teams.map((t) => (
                            <tr key={t._id}>
                              <td className="py-2.5 pr-3 font-medium text-foreground">{t.name}</td>
                              <td className="py-2.5 pr-3 text-foreground/80">{t.leadName ?? "—"}</td>
                              <td className="py-2.5 pr-3 text-foreground/80"><span className="flex items-center gap-1.5"><Users className="size-3.5 text-muted-foreground" />{t.memberCount}</span></td>
                              <td className="py-2.5">
                                {!archivedSelected && (
                                  <div className="flex justify-end gap-1">
                                    <button type="button" onClick={() => setTeamDialog({ team: t })} aria-label={`Edit ${t.name}`} className={cn("flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground", FOCUS)}><PenLine className="size-4" /></button>
                                    <button type="button" onClick={() => setConfirm({ kind: "team", team: t })} aria-label={`Delete ${t.name}`} className={cn("flex size-8 items-center justify-center rounded-lg text-destructive hover:bg-destructive/10", FOCUS)}><Trash2 className="size-4" /></button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <h3 className="text-sm font-bold text-foreground">Department Members ({deptMembers.length})</h3>
                    <Link href={`/admin/organizations/${selected.organizationId}`} className="text-xs font-semibold text-primary hover:underline">Assign members</Link>
                  </div>
                  {!members ? (
                    <div className="h-20 animate-pulse rounded-xl bg-muted/60" />
                  ) : deptMembers.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-border py-8 text-center text-sm text-muted-foreground">No members assigned to this department.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[480px] text-left text-sm">
                        <thead>
                          <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                            <th className="py-2 pr-3">Name</th>
                            <th className="py-2 pr-3">Role</th>
                            <th className="py-2">Team</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {deptMembers.map((m) => (
                            <tr key={m.memberId}>
                              <td className="py-2.5 pr-3">
                                <Link href={`/admin/users/${m.routeId}`} className="font-medium text-foreground hover:text-primary">{m.name || "Unnamed user"}</Link>
                                <p className="text-xs text-muted-foreground">{m.email}</p>
                              </td>
                              <td className="py-2.5 pr-3 text-foreground/80">{m.position ?? m.role}</td>
                              <td className="py-2.5 text-foreground/80">{m.teamName ?? "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {deptDialog && orgs && (
        <DepartmentDialog
          mode={deptDialog.mode}
          orgs={orgs}
          initialOrgId={deptDialog.orgId}
          department={deptDialog.mode === "edit" ? (selected ?? undefined) : undefined}
          onClose={() => setDeptDialog(null)}
          onSaved={async (id, orgId) => {
            setToast({ tone: "success", text: deptDialog.mode === "create" ? "Department created." : "Department updated." });
            setDeptDialog(null);
            setExpanded((p) => new Set(p).add(orgId));
            setSelectedId(id);
            await refresh();
          }}
        />
      )}
      {teamDialog && selected && (
        <TeamDialog
          department={selected}
          team={teamDialog.team}
          members={memberOptions}
          onClose={() => setTeamDialog(null)}
          onSaved={async () => {
            setToast({ tone: "success", text: teamDialog.team ? "Team updated." : "Team created." });
            setTeamDialog(null);
            await refresh();
          }}
        />
      )}
      {confirm && selected && (
        <ConfirmDialog
          title={confirm.kind === "department" ? "Delete this department?" : "Delete this team?"}
          description={
            confirm.kind === "department" ? (
              <span><span className="font-medium text-foreground">{selected.name}</span> and its {selected.teams.length} teams will be removed. Members stay in the organization and will need to be reassigned.</span>
            ) : (
              <span><span className="font-medium text-foreground">{confirm.team.name}</span> will be removed. Its members stay in {selected.name} without a team.</span>
            )
          }
          tone="destructive"
          confirmLabel={confirm.kind === "department" ? "Delete department" : "Delete team"}
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={runDelete}
        />
      )}
    </div>
  );
}
