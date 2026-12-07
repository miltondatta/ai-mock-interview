import { mutation, query, QueryCtx, MutationCtx } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { Doc, Id } from "./_generated/dataModel";
import { deleteOrganizationRoleAssignments, requireAnyPermission, requirePermission } from "./adminRbac";
import { diffChanges, recordAudit } from "./auditLog";

// Organization fields compared for audit events (M9).
const ORG_AUDIT_FIELDS: [string, string][] = [
  ["name", "Name"],
  ["code", "Code"],
  ["type", "Type"],
  ["status", "Status"],
  ["description", "Description"],
  ["website", "Website"],
  ["contactName", "Contact name"],
  ["contactEmail", "Contact email"],
  ["contactPhone", "Contact phone"],
  ["addressLine", "Address"],
  ["city", "City"],
  ["state", "State"],
  ["country", "Country"],
  ["postalCode", "Postal code"],
];

// Organization management (M4): organizations, departments, teams and
// organization membership. Every function requires a live admin panel
// session. Organizations are never hard-deleted (archived instead) so users
// and related records are never orphaned. Business errors are thrown as
// ConvexError({ code, ... }) so the admin API routes can show clear messages.

const ORGANIZATION_TYPES = [
  "Corporate",
  "University",
  "Educational Institution",
  "Training Institute",
  "Recruitment Agency",
  "Other",
];
const ORGANIZATION_STATUSES = ["Active", "Pending", "Suspended", "Archived"];

const CODE_RE = /^[A-Z0-9][A-Z0-9-]{1,29}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const LOGO_MAX_BYTES = 2 * 1024 * 1024;

const orgFields = {
  name: v.string(),
  code: v.string(),
  type: v.string(),
  description: v.optional(v.string()),
  website: v.optional(v.string()),
  contactName: v.string(),
  contactEmail: v.string(),
  contactPhone: v.optional(v.string()),
  addressLine: v.optional(v.string()),
  city: v.optional(v.string()),
  state: v.optional(v.string()),
  country: v.optional(v.string()),
  postalCode: v.optional(v.string()),
  status: v.string(),
};

type OrgInput = {
  name: string;
  code: string;
  type: string;
  description?: string;
  website?: string;
  contactName: string;
  contactEmail: string;
  contactPhone?: string;
  addressLine?: string;
  city?: string;
  state?: string;
  country?: string;
  postalCode?: string;
  status: string;
};

function clean(s: string | undefined, max: number) {
  const t = (s ?? "").trim().slice(0, max);
  return t ? t : undefined;
}

// Server-side validation (the form validates too; this is authoritative).
function normalizeOrg(input: OrgInput) {
  const name = input.name.trim().replace(/\s+/g, " ").slice(0, 150);
  const code = input.code.trim().toUpperCase();
  const fieldErrors: Record<string, string> = {};
  if (!name) fieldErrors.name = "Organization name is required.";
  if (!code) fieldErrors.code = "Organization code is required.";
  else if (!CODE_RE.test(code)) fieldErrors.code = "Use 2–30 uppercase letters, numbers and dashes.";
  if (!ORGANIZATION_TYPES.includes(input.type)) fieldErrors.type = "Select an organization type.";
  if (!input.contactName.trim()) fieldErrors.contactName = "Contact person is required.";
  const contactEmail = input.contactEmail.trim().toLowerCase();
  if (!contactEmail) fieldErrors.contactEmail = "Official email is required.";
  else if (!EMAIL_RE.test(contactEmail)) fieldErrors.contactEmail = "Enter a valid email address.";
  const website = clean(input.website, 200);
  if (website && !/^https?:\/\/[^\s.]+\.[^\s]+$/i.test(website)) {
    fieldErrors.website = "Enter a full URL starting with http:// or https://.";
  }
  if (!ORGANIZATION_STATUSES.includes(input.status)) fieldErrors.status = "Select a status.";
  if (Object.keys(fieldErrors).length > 0) throw new ConvexError({ code: "VALIDATION", fieldErrors });
  return {
    name,
    nameLower: name.toLowerCase(),
    code,
    type: input.type,
    description: clean(input.description, 1000),
    website,
    contactName: input.contactName.trim().slice(0, 120),
    contactEmail,
    contactPhone: clean(input.contactPhone, 40),
    addressLine: clean(input.addressLine, 200),
    city: clean(input.city, 100),
    state: clean(input.state, 100),
    country: clean(input.country, 100),
    postalCode: clean(input.postalCode, 20),
    status: input.status,
  };
}

// Organization a department or team belongs to (for organization-scoped
// permission checks, M6). null when the record doesn't exist.
async function organizationOf(
  ctx: QueryCtx | MutationCtx,
  id: Id<"OrganizationDepartmentTable"> | Id<"OrganizationTeamTable">
) {
  const row = await ctx.db.get(id);
  return row?.organizationId ?? null;
}

async function getOrgOrThrow(ctx: QueryCtx | MutationCtx, id: string) {
  const orgId = ctx.db.normalizeId("OrganizationTable", id);
  const org = orgId ? await ctx.db.get(orgId) : null;
  if (!org) throw new ConvexError({ code: "NOT_FOUND", message: "Organization not found." });
  return org;
}

async function assertUniqueCode(ctx: MutationCtx, code: string, excludeId?: Id<"OrganizationTable">) {
  const existing = await ctx.db
    .query("OrganizationTable")
    .withIndex("by_code", (q) => q.eq("code", code))
    .first();
  if (existing && existing._id !== excludeId) {
    throw new ConvexError({
      code: "CODE_TAKEN",
      existingId: existing._id,
      existingName: existing.name,
      fieldErrors: { code: `The code ${code} is already used by ${existing.name}.` },
    });
  }
}

async function assertNameNotDuplicate(
  ctx: MutationCtx,
  nameLower: string,
  allow: boolean,
  excludeId?: Id<"OrganizationTable">
) {
  if (allow) return;
  const existing = await ctx.db
    .query("OrganizationTable")
    .withIndex("by_nameLower", (q) => q.eq("nameLower", nameLower))
    .first();
  if (existing && existing._id !== excludeId) {
    throw new ConvexError({ code: "NAME_EXISTS", existingId: existing._id, existingName: existing.name });
  }
}

// Accepts a newly uploaded logo only if it is a real raster image within the size limit.
async function acceptLogo(ctx: MutationCtx, storageId: Id<"_storage">) {
  const meta = await ctx.db.system.get(storageId);
  const type = meta?.contentType ?? "";
  if (!meta || !/^image\/(png|jpe?g|webp|gif)$/i.test(type) || meta.size > LOGO_MAX_BYTES) {
    if (meta) await ctx.storage.delete(storageId);
    throw new ConvexError({
      code: "VALIDATION",
      fieldErrors: { logo: "Logo must be a PNG, JPG, WEBP or GIF image up to 2 MB." },
    });
  }
}

async function logoUrl(ctx: QueryCtx | MutationCtx, org: Doc<"OrganizationTable">) {
  return org.logoStorageId ? await ctx.storage.getUrl(org.logoStorageId) : null;
}

function publicOrg(org: Doc<"OrganizationTable">, url: string | null) {
  return {
    _id: org._id,
    name: org.name,
    code: org.code,
    type: org.type,
    description: org.description ?? null,
    website: org.website ?? null,
    logoUrl: url,
    contactName: org.contactName,
    contactEmail: org.contactEmail,
    contactPhone: org.contactPhone ?? null,
    addressLine: org.addressLine ?? null,
    city: org.city ?? null,
    state: org.state ?? null,
    country: org.country ?? null,
    postalCode: org.postalCode ?? null,
    status: org.status,
    createdBy: org.createdBy,
    createdAt: org.createdAt,
    updatedAt: org.updatedAt,
    archivedAt: org.archivedAt ?? null,
  };
}

/* ------------------------------ Organizations ----------------------------- */

export const AdminListOrganizations = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "organizations.view");
    const [orgs, members, departments] = await Promise.all([
      ctx.db.query("OrganizationTable").withIndex("by_createdAt").order("desc").collect(),
      ctx.db.query("OrganizationMemberTable").collect(),
      ctx.db.query("OrganizationDepartmentTable").collect(),
    ]);
    const memberCount = new Map<string, number>();
    members.forEach((m) => memberCount.set(m.organizationId, (memberCount.get(m.organizationId) ?? 0) + 1));
    const deptCount = new Map<string, number>();
    departments.forEach((d) => deptCount.set(d.organizationId, (deptCount.get(d.organizationId) ?? 0) + 1));
    return await Promise.all(
      orgs.map(async (o) => ({
        ...publicOrg(o, await logoUrl(ctx, o)),
        memberCount: memberCount.get(o._id) ?? 0,
        departmentCount: deptCount.get(o._id) ?? 0,
      }))
    );
  },
});

export const AdminGetOrganization = query({
  args: { token: v.string(), id: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "organizations.view", args.id);
    const orgId = ctx.db.normalizeId("OrganizationTable", args.id);
    const org = orgId ? await ctx.db.get(orgId) : null;
    if (!org) return null;
    const [members, departments, teams] = await Promise.all([
      ctx.db.query("OrganizationMemberTable").withIndex("by_org", (q) => q.eq("organizationId", org._id)).collect(),
      ctx.db.query("OrganizationDepartmentTable").withIndex("by_org", (q) => q.eq("organizationId", org._id)).collect(),
      ctx.db.query("OrganizationTeamTable").withIndex("by_org", (q) => q.eq("organizationId", org._id)).collect(),
    ]);
    return {
      ...publicOrg(org, await logoUrl(ctx, org)),
      memberCount: members.length,
      departmentCount: departments.length,
      teamCount: teams.length,
    };
  },
});

export const AdminCheckOrganizationCode = query({
  args: { token: v.string(), code: v.string(), excludeId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "organizations.view");
    const code = args.code.trim().toUpperCase();
    if (!code) return null;
    const existing = await ctx.db
      .query("OrganizationTable")
      .withIndex("by_code", (q) => q.eq("code", code))
      .first();
    if (!existing || existing._id === args.excludeId) return null;
    return { _id: existing._id, name: existing.name };
  },
});

export const AdminGenerateOrganizationLogoUploadUrl = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requireAnyPermission(ctx, args.token, ["organizations.create", "organizations.update"]);
    return await ctx.storage.generateUploadUrl();
  },
});

export const AdminCreateOrganization = mutation({
  args: {
    token: v.string(),
    ...orgFields,
    logoStorageId: v.optional(v.id("_storage")),
    createdBy: v.string(),
    allowDuplicateName: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "organizations.create");
    const data = normalizeOrg(args);
    await assertUniqueCode(ctx, data.code);
    await assertNameNotDuplicate(ctx, data.nameLower, Boolean(args.allowDuplicateName));
    if (args.logoStorageId) await acceptLogo(ctx, args.logoStorageId);
    const now = Date.now();
    const orgId = await ctx.db.insert("OrganizationTable", {
      ...data,
      logoStorageId: args.logoStorageId,
      createdBy: args.createdBy,
      createdAt: now,
      updatedAt: now,
      archivedAt: data.status === "Archived" ? now : undefined,
    });
    await recordAudit(ctx, {
      module: "Organization Management",
      action: "Organization created",
      summary: `Created organization ${data.name} (${data.code}) with status ${data.status}.`,
      targetType: "organization",
      targetId: orgId,
      targetLabel: data.name,
      organizationId: orgId,
    });
    return orgId;
  },
});

export const AdminUpdateOrganization = mutation({
  args: {
    token: v.string(),
    id: v.string(),
    ...orgFields,
    logoStorageId: v.optional(v.id("_storage")),
    removeLogo: v.optional(v.boolean()),
    allowDuplicateName: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "organizations.update", args.id);
    const org = await getOrgOrThrow(ctx, args.id);
    const data = normalizeOrg(args);
    await assertUniqueCode(ctx, data.code, org._id);
    await assertNameNotDuplicate(ctx, data.nameLower, Boolean(args.allowDuplicateName), org._id);

    let logoStorageId = org.logoStorageId;
    if (args.logoStorageId && args.logoStorageId !== org.logoStorageId) {
      await acceptLogo(ctx, args.logoStorageId);
      if (org.logoStorageId) await ctx.storage.delete(org.logoStorageId);
      logoStorageId = args.logoStorageId;
    } else if (args.removeLogo && org.logoStorageId) {
      await ctx.storage.delete(org.logoStorageId);
      logoStorageId = undefined;
    }

    const now = Date.now();
    await ctx.db.patch(org._id, {
      ...data,
      logoStorageId,
      updatedAt: now,
      archivedAt: data.status === "Archived" ? (org.archivedAt ?? now) : undefined,
    });
    const changes = diffChanges(org, { ...org, ...data }, ORG_AUDIT_FIELDS);
    if (logoStorageId !== org.logoStorageId) changes.push({ field: "Logo", from: org.logoStorageId ? "Set" : null, to: logoStorageId ? "Set" : null });
    if (changes.length > 0) {
      await recordAudit(ctx, {
        module: "Organization Management",
        action: "Organization updated",
        summary: `Updated ${changes.map((c) => c.field).join(", ")} for ${data.name}.`,
        targetType: "organization",
        targetId: org._id,
        targetLabel: data.name,
        organizationId: org._id,
        changes,
      });
    }
    return org._id;
  },
});

// Suspend / activate / archive / restore. Organization status is an
// administrative state; it does not change members' individual accounts.
export const AdminSetOrganizationStatus = mutation({
  args: { token: v.string(), ids: v.array(v.string()), action: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "organizations.manage");
    const target: Record<string, string> = {
      suspend: "Suspended",
      activate: "Active",
      archive: "Archived",
      restore: "Active",
    };
    const status = target[args.action];
    if (!status) throw new ConvexError({ code: "VALIDATION", message: "Unknown action." });
    const allowedFrom: Record<string, string[]> = {
      suspend: ["Active", "Pending"],
      activate: ["Suspended", "Pending"],
      archive: ["Active", "Pending", "Suspended"],
      restore: ["Archived"],
    };
    const now = Date.now();
    let updated = 0;
    const skipped: { id: string; name: string; status: string }[] = [];
    for (const id of args.ids.slice(0, 200)) {
      const orgId = ctx.db.normalizeId("OrganizationTable", id);
      const org = orgId ? await ctx.db.get(orgId) : null;
      if (!org) continue;
      if (!allowedFrom[args.action].includes(org.status)) {
        skipped.push({ id, name: org.name, status: org.status });
        continue;
      }
      await ctx.db.patch(org._id, {
        status,
        updatedAt: now,
        archivedAt: status === "Archived" ? now : undefined,
      });
      await recordAudit(ctx, {
        module: "Organization Management",
        action: `Organization ${args.action === "restore" ? "restored" : args.action === "activate" ? "activated" : args.action === "suspend" ? "suspended" : "archived"}`,
        summary: `${org.name}: status ${org.status} → ${status}.`,
        targetType: "organization",
        targetId: org._id,
        targetLabel: org.name,
        organizationId: org._id,
        changes: [{ field: "Status", from: org.status, to: status }],
      });
      updated++;
    }
    return { updated, skipped };
  },
});

/* ------------------------- Departments & teams ---------------------------- */

async function userName(ctx: QueryCtx | MutationCtx, id: Id<"UserTable"> | undefined) {
  if (!id) return null;
  const u = await ctx.db.get(id);
  return u ? u.name || u.email : null;
}

async function assertMemberOf(ctx: MutationCtx, organizationId: Id<"OrganizationTable">, userId: Id<"UserTable">) {
  const m = await ctx.db
    .query("OrganizationMemberTable")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .first();
  if (!m || m.organizationId !== organizationId) {
    throw new ConvexError({ code: "VALIDATION", message: "The selected person must be a member of this organization." });
  }
}

// Full structure: organizations (non-archived unless requested), departments,
// teams and member counts. Used by the Departments & Teams screen and the
// organization Details tab.
export const AdminGetOrganizationStructure = query({
  args: { token: v.string(), organizationId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "departments.view", args.organizationId ?? null);
    const onlyId = args.organizationId ? ctx.db.normalizeId("OrganizationTable", args.organizationId) : null;
    if (args.organizationId && !onlyId) return { organizations: [], departments: [] };

    const orgs = onlyId
      ? [await ctx.db.get(onlyId)].filter((o): o is Doc<"OrganizationTable"> => Boolean(o))
      : (await ctx.db.query("OrganizationTable").collect()).sort((a, b) => a.name.localeCompare(b.name));
    const depts = onlyId
      ? await ctx.db.query("OrganizationDepartmentTable").withIndex("by_org", (q) => q.eq("organizationId", onlyId)).collect()
      : await ctx.db.query("OrganizationDepartmentTable").collect();
    const teams = onlyId
      ? await ctx.db.query("OrganizationTeamTable").withIndex("by_org", (q) => q.eq("organizationId", onlyId)).collect()
      : await ctx.db.query("OrganizationTeamTable").collect();
    const members = onlyId
      ? await ctx.db.query("OrganizationMemberTable").withIndex("by_org", (q) => q.eq("organizationId", onlyId)).collect()
      : await ctx.db.query("OrganizationMemberTable").collect();

    const deptMembers = new Map<string, number>();
    const teamMembers = new Map<string, number>();
    members.forEach((m) => {
      if (m.departmentId) deptMembers.set(m.departmentId, (deptMembers.get(m.departmentId) ?? 0) + 1);
      if (m.teamId) teamMembers.set(m.teamId, (teamMembers.get(m.teamId) ?? 0) + 1);
    });

    const departments = await Promise.all(
      depts
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(async (d) => ({
          _id: d._id,
          organizationId: d.organizationId,
          name: d.name,
          managerUserId: d.managerUserId ?? null,
          managerName: await userName(ctx, d.managerUserId),
          memberCount: deptMembers.get(d._id) ?? 0,
          teams: await Promise.all(
            teams
              .filter((t) => t.departmentId === d._id)
              .sort((a, b) => a.name.localeCompare(b.name))
              .map(async (t) => ({
                _id: t._id,
                name: t.name,
                leadUserId: t.leadUserId ?? null,
                leadName: await userName(ctx, t.leadUserId),
                memberCount: teamMembers.get(t._id) ?? 0,
              }))
          ),
        }))
    );

    return {
      organizations: orgs.map((o) => ({
        _id: o._id,
        name: o.name,
        code: o.code,
        status: o.status,
        memberCount: members.filter((m) => m.organizationId === o._id).length,
      })),
      departments,
    };
  },
});

export const AdminCreateDepartment = mutation({
  args: {
    token: v.string(),
    organizationId: v.string(),
    name: v.string(),
    managerUserId: v.optional(v.id("UserTable")),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "departments.create", args.organizationId);
    const org = await getOrgOrThrow(ctx, args.organizationId);
    if (org.status === "Archived") throw new ConvexError({ code: "VALIDATION", message: "Archived organizations can't be changed." });
    const name = args.name.trim().replace(/\s+/g, " ").slice(0, 120);
    if (!name) throw new ConvexError({ code: "VALIDATION", fieldErrors: { name: "Department name is required." } });
    const siblings = await ctx.db
      .query("OrganizationDepartmentTable")
      .withIndex("by_org", (q) => q.eq("organizationId", org._id))
      .collect();
    if (siblings.some((d) => d.name.toLowerCase() === name.toLowerCase())) {
      throw new ConvexError({ code: "VALIDATION", fieldErrors: { name: `${org.name} already has a department named "${name}".` } });
    }
    if (args.managerUserId) await assertMemberOf(ctx, org._id, args.managerUserId);
    const now = Date.now();
    const deptId = await ctx.db.insert("OrganizationDepartmentTable", {
      organizationId: org._id,
      name,
      managerUserId: args.managerUserId,
      createdAt: now,
      updatedAt: now,
    });
    await recordAudit(ctx, {
      module: "Organization Management",
      action: "Department created",
      summary: `Created department ${name} in ${org.name}.`,
      targetType: "department",
      targetId: deptId,
      targetLabel: `${name} · ${org.name}`,
      organizationId: org._id,
      changes: args.managerUserId ? [{ field: "Manager", from: null, to: await userName(ctx, args.managerUserId) }] : undefined,
    });
    return deptId;
  },
});

export const AdminUpdateDepartment = mutation({
  args: {
    token: v.string(),
    departmentId: v.id("OrganizationDepartmentTable"),
    name: v.optional(v.string()),
    managerUserId: v.optional(v.union(v.id("UserTable"), v.null())),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "departments.update", await organizationOf(ctx, args.departmentId));
    const dept = await ctx.db.get(args.departmentId);
    if (!dept) throw new ConvexError({ code: "NOT_FOUND", message: "Department not found." });
    const patch: Partial<Doc<"OrganizationDepartmentTable">> = { updatedAt: Date.now() };
    if (args.name !== undefined) {
      const name = args.name.trim().replace(/\s+/g, " ").slice(0, 120);
      if (!name) throw new ConvexError({ code: "VALIDATION", fieldErrors: { name: "Department name is required." } });
      const siblings = await ctx.db
        .query("OrganizationDepartmentTable")
        .withIndex("by_org", (q) => q.eq("organizationId", dept.organizationId))
        .collect();
      if (siblings.some((d) => d._id !== dept._id && d.name.toLowerCase() === name.toLowerCase())) {
        throw new ConvexError({ code: "VALIDATION", fieldErrors: { name: `A department named "${name}" already exists.` } });
      }
      patch.name = name;
    }
    if (args.managerUserId !== undefined) {
      if (args.managerUserId) await assertMemberOf(ctx, dept.organizationId, args.managerUserId);
      patch.managerUserId = args.managerUserId ?? undefined;
    }
    await ctx.db.patch(dept._id, patch);
    const deptChanges = [
      ...(patch.name !== undefined && patch.name !== dept.name ? [{ field: "Name", from: dept.name, to: patch.name }] : []),
      ...(args.managerUserId !== undefined && (args.managerUserId ?? undefined) !== dept.managerUserId
        ? [{ field: "Manager", from: await userName(ctx, dept.managerUserId), to: await userName(ctx, args.managerUserId ?? undefined) }]
        : []),
    ];
    if (deptChanges.length > 0) {
      await recordAudit(ctx, {
        module: "Organization Management",
        action: "Department updated",
        summary: `Updated department ${patch.name ?? dept.name}.`,
        targetType: "department",
        targetId: dept._id,
        targetLabel: patch.name ?? dept.name,
        organizationId: dept.organizationId,
        changes: deptChanges,
      });
    }
    return dept._id;
  },
});

// Deletes a department and its teams. Members stay in the organization; their
// department/team assignment is cleared so nothing points at a removed record.
export const AdminDeleteDepartment = mutation({
  args: { token: v.string(), departmentId: v.id("OrganizationDepartmentTable") },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "departments.delete", await organizationOf(ctx, args.departmentId));
    const dept = await ctx.db.get(args.departmentId);
    if (!dept) return { members: 0, teams: 0 };
    const teams = await ctx.db
      .query("OrganizationTeamTable")
      .withIndex("by_department", (q) => q.eq("departmentId", dept._id))
      .collect();
    const members = await ctx.db
      .query("OrganizationMemberTable")
      .withIndex("by_department", (q) => q.eq("departmentId", dept._id))
      .collect();
    const now = Date.now();
    for (const m of members) await ctx.db.patch(m._id, { departmentId: undefined, teamId: undefined, updatedAt: now });
    for (const t of teams) await ctx.db.delete(t._id);
    await ctx.db.delete(dept._id);
    await recordAudit(ctx, {
      module: "Organization Management",
      action: "Department deleted",
      summary: `Deleted department ${dept.name} with ${teams.length} team(s); ${members.length} member(s) unassigned from it.`,
      targetType: "department",
      targetId: dept._id,
      targetLabel: dept.name,
      organizationId: dept.organizationId,
    });
    return { members: members.length, teams: teams.length };
  },
});

export const AdminCreateTeam = mutation({
  args: {
    token: v.string(),
    departmentId: v.id("OrganizationDepartmentTable"),
    name: v.string(),
    leadUserId: v.optional(v.id("UserTable")),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "departments.create", await organizationOf(ctx, args.departmentId));
    const dept = await ctx.db.get(args.departmentId);
    if (!dept) throw new ConvexError({ code: "NOT_FOUND", message: "Department not found." });
    const name = args.name.trim().replace(/\s+/g, " ").slice(0, 120);
    if (!name) throw new ConvexError({ code: "VALIDATION", fieldErrors: { name: "Team name is required." } });
    const siblings = await ctx.db
      .query("OrganizationTeamTable")
      .withIndex("by_department", (q) => q.eq("departmentId", dept._id))
      .collect();
    if (siblings.some((t) => t.name.toLowerCase() === name.toLowerCase())) {
      throw new ConvexError({ code: "VALIDATION", fieldErrors: { name: `${dept.name} already has a team named "${name}".` } });
    }
    if (args.leadUserId) await assertMemberOf(ctx, dept.organizationId, args.leadUserId);
    const now = Date.now();
    const teamId = await ctx.db.insert("OrganizationTeamTable", {
      organizationId: dept.organizationId,
      departmentId: dept._id,
      name,
      leadUserId: args.leadUserId,
      createdAt: now,
      updatedAt: now,
    });
    await recordAudit(ctx, {
      module: "Organization Management",
      action: "Team created",
      summary: `Created team ${name} in department ${dept.name}.`,
      targetType: "team",
      targetId: teamId,
      targetLabel: `${name} · ${dept.name}`,
      organizationId: dept.organizationId,
      changes: args.leadUserId ? [{ field: "Team lead", from: null, to: await userName(ctx, args.leadUserId) }] : undefined,
    });
    return teamId;
  },
});

export const AdminUpdateTeam = mutation({
  args: {
    token: v.string(),
    teamId: v.id("OrganizationTeamTable"),
    name: v.optional(v.string()),
    leadUserId: v.optional(v.union(v.id("UserTable"), v.null())),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "departments.update", await organizationOf(ctx, args.teamId));
    const team = await ctx.db.get(args.teamId);
    if (!team) throw new ConvexError({ code: "NOT_FOUND", message: "Team not found." });
    const patch: Partial<Doc<"OrganizationTeamTable">> = { updatedAt: Date.now() };
    if (args.name !== undefined) {
      const name = args.name.trim().replace(/\s+/g, " ").slice(0, 120);
      if (!name) throw new ConvexError({ code: "VALIDATION", fieldErrors: { name: "Team name is required." } });
      patch.name = name;
    }
    if (args.leadUserId !== undefined) {
      if (args.leadUserId) await assertMemberOf(ctx, team.organizationId, args.leadUserId);
      patch.leadUserId = args.leadUserId ?? undefined;
    }
    await ctx.db.patch(team._id, patch);
    const teamChanges = [
      ...(patch.name !== undefined && patch.name !== team.name ? [{ field: "Name", from: team.name, to: patch.name }] : []),
      ...(args.leadUserId !== undefined && (args.leadUserId ?? undefined) !== team.leadUserId
        ? [{ field: "Team lead", from: await userName(ctx, team.leadUserId), to: await userName(ctx, args.leadUserId ?? undefined) }]
        : []),
    ];
    if (teamChanges.length > 0) {
      await recordAudit(ctx, {
        module: "Organization Management",
        action: "Team updated",
        summary: `Updated team ${patch.name ?? team.name}.`,
        targetType: "team",
        targetId: team._id,
        targetLabel: patch.name ?? team.name,
        organizationId: team.organizationId,
        changes: teamChanges,
      });
    }
    return team._id;
  },
});

export const AdminDeleteTeam = mutation({
  args: { token: v.string(), teamId: v.id("OrganizationTeamTable") },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "departments.delete", await organizationOf(ctx, args.teamId));
    const team = await ctx.db.get(args.teamId);
    if (!team) return { members: 0 };
    const members = await ctx.db
      .query("OrganizationMemberTable")
      .withIndex("by_team", (q) => q.eq("teamId", team._id))
      .collect();
    const now = Date.now();
    for (const m of members) await ctx.db.patch(m._id, { teamId: undefined, updatedAt: now });
    await ctx.db.delete(team._id);
    await recordAudit(ctx, {
      module: "Organization Management",
      action: "Team deleted",
      summary: `Deleted team ${team.name}; ${members.length} member(s) unassigned from it.`,
      targetType: "team",
      targetId: team._id,
      targetLabel: team.name,
      organizationId: team.organizationId,
    });
    return { members: members.length };
  },
});

/* --------------------------------- Members -------------------------------- */

export const AdminListOrganizationMembers = query({
  args: { token: v.string(), organizationId: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "organization_members.view", args.organizationId);
    const orgId = ctx.db.normalizeId("OrganizationTable", args.organizationId);
    if (!orgId) return [];
    const [members, depts, teams] = await Promise.all([
      ctx.db.query("OrganizationMemberTable").withIndex("by_org", (q) => q.eq("organizationId", orgId)).collect(),
      ctx.db.query("OrganizationDepartmentTable").withIndex("by_org", (q) => q.eq("organizationId", orgId)).collect(),
      ctx.db.query("OrganizationTeamTable").withIndex("by_org", (q) => q.eq("organizationId", orgId)).collect(),
    ]);
    const deptById = new Map(depts.map((d) => [d._id as string, d]));
    const teamById = new Map(teams.map((t) => [t._id as string, t]));
    const managers = new Set(depts.map((d) => d.managerUserId).filter(Boolean) as string[]);
    const leads = new Set(teams.map((t) => t.leadUserId).filter(Boolean) as string[]);
    const rows = await Promise.all(
      members.map(async (m) => {
        const u = await ctx.db.get(m.userId);
        const dept = m.departmentId ? deptById.get(m.departmentId) : undefined;
        const team = m.teamId ? teamById.get(m.teamId) : undefined;
        return {
          memberId: m._id,
          userId: m.userId,
          name: u?.name ?? "",
          email: u?.email ?? "",
          imageUrl: u?.imageUrl ?? "",
          userCreatedAt: u?._creationTime ?? m.createdAt,
          departmentId: m.departmentId ?? null,
          departmentName: dept?.name ?? null,
          teamId: m.teamId ?? null,
          teamName: team?.name ?? null,
          isDepartmentManager: managers.has(m.userId),
          isTeamLead: leads.has(m.userId),
          addedAt: m.createdAt,
          addedBy: m.addedBy,
        };
      })
    );
    return rows.sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email));
  },
});

// Users that don't belong to any organization yet (for "Add Members").
export const AdminListUsersWithoutOrganization = query({
  args: { token: v.string(), search: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "organization_members.assign");
    const [users, members] = await Promise.all([
      ctx.db.query("UserTable").collect(),
      ctx.db.query("OrganizationMemberTable").collect(),
    ]);
    const taken = new Set(members.map((m) => m.userId as string));
    const term = (args.search ?? "").trim().toLowerCase();
    return users
      .filter((u) => !taken.has(u._id))
      .filter((u) => !term || u.name.toLowerCase().includes(term) || u.email.toLowerCase().includes(term))
      .sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email))
      .slice(0, 50)
      .map((u) => ({ _id: u._id, name: u.name, email: u.email, imageUrl: u.imageUrl }));
  },
});

async function assertPlacement(
  ctx: MutationCtx,
  organizationId: Id<"OrganizationTable">,
  departmentId: Id<"OrganizationDepartmentTable"> | null | undefined,
  teamId: Id<"OrganizationTeamTable"> | null | undefined
) {
  let dept = departmentId ? await ctx.db.get(departmentId) : null;
  if (departmentId && (!dept || dept.organizationId !== organizationId)) {
    throw new ConvexError({ code: "VALIDATION", message: "That department doesn't belong to this organization." });
  }
  if (teamId) {
    const team = await ctx.db.get(teamId);
    if (!team || team.organizationId !== organizationId) {
      throw new ConvexError({ code: "VALIDATION", message: "That team doesn't belong to this organization." });
    }
    if (dept && team.departmentId !== dept._id) {
      throw new ConvexError({ code: "VALIDATION", message: "That team belongs to a different department." });
    }
    dept = dept ?? (await ctx.db.get(team.departmentId));
  }
  return { departmentId: dept?._id, teamId: teamId ?? undefined };
}

export const AdminAddOrganizationMembers = mutation({
  args: {
    token: v.string(),
    organizationId: v.string(),
    userIds: v.array(v.id("UserTable")),
    departmentId: v.optional(v.id("OrganizationDepartmentTable")),
    teamId: v.optional(v.id("OrganizationTeamTable")),
    addedBy: v.string(),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "organization_members.assign", args.organizationId);
    const org = await getOrgOrThrow(ctx, args.organizationId);
    if (org.status === "Archived") throw new ConvexError({ code: "VALIDATION", message: "Archived organizations can't get new members." });
    const placement = await assertPlacement(ctx, org._id, args.departmentId, args.teamId);
    const now = Date.now();
    let added = 0;
    const skipped: string[] = [];
    const addedNames: string[] = [];
    for (const userId of args.userIds.slice(0, 200)) {
      const user = await ctx.db.get(userId);
      if (!user) continue;
      const existing = await ctx.db
        .query("OrganizationMemberTable")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .first();
      if (existing) {
        skipped.push(user.email);
        continue;
      }
      await ctx.db.insert("OrganizationMemberTable", {
        organizationId: org._id,
        userId,
        departmentId: placement.departmentId,
        teamId: placement.teamId,
        addedBy: args.addedBy,
        createdAt: now,
        updatedAt: now,
      });
      addedNames.push(user.name || user.email);
      added++;
    }
    if (added > 0) {
      await recordAudit(ctx, {
        module: "Organization Management",
        action: added === 1 ? "Member added" : "Members added",
        summary: `Added ${added} member(s) to ${org.name}: ${addedNames.slice(0, 10).join(", ")}${addedNames.length > 10 ? "…" : ""}.`,
        targetType: "organization",
        targetId: org._id,
        targetLabel: org.name,
        organizationId: org._id,
        metadata: skipped.length ? [{ label: "Skipped (already in an organization)", value: String(skipped.length) }] : undefined,
      });
    }
    return { added, skipped };
  },
});

export const AdminUpdateOrganizationMember = mutation({
  args: {
    token: v.string(),
    organizationId: v.string(),
    memberId: v.id("OrganizationMemberTable"),
    departmentId: v.union(v.id("OrganizationDepartmentTable"), v.null()),
    teamId: v.union(v.id("OrganizationTeamTable"), v.null()),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "organization_members.update", args.organizationId);
    const member = await ctx.db.get(args.memberId);
    if (!member || member.organizationId !== args.organizationId) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Member not found in this organization." });
    }
    const placement = await assertPlacement(ctx, member.organizationId, args.departmentId, args.teamId);
    await ctx.db.patch(member._id, { ...placement, updatedAt: Date.now() });
    if (placement.departmentId !== member.departmentId || placement.teamId !== member.teamId) {
      const label = async (id: Id<"OrganizationDepartmentTable"> | Id<"OrganizationTeamTable"> | undefined) =>
        id ? ((await ctx.db.get(id))?.name ?? null) : null;
      const memberUser = await ctx.db.get(member.userId);
      await recordAudit(ctx, {
        module: "Organization Management",
        action: "Member placement changed",
        summary: `Changed department/team for ${memberUser ? memberUser.name || memberUser.email : "a member"}.`,
        targetType: "member",
        targetId: member._id,
        targetLabel: memberUser ? memberUser.name || memberUser.email : "Member",
        organizationId: member.organizationId,
        changes: [
          { field: "Department", from: await label(member.departmentId), to: await label(placement.departmentId) },
          { field: "Team", from: await label(member.teamId), to: await label(placement.teamId) },
        ].filter((c) => c.from !== c.to),
      });
    }
    return member._id;
  },
});

// Removes users from their organization (their accounts are untouched) and
// clears any manager / team-lead position they held in it.
export const AdminRemoveOrganizationMembers = mutation({
  args: {
    token: v.string(),
    organizationId: v.string(),
    memberIds: v.array(v.id("OrganizationMemberTable")),
    performedBy: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "organization_members.delete", args.organizationId);
    let removed = 0;
    const now = Date.now();
    const removedNames: string[] = [];
    for (const id of args.memberIds.slice(0, 200)) {
      const m = await ctx.db.get(id);
      if (!m || m.organizationId !== args.organizationId) continue;
      const removedUser = await ctx.db.get(m.userId);
      removedNames.push(removedUser ? removedUser.name || removedUser.email : "Unknown user");
      const depts = await ctx.db
        .query("OrganizationDepartmentTable")
        .withIndex("by_org", (q) => q.eq("organizationId", m.organizationId))
        .collect();
      for (const d of depts) {
        if (d.managerUserId === m.userId) await ctx.db.patch(d._id, { managerUserId: undefined, updatedAt: now });
      }
      const teams = await ctx.db
        .query("OrganizationTeamTable")
        .withIndex("by_org", (q) => q.eq("organizationId", m.organizationId))
        .collect();
      for (const t of teams) {
        if (t.leadUserId === m.userId) await ctx.db.patch(t._id, { leadUserId: undefined, updatedAt: now });
      }
      if (m.seatAssignedAt) {
        // Removing a seat holder frees their seat (M5); recorded in seat history.
        const u = await ctx.db.get(m.userId);
        await ctx.db.insert("OrganizationSeatHistoryTable", {
          organizationId: m.organizationId,
          action: "Released",
          subject: u ? u.name || u.email : "Unknown user",
          userId: m.userId,
          detail: "Member removed from the organization.",
          performedBy: args.performedBy ?? "Administrator",
          createdAt: now,
        });
      }
      // A user who leaves the organization loses its role assignments (M6).
      await deleteOrganizationRoleAssignments(ctx, m.userId, m.organizationId);
      await ctx.db.delete(m._id);
      removed++;
    }
    if (removed > 0) {
      const orgRow = ctx.db.normalizeId("OrganizationTable", args.organizationId);
      const org = orgRow ? await ctx.db.get(orgRow) : null;
      await recordAudit(ctx, {
        module: "Organization Management",
        action: removed === 1 ? "Member removed" : "Members removed",
        summary: `Removed ${removed} member(s) from ${org?.name ?? "the organization"}: ${removedNames.slice(0, 10).join(", ")}${removedNames.length > 10 ? "…" : ""}. Their organization role assignments were removed.`,
        targetType: "organization",
        targetId: args.organizationId,
        targetLabel: org?.name ?? "Organization",
        organizationId: orgRow ?? undefined,
      });
    }
    return { removed };
  },
});

// userId -> organization / department / team names, for the M2 user screens.
export const AdminListMembershipSummaries = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "users.view");
    const [members, orgs, depts, teams] = await Promise.all([
      ctx.db.query("OrganizationMemberTable").collect(),
      ctx.db.query("OrganizationTable").collect(),
      ctx.db.query("OrganizationDepartmentTable").collect(),
      ctx.db.query("OrganizationTeamTable").collect(),
    ]);
    const orgById = new Map(orgs.map((o) => [o._id as string, o]));
    const deptById = new Map(depts.map((d) => [d._id as string, d]));
    const teamById = new Map(teams.map((t) => [t._id as string, t]));
    return members.map((m) => {
      const org = orgById.get(m.organizationId);
      return {
        userId: m.userId,
        organizationId: m.organizationId,
        organizationName: org?.name ?? null,
        organizationCode: org?.code ?? null,
        organizationStatus: org?.status ?? null,
        departmentName: m.departmentId ? (deptById.get(m.departmentId)?.name ?? null) : null,
        teamName: m.teamId ? (teamById.get(m.teamId)?.name ?? null) : null,
        joinedAt: m.createdAt,
      };
    });
  },
});
