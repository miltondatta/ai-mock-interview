"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, CircleCheck, CircleX, Lock, RefreshCw, ShieldCheck, UsersRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { isPlatformOnlyPermission, summarizePermissions } from "@/convex/rbacCatalog";
import ConfirmDialog from "../ConfirmDialog";
import { PermissionChipsPicker } from "./RoleBadges";
import { FOCUS, postJson, useRbacOverview, type RoleScope } from "./rbacClient";

// Create / Edit Role - approved MagicPath design "crisp-breeze-4468".
// Custom roles only: system roles are read-only. Scope and organization are
// fixed after creation so existing assignments always stay valid.

const CARD_FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card";
const TEMPLATE = ""; // organization association value for "All Organizations (Template)"

type FieldErrors = Partial<Record<"name" | "description" | "scope" | "organizationId" | "permissions" | "status", string>>;

export default function RoleForm({ mode, roleKey, fromKey }: { mode: "create" | "edit"; roleKey?: string; fromKey?: string }) {
  const router = useRouter();
  const { data, loading, error, reload } = useRbacOverview();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [scope, setScope] = useState<RoleScope>("organization");
  const [organizationId, setOrganizationId] = useState<string>(TEMPLATE);
  const [status, setStatus] = useState<"Active" | "Inactive">("Active");
  const [permissions, setPermissions] = useState<Set<string>>(() => new Set());
  const [initialised, setInitialised] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [serverErrors, setServerErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<{ affectedUsers?: number } | null>(null);

  const existing = useMemo(
    () => (roleKey ? data?.roles.find((r) => r.key === roleKey) ?? null : null),
    [data, roleKey]
  );
  const source = useMemo(() => (fromKey ? data?.roles.find((r) => r.key === fromKey) ?? null : null), [data, fromKey]);
  const grantable = useMemo(() => new Set(data?.viewer.permissions ?? []), [data]);

  const resetFromData = () => {
    if (!data) return;
    const base = mode === "edit" ? existing : source;
    if (base) {
      setName(mode === "edit" ? base.name : `${base.name} (Copy)`.slice(0, 80));
      setDescription(base.description);
      setScope(base.scope);
      setOrganizationId(base.organizationId ?? TEMPLATE);
      setStatus(mode === "edit" ? base.status : "Active");
      setPermissions(new Set(base.permissions));
    } else {
      setName("");
      setDescription("");
      setScope("organization");
      setOrganizationId(TEMPLATE);
      setStatus("Active");
      setPermissions(new Set());
    }
    setSubmitAttempted(false);
    setServerErrors({});
    setFormError(null);
  };

  useEffect(() => {
    if (!data || initialised) return;
    // Populate the form once the roles have loaded.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    resetFromData();
    setInitialised(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, initialised]);

  const changeScope = (next: RoleScope) => {
    if (mode === "edit") return;
    setScope(next);
    // Organization roles can never hold platform-only permissions.
    if (next === "organization") setPermissions((prev) => new Set([...prev].filter((p) => !isPlatformOnlyPermission(p))));
  };

  const permList = [...permissions];
  const summary = summarizePermissions(permList);
  const orgName = data?.organizations.find((o) => o._id === organizationId)?.name;
  const errors: FieldErrors = {
    name: name.trim() ? undefined : "Role name is required.",
    description: description.trim() ? undefined : "Role description is required.",
    permissions: summary.permissions === 0 ? "Assign at least one permission." : undefined,
  };
  const hasErrors = Object.values(errors).some(Boolean);
  const shown = (k: keyof FieldErrors) => (submitAttempted ? errors[k] : undefined) ?? serverErrors[k];

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitAttempted(true);
    if (!hasErrors) setConfirmOpen(true);
  };

  const save = async () => {
    setBusy(true);
    setFormError(null);
    setServerErrors({});
    try {
      const payload = { name, description, permissions: permList, status };
      const { res, data: json } =
        mode === "create"
          ? await postJson("/api/admin/roles", {
              ...payload,
              scope,
              organizationId: scope === "organization" ? organizationId || undefined : undefined,
            })
          : await postJson(`/api/admin/roles/${encodeURIComponent(roleKey ?? "")}`, { action: "update", ...payload }, "PATCH");
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok) {
        if (json?.fieldErrors) setServerErrors(json.fieldErrors);
        throw new Error(json?.error || "Unable to save the role.");
      }
      setSaved({ affectedUsers: json?.affectedUsers });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Unable to save the role.");
    } finally {
      setBusy(false);
      setConfirmOpen(false);
    }
  };

  const title = mode === "create" ? "Create Role" : "Edit Role";
  const input = (bad?: string) =>
    cn("rounded-xl border bg-card px-3.5 py-2.5 text-sm text-foreground disabled:opacity-60", bad ? "border-destructive" : "border-border", FOCUS);

  if (loading && !data) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-4" aria-busy="true">
        <div className="h-8 w-48 animate-pulse rounded-lg bg-muted/60" />
        <div className="h-64 animate-pulse rounded-2xl bg-muted/60" />
        <div className="h-96 animate-pulse rounded-2xl bg-muted/60" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-2xl border border-border bg-card p-8 text-center shadow-sm">
        <span className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <CircleX className="size-5" />
        </span>
        <p className="text-sm font-semibold text-foreground">Couldn&apos;t load roles</p>
        <p className="text-sm text-muted-foreground">{error}</p>
        <button
          type="button"
          onClick={reload}
          className={cn("flex items-center gap-1.5 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold hover:bg-muted", FOCUS)}
        >
          <RefreshCw className="size-3.5" /> Try again
        </button>
      </div>
    );
  }

  if (mode === "edit" && (!existing || existing.kind === "System")) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-2xl border border-border bg-card p-8 text-center shadow-sm">
        <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Lock className="size-5" />
        </span>
        <p className="text-sm font-semibold text-foreground">{existing ? `${existing.name} is a system role` : "Role not found"}</p>
        <p className="text-sm text-muted-foreground">
          {existing
            ? "System roles are defined by VivaLoops and are read-only. Duplicate it to create an editable custom role."
            : "This role may have been deleted."}
        </p>
        <div className="mt-2 flex gap-2">
          <Link href="/admin/roles" className={cn("rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold hover:bg-muted", FOCUS)}>
            Back to roles
          </Link>
          {existing && (
            <Link
              href={`/admin/roles/new?from=${encodeURIComponent(existing.key)}`}
              className={cn("rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90", FOCUS)}
            >
              Duplicate role
            </Link>
          )}
        </div>
      </div>
    );
  }

  if (saved) {
    return (
      <div className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-2xl border border-border bg-card p-8 text-center shadow-sm">
          <span className="flex size-14 items-center justify-center rounded-full bg-success/15 text-success">
            <CircleCheck className="size-7" />
          </span>
          <h2 className="text-lg font-bold text-foreground">{mode === "create" ? "Role created" : "Role updated"}</h2>
          <p className="text-sm text-muted-foreground">
            <span className="font-semibold text-foreground">{name.trim()}</span> has {summary.permissions} permission
            {summary.permissions === 1 ? "" : "s"} in {summary.categories} {summary.categories === 1 ? "category" : "categories"}.
            {mode === "edit" && saved.affectedUsers ? ` ${saved.affectedUsers} assigned user${saved.affectedUsers === 1 ? " is" : "s are"} affected.` : ""}
          </p>
          <button
            type="button"
            onClick={() => {
              router.push("/admin/roles");
              router.refresh();
            }}
            className={cn("mt-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90", FOCUS)}
          >
            Done
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">{title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">Custom roles only — system roles are read-only elsewhere.</p>
        </div>
        <Link
          href="/admin/roles"
          className={cn("flex shrink-0 items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted", FOCUS)}
        >
          <ArrowLeft className="size-3.5" /> Role Directory
        </Link>
      </div>

      {formError && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm font-medium text-destructive">
          <CircleX className="size-4 shrink-0" /> {formError}
        </div>
      )}

      <form onSubmit={submit} noValidate className="flex flex-col gap-6">
        <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
          <h2 className="mb-4 text-sm font-bold text-foreground">Role Information</h2>
          <div className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
              <span>
                Role Name <span className="text-destructive">*</span>
              </span>
              <input
                value={name}
                maxLength={80}
                onChange={(e) => {
                  setName(e.target.value);
                  setServerErrors((s) => ({ ...s, name: undefined }));
                }}
                className={input(shown("name"))}
                placeholder="e.g. Regional Recruiter Lead"
              />
              {shown("name") && <span className="text-xs font-normal text-destructive">{shown("name")}</span>}
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
              <span>
                Role Description <span className="text-destructive">*</span>
              </span>
              <textarea
                value={description}
                maxLength={500}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                className={input(shown("description"))}
                placeholder="Describe what this role is for and who should have it."
              />
              {shown("description") && <span className="text-xs font-normal text-destructive">{shown("description")}</span>}
            </label>
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-foreground">
                Role Scope <span className="text-destructive">*</span>
              </span>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => changeScope("platform")}
                  disabled={mode === "edit"}
                  aria-pressed={scope === "platform"}
                  className={cn(
                    "flex items-start gap-3 rounded-xl border p-4 text-left transition-colors disabled:cursor-not-allowed",
                    CARD_FOCUS,
                    scope === "platform" ? "border-foreground bg-foreground/5" : "border-border hover:border-foreground/40",
                    mode === "edit" && scope !== "platform" && "opacity-50"
                  )}
                >
                  <ShieldCheck className="mt-0.5 size-4 shrink-0 text-foreground" />
                  <span>
                    <span className="block text-sm font-semibold text-foreground">Platform</span>
                    <span className="block text-xs text-muted-foreground">Cross-tenant access across the whole VivaLoops platform.</span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => changeScope("organization")}
                  disabled={mode === "edit"}
                  aria-pressed={scope === "organization"}
                  className={cn(
                    "flex items-start gap-3 rounded-xl border p-4 text-left transition-colors disabled:cursor-not-allowed",
                    CARD_FOCUS,
                    scope === "organization" ? "border-primary bg-primary/5" : "border-border hover:border-primary/40",
                    mode === "edit" && scope !== "organization" && "opacity-50"
                  )}
                >
                  <UsersRound className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span>
                    <span className="block text-sm font-semibold text-foreground">Organization</span>
                    <span className="block text-xs text-muted-foreground">Scoped to a single organization&apos;s own data and members.</span>
                  </span>
                </button>
              </div>
              {mode === "edit" && (
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Lock className="size-3" /> Scope and organization can&apos;t be changed after creation, so existing assignments stay valid.
                </span>
              )}
            </div>
            {scope === "organization" && (
              <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
                <span>
                  Organization Association <span className="text-destructive">*</span>
                </span>
                <select
                  value={organizationId}
                  disabled={mode === "edit"}
                  onChange={(e) => setOrganizationId(e.target.value)}
                  className={input(shown("organizationId"))}
                >
                  <option value={TEMPLATE}>All Organizations (Template)</option>
                  {data.organizations.map((o) => (
                    <option key={o._id} value={o._id} disabled={o.status !== "Active" && o._id !== organizationId}>
                      {o.name}
                      {o.status !== "Active" ? ` (${o.status})` : ""}
                    </option>
                  ))}
                  {mode === "edit" && organizationId && !orgName && <option value={organizationId}>{existing?.organizationName ?? "Unknown organization"}</option>}
                </select>
                <span className="text-xs font-normal text-muted-foreground">
                  A template can be assigned in any organization; a bound role only in the selected organization.
                </span>
                {shown("organizationId") && <span className="text-xs font-normal text-destructive">{shown("organizationId")}</span>}
              </label>
            )}
            <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
              Status
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as "Active" | "Inactive")}
                disabled={!grantable.has("roles.manage")}
                className={input(shown("status"))}
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive — grants nothing until activated</option>
              </select>
            </label>
          </div>
        </section>

        <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-bold text-foreground">Permission Assignment</h2>
            <span className="text-xs text-muted-foreground">
              {summary.permissions} permissions · {summary.categories} categories granted
            </span>
          </div>
          {shown("permissions") && <p className="mb-3 text-xs font-medium text-destructive">{shown("permissions")}</p>}
          <PermissionChipsPicker scope={scope} selected={permissions} onChange={setPermissions} grantable={grantable} />
        </section>

        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={resetFromData}
            className={cn("rounded-xl border border-border bg-card px-5 py-2.5 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}
          >
            Reset
          </button>
          <button
            type="submit"
            className={cn("rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90", FOCUS)}
          >
            {mode === "create" ? "Create Role" : "Save Changes"}
          </button>
        </div>
      </form>

      {confirmOpen && (
        <ConfirmDialog
          title={mode === "create" ? "Create this role?" : "Save changes to this role?"}
          description={
            <span>
              {mode === "create" ? "This will add" : "This will update"} <span className="font-medium text-foreground">{name.trim()}</span> (
              {scope === "platform" ? "Platform" : orgName ?? "all organizations"} scope) with {summary.permissions} permissions in{" "}
              {summary.categories} categories.
              {mode === "edit" && existing?.assignedUsers
                ? ` All ${existing.assignedUsers} user${existing.assignedUsers === 1 ? "" : "s"} with this role are affected immediately.`
                : ""}
            </span>
          }
          confirmLabel={mode === "create" ? "Create role" : "Save changes"}
          busy={busy}
          onCancel={() => setConfirmOpen(false)}
          onConfirm={save}
        />
      )}
    </div>
  );
}
