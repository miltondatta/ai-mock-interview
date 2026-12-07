"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

// Shared client types/helpers for the Roles & Permissions screens (M6).
// Permission checks shown in the UI are hints only - every action is
// authorised again on the server (convex/adminRbac.ts).

export type RoleScope = "platform" | "organization";

export type RoleRow = {
  key: string;
  name: string;
  description: string;
  scope: RoleScope;
  organizationId: string | null;
  organizationName: string | null;
  permissions: string[];
  status: "Active" | "Inactive";
  kind: "System" | "Custom";
  assignable: boolean;
  holderNote: string | null;
  assignedUsers: number | null;
  createdAt: number | null;
  updatedAt: number | null;
  createdBy: string | null;
  updatedBy: string | null;
};

export type RbacOrganization = { _id: string; name: string; status: string };

export type RbacOverview = {
  viewer: { label: string; roleKeys: string[]; permissions: string[] };
  roles: RoleRow[];
  organizations: RbacOrganization[];
};

export const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export function scopeLabel(scope: RoleScope) {
  return scope === "platform" ? "Platform" : "Organization";
}

// Where a role applies, e.g. "VivaLoops Platform", "ABC Ltd." or the
// organization template label.
export function roleContext(role: Pick<RoleRow, "scope" | "organizationName" | "organizationId">) {
  if (role.scope === "platform") return "VivaLoops Platform";
  return role.organizationId ? role.organizationName ?? "Unknown organization" : "All organizations (template)";
}

export async function postJson(url: string, body: unknown, method = "POST") {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

// Loads /api/admin/roles (roles, organizations, viewer permissions).
export function useRbacOverview() {
  const router = useRouter();
  const [data, setData] = useState<RbacOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/roles", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok) throw new Error(json?.error || "Unable to load roles.");
      setData(json as RbacOverview);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load roles.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    // Initial load (client-side so the loading and error states apply).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
  }, [reload]);

  return { data, loading, error, reload };
}
