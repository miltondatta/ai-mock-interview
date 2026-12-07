"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronRight, CircleCheck, CircleX, Lock, PenLine, ShieldCheck, UsersRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { PERMISSION_ACTIONS, PERMISSION_MODULES, getPermission } from "@/convex/rbacCatalog";
import type { RoleScope } from "./rbacClient";

// Role badges from the approved MagicPath designs (RoleBadges.tsx in
// "steadily-city-1031") plus the shared toast and permission chip picker
// ("crisp-breeze-4468").

export function ScopeBadge({ scope }: { scope: RoleScope }) {
  const platform = scope === "platform";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold",
        platform ? "bg-foreground text-background" : "bg-primary/10 text-primary"
      )}
    >
      {platform ? <ShieldCheck className="size-3" /> : <UsersRound className="size-3" />}
      {platform ? "Platform" : "Organization"}
    </span>
  );
}

export function KindBadge({ kind }: { kind: "System" | "Custom" }) {
  const system = kind === "System";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold",
        system ? "bg-muted text-muted-foreground" : "bg-success/15 text-success"
      )}
    >
      {system ? <Lock className="size-3" /> : <PenLine className="size-3" />}
      {kind}
    </span>
  );
}

export type Toast = { tone: "success" | "error"; text: string };

export function ToastBanner({ toast }: { toast: Toast | null }) {
  if (!toast) return null;
  return (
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
  );
}

const CARD_FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card";

const ACTION_LABEL = new Map(PERMISSION_ACTIONS.map((a) => [a.id, a.label]));

// Permission chips grouped by module -> category. Only actions that exist
// for a category are shown. Platform-only permissions are locked for
// organization roles; permissions the viewer doesn't hold can't be granted.
export function PermissionChipsPicker({
  scope,
  selected,
  onChange,
  grantable,
  readOnly = false,
}: {
  scope: RoleScope;
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
  grantable: Set<string>;
  readOnly?: boolean;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const toggleModule = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allowed = (id: string) => {
    const p = getPermission(id);
    return !!p && !readOnly && grantable.has(id) && !(p.platformOnly && scope === "organization");
  };
  const toggle = (id: string) => {
    if (!allowed(id)) return;
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-3">
      {PERMISSION_MODULES.map((m) => {
        const open = !collapsed.has(m.id);
        return (
          <div key={m.id} className="rounded-xl border border-border">
            <button
              type="button"
              onClick={() => toggleModule(m.id)}
              aria-expanded={open}
              className={cn("flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-bold text-foreground", CARD_FOCUS)}
            >
              {open ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />}
              {m.label}
            </button>
            {open && (
              <div className="flex flex-col divide-y divide-border border-t border-border">
                {m.categories.map((c) => {
                  const locked = scope === "organization" && c.permissions.every((p) => p.platformOnly);
                  const usable = c.permissions.filter((p) => allowed(p.id));
                  const allOn = usable.length > 0 && usable.every((p) => selected.has(p.id));
                  return (
                    <div key={c.id} className={cn("flex flex-col gap-2 px-4 py-3", locked && "opacity-50")}>
                      <div className="flex items-center justify-between gap-3">
                        <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground" title={c.description}>
                          {locked && <Lock className="size-3.5 text-muted-foreground" />}
                          {c.name}
                        </span>
                        {!readOnly && (
                          <button
                            type="button"
                            disabled={usable.length === 0}
                            onClick={() => {
                              const next = new Set(selected);
                              usable.forEach((p) => (allOn ? next.delete(p.id) : next.add(p.id)));
                              onChange(next);
                            }}
                            className={cn(
                              "text-xs font-semibold text-primary hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline",
                              CARD_FOCUS
                            )}
                          >
                            {allOn ? "Clear" : "Select all"}
                          </button>
                        )}
                      </div>
                      {locked ? (
                        <p className="text-xs text-muted-foreground">
                          Platform-only category — organization roles cannot be granted this permission.
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {c.permissions.map((p) => {
                            const on = selected.has(p.id);
                            const can = allowed(p.id);
                            const reason = p.platformOnly && scope === "organization"
                              ? "Platform-only permission"
                              : !grantable.has(p.id)
                                ? "You can't grant a permission you don't hold"
                                : p.description;
                            return (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => toggle(p.id)}
                                disabled={!can}
                                aria-pressed={on}
                                title={`${p.id} — ${reason}`}
                                className={cn(
                                  "flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors disabled:cursor-not-allowed",
                                  CARD_FOCUS,
                                  on
                                    ? "border-primary bg-primary/10 text-primary"
                                    : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground",
                                  !can && !on && "opacity-50"
                                )}
                              >
                                {p.platformOnly && scope === "organization" && <Lock className="size-3" />}
                                {ACTION_LABEL.get(p.action)}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Granted permissions grouped by category ("Effective Permissions" panel in
// the Role Assignment design).
export function EffectivePermissions({ title, permissions }: { title: string; permissions: string[] }) {
  const set = new Set(permissions);
  const rows = PERMISSION_MODULES.flatMap((m) => m.categories)
    .map((c) => ({ c, granted: c.permissions.filter((p) => set.has(p.id)) }))
    .filter((r) => r.granted.length > 0);
  return (
    <div className="rounded-xl border border-border bg-muted/30 p-4">
      <p className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-muted-foreground">
        <ShieldCheck className="size-3.5" /> Effective Permissions — {title}
      </p>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No admin permissions are granted by this role.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {rows.map(({ c, granted }) => (
            <div key={c.id} className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="w-36 shrink-0 font-semibold text-foreground">{c.name}</span>
              {granted.map((p) => (
                <span key={p.id} title={p.id} className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">
                  {ACTION_LABEL.get(p.action)}
                </span>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
