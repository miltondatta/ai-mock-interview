import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requirePermission, resolvePrincipal } from "./adminRbac";
import { assertScope, permittedScope, scopeAllows, type OrgScope } from "./adminScope";
import { AUDIT_MODULES, type AuditModule, type AuditResult, type AuditSource } from "./platformCatalog";

// Activity & Audit Logs (M9).
//
// Write side: `recordAudit` is called by trusted Convex mutations (M4 org
// management, M6 RBAC, M7 plans, settings, M9 support). Next.js routes that
// act on Clerk (M2 user create/update/status) call AdminRecordAuditEvent;
// the actor is always resolved here from the administrator account, never
// taken from the caller. Nothing can update or delete an audit record.
//
// Read side: the directory merges AdminAuditLogTable with the logs that
// already existed (BillingAuditLogTable, JobMatchingConfigAuditTable,
// OrganizationSeatHistoryTable, manual invitations, bulk imports) so no
// operation is logged twice.

export type AuditChange = { field: string; from?: string | null; to?: string | null };

export type AuditEntry = {
  module: AuditModule;
  action: string;
  summary: string;
  result?: AuditResult;
  targetType?: string;
  targetId?: string;
  targetLabel?: string;
  organizationId?: Id<"OrganizationTable"> | null;
  changes?: AuditChange[];
  metadata?: { label: string; value: string }[];
  actor?: string; // defaults to the administrator account
  source?: "Admin panel" | "System";
};

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

// The admin panel's only identity: the administrator account (as VerifySession).
export async function auditActor(ctx: QueryCtx | MutationCtx) {
  const rows = await ctx.db.query("AdminTable").collect();
  return rows[0]?.username ?? "admin";
}

export function auditValue(v: unknown): string | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (Array.isArray(v)) return v.length ? v.map((x) => auditValue(x) ?? "").join(", ") : undefined;
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

// Field-level changes between two records (only fields that differ).
export function diffChanges(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  fields: [key: string, label: string][]
): AuditChange[] {
  const out: AuditChange[] = [];
  for (const [key, label] of fields) {
    const from = auditValue(before[key]);
    const to = auditValue(after[key]);
    if (from !== to) out.push({ field: label, from: from ?? null, to: to ?? null });
  }
  return out;
}

export async function recordAudit(ctx: MutationCtx, e: AuditEntry) {
  const actor = e.actor ?? (await auditActor(ctx));
  await ctx.db.insert("AdminAuditLogTable", {
    occurredAt: Date.now(),
    actor: clip(actor, 120),
    module: e.module,
    action: clip(e.action, 120),
    summary: clip(e.summary, 600),
    result: e.result ?? "Success",
    targetType: e.targetType,
    targetId: e.targetId,
    targetLabel: e.targetLabel ? clip(e.targetLabel, 200) : undefined,
    organizationId: e.organizationId ?? undefined,
    changes: e.changes?.length
      ? e.changes.slice(0, 40).map((c) => ({
          field: clip(c.field, 80),
          from: c.from ? clip(c.from, 400) : undefined,
          to: c.to ? clip(c.to, 400) : undefined,
        }))
      : undefined,
    metadata: e.metadata?.length ? e.metadata.slice(0, 20).map((m) => ({ label: clip(m.label, 80), value: clip(m.value, 400) })) : undefined,
    source: e.source ?? "Admin panel",
  });
}

// For Next.js routes that perform Clerk-side user actions (M2). Restricted
// to User Management events; actor resolved server-side.
export const AdminRecordAuditEvent = mutation({
  args: {
    token: v.string(),
    action: v.string(),
    summary: v.string(),
    result: v.union(v.literal("Success"), v.literal("Failure")),
    targetType: v.optional(v.string()),
    targetId: v.optional(v.string()),
    targetLabel: v.optional(v.string()),
    changes: v.optional(v.array(v.object({ field: v.string(), from: v.optional(v.string()), to: v.optional(v.string()) }))),
    metadata: v.optional(v.array(v.object({ label: v.string(), value: v.string() }))),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "users.view");
    await recordAudit(ctx, {
      module: "User Management",
      action: args.action,
      summary: args.summary,
      result: args.result,
      targetType: args.targetType,
      targetId: args.targetId,
      targetLabel: args.targetLabel,
      changes: args.changes,
      metadata: args.metadata,
    });
    return { recorded: true };
  },
});

/* --------------------------------- Reading -------------------------------- */

export type AuditEvent = {
  id: string; // "<source>:<document id>"
  source: AuditSource;
  occurredAt: number;
  actor: string;
  module: AuditModule;
  action: string;
  summary: string;
  target: string;
  organizationId: string | null;
  organizationName: string | null;
  result: AuditResult;
  origin: string; // "Admin panel" | "System"
  hasChanges: boolean;
};

const PER_SOURCE_LIMIT = 5000;

function str(v: unknown) {
  if (v === undefined || v === null) return "—";
  return typeof v === "string" ? v : JSON.stringify(v);
}

function seatModuleAction(action: string) {
  return action === "Capacity changed" ? "Seat capacity changed" : `Seat ${action.toLowerCase()}`;
}

async function loadEvents(ctx: QueryCtx, from: number, to: number) {
  const orgs = await ctx.db.query("OrganizationTable").collect();
  const orgName = new Map(orgs.map((o) => [o._id as string, o.name]));
  const events: AuditEvent[] = [];
  let truncated = false;
  const cap = <T,>(rows: T[]) => {
    if (rows.length >= PER_SOURCE_LIMIT) truncated = true;
    return rows;
  };
  const base = (organizationId: string | null | undefined) => ({
    organizationId: organizationId ?? null,
    organizationName: organizationId ? orgName.get(organizationId) ?? "Unknown organization" : null,
  });

  const admin = cap(
    await ctx.db
      .query("AdminAuditLogTable")
      .withIndex("by_occurredAt", (q) => q.gte("occurredAt", from).lte("occurredAt", to))
      .order("desc")
      .take(PER_SOURCE_LIMIT)
  );
  for (const r of admin) {
    events.push({
      id: `admin:${r._id}`,
      source: "admin",
      occurredAt: r.occurredAt,
      actor: r.actor,
      module: r.module as AuditModule,
      action: r.action,
      summary: r.summary,
      target: r.targetLabel ?? "—",
      ...base(r.organizationId),
      result: r.result === "Failure" ? "Failure" : "Success",
      origin: r.source,
      hasChanges: (r.changes?.length ?? 0) > 0,
    });
  }

  const billing = cap(
    await ctx.db
      .query("BillingAuditLogTable")
      .withIndex("by_creation_time", (q) => q.gte("_creationTime", from).lte("_creationTime", to))
      .order("desc")
      .take(PER_SOURCE_LIMIT)
  );
  const contractIds = [...new Set(billing.filter((b) => b.entityType === "contract").map((b) => b.entityId))];
  const contractNo = new Map<string, string>();
  for (const id of contractIds) {
    const cid = ctx.db.normalizeId("EnterpriseContractTable", id);
    const c = cid ? await ctx.db.get(cid) : null;
    if (c) contractNo.set(id, c.contractNumber);
  }
  for (const r of billing) {
    const isContract = r.entityType === "contract";
    events.push({
      id: `billing:${r._id}`,
      source: "billing",
      occurredAt: r.createdAt,
      actor: r.actor,
      module: isContract ? "Enterprise Contracts" : "Subscriptions",
      action: r.action,
      summary: r.summary,
      target: isContract ? `Contract ${contractNo.get(r.entityId) ?? r.entityId}` : `Subscriber ${r.entityId}`,
      ...base(r.organizationId),
      result: r.outcome === "Failed" ? "Failure" : "Success",
      origin: "Admin panel",
      hasChanges: false,
    });
  }

  const jm = cap(
    await ctx.db
      .query("JobMatchingConfigAuditTable")
      .withIndex("by_changedAt", (q) => q.gte("changedAt", from).lte("changedAt", to))
      .order("desc")
      .take(PER_SOURCE_LIMIT)
  );
  for (const r of jm) {
    events.push({
      id: `jobmatching:${r._id}`,
      source: "jobmatching",
      occurredAt: r.changedAt,
      actor: r.adminUsername,
      module: "System Configuration",
      action: "Job matching setting changed",
      summary: `${r.settingKey}: ${clip(str(r.previousValue), 80)} → ${clip(str(r.newValue), 80)}`,
      target: `Job Matching · ${r.settingKey}`,
      ...base(null),
      result: "Success",
      origin: "Admin panel",
      hasChanges: true,
    });
  }

  const seats = cap(
    await ctx.db
      .query("OrganizationSeatHistoryTable")
      .withIndex("by_creation_time", (q) => q.gte("_creationTime", from).lte("_creationTime", to))
      .order("desc")
      .take(PER_SOURCE_LIMIT)
  );
  for (const r of seats) {
    events.push({
      id: `seats:${r._id}`,
      source: "seats",
      occurredAt: r.createdAt,
      actor: r.performedBy,
      module: "Seat Allocation",
      action: seatModuleAction(r.action),
      summary: [r.subject, r.fromLabel || r.toLabel ? `${r.fromLabel ?? "—"} → ${r.toLabel ?? "—"}` : null, r.detail].filter(Boolean).join(" · ") || r.action,
      target: r.subject ?? orgName.get(r.organizationId) ?? "Organization",
      ...base(r.organizationId),
      result: "Success",
      origin: "Admin panel",
      hasChanges: !!(r.fromLabel || r.toLabel),
    });
  }

  // Manual invitations only - invitations sent by a bulk import are covered
  // by the import's own event.
  const invitations = cap(
    await ctx.db
      .query("AdminInvitationTable")
      .withIndex("by_creation_time", (q) => q.gte("_creationTime", from).lte("_creationTime", to))
      .order("desc")
      .take(PER_SOURCE_LIMIT)
  );
  for (const r of invitations) {
    if (r.importId) continue;
    events.push({
      id: `invitation:${r._id}`,
      source: "invitation",
      occurredAt: r.createdAt,
      actor: r.invitedBy,
      module: "User Management",
      action: r.resentFrom ? "Invitation resent" : "Invitation sent",
      summary: `Clerk invitation ${r.resentFrom ? "re-sent" : "sent"} to ${r.fullName ? `${r.fullName} (${r.email})` : r.email}.`,
      target: r.fullName || r.email,
      ...base(null),
      result: "Success",
      origin: "Admin panel",
      hasChanges: false,
    });
  }

  const imports = cap(
    await ctx.db
      .query("AdminUserImportTable")
      .withIndex("by_createdAt", (q) => q.gte("createdAt", from).lte("createdAt", to))
      .order("desc")
      .take(PER_SOURCE_LIMIT)
  );
  for (const r of imports) {
    events.push({
      id: `import:${r._id}`,
      source: "import",
      occurredAt: r.createdAt,
      actor: r.createdBy,
      module: "User Management",
      action: "Bulk user import",
      summary: `${r.fileName}: ${r.totalRecords} records, ${r.succeeded} succeeded, ${r.failed} failed (${r.status}).`,
      target: r.fileName,
      ...base(null),
      result: r.totalRecords > 0 && r.succeeded === 0 && r.failed > 0 ? "Failure" : "Success",
      origin: "Admin panel",
      hasChanges: false,
    });
  }

  return { events, truncated, orgs };
}

const listArgs = {
  token: v.string(),
  from: v.optional(v.number()),
  to: v.optional(v.number()),
  module: v.optional(v.string()),
  result: v.optional(v.string()),
  actor: v.optional(v.string()),
  organizationId: v.optional(v.string()),
  search: v.optional(v.string()),
  sort: v.optional(v.string()), // newest | oldest | actor | module
  page: v.optional(v.number()),
  pageSize: v.optional(v.number()),
  exporting: v.optional(v.boolean()),
};

export const AdminListAuditEvents = query({
  args: listArgs,
  handler: async (ctx, args) => {
    const p = await resolvePrincipal(ctx, args.token);
    const scope = permittedScope(p, "audit_logs.view");
    assertScope(scope, "audit_logs.view", args.organizationId);
    if (args.exporting && !p.platformPermissions.has("audit_logs.export")) {
      throw new ConvexError({ code: "FORBIDDEN", message: "You don't have permission to export audit events (audit_logs.export)." });
    }

    const to = args.to ?? Date.now();
    const from = args.from ?? 0;
    const { events, truncated, orgs } = await loadEvents(ctx, from, to);

    const visible = events.filter((e) => scopeAllows(scope, e.organizationId));
    const actors = [...new Set(visible.map((e) => e.actor))].sort((a, b) => a.localeCompare(b));
    const q = args.search?.trim().toLowerCase() ?? "";
    let rows = visible.filter(
      (e) =>
        (!args.module || e.module === args.module) &&
        (!args.result || e.result === args.result) &&
        (!args.actor || e.actor === args.actor) &&
        (!args.organizationId || e.organizationId === args.organizationId) &&
        (!q || [e.action, e.actor, e.target, e.summary, e.organizationName ?? ""].some((s) => s.toLowerCase().includes(q)))
    );
    const sort = args.sort ?? "newest";
    rows = rows.sort((a, b) => {
      if (sort === "oldest") return a.occurredAt - b.occurredAt;
      if (sort === "actor") return a.actor.localeCompare(b.actor) || b.occurredAt - a.occurredAt;
      if (sort === "module") return a.module.localeCompare(b.module) || b.occurredAt - a.occurredAt;
      return b.occurredAt - a.occurredAt;
    });

    const total = rows.length;
    const pageSize = args.exporting ? PER_SOURCE_LIMIT : Math.min(Math.max(args.pageSize ?? 25, 1), 100);
    const pageCount = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(Math.max(args.page ?? 1, 1), pageCount);
    return {
      events: rows.slice((page - 1) * pageSize, page * pageSize),
      total,
      page,
      pageSize,
      pageCount,
      truncated,
      facets: {
        actors,
        modules: [...AUDIT_MODULES],
        organizations: orgs.filter((o) => scopeAllows(scope, o._id)).map((o) => ({ _id: o._id as string, name: o.name })),
      },
      canExport: p.platformPermissions.has("audit_logs.export"),
      ipCollected: false,
    };
  },
});

export const AdminGetAuditEvent = query({
  args: { token: v.string(), id: v.string() },
  handler: async (ctx, args) => {
    const p = await resolvePrincipal(ctx, args.token);
    const scope: OrgScope = permittedScope(p, "audit_logs.view");
    assertScope(scope, "audit_logs.view");
    const [source, rawId] = args.id.split(":");
    const notFound = () => {
      throw new ConvexError({ code: "NOT_FOUND", message: "Audit event not found." });
    };

    type Detail = {
      changes: AuditChange[];
      metadata: { label: string; value: string }[];
      organizationId: string | null;
    };
    let detail: Detail | null = null;

    if (source === "admin") {
      const id = ctx.db.normalizeId("AdminAuditLogTable", rawId);
      const r = id ? await ctx.db.get(id) : null;
      if (r) {
        detail = {
          changes: r.changes ?? [],
          metadata: [
            ...(r.targetType ? [{ label: "Target type", value: r.targetType }] : []),
            ...(r.targetId ? [{ label: "Target ID", value: r.targetId }] : []),
            ...(r.metadata ?? []),
          ],
          organizationId: r.organizationId ?? null,
        };
      }
    } else if (source === "billing") {
      const id = ctx.db.normalizeId("BillingAuditLogTable", rawId);
      const r = id ? await ctx.db.get(id) : null;
      if (r) {
        detail = {
          changes: [],
          metadata: [
            { label: "Entity", value: `${r.entityType} ${r.entityId}` },
            ...(r.providerRef ? [{ label: "Provider reference", value: r.providerRef }] : []),
            { label: "Recorded in", value: "Subscription & contract action log (M8)" },
          ],
          organizationId: r.organizationId ?? null,
        };
      }
    } else if (source === "jobmatching") {
      const id = ctx.db.normalizeId("JobMatchingConfigAuditTable", rawId);
      const r = id ? await ctx.db.get(id) : null;
      if (r) {
        detail = {
          changes: [{ field: r.settingKey, from: clip(str(r.previousValue), 400), to: clip(str(r.newValue), 400) }],
          metadata: [{ label: "Recorded in", value: "Job matching configuration audit" }],
          organizationId: null,
        };
      }
    } else if (source === "seats") {
      const id = ctx.db.normalizeId("OrganizationSeatHistoryTable", rawId);
      const r = id ? await ctx.db.get(id) : null;
      if (r) {
        detail = {
          changes: r.fromLabel || r.toLabel ? [{ field: "Seat", from: r.fromLabel ?? null, to: r.toLabel ?? null }] : [],
          metadata: [
            ...(r.detail ? [{ label: "Detail", value: r.detail }] : []),
            { label: "Recorded in", value: "Seat allocation history (M5)" },
          ],
          organizationId: r.organizationId,
        };
      }
    } else if (source === "invitation") {
      const id = ctx.db.normalizeId("AdminInvitationTable", rawId);
      const r = id ? await ctx.db.get(id) : null;
      if (r) {
        detail = {
          changes: [],
          metadata: [
            { label: "Invitee email", value: r.email },
            { label: "Clerk invitation", value: r.clerkInvitationId },
            { label: "Expires", value: new Date(r.expiresAt).toISOString() },
            ...(r.resentFrom ? [{ label: "Replaces invitation", value: r.resentFrom }] : []),
          ],
          organizationId: null,
        };
      }
    } else if (source === "import") {
      const id = ctx.db.normalizeId("AdminUserImportTable", rawId);
      const r = id ? await ctx.db.get(id) : null;
      if (r) {
        detail = {
          changes: [],
          metadata: [
            { label: "Mode", value: r.mode === "invite" ? "Send invitations" : "Create accounts" },
            { label: "Status", value: r.status },
            { label: "Records", value: String(r.totalRecords) },
            { label: "Invalid / duplicate / existing", value: `${r.invalidRecords} / ${r.duplicateRecords} / ${r.existingRecords}` },
            { label: "Succeeded / failed", value: `${r.succeeded} / ${r.failed}` },
          ],
          organizationId: null,
        };
      }
    }
    if (!detail) return notFound();
    if (!scopeAllows(scope, detail.organizationId)) return notFound();

    // The list row (actor, action, target, result) for the same event.
    const { events } = await loadSingle(ctx, args.id);
    const event = events[0];
    if (!event) return notFound();
    return { event, ...detail, ipAddress: null as string | null };
  },
});

// Builds the directory row for one event (re-using the mapping above).
async function loadSingle(ctx: QueryCtx, id: string) {
  const doc = await getAuditDoc(ctx, id);
  if (!doc) return { events: [] as AuditEvent[] };
  const t = doc.time;
  const { events } = await loadEvents(ctx, t, t);
  return { events: events.filter((e) => e.id === id) };
}

async function getAuditDoc(ctx: QueryCtx, id: string): Promise<{ time: number } | null> {
  const [source, rawId] = id.split(":");
  const table = {
    admin: "AdminAuditLogTable",
    billing: "BillingAuditLogTable",
    jobmatching: "JobMatchingConfigAuditTable",
    seats: "OrganizationSeatHistoryTable",
    invitation: "AdminInvitationTable",
    import: "AdminUserImportTable",
  }[source] as
    | "AdminAuditLogTable"
    | "BillingAuditLogTable"
    | "JobMatchingConfigAuditTable"
    | "OrganizationSeatHistoryTable"
    | "AdminInvitationTable"
    | "AdminUserImportTable"
    | undefined;
  if (!table) return null;
  const nid = ctx.db.normalizeId(table, rawId);
  const doc = nid ? ((await ctx.db.get(nid)) as Doc<typeof table> | null) : null;
  if (!doc) return null;
  // The time each source is indexed/filtered by in loadEvents.
  const time =
    source === "admin"
      ? (doc as Doc<"AdminAuditLogTable">).occurredAt
      : source === "jobmatching"
        ? (doc as Doc<"JobMatchingConfigAuditTable">).changedAt
        : source === "import"
          ? (doc as Doc<"AdminUserImportTable">).createdAt
          : doc._creationTime;
  return { time };
}
