import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { getUserEffectivePermissions, principalHas, resolvePrincipal, type AdminPrincipal } from "./adminRbac";
import { assertScope, permittedScope, scopeAllows } from "./adminScope";
import { auditActor, recordAudit, type AuditChange } from "./auditLog";
import {
  TICKET_CATEGORIES,
  TICKET_CHANNELS,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  isTicketPriority,
  isTicketStatus,
} from "./platformCatalog";

// Support Management (M9) - minimum viable support model.
//
// VivaLoops had no ticket system, contact form or email provider, so tickets
// are logged by administrators on a requester's behalf (e.g. from the
// support email address in General Settings). Customer-visible responses are
// stored with delivery "not_sent": no email/notification service exists, so
// nothing is sent and the UI says so. Internal notes are never
// customer-visible. Every operation checks the M6 support.* permissions in
// the ticket's organization (tickets without an organization need platform
// permissions) and is written to the audit log.

const MAX_BODY = 5000;

function fail(code: string, message: string, fieldErrors?: Record<string, string>): never {
  throw new ConvexError({ code, message, fieldErrors });
}

function can(p: AdminPrincipal, permission: string, organizationId: string | null | undefined) {
  return principalHas(p, permission, organizationId ?? null);
}

function requireOn(p: AdminPrincipal, permission: string, organizationId: string | null | undefined) {
  if (!can(p, permission, organizationId)) fail("FORBIDDEN", `You don't have permission to perform this action (${permission}).`);
}

async function getTicket(ctx: QueryCtx | MutationCtx, id: string) {
  const tid = ctx.db.normalizeId("SupportTicketTable", id);
  const t = tid ? await ctx.db.get(tid) : null;
  if (!t) fail("NOT_FOUND", "Ticket not found.");
  return t;
}

async function nextTicketNumber(ctx: MutationCtx) {
  const last = await ctx.db.query("SupportTicketTable").withIndex("by_number").order("desc").first();
  const n = last ? Number(last.ticketNumber.replace(/^TCK-/, "")) : 1000;
  return `TCK-${(Number.isFinite(n) ? n : 1000) + 1}`;
}

/* --------------------------------- Queries -------------------------------- */

export const AdminListSupportTickets = query({
  args: {
    token: v.string(),
    search: v.optional(v.string()),
    status: v.optional(v.string()),
    priority: v.optional(v.string()),
    category: v.optional(v.string()),
    assignee: v.optional(v.string()), // assigneeKey, or "unassigned"
    organizationId: v.optional(v.string()),
    from: v.optional(v.number()),
    to: v.optional(v.number()),
    sort: v.optional(v.string()), // updated | created | priority | status
    page: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const p = await resolvePrincipal(ctx, args.token);
    const scope = permittedScope(p, "support.view");
    assertScope(scope, "support.view", args.organizationId);

    const [tickets, orgs] = await Promise.all([ctx.db.query("SupportTicketTable").collect(), ctx.db.query("OrganizationTable").collect()]);
    const orgName = new Map(orgs.map((o) => [o._id as string, o.name]));
    const visible = tickets.filter((t) => scopeAllows(scope, t.organizationId));

    const statusCounts = Object.fromEntries(TICKET_STATUSES.map((s) => [s, visible.filter((t) => t.status === s).length]));
    const q = args.search?.trim().toLowerCase() ?? "";
    const priorityRank = (x: string) => TICKET_PRIORITIES.indexOf(x as (typeof TICKET_PRIORITIES)[number]);
    const rows = visible
      .filter(
        (t) =>
          (!args.status || t.status === args.status) &&
          (!args.priority || t.priority === args.priority) &&
          (!args.category || t.category === args.category) &&
          (!args.assignee || (args.assignee === "unassigned" ? !t.assigneeKey : t.assigneeKey === args.assignee)) &&
          (!args.organizationId || t.organizationId === args.organizationId) &&
          (args.from === undefined || t.createdAt >= args.from) &&
          (args.to === undefined || t.createdAt <= args.to) &&
          (!q || [t.ticketNumber, t.subject, t.requesterName, t.requesterEmail].some((s) => s.toLowerCase().includes(q)))
      )
      .sort((a, b) => {
        if (args.sort === "created") return b.createdAt - a.createdAt;
        if (args.sort === "priority") return priorityRank(b.priority) - priorityRank(a.priority) || b.updatedAt - a.updatedAt;
        if (args.sort === "status") return TICKET_STATUSES.indexOf(a.status as never) - TICKET_STATUSES.indexOf(b.status as never) || b.updatedAt - a.updatedAt;
        return b.updatedAt - a.updatedAt;
      });

    const pageSize = 20;
    const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
    const page = Math.min(Math.max(args.page ?? 1, 1), pageCount);
    const assignees = new Map<string, string>();
    for (const t of visible) if (t.assigneeKey) assignees.set(t.assigneeKey, t.assigneeLabel ?? t.assigneeKey);

    return {
      tickets: rows.slice((page - 1) * pageSize, page * pageSize).map((t) => ({
        _id: t._id as string,
        ticketNumber: t.ticketNumber,
        subject: t.subject,
        requesterName: t.requesterName,
        organizationId: (t.organizationId ?? null) as string | null,
        organizationName: t.organizationId ? orgName.get(t.organizationId) ?? "Unknown organization" : null,
        category: t.category,
        priority: t.priority,
        status: t.status,
        assigneeLabel: t.assigneeLabel ?? null,
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
      })),
      total: rows.length,
      page,
      pageCount,
      statusCounts,
      facets: {
        assignees: [...assignees.entries()].map(([key, label]) => ({ key, label })).sort((a, b) => a.label.localeCompare(b.label)),
        organizations: orgs.filter((o) => scopeAllows(scope, o._id)).map((o) => ({ _id: o._id as string, name: o.name })),
      },
      access: {
        canCreate: scope.all ? principalHas(p, "support.create") : [...scope.orgIds].some((id) => principalHas(p, "support.create", id)),
      },
    };
  },
});

// Administrators a ticket can be assigned to: the admin panel administrator
// account, plus VivaLoops users whose M6 role grants support.update for the
// ticket's organization (or platform-wide).
async function assigneeOptions(ctx: QueryCtx | MutationCtx, organizationId: string | null) {
  const options: { key: string; label: string }[] = [];
  const admin = await auditActor(ctx);
  options.push({ key: `admin:${admin}`, label: `${admin} (Administrator)` });
  const assignments = await ctx.db.query("RoleAssignmentTable").collect();
  const userIds = [...new Set(assignments.map((a) => a.userId))];
  for (const userId of userIds) {
    const eff = await getUserEffectivePermissions(ctx, userId);
    const ok = eff.platform.includes("support.update") || (organizationId ? (eff.organizations[organizationId] ?? []).includes("support.update") : false);
    if (!ok) continue;
    const u = await ctx.db.get(userId);
    if (u) options.push({ key: `user:${u._id}`, label: u.name || u.email });
  }
  return options;
}

export const AdminGetSupportTicket = query({
  args: { token: v.string(), id: v.string() },
  handler: async (ctx, args) => {
    const p = await resolvePrincipal(ctx, args.token);
    const t = await getTicket(ctx, args.id);
    if (!can(p, "support.view", t.organizationId)) fail("NOT_FOUND", "Ticket not found.");
    const [messages, org, requester] = await Promise.all([
      ctx.db
        .query("SupportTicketMessageTable")
        .withIndex("by_ticket", (q) => q.eq("ticketId", t._id))
        .collect(),
      t.organizationId ? ctx.db.get(t.organizationId) : null,
      t.requesterUserId ? ctx.db.get(t.requesterUserId) : null,
    ]);
    const orgId = (t.organizationId ?? null) as string | null;
    return {
      ticket: {
        _id: t._id as string,
        ticketNumber: t.ticketNumber,
        subject: t.subject,
        description: t.description,
        category: t.category,
        priority: t.priority,
        status: t.status,
        channel: t.channel,
        requesterName: t.requesterName,
        requesterEmail: t.requesterEmail,
        requesterUserId: (t.requesterUserId ?? null) as string | null,
        requesterRegistered: !!requester,
        organizationId: orgId,
        organizationName: org?.name ?? null,
        assigneeKey: t.assigneeKey ?? null,
        assigneeLabel: t.assigneeLabel ?? null,
        resolution: t.resolution ?? null,
        createdBy: t.createdBy,
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
        resolvedAt: t.resolvedAt ?? null,
        closedAt: t.closedAt ?? null,
      },
      messages: messages.map((m) => ({
        _id: m._id as string,
        kind: m.kind,
        author: m.author,
        body: m.body,
        fromStatus: m.fromStatus ?? null,
        toStatus: m.toStatus ?? null,
        delivery: m.delivery ?? null,
        createdAt: m.createdAt,
      })),
      assignees: can(p, "support.assign", orgId) ? await assigneeOptions(ctx, orgId) : [],
      access: {
        canUpdate: can(p, "support.update", orgId),
        canAssign: can(p, "support.assign", orgId),
        canManage: can(p, "support.manage", orgId),
      },
      deliveryAvailable: false, // no email/notification service is configured
    };
  },
});

// Requester lookup for "Log ticket" (registered VivaLoops users).
export const AdminSearchSupportRequesters = query({
  args: { token: v.string(), search: v.string() },
  handler: async (ctx, args) => {
    const p = await resolvePrincipal(ctx, args.token);
    const scope = permittedScope(p, "support.create");
    assertScope(scope, "support.create");
    const q = args.search.trim().toLowerCase();
    if (q.length < 2) return [];
    const [users, members, orgs] = await Promise.all([
      ctx.db.query("UserTable").collect(),
      ctx.db.query("OrganizationMemberTable").collect(),
      ctx.db.query("OrganizationTable").collect(),
    ]);
    const memberOrg = new Map(members.map((m) => [m.userId as string, m.organizationId as string]));
    const orgName = new Map(orgs.map((o) => [o._id as string, o.name]));
    return users
      .filter((u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q))
      .filter((u) => scopeAllows(scope, memberOrg.get(u._id)))
      .slice(0, 10)
      .map((u) => {
        const orgId = memberOrg.get(u._id) ?? null;
        return { _id: u._id as string, name: u.name || u.email, email: u.email, organizationName: orgId ? orgName.get(orgId) ?? null : null };
      });
  },
});

/* -------------------------------- Mutations ------------------------------- */

export const AdminCreateSupportTicket = mutation({
  args: {
    token: v.string(),
    subject: v.string(),
    description: v.string(),
    category: v.string(),
    priority: v.string(),
    channel: v.string(),
    requesterUserId: v.optional(v.string()),
    requesterName: v.optional(v.string()),
    requesterEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const p = await resolvePrincipal(ctx, args.token);
    const subject = args.subject.trim().replace(/\s+/g, " ").slice(0, 200);
    const description = args.description.trim().slice(0, MAX_BODY);
    const fieldErrors: Record<string, string> = {};
    if (!subject) fieldErrors.subject = "Subject is required.";
    if (!description) fieldErrors.description = "Describe the request.";
    if (!(TICKET_CATEGORIES as readonly string[]).includes(args.category)) fieldErrors.category = "Select a category.";
    if (!isTicketPriority(args.priority)) fieldErrors.priority = "Select a priority.";
    if (!(TICKET_CHANNELS as readonly string[]).includes(args.channel)) fieldErrors.channel = "Select how the request was received.";

    // Requester: a registered user (organization from their membership), or
    // a name + email for someone without an account.
    let requester: Doc<"UserTable"> | null = null;
    if (args.requesterUserId) {
      const uid = ctx.db.normalizeId("UserTable", args.requesterUserId);
      requester = uid ? await ctx.db.get(uid) : null;
      if (!requester) fieldErrors.requester = "Select a valid requester.";
    }
    const email = (requester?.email ?? args.requesterEmail ?? "").trim().toLowerCase();
    const name = (requester ? requester.name || requester.email : args.requesterName ?? "").trim().slice(0, 120);
    if (!requester) {
      if (!name) fieldErrors.requesterName = "Requester name is required.";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fieldErrors.requesterEmail = "Enter a valid email address.";
      else {
        // Link to the registered user with this email, if one exists.
        const match = (await ctx.db.query("UserTable").collect()).find((u) => u.email.toLowerCase() === email);
        if (match) requester = match;
      }
    }
    if (Object.keys(fieldErrors).length > 0) fail("VALIDATION", "Please fix the highlighted fields.", fieldErrors);

    const membership = requester
      ? await ctx.db
          .query("OrganizationMemberTable")
          .withIndex("by_user", (q) => q.eq("userId", requester!._id))
          .first()
      : null;
    const organizationId = membership?.organizationId;
    requireOn(p, "support.create", organizationId);

    const now = Date.now();
    const actor = await auditActor(ctx);
    const ticketNumber = await nextTicketNumber(ctx);
    const ticketId = await ctx.db.insert("SupportTicketTable", {
      ticketNumber,
      subject,
      description,
      category: args.category,
      priority: args.priority,
      status: "Open",
      channel: args.channel,
      requesterUserId: requester?._id,
      requesterName: name,
      requesterEmail: email,
      organizationId,
      createdBy: actor,
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.insert("SupportTicketMessageTable", {
      ticketId,
      kind: "request",
      author: name,
      body: description,
      createdAt: now,
    });
    await ctx.db.insert("SupportTicketMessageTable", {
      ticketId,
      kind: "event",
      author: actor,
      body: `Ticket logged from ${args.channel.toLowerCase()} request`,
      toStatus: "Open",
      createdAt: now,
    });
    await recordAudit(ctx, {
      module: "Support",
      action: "Ticket created",
      summary: `Logged ${ticketNumber} "${subject}" for ${name} (${args.priority}, ${args.category}).`,
      targetType: "ticket",
      targetId: ticketId,
      targetLabel: ticketNumber,
      organizationId,
      actor,
    });
    return { ticketId: ticketId as string, ticketNumber };
  },
});

// Customer-visible response or internal note.
export const AdminAddTicketMessage = mutation({
  args: { token: v.string(), ticketId: v.string(), kind: v.union(v.literal("response"), v.literal("note")), body: v.string() },
  handler: async (ctx, args) => {
    const p = await resolvePrincipal(ctx, args.token);
    const t = await getTicket(ctx, args.ticketId);
    requireOn(p, "support.update", t.organizationId);
    const body = args.body.trim().slice(0, MAX_BODY);
    if (!body) fail("VALIDATION", args.kind === "response" ? "Write a response first." : "Write a note first.");
    if (args.kind === "response" && t.status === "Closed") fail("VALIDATION", "Reopen the ticket before responding.");
    const now = Date.now();
    const actor = await auditActor(ctx);
    await ctx.db.insert("SupportTicketMessageTable", {
      ticketId: t._id,
      kind: args.kind,
      author: actor,
      body,
      delivery: args.kind === "response" ? "not_sent" : undefined,
      createdAt: now,
    });
    await ctx.db.patch(t._id, { updatedAt: now });
    await recordAudit(ctx, {
      module: "Support",
      action: args.kind === "response" ? "Response recorded" : "Internal note added",
      summary:
        args.kind === "response"
          ? `Recorded a customer-visible response on ${t.ticketNumber} (not delivered: no email service is configured).`
          : `Added an internal note on ${t.ticketNumber}.`,
      targetType: "ticket",
      targetId: t._id,
      targetLabel: t.ticketNumber,
      organizationId: t.organizationId,
      actor,
    });
    return { delivered: false };
  },
});

// Status, priority, category and assignment changes. Closing/reopening needs
// support.manage, assignment needs support.assign, the rest support.update.
export const AdminUpdateSupportTicket = mutation({
  args: {
    token: v.string(),
    ticketId: v.string(),
    status: v.optional(v.string()),
    priority: v.optional(v.string()),
    category: v.optional(v.string()),
    assigneeKey: v.optional(v.string()), // "" = unassign
    resolution: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const p = await resolvePrincipal(ctx, args.token);
    const t = await getTicket(ctx, args.ticketId);
    const orgId = (t.organizationId ?? null) as string | null;
    const now = Date.now();
    const actor = await auditActor(ctx);
    const patch: Partial<Doc<"SupportTicketTable">> = {};
    const changes: AuditChange[] = [];
    const events: { body: string; fromStatus?: string; toStatus?: string }[] = [];

    if (args.status !== undefined && args.status !== t.status) {
      if (!isTicketStatus(args.status)) fail("VALIDATION", "Select a valid status.");
      const closing = args.status === "Closed";
      const reopening = t.status === "Closed";
      requireOn(p, closing || reopening ? "support.manage" : "support.update", orgId);
      patch.status = args.status;
      if (args.status === "Resolved") patch.resolvedAt = now;
      if (closing) patch.closedAt = now;
      if (reopening) patch.closedAt = undefined;
      if (args.status !== "Resolved" && args.status !== "Closed") patch.resolvedAt = undefined;
      changes.push({ field: "Status", from: t.status, to: args.status });
      events.push({ body: `Status changed`, fromStatus: t.status, toStatus: args.status });
    }
    if (args.resolution !== undefined) {
      const resolution = args.resolution.trim().slice(0, MAX_BODY);
      if (resolution !== (t.resolution ?? "")) {
        requireOn(p, "support.update", orgId);
        patch.resolution = resolution || undefined;
        changes.push({ field: "Resolution", from: t.resolution ? "Set" : null, to: resolution ? "Updated" : null });
      }
    }
    if (args.priority !== undefined && args.priority !== t.priority) {
      if (!isTicketPriority(args.priority)) fail("VALIDATION", "Select a valid priority.");
      requireOn(p, "support.update", orgId);
      patch.priority = args.priority;
      changes.push({ field: "Priority", from: t.priority, to: args.priority });
      events.push({ body: `Priority changed from ${t.priority} to ${args.priority}` });
    }
    if (args.category !== undefined && args.category !== t.category) {
      if (!(TICKET_CATEGORIES as readonly string[]).includes(args.category)) fail("VALIDATION", "Select a valid category.");
      requireOn(p, "support.update", orgId);
      patch.category = args.category;
      changes.push({ field: "Category", from: t.category, to: args.category });
      events.push({ body: `Category changed from ${t.category} to ${args.category}` });
    }
    if (args.assigneeKey !== undefined && args.assigneeKey !== (t.assigneeKey ?? "")) {
      requireOn(p, "support.assign", orgId);
      let label: string | undefined;
      if (args.assigneeKey) {
        const option = (await assigneeOptions(ctx, orgId)).find((o) => o.key === args.assigneeKey);
        if (!option) fail("VALIDATION", "That administrator can't be assigned to this ticket.");
        label = option.label;
      }
      patch.assigneeKey = args.assigneeKey || undefined;
      patch.assigneeLabel = label;
      changes.push({ field: "Assigned to", from: t.assigneeLabel ?? "Unassigned", to: label ?? "Unassigned" });
      events.push({ body: label ? `Assigned to ${label}` : "Unassigned" });
    }

    if (changes.length === 0) return { changed: false };
    await ctx.db.patch(t._id, { ...patch, updatedAt: now });
    for (const e of events) {
      await ctx.db.insert("SupportTicketMessageTable", { ticketId: t._id, kind: "event", author: actor, ...e, createdAt: now });
    }
    await recordAudit(ctx, {
      module: "Support",
      action:
        patch.status === "Closed"
          ? "Ticket closed"
          : t.status === "Closed" && patch.status
            ? "Ticket reopened"
            : changes.length === 1 && changes[0].field === "Assigned to"
              ? "Ticket assigned"
              : "Ticket updated",
      summary: `${t.ticketNumber}: ${changes.map((c) => `${c.field} ${c.from ?? "—"} → ${c.to ?? "—"}`).join("; ")}.`,
      targetType: "ticket",
      targetId: t._id,
      targetLabel: t.ticketNumber,
      organizationId: t.organizationId,
      changes,
      actor,
    });
    return { changed: true };
  },
});

