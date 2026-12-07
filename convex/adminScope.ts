import { ConvexError } from "convex/values";
import type { AdminPrincipal } from "./adminRbac";
import { principalHas } from "./adminRbac";

// Tenant scope for organization-capable permissions (M9).
// - all: the principal holds the permission at platform level.
// - orgIds: organizations where an organization-scoped role grants it.
export type OrgScope = { all: true } | { all: false; orgIds: Set<string> };

export function permittedScope(p: AdminPrincipal, permission: string): OrgScope {
  if (principalHas(p, permission)) return { all: true };
  const orgIds = new Set<string>();
  for (const [orgId] of p.organizationPermissions) {
    if (principalHas(p, permission, orgId)) orgIds.add(orgId);
  }
  return { all: false, orgIds };
}

export function scopeAllows(scope: OrgScope, organizationId: string | null | undefined) {
  if (scope.all) return true;
  return !!organizationId && scope.orgIds.has(organizationId);
}

// Throws FORBIDDEN unless the principal holds the permission somewhere; if an
// organization filter is requested it must be inside the scope.
export function assertScope(scope: OrgScope, permission: string, organizationId?: string | null) {
  if (scope.all) return;
  if (scope.orgIds.size === 0) {
    throw new ConvexError({ code: "FORBIDDEN", message: `You don't have permission to perform this action (${permission}).` });
  }
  if (organizationId && !scope.orgIds.has(organizationId)) {
    throw new ConvexError({ code: "FORBIDDEN", message: "You don't have access to this organization." });
  }
}
