"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  CircleX,
  GitCompareArrows,
  Lock,
  PenLine,
  RefreshCw,
  Square,
  TriangleAlert,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { PERMISSION_ACTIONS, PERMISSION_MODULES, getPermission, summarizePermissions } from "@/convex/rbacCatalog";
import ConfirmDialog from "../ConfirmDialog";
import { KindBadge, ScopeBadge, ToastBanner, type Toast } from "./RoleBadges";
import { FOCUS, postJson, roleContext, useRbacOverview } from "./rbacClient";

// Permission Matrix - approved MagicPath design "freshly-light-1751".
// Rows are permission categories grouped by module; columns are actions.
// A cell exists only where the action is real for that category ("—"
// otherwise). System roles are shown read-only.

const CARD_FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card";

function sameSet(a: Set<string>, b: readonly string[]) {
  return a.size === b.length && b.every((x) => a.has(x));
}

export default function PermissionMatrix() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data, loading, error, reload } = useRbacOverview();
  const [roleKey, setRoleKey] = useState<string>(searchParams.get("role") ?? "");
  const [grants, setGrants] = useState<Set<string>>(() => new Set());
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [compareKey, setCompareKey] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);

  const roles = useMemo(() => data?.roles ?? [], [data]);
  const role = roles.find((r) => r.key === roleKey) ?? roles.find((r) => r.kind === "Custom") ?? roles[0] ?? null;
  const compare = roles.find((r) => r.key === compareKey) ?? null;
  const compareSet = useMemo(() => new Set(compare?.permissions ?? []), [compare]);
  const grantable = useMemo(() => new Set(data?.viewer.permissions ?? []), [data]);
  const readOnly = !role || role.kind === "System" || !grantable.has("roles.update");
  const orgScoped = role?.scope === "organization";

  useEffect(() => {
    // Load the selected role's saved permissions when it changes / reloads.
    if (!role || loadedFor === `${role.key}:${role.updatedAt}`) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setGrants(new Set(role.permissions));
    setLoadedFor(`${role.key}:${role.updatedAt}`);
  }, [role, loadedFor]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const selectRole = (key: string) => {
    setRoleKey(key);
    setLoadedFor(null);
    if (compareKey === key) setCompareKey("");
    router.replace(`/admin/roles/permissions?role=${encodeURIComponent(key)}`, { scroll: false });
  };

  const editable = (id: string) => {
    const p = getPermission(id);
    return !!p && !readOnly && grantable.has(id) && !(p.platformOnly && orgScoped);
  };
  const toggle = (id: string) => {
    if (!editable(id)) return;
    setGrants((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const toggleRow = (ids: string[]) => {
    const usable = ids.filter(editable);
    if (usable.length === 0) return;
    const allOn = usable.every((id) => grants.has(id));
    setGrants((prev) => {
      const next = new Set(prev);
      usable.forEach((id) => (allOn ? next.delete(id) : next.add(id)));
      return next;
    });
  };
  const selectAll = () =>
    setGrants((prev) => {
      const next = new Set(prev);
      PERMISSION_MODULES.forEach((m) => m.categories.forEach((c) => c.permissions.forEach((p) => editable(p.id) && next.add(p.id))));
      return next;
    });
  const deselectAll = () => setGrants((prev) => new Set([...prev].filter((id) => !editable(id))));

  const summary = summarizePermissions([...grants]);
  const dirty = !!role && !sameSet(grants, role.permissions);

  const save = async () => {
    if (!role) return;
    setBusy(true);
    try {
      const { res, data: json } = await postJson(
        `/api/admin/roles/${encodeURIComponent(role.key)}`,
        { action: "permissions", permissions: [...grants] },
        "PATCH"
      );
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok) throw new Error(json?.error || "Unable to save permissions.");
      setToast({ tone: "success", text: `Permissions saved for ${role.name}.` });
      await reload();
    } catch (e) {
      setToast({ tone: "error", text: e instanceof Error ? e.message : "Unable to save permissions." });
    } finally {
      setBusy(false);
      setConfirmOpen(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="mx-auto flex max-w-7xl flex-col gap-4" aria-busy="true">
        <div className="h-8 w-56 animate-pulse rounded-lg bg-muted/60" />
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="h-48 animate-pulse rounded-2xl bg-muted/60" />
        ))}
      </div>
    );
  }
  if (error || !data || !role) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-2xl border border-border bg-card p-8 text-center shadow-sm">
        <span className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <CircleX className="size-5" />
        </span>
        <p className="text-sm font-semibold text-foreground">Couldn&apos;t load the permission matrix</p>
        <p className="text-sm text-muted-foreground">{error ?? "No roles found."}</p>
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

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Permission Matrix</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {summary.permissions} permissions granted across {summary.categories} categories.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={role.key}
            onChange={(e) => selectRole(e.target.value)}
            aria-label="Role"
            className={cn("rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm font-medium text-foreground", FOCUS)}
          >
            {roles.map((r) => (
              <option key={r.key} value={r.key}>
                {r.name}
                {r.scope === "organization" && r.organizationId ? ` — ${r.organizationName}` : ""}
                {r.status === "Inactive" ? " (inactive)" : ""}
              </option>
            ))}
          </select>
          <ScopeBadge scope={role.scope} />
          <KindBadge kind={role.kind} />
        </div>
      </div>

      <div className="flex flex-col gap-1 rounded-xl border border-border bg-card px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
        <p className="text-foreground/80">
          <span className="font-semibold text-foreground">{role.name}</span> · {roleContext(role)} ·{" "}
          {role.assignedUsers ?? role.holderNote} {role.assignedUsers !== null && `assigned user${role.assignedUsers === 1 ? "" : "s"}`}
          {role.status === "Inactive" && <span className="ml-2 text-xs font-semibold text-muted-foreground">(inactive — grants nothing)</span>}
        </p>
        {role.kind === "Custom" && grantable.has("roles.update") && (
          <Link
            href={`/admin/roles/${encodeURIComponent(role.key)}/edit`}
            className={cn("flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline", FOCUS)}
          >
            <PenLine className="size-3.5" /> Edit role details
          </Link>
        )}
      </div>

      <ToastBanner toast={toast} />

      {role.kind === "System" && (
        <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/50 px-4 py-2.5 text-xs text-muted-foreground">
          <Lock className="size-3.5 shrink-0" /> {role.name} is a protected system role: its permissions are defined by VivaLoops and
          can&apos;t be edited. Duplicate it from the Role Directory to create an editable custom role.
        </div>
      )}
      {orgScoped && (
        <div className="flex items-center gap-2 rounded-xl border border-warning/30 bg-warning/10 px-4 py-2.5 text-xs text-warning-foreground">
          <TriangleAlert className="size-3.5 shrink-0" /> This role is Organization-scoped: platform-only permissions are locked below and
          cannot be granted, per security policy.
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={selectAll}
          disabled={readOnly}
          className={cn(
            "flex items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50",
            FOCUS
          )}
        >
          <CheckCheck className="size-3.5" /> Select All
        </button>
        <button
          type="button"
          onClick={deselectAll}
          disabled={readOnly}
          className={cn(
            "flex items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50",
            FOCUS
          )}
        >
          <Square className="size-3.5" /> Deselect All
        </button>
        <div className="ml-auto flex items-center gap-2">
          <GitCompareArrows className="size-4 text-muted-foreground" />
          <select
            value={compareKey}
            onChange={(e) => setCompareKey(e.target.value)}
            aria-label="Compare with role"
            className={cn("rounded-xl border border-border bg-card px-3 py-2 text-xs font-medium text-foreground", FOCUS)}
          >
            <option value="">Compare with role…</option>
            {roles
              .filter((r) => r.key !== role.key)
              .map((r) => (
                <option key={r.key} value={r.key}>
                  {r.name}
                  {r.scope === "organization" && r.organizationId ? ` — ${r.organizationName}` : ""}
                </option>
              ))}
          </select>
          {compare && (
            <button
              type="button"
              onClick={() => setCompareKey("")}
              aria-label="Clear comparison"
              className={cn("flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted", FOCUS)}
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      </div>

      {compare && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-full border-2 border-chart-2" /> Also granted to{" "}
            <span className="font-semibold text-foreground">{compare.name}</span>
          </span>
        </div>
      )}

      <div className="flex flex-col gap-4">
        {PERMISSION_MODULES.map((m) => {
          const open = !collapsed.has(m.id);
          return (
            <div key={m.id} className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
              <button
                type="button"
                onClick={() =>
                  setCollapsed((prev) => {
                    const next = new Set(prev);
                    if (next.has(m.id)) next.delete(m.id);
                    else next.add(m.id);
                    return next;
                  })
                }
                aria-expanded={open}
                className={cn("flex w-full items-center gap-2 px-5 py-3.5 text-left text-sm font-bold text-foreground", CARD_FOCUS)}
              >
                {open ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />}
                {m.label}
              </button>
              {open && (
                <div className="overflow-x-auto border-t border-border">
                  <table className="w-full min-w-[860px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                        <th className="px-4 py-2.5">Category</th>
                        {PERMISSION_ACTIONS.map((a) => (
                          <th key={a.id} className="px-2 py-2.5 text-center">
                            {a.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {m.categories.map((c) => {
                        const locked = orgScoped && c.permissions.every((p) => p.platformOnly);
                        return (
                          <tr key={c.id} className={locked ? "opacity-50" : undefined}>
                            <td className="px-4 py-2.5">
                              <button
                                type="button"
                                onClick={() => toggleRow(c.permissions.map((p) => p.id))}
                                disabled={readOnly || locked}
                                title={c.description}
                                className={cn(
                                  "flex items-center gap-1.5 text-left text-sm font-medium text-foreground disabled:cursor-not-allowed",
                                  CARD_FOCUS
                                )}
                              >
                                {locked && <Lock className="size-3.5 text-muted-foreground" />}
                                {c.name}
                              </button>
                            </td>
                            {PERMISSION_ACTIONS.map((a) => {
                              const p = c.permissions.find((x) => x.action === a.id);
                              if (!p) {
                                return (
                                  <td key={a.id} className="px-2 py-2.5 text-center text-xs text-muted-foreground/50" aria-label="Not applicable">
                                    —
                                  </td>
                                );
                              }
                              const on = grants.has(p.id);
                              const also = compareSet.has(p.id);
                              const platformLocked = p.platformOnly && orgScoped;
                              return (
                                <td key={a.id} className="px-2 py-2.5 text-center">
                                  <button
                                    type="button"
                                    disabled={!editable(p.id)}
                                    onClick={() => toggle(p.id)}
                                    aria-pressed={on}
                                    aria-label={`${c.name} - ${a.label}`}
                                    title={`${p.id} — ${platformLocked ? "Platform-only permission" : p.description}`}
                                    className={cn(
                                      "relative mx-auto flex size-6 items-center justify-center rounded-md border transition-colors disabled:cursor-not-allowed",
                                      CARD_FOCUS,
                                      on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:border-primary/50",
                                      also && "ring-2 ring-chart-2 ring-offset-1 ring-offset-card",
                                      platformLocked && !on && "bg-muted"
                                    )}
                                  >
                                    {on ? <Check className="size-3.5" /> : platformLocked ? <Lock className="size-3 text-muted-foreground" /> : null}
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {!readOnly && (
        <div className="flex items-center justify-end gap-3">
          {dirty && (
            <button
              type="button"
              onClick={() => setGrants(new Set(role.permissions))}
              className={cn("rounded-xl border border-border bg-card px-5 py-2.5 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}
            >
              Discard changes
            </button>
          )}
          <button
            type="button"
            disabled={!dirty || summary.permissions === 0}
            title={summary.permissions === 0 ? "A role needs at least one permission" : undefined}
            onClick={() => setConfirmOpen(true)}
            className={cn(
              "rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50",
              FOCUS
            )}
          >
            Save Permissions
          </button>
        </div>
      )}

      {confirmOpen && (
        <ConfirmDialog
          title="Save permission changes?"
          description={
            <span>
              This updates <span className="font-medium text-foreground">{role.name}</span> to {summary.permissions} granted permissions
              across {summary.categories} categories.
              {role.assignedUsers ? ` All ${role.assignedUsers} user${role.assignedUsers === 1 ? "" : "s"} with this role are affected immediately.` : ""}
            </span>
          }
          confirmLabel="Save permissions"
          busy={busy}
          onCancel={() => setConfirmOpen(false)}
          onConfirm={save}
        />
      )}
    </div>
  );
}
