import { mutation, query, QueryCtx, MutationCtx } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { Doc, Id } from "./_generated/dataModel";
import { requireSession } from "./admin";
import { diffChanges, recordAudit, type AuditChange } from "./auditLog";
import {
  RESERVED_ROLE_NAMES,
  SUPER_ADMIN_ROLE_KEY,
  SYSTEM_ROLES,
  getSystemRole,
  isKnownPermission,
  isPlatformOnlyPermission,
  isSystemRoleKey,
  normalizePermissionList,
  type RoleScope,
} from "./rbacCatalog";

// Roles & Permissions (M6).
//
// Authentication is unchanged: the admin panel signs in with its own
// administrator credentials (lib/adminAuth.ts -> AdminTable) and every request
// carries an opaque session token checked by requireSession (convex/admin.ts).
// RBAC is layered on top of that check:
//
//   resolvePrincipal(ctx, token)  -> who is acting and what they may do
//   requirePermission(ctx, token, permission, organizationId?)
//
// Today every admin panel session belongs to the single administrator account,
// which holds the protected, code-defined Super Admin role (all permissions),
// so existing behaviour is unchanged. Role assignments stored here apply to
// VivaLoops users (UserTable); getUserEffectivePermissions() is the resolver
// future surfaces (per-user admin sign-in, organization portals) must use.
//
// Business errors are ConvexError({ code, message }) - FORBIDDEN for missing
// permissions - so API routes can return clear messages.

/* -------------------------------- Principal ------------------------------- */

export type AdminPrincipal = {
  kind: "administrator";
  label: string;
  roleKeys: string[];
  platformPermissions: Set<string>;
  // organizationId -> organization-capable permissions held there
  organizationPermissions: Map<string, Set<string>>;
};

export async function resolvePrincipal(ctx: QueryCtx | MutationCtx, token: string): Promise<AdminPrincipal> {
  await requireSession(ctx, token);
  // Admin panel sessions are minted only by the administrator login
  // (/api/admin/login against AdminTable) and carry no other identity. That
  // account is the holder of the Super Admin system role. When per-user admin
  // sign-in is introduced, resolve the session's user here and build the
  // permission sets from getUserEffectivePermissions().
  const superAdmin = getSystemRole(SUPER_ADMIN_ROLE_KEY)!;
  return {
    kind: "administrator",
    label: "Administrator",
    roleKeys: [SUPER_ADMIN_ROLE_KEY],
    platformPermissions: new Set(superAdmin.permissions),
    organizationPermissions: new Map(),
  };
}

export function principalHas(p: AdminPrincipal, permission: string, organizationId?: string | null) {
  if (!isKnownPermission(permission)) return false;
  if (p.platformPermissions.has(permission)) return true;
  // Organization grants never satisfy platform-only permissions.
  if (!organizationId || isPlatformOnlyPermission(permission)) return false;
  return p.organizationPermissions.get(organizationId)?.has(permission) ?? false;
}

function forbidden(message = "You don't have permission to perform this action."): never {
  throw new ConvexError({ code: "FORBIDDEN", message });
}

// Server-side permission check for admin functions. Validates the session
// first (same "Unauthorized" error as requireSession), then the permission.
// organizationId: the organization the action targets, so organization-scoped
// grants can satisfy organization-capable permissions.
export async function requirePermission(
  ctx: QueryCtx | MutationCtx,
  token: string,
  permission: string,
  organizationId?: string | null
) {
  const p = await resolvePrincipal(ctx, token);
  if (!principalHas(p, permission, organizationId)) {
    forbidden(`You don't have permission to perform this action (${permission}).`);
  }
  return p;
}

// Same as requirePermission, satisfied by any one of the permissions (e.g. a
// logo upload used by both Create and Edit Organization).
export async function requireAnyPermission(
  ctx: QueryCtx | MutationCtx,
  token: string,
  permissions: string[],
  organizationId?: string | null
) {
  const p = await resolvePrincipal(ctx, token);
  if (!permissions.some((perm) => principalHas(p, perm, organizationId))) {
    forbidden(`You don't have permission to perform this action (${permissions.join(" or ")}).`);
  }
  return p;
}

// Escalation guard: the principal may only grant/edit/assign permissions it
// holds itself in the same scope.
function assertHoldsAll(p: AdminPrincipal, permissions: string[], organizationId: string | null, what: string) {
  const missing = permissions.filter((perm) => !principalHas(p, perm, organizationId));
  if (missing.length > 0) {
    forbidden(`You can't ${what}: it includes permissions you don't hold (${missing.slice(0, 3).join(", ")}${missing.length > 3 ? "…" : ""}).`);
  }
}

/* ---------------------------------- Roles --------------------------------- */

export type RoleView = {
  key: string;
  name: string;
  description: string;
  scope: RoleScope;
  organizationId: string | null; // organization roles: bound organization (null = all organizations)
  permissions: string[];
  status: "Active" | "Inactive";
  kind: "System" | "Custom";
  assignable: boolean;
  holderNote: string | null;
  createdAt: number | null;
  updatedAt: number | null;
  createdBy: string | null;
  updatedBy: string | null;
};

function customRoleView(r: Doc<"RoleTable">): RoleView {
  return {
    key: r._id,
    name: r.name,
    description: r.description,
    scope: r.scope === "organization" ? "organization" : "platform",
    organizationId: r.organizationId ?? null,
    // Unknown (removed) permission ids never grant anything.
    permissions: normalizePermissionList(r.permissions),
    status: r.status === "Active" ? "Active" : "Inactive",
    kind: "Custom",
    assignable: true,
    holderNote: null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    createdBy: r.createdBy,
    updatedBy: r.updatedBy ?? null,
  };
}

function systemRoleViews(): RoleView[] {
  return SYSTEM_ROLES.map((r) => ({
    key: r.key,
    name: r.name,
    description: r.description,
    scope: r.scope,
    organizationId: null,
    permissions: [...r.permissions],
    status: "Active" as const,
    kind: "System" as const,
    assignable: r.assignable,
    holderNote: r.holderNote ?? null,
    createdAt: null,
    updatedAt: null,
    createdBy: null,
    updatedBy: null,
  }));
}

async function loadRole(ctx: QueryCtx | MutationCtx, key: string): Promise<RoleView | null> {
  if (isSystemRoleKey(key)) return systemRoleViews().find((r) => r.key === key) ?? null;
  const id = ctx.db.normalizeId("RoleTable", key);
  const row = id ? await ctx.db.get(id) : null;
  return row ? customRoleView(row) : null;
}

async function loadCustomRoleOrThrow(ctx: MutationCtx, key: string) {
  if (isSystemRoleKey(key)) forbidden("System roles are protected and can't be changed.");
  const id = ctx.db.normalizeId("RoleTable", key);
  const row = id ? await ctx.db.get(id) : null;
  if (!row) throw new ConvexError({ code: "NOT_FOUND", message: "Role not found." });
  return row;
}

// Permissions a role grants in a given assignment scope (organization roles
// can only ever grant organization-capable permissions).
function grantedBy(role: RoleView) {
  return role.scope === "organization" ? role.permissions.filter((p) => !isPlatformOnlyPermission(p)) : role.permissions;
}

/* ------------------------- Effective permissions -------------------------- */

export type AssignmentIssue = "Role removed" | "Role inactive" | "Scope mismatch" | "Not a member" | "Organization not active" | null;

async function assignmentIssue(ctx: QueryCtx | MutationCtx, a: Doc<"RoleAssignmentTable">, role: RoleView | null): Promise<AssignmentIssue> {
  if (!role) return "Role removed";
  if (role.status !== "Active") return "Role inactive";
  if (a.scope === "platform") return role.scope === "platform" ? null : "Scope mismatch";
  if (role.scope !== "organization" || !a.organizationId) return "Scope mismatch";
  if (role.organizationId && role.organizationId !== a.organizationId) return "Scope mismatch";
  const org = await ctx.db.get(a.organizationId);
  if (!org || org.status !== "Active") return "Organization not active";
  const membership = await ctx.db
    .query("OrganizationMemberTable")
    .withIndex("by_user", (q) => q.eq("userId", a.userId))
    .first();
  if (!membership || membership.organizationId !== a.organizationId) return "Not a member";
  return null;
}

// Effective permissions of a VivaLoops user from their role assignments.
// Stale or invalid assignments (deleted/inactive role, left organization,
// suspended/archived organization) grant nothing. The Candidate role is
// implicit and grants no admin permissions.
export async function getUserEffectivePermissions(ctx: QueryCtx | MutationCtx, userId: Id<"UserTable">) {
  const assignments = await ctx.db
    .query("RoleAssignmentTable")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  const platform = new Set<string>();
  const organizations: Record<string, string[]> = {};
  for (const a of assignments) {
    const role = await loadRole(ctx, a.roleKey);
    if ((await assignmentIssue(ctx, a, role)) || !role) continue;
    if (a.scope === "platform") grantedBy(role).forEach((p) => platform.add(p));
    else if (a.organizationId) {
      const set = new Set(organizations[a.organizationId] ?? []);
      grantedBy(role).forEach((p) => set.add(p));
      organizations[a.organizationId] = [...set].sort();
    }
  }
  return { platform: [...platform].sort(), organizations };
}

/* --------------------------------- Helpers -------------------------------- */

const ROLE_NAME_MAX = 80;
const ROLE_DESCRIPTION_MAX = 500;

function normalizeName(name: string) {
  return name.trim().replace(/\s+/g, " ").slice(0, ROLE_NAME_MAX);
}

// Names are unique within their scope: platform roles among platform roles;
// an organization role among the templates and the roles of the same
// organization. System role names are reserved everywhere.
async function assertUniqueName(
  ctx: MutationCtx,
  nameLower: string,
  scope: RoleScope,
  organizationId: Id<"OrganizationTable"> | undefined,
  excludeId?: Id<"RoleTable">
) {
  if (RESERVED_ROLE_NAMES.has(nameLower)) {
    throw new ConvexError({
      code: "NAME_EXISTS",
      message: "That name is reserved for a system role.",
      fieldErrors: { name: "That name is reserved for a system role." },
    });
  }
  const same = await ctx.db
    .query("RoleTable")
    .withIndex("by_scope_nameLower", (q) => q.eq("scope", scope).eq("nameLower", nameLower))
    .collect();
  const clash = same.find(
    (r) =>
      r._id !== excludeId &&
      (scope === "platform" || !r.organizationId || !organizationId || r.organizationId === organizationId)
  );
  if (clash) {
    const msg =
      scope === "platform"
        ? `A platform role named "${clash.name}" already exists.`
        : `An organization role named "${clash.name}" already exists for this organization or as a template.`;
    throw new ConvexError({ code: "NAME_EXISTS", message: msg, fieldErrors: { name: msg } });
  }
}

function validateRoleInput(input: { name: string; description: string; permissions: string[]; status: string }, scope: RoleScope) {
  const name = normalizeName(input.name);
  const description = input.description.trim().slice(0, ROLE_DESCRIPTION_MAX);
  const fieldErrors: Record<string, string> = {};
  if (!name) fieldErrors.name = "Role name is required.";
  if (!description) fieldErrors.description = "Role description is required.";
  const unknown = input.permissions.filter((p) => !isKnownPermission(p));
  const permissions = normalizePermissionList(input.permissions);
  if (unknown.length > 0) fieldErrors.permissions = "Some selected permissions are not recognised. Reload and try again.";
  else if (permissions.length === 0) fieldErrors.permissions = "Assign at least one permission.";
  else if (scope === "organization" && permissions.some(isPlatformOnlyPermission)) {
    fieldErrors.permissions = "Organization roles can't include platform-only permissions.";
  }
  if (input.status !== "Active" && input.status !== "Inactive") fieldErrors.status = "Select a status.";
  if (Object.keys(fieldErrors).length > 0) throw new ConvexError({ code: "VALIDATION", fieldErrors });
  return { name, nameLower: name.toLowerCase(), description, permissions, status: input.status };
}

async function assignmentCounts(ctx: QueryCtx) {
  const all = await ctx.db.query("RoleAssignmentTable").collect();
  const counts = new Map<string, number>();
  for (const a of all) counts.set(a.roleKey, (counts.get(a.roleKey) ?? 0) + 1);
  return counts;
}

/* --------------------------------- Queries -------------------------------- */

// Role Directory / Permission Matrix data: every role (system + custom) with
// assignment counts, the organizations (for scope labels) and the viewer's
// own permissions (UI hints only; every mutation re-checks on the server).
export const AdminGetRbacOverview = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const p = await requirePermission(ctx, args.token, "roles.view");
    const [custom, counts, orgs] = await Promise.all([
      ctx.db.query("RoleTable").collect(),
      assignmentCounts(ctx),
      ctx.db.query("OrganizationTable").collect(),
    ]);
    const orgName = new Map(orgs.map((o) => [o._id as string, o.name]));
    const roles = [...systemRoleViews(), ...custom.map(customRoleView).sort((a, b) => a.name.localeCompare(b.name))].map((r) => ({
      ...r,
      organizationName: r.organizationId ? orgName.get(r.organizationId) ?? "Unknown organization" : null,
      assignedUsers: r.holderNote ? null : counts.get(r.key) ?? 0,
    }));
    return {
      viewer: { label: p.label, roleKeys: p.roleKeys, permissions: [...p.platformPermissions].sort() },
      roles,
      organizations: orgs
        .filter((o) => o.status !== "Archived")
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((o) => ({ _id: o._id, name: o.name, status: o.status })),
    };
  },
});

/* -------------------------------- Mutations ------------------------------- */

// Added / removed permission ids for audit events (M9).
function permissionChanges(before: readonly string[], after: readonly string[]): AuditChange[] {
  const b = new Set(before);
  const a = new Set(after);
  const added = after.filter((x) => !b.has(x));
  const removed = before.filter((x) => !a.has(x));
  const out: AuditChange[] = [];
  if (added.length) out.push({ field: "Permissions added", from: null, to: added.join(", ") });
  if (removed.length) out.push({ field: "Permissions removed", from: removed.join(", "), to: null });
  return out;
}

const roleInput = {
  name: v.string(),
  description: v.string(),
  permissions: v.array(v.string()),
  status: v.string(),
};

export const AdminCreateRole = mutation({
  args: {
    token: v.string(),
    ...roleInput,
    scope: v.string(),
    organizationId: v.optional(v.string()),
    actor: v.string(),
  },
  handler: async (ctx, args) => {
    const p = await requirePermission(ctx, args.token, "roles.create");
    if (args.scope !== "platform" && args.scope !== "organization") {
      throw new ConvexError({ code: "VALIDATION", fieldErrors: { scope: "Select a role scope." } });
    }
    const scope: RoleScope = args.scope;
    const data = validateRoleInput(args, scope);
    let organizationId: Id<"OrganizationTable"> | undefined;
    if (scope === "organization" && args.organizationId) {
      organizationId = ctx.db.normalizeId("OrganizationTable", args.organizationId) ?? undefined;
      const org = organizationId ? await ctx.db.get(organizationId) : null;
      if (!org) throw new ConvexError({ code: "VALIDATION", fieldErrors: { organizationId: "Select a valid organization." } });
      if (org.status === "Archived") {
        throw new ConvexError({ code: "VALIDATION", fieldErrors: { organizationId: "Archived organizations are read-only." } });
      }
    }
    // A template (all organizations) needs the permissions platform-wide.
    assertHoldsAll(p, data.permissions, organizationId ?? null, "create this role");
    if (data.status === "Inactive" && !principalHas(p, "roles.manage")) forbidden("You can't create inactive roles.");
    await assertUniqueName(ctx, data.nameLower, scope, organizationId);
    const now = Date.now();
    const id = await ctx.db.insert("RoleTable", {
      ...data,
      scope,
      organizationId,
      createdBy: args.actor.slice(0, 120),
      createdAt: now,
      updatedAt: now,
    });
    await recordAudit(ctx, {
      module: "Roles & Permissions",
      action: "Role created",
      summary: `Created ${scope} role ${data.name} (${data.status}) with ${data.permissions.length} permission(s).`,
      targetType: "role",
      targetId: id,
      targetLabel: `Role: ${data.name}`,
      organizationId,
      changes: [{ field: "Permissions", from: null, to: data.permissions.join(", ") || null }],
    });
    return { id };
  },
});

// Edits name, description, permissions (and status). Scope and organization
// are fixed after creation so existing assignments always stay valid.
export const AdminUpdateRole = mutation({
  args: { token: v.string(), key: v.string(), ...roleInput, actor: v.string() },
  handler: async (ctx, args) => {
    const p = await requirePermission(ctx, args.token, "roles.update");
    const row = await loadCustomRoleOrThrow(ctx, args.key);
    const scope: RoleScope = row.scope === "organization" ? "organization" : "platform";
    const data = validateRoleInput(args, scope);
    if (p.roleKeys.includes(row._id)) forbidden("You can't change a role you hold yourself.");
    // Must hold everything the role grants before and after the change.
    const orgScope = row.organizationId ?? null;
    assertHoldsAll(p, normalizePermissionList([...row.permissions, ...data.permissions]), orgScope, "edit this role");
    if (data.status !== row.status && !principalHas(p, "roles.manage")) forbidden("You can't change a role's status.");
    if (data.nameLower !== row.nameLower) await assertUniqueName(ctx, data.nameLower, scope, row.organizationId, row._id);
    await ctx.db.patch(row._id, { ...data, updatedBy: args.actor.slice(0, 120), updatedAt: Date.now() });
    const affected = await ctx.db
      .query("RoleAssignmentTable")
      .withIndex("by_role", (q) => q.eq("roleKey", row._id))
      .collect();
    const roleChanges = [
      ...diffChanges(row, data, [
        ["name", "Name"],
        ["description", "Description"],
        ["status", "Status"],
      ]),
      ...permissionChanges(row.permissions, data.permissions),
    ];
    if (roleChanges.length > 0) {
      await recordAudit(ctx, {
        module: "Roles & Permissions",
        action: "Role updated",
        summary: `Updated role ${data.name}; ${affected.length} assigned user(s) affected.`,
        targetType: "role",
        targetId: row._id,
        targetLabel: `Role: ${data.name}`,
        organizationId: row.organizationId,
        changes: roleChanges,
      });
    }
    return { affectedUsers: affected.length };
  },
});

// Permission Matrix save: replaces a custom role's permissions only.
export const AdminSetRolePermissions = mutation({
  args: { token: v.string(), key: v.string(), permissions: v.array(v.string()), actor: v.string() },
  handler: async (ctx, args) => {
    const p = await requirePermission(ctx, args.token, "roles.update");
    const row = await loadCustomRoleOrThrow(ctx, args.key);
    const scope: RoleScope = row.scope === "organization" ? "organization" : "platform";
    const data = validateRoleInput({ ...row, permissions: args.permissions }, scope);
    if (p.roleKeys.includes(row._id)) forbidden("You can't change a role you hold yourself.");
    assertHoldsAll(p, normalizePermissionList([...row.permissions, ...data.permissions]), row.organizationId ?? null, "edit this role");
    await ctx.db.patch(row._id, { permissions: data.permissions, updatedBy: args.actor.slice(0, 120), updatedAt: Date.now() });
    const affected = await ctx.db
      .query("RoleAssignmentTable")
      .withIndex("by_role", (q) => q.eq("roleKey", row._id))
      .collect();
    const permChanges = permissionChanges(row.permissions, data.permissions);
    if (permChanges.length > 0) {
      await recordAudit(ctx, {
        module: "Roles & Permissions",
        action: "Role permissions updated",
        summary: `Updated permissions of role ${row.name} from the Permission Matrix; ${affected.length} assigned user(s) affected.`,
        targetType: "role",
        targetId: row._id,
        targetLabel: `Role: ${row.name}`,
        organizationId: row.organizationId,
        changes: permChanges,
      });
    }
    return { affectedUsers: affected.length };
  },
});

// Activate / deactivate a custom role. Deactivation keeps assignments (they
// grant nothing while the role is inactive) so reactivation restores access.
export const AdminSetRoleStatus = mutation({
  args: { token: v.string(), key: v.string(), status: v.string(), actor: v.string() },
  handler: async (ctx, args) => {
    const p = await requirePermission(ctx, args.token, "roles.manage");
    if (args.status !== "Active" && args.status !== "Inactive") {
      throw new ConvexError({ code: "VALIDATION", message: "Invalid status." });
    }
    const row = await loadCustomRoleOrThrow(ctx, args.key);
    if (p.roleKeys.includes(row._id)) forbidden("You can't change the status of a role you hold yourself.");
    assertHoldsAll(p, normalizePermissionList(row.permissions), row.organizationId ?? null, "change this role");
    if (row.status === args.status) return { changed: false, affectedUsers: 0 };
    await ctx.db.patch(row._id, { status: args.status, updatedBy: args.actor.slice(0, 120), updatedAt: Date.now() });
    const affected = await ctx.db
      .query("RoleAssignmentTable")
      .withIndex("by_role", (q) => q.eq("roleKey", row._id))
      .collect();
    await recordAudit(ctx, {
      module: "Roles & Permissions",
      action: args.status === "Active" ? "Role activated" : "Role deactivated",
      summary: `Role ${row.name} is now ${args.status}; ${affected.length} assigned user(s) affected.`,
      targetType: "role",
      targetId: row._id,
      targetLabel: `Role: ${row.name}`,
      organizationId: row.organizationId,
      changes: [{ field: "Status", from: row.status, to: args.status }],
    });
    return { changed: true, affectedUsers: affected.length };
  },
});

// Deletes a custom role that has no assignments (otherwise deactivate it or
// remove its assignments first, so nobody loses access by surprise).
export const AdminDeleteRole = mutation({
  args: { token: v.string(), key: v.string() },
  handler: async (ctx, args) => {
    const p = await requirePermission(ctx, args.token, "roles.delete");
    const row = await loadCustomRoleOrThrow(ctx, args.key);
    assertHoldsAll(p, normalizePermissionList(row.permissions), row.organizationId ?? null, "delete this role");
    const inUse = await ctx.db
      .query("RoleAssignmentTable")
      .withIndex("by_role", (q) => q.eq("roleKey", row._id))
      .first();
    if (inUse) {
      throw new ConvexError({
        code: "ROLE_IN_USE",
        message: "This role is still assigned to users. Remove its assignments or deactivate it instead.",
      });
    }
    await ctx.db.delete(row._id);
    await recordAudit(ctx, {
      module: "Roles & Permissions",
      action: "Role deleted",
      summary: `Deleted unassigned role ${row.name}.`,
      targetType: "role",
      targetId: row._id,
      targetLabel: `Role: ${row.name}`,
      organizationId: row.organizationId,
    });
    return { deleted: true };
  },
});

/* ------------------------------- Assignments ------------------------------ */

// All role assignments (optionally for one organization) with stale/invalid
// assignments flagged.
export const AdminListRoleAssignments = query({
  args: { token: v.string(), organizationId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const orgFilter = args.organizationId ? ctx.db.normalizeId("OrganizationTable", args.organizationId) : null;
    const p = await requirePermission(ctx, args.token, "roles.view", orgFilter);
    const rows = orgFilter
      ? await ctx.db.query("RoleAssignmentTable").withIndex("by_org", (q) => q.eq("organizationId", orgFilter)).collect()
      : await ctx.db.query("RoleAssignmentTable").collect();
    const roleCache = new Map<string, RoleView | null>();
    const out = [];
    for (const a of rows) {
      // Organization isolation: only rows the viewer may see.
      if (!principalHas(p, "roles.view", a.organizationId ?? null)) continue;
      if (!roleCache.has(a.roleKey)) roleCache.set(a.roleKey, await loadRole(ctx, a.roleKey));
      const role = roleCache.get(a.roleKey) ?? null;
      const [user, org, issue] = await Promise.all([
        ctx.db.get(a.userId),
        a.organizationId ? ctx.db.get(a.organizationId) : Promise.resolve(null),
        assignmentIssue(ctx, a, role),
      ]);
      out.push({
        assignmentId: a._id,
        userId: a.userId,
        userName: user?.name ?? "",
        userEmail: user?.email ?? "Deleted user",
        scope: a.scope === "organization" ? ("organization" as const) : ("platform" as const),
        organizationId: a.organizationId ?? null,
        organizationName: org?.name ?? null,
        roleKey: a.roleKey,
        roleName: role?.name ?? "Deleted role",
        roleKind: role?.kind ?? null,
        issue,
        assignedBy: a.assignedBy,
        assignedAt: a.assignedAt,
        updatedAt: a.updatedAt,
      });
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt);
  },
});

// Users for the assignment form. With organizationId: that organization's
// members only (organization roles require membership); otherwise a search
// across all VivaLoops users. Includes each user's current assignments.
export const AdminListAssignableUsers = query({
  args: { token: v.string(), search: v.optional(v.string()), organizationId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const orgId = args.organizationId ? ctx.db.normalizeId("OrganizationTable", args.organizationId) : null;
    if (args.organizationId && !orgId) return [];
    await requirePermission(ctx, args.token, "roles.assign", orgId);
    const term = (args.search ?? "").trim().toLowerCase();
    let users: Doc<"UserTable">[];
    if (orgId) {
      const members = await ctx.db.query("OrganizationMemberTable").withIndex("by_org", (q) => q.eq("organizationId", orgId)).collect();
      users = (await Promise.all(members.map((m) => ctx.db.get(m.userId)))).filter((u): u is Doc<"UserTable"> => !!u);
    } else {
      users = await ctx.db.query("UserTable").collect();
    }
    const list = users
      .filter((u) => !term || u.name.toLowerCase().includes(term) || u.email.toLowerCase().includes(term))
      .sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email))
      .slice(0, 100);
    return Promise.all(
      list.map(async (u) => {
        const [assignments, membership] = await Promise.all([
          ctx.db.query("RoleAssignmentTable").withIndex("by_user", (q) => q.eq("userId", u._id)).collect(),
          ctx.db.query("OrganizationMemberTable").withIndex("by_user", (q) => q.eq("userId", u._id)).first(),
        ]);
        return {
          _id: u._id,
          name: u.name,
          email: u.email,
          organizationId: membership?.organizationId ?? null,
          assignments: assignments.map((a) => ({
            assignmentId: a._id,
            scope: a.scope,
            organizationId: a.organizationId ?? null,
            roleKey: a.roleKey,
          })),
        };
      })
    );
  },
});

// Validates that `role` may be assigned in the given scope; returns the
// organization (organization roles) after scope and isolation checks.
async function validateAssignmentTarget(ctx: MutationCtx, p: AdminPrincipal, role: RoleView, organizationId: string | undefined) {
  if (!role.assignable) forbidden(`${role.name} is a protected system role and can't be assigned here.`);
  if (role.status !== "Active") throw new ConvexError({ code: "VALIDATION", message: `${role.name} is inactive. Activate it before assigning.` });
  let orgId: Id<"OrganizationTable"> | null = null;
  if (role.scope === "platform") {
    if (organizationId) throw new ConvexError({ code: "VALIDATION", message: "Platform roles are assigned platform-wide, not to an organization." });
  } else {
    orgId = organizationId ? ctx.db.normalizeId("OrganizationTable", organizationId) : null;
    const org = orgId ? await ctx.db.get(orgId) : null;
    if (!org || !orgId) throw new ConvexError({ code: "VALIDATION", message: "Select the organization for this organization role." });
    if (org.status !== "Active") throw new ConvexError({ code: "VALIDATION", message: `${org.name} is ${org.status.toLowerCase()}; roles can only be assigned in active organizations.` });
    if (role.organizationId && role.organizationId !== orgId) {
      throw new ConvexError({ code: "VALIDATION", message: `${role.name} belongs to a different organization.` });
    }
  }
  if (!principalHas(p, "roles.assign", orgId)) forbidden("You can't assign roles in this scope.");
  // No escalation: only roles whose permissions the principal holds.
  assertHoldsAll(p, grantedBy(role), orgId, `assign ${role.name}`);
  return orgId;
}

async function assertMember(ctx: MutationCtx, userId: Id<"UserTable">, orgId: Id<"OrganizationTable">) {
  const membership = await ctx.db.query("OrganizationMemberTable").withIndex("by_user", (q) => q.eq("userId", userId)).first();
  return !!membership && membership.organizationId === orgId;
}

// Assigns a role to one or more users. One role per user per scope:
// a user who already holds this role is skipped; a user with a different role
// in the same scope is skipped unless replaceExisting is set (Change Role).
export const AdminAssignRole = mutation({
  args: {
    token: v.string(),
    userIds: v.array(v.id("UserTable")),
    roleKey: v.string(),
    organizationId: v.optional(v.string()),
    replaceExisting: v.optional(v.boolean()),
    actor: v.string(),
  },
  handler: async (ctx, args) => {
    const p = await resolvePrincipal(ctx, args.token);
    const role = await loadRole(ctx, args.roleKey);
    if (!role) throw new ConvexError({ code: "NOT_FOUND", message: "Role not found." });
    const orgId = await validateAssignmentTarget(ctx, p, role, args.organizationId);
    const scope = role.scope;
    const userIds = Array.from(new Set(args.userIds)).slice(0, 200);
    if (userIds.length === 0) throw new ConvexError({ code: "VALIDATION", message: "Select at least one user." });
    const now = Date.now();
    let assigned = 0;
    let changed = 0;
    const skipped: { name: string; reason: string }[] = [];
    const auditNames: string[] = [];
    for (const userId of userIds) {
      const user = await ctx.db.get(userId);
      if (!user) {
        skipped.push({ name: "Unknown user", reason: "User not found" });
        continue;
      }
      const label = user.name || user.email;
      if (orgId && !(await assertMember(ctx, userId, orgId))) {
        skipped.push({ name: label, reason: "Not a member of this organization" });
        continue;
      }
      const existing = await ctx.db
        .query("RoleAssignmentTable")
        .withIndex("by_user_scope_org", (q) => q.eq("userId", userId).eq("scope", scope).eq("organizationId", orgId ?? undefined))
        .first();
      if (existing) {
        if (existing.roleKey === role.key) {
          skipped.push({ name: label, reason: `Already has ${role.name}` });
          continue;
        }
        const current = await loadRole(ctx, existing.roleKey);
        if (!args.replaceExisting) {
          skipped.push({ name: label, reason: `Already has ${current?.name ?? "another role"} in this scope` });
          continue;
        }
        // Replacing removes the old role: the principal must be able to remove it.
        if (current) assertHoldsAll(p, grantedBy(current), orgId, `replace ${current.name}`);
        await ctx.db.patch(existing._id, { roleKey: role.key, assignedBy: args.actor.slice(0, 120), updatedAt: now });
        auditNames.push(`${label} (replaced ${current?.name ?? "previous role"})`);
        changed++;
        continue;
      }
      await ctx.db.insert("RoleAssignmentTable", {
        userId,
        roleKey: role.key,
        scope,
        organizationId: orgId ?? undefined,
        assignedBy: args.actor.slice(0, 120),
        assignedAt: now,
        updatedAt: now,
      });
      auditNames.push(label);
      assigned++;
    }
    if (assigned + changed > 0) {
      await recordAudit(ctx, {
        module: "Roles & Permissions",
        action: "Role assigned",
        summary: `Assigned ${role.name} to ${assigned + changed} user(s): ${auditNames.slice(0, 10).join(", ")}${auditNames.length > 10 ? "…" : ""}.`,
        targetType: "role",
        targetId: role.key,
        targetLabel: `Role: ${role.name}`,
        organizationId: orgId ?? undefined,
        metadata: skipped.length ? [{ label: "Skipped", value: String(skipped.length) }] : undefined,
      });
    }
    return { assigned, changed, skipped };
  },
});

// Changes the role of an existing assignment (same scope / organization).
export const AdminChangeRoleAssignment = mutation({
  args: { token: v.string(), assignmentId: v.id("RoleAssignmentTable"), roleKey: v.string(), actor: v.string() },
  handler: async (ctx, args) => {
    const p = await resolvePrincipal(ctx, args.token);
    const a = await ctx.db.get(args.assignmentId);
    if (!a) throw new ConvexError({ code: "NOT_FOUND", message: "This assignment no longer exists." });
    const role = await loadRole(ctx, args.roleKey);
    if (!role) throw new ConvexError({ code: "NOT_FOUND", message: "Role not found." });
    if (role.scope !== a.scope) {
      throw new ConvexError({
        code: "VALIDATION",
        message: `Choose a ${a.scope === "platform" ? "platform" : "organization"} role, or remove this assignment and create a new one.`,
      });
    }
    const orgId = await validateAssignmentTarget(ctx, p, role, a.organizationId);
    if (orgId && !(await assertMember(ctx, a.userId, orgId))) {
      throw new ConvexError({ code: "VALIDATION", message: "This user is no longer a member of the organization." });
    }
    const current = await loadRole(ctx, a.roleKey);
    if (current) assertHoldsAll(p, grantedBy(current), orgId, `replace ${current.name}`);
    if (a.roleKey === role.key) return { changed: false };
    await ctx.db.patch(a._id, { roleKey: role.key, assignedBy: args.actor.slice(0, 120), updatedAt: Date.now() });
    const assignee = await ctx.db.get(a.userId);
    await recordAudit(ctx, {
      module: "Roles & Permissions",
      action: "Role assignment changed",
      summary: `Changed ${assignee ? assignee.name || assignee.email : "a user"}'s ${a.scope} role from ${current?.name ?? a.roleKey} to ${role.name}.`,
      targetType: "user",
      targetId: a.userId,
      targetLabel: assignee ? assignee.name || assignee.email : "User",
      organizationId: a.organizationId,
      changes: [{ field: "Role", from: current?.name ?? a.roleKey, to: role.name }],
    });
    return { changed: true };
  },
});

export const AdminRemoveRoleAssignments = mutation({
  args: { token: v.string(), assignmentIds: v.array(v.id("RoleAssignmentTable")) },
  handler: async (ctx, args) => {
    const p = await resolvePrincipal(ctx, args.token);
    let removed = 0;
    for (const id of args.assignmentIds.slice(0, 200)) {
      const a = await ctx.db.get(id);
      if (!a) continue;
      const orgId = a.organizationId ?? null;
      if (!principalHas(p, "roles.assign", orgId)) forbidden("You can't remove role assignments in this scope.");
      const role = await loadRole(ctx, a.roleKey);
      // Removing access the principal doesn't hold itself would let a
      // lower-privileged admin strip a higher-privileged user.
      if (role) assertHoldsAll(p, grantedBy(role), orgId, `remove ${role.name}`);
      await ctx.db.delete(a._id);
      const holder = await ctx.db.get(a.userId);
      await recordAudit(ctx, {
        module: "Roles & Permissions",
        action: "Role assignment removed",
        summary: `Removed ${role?.name ?? a.roleKey} from ${holder ? holder.name || holder.email : "a user"}.`,
        targetType: "user",
        targetId: a.userId,
        targetLabel: holder ? holder.name || holder.email : "User",
        organizationId: a.organizationId,
        changes: [{ field: "Role", from: role?.name ?? a.roleKey, to: null }],
      });
      removed++;
    }
    return { removed };
  },
});

// Used by organization member removal (M4): a user who leaves an
// organization loses every role assignment in it.
export async function deleteOrganizationRoleAssignments(
  ctx: MutationCtx,
  userId: Id<"UserTable">,
  organizationId: Id<"OrganizationTable">
) {
  const rows = await ctx.db
    .query("RoleAssignmentTable")
    .withIndex("by_user_scope_org", (q) => q.eq("userId", userId).eq("scope", "organization").eq("organizationId", organizationId))
    .collect();
  for (const r of rows) await ctx.db.delete(r._id);
  return rows.length;
}

// Effective permissions of one user (Role Assignment preview / future
// enforcement surfaces).
export const AdminGetUserEffectivePermissions = query({
  args: { token: v.string(), userId: v.id("UserTable") },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "roles.view");
    return getUserEffectivePermissions(ctx, args.userId);
  },
});
