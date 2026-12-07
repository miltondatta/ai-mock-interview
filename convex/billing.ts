import { mutation, query, MutationCtx, QueryCtx } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { Doc, Id } from "./_generated/dataModel";
import { principalHas, requirePermission, resolvePrincipal, type AdminPrincipal } from "./adminRbac";

// Subscription Management, Enterprise Contracts & Billing (M8).
//
// - Subscriptions are owned by Clerk Billing and are never stored here; this
//   module only supplies the app-side context (organization membership) and
//   records administrator actions taken on them.
// - Enterprise contracts (EnterpriseContractTable) are app-owned commercial
//   agreements with M4 organizations.
// - No invoice or payment records exist anywhere in the app or in Clerk's
//   backend API, so none are created.
// Every admin function is RBAC-protected (M6 catalogue: subscriptions.*,
// contracts.*, billing.view).

// Contract statuses: "Pending" | "Active" | "Expired" | "Terminated".
const BILLING_FREQUENCIES = ["Monthly", "Quarterly", "Semi-annual", "Annual", "One-time", "Custom"];
const VALUE_PERIODS = ["Annual", "Total contract"];
const DAY = 24 * 60 * 60 * 1000;

function clean(s: string | undefined, max: number) {
  const t = (s ?? "").trim().slice(0, max);
  return t || undefined;
}

async function log(
  ctx: MutationCtx,
  entry: {
    entityType: "subscription" | "contract";
    entityId: string;
    action: string;
    summary: string;
    outcome?: "Succeeded" | "Failed";
    providerRef?: string;
    organizationId?: Id<"OrganizationTable">;
    actor: string;
  }
) {
  await ctx.db.insert("BillingAuditLogTable", {
    entityType: entry.entityType,
    entityId: entry.entityId,
    action: entry.action,
    summary: entry.summary.slice(0, 500),
    outcome: entry.outcome ?? "Succeeded",
    providerRef: entry.providerRef,
    organizationId: entry.organizationId,
    actor: entry.actor.slice(0, 120),
    createdAt: Date.now(),
  });
}

/* --------------------------------- Access ---------------------------------- */

function accessOf(p: AdminPrincipal) {
  return {
    canViewSubscriptions: principalHas(p, "subscriptions.view"),
    canManageSubscriptions: principalHas(p, "subscriptions.manage"),
    canViewBilling: principalHas(p, "billing.view"),
    canViewContracts: principalHas(p, "contracts.view"),
    canCreateContracts: principalHas(p, "contracts.create"),
    canUpdateContracts: principalHas(p, "contracts.update"),
    canManageContracts: principalHas(p, "contracts.manage"),
    canViewPlans: principalHas(p, "plans.view"),
  };
}

export type BillingAccess = ReturnType<typeof accessOf>;

// Viewer capabilities for the billing screens (UI hints and API-route
// filtering of financial fields; every mutation re-checks).
export const AdminGetBillingAccess = query({
  args: { token: v.string() },
  handler: async (ctx, args) => accessOf(await resolvePrincipal(ctx, args.token)),
});

/* ------------------------------ Subscriptions ------------------------------ */

// Organization membership of VivaLoops users, keyed by lowercased email, for
// the subscription directory (Clerk users are matched by email, as in M2).
export const AdminGetSubscriberContext = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "subscriptions.view");
    const members = await ctx.db.query("OrganizationMemberTable").collect();
    const orgs = new Map<string, Doc<"OrganizationTable"> | null>();
    const out: { email: string; userId: string; organizationId: string; organizationName: string; seatAssigned: boolean }[] = [];
    for (const m of members) {
      const user = await ctx.db.get(m.userId);
      if (!user) continue;
      if (!orgs.has(m.organizationId)) orgs.set(m.organizationId, await ctx.db.get(m.organizationId));
      const org = orgs.get(m.organizationId);
      if (!org) continue;
      out.push({
        email: user.email.toLowerCase(),
        userId: user._id,
        organizationId: org._id,
        organizationName: org.name,
        seatAssigned: !!m.seatAssignedAt,
      });
    }
    return out;
  },
});

// Called by the API route after a Clerk operation (successful or not) so the
// action is attributable. Permission is checked again here.
export const AdminLogSubscriptionAction = mutation({
  args: {
    token: v.string(),
    clerkUserId: v.string(),
    action: v.string(),
    summary: v.string(),
    outcome: v.string(),
    providerRef: v.optional(v.string()),
    actor: v.string(),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "subscriptions.manage");
    await log(ctx, {
      entityType: "subscription",
      entityId: args.clerkUserId.slice(0, 100),
      action: args.action.slice(0, 60),
      summary: args.summary,
      outcome: args.outcome === "Failed" ? "Failed" : "Succeeded",
      providerRef: args.providerRef?.slice(0, 100),
      actor: args.actor,
    });
    return { ok: true };
  },
});

export const AdminListSubscriptionLog = query({
  args: { token: v.string(), clerkUserId: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "subscriptions.view");
    const rows = await ctx.db
      .query("BillingAuditLogTable")
      .withIndex("by_entity", (q) => q.eq("entityType", "subscription").eq("entityId", args.clerkUserId))
      .order("desc")
      .take(100);
    return rows.map((r) => ({ action: r.action, summary: r.summary, outcome: r.outcome, actor: r.actor, createdAt: r.createdAt }));
  },
});

/* -------------------------------- Contracts -------------------------------- */

type ContractInput = {
  organizationId: string;
  name: string;
  description?: string;
  planKey?: string;
  termStart: number;
  termEnd: number;
  seatCommitment?: number | null;
  contractValue?: number | null; // major units
  currency?: string;
  valuePeriod?: string;
  billingFrequency?: string;
  paymentTerms?: string;
  autoRenew?: boolean;
  renewalNoticeDays?: number | null;
  accountOwner?: string;
  customerContactName?: string;
  customerContactEmail?: string;
  notes?: string;
};

const contractFields = {
  organizationId: v.string(),
  name: v.string(),
  description: v.optional(v.string()),
  planKey: v.optional(v.string()),
  termStart: v.number(),
  termEnd: v.number(),
  seatCommitment: v.optional(v.union(v.number(), v.null())),
  contractValue: v.optional(v.union(v.number(), v.null())),
  currency: v.optional(v.string()),
  valuePeriod: v.optional(v.string()),
  billingFrequency: v.optional(v.string()),
  paymentTerms: v.optional(v.string()),
  autoRenew: v.optional(v.boolean()),
  renewalNoticeDays: v.optional(v.union(v.number(), v.null())),
  accountOwner: v.optional(v.string()),
  customerContactName: v.optional(v.string()),
  customerContactEmail: v.optional(v.string()),
  notes: v.optional(v.string()),
};

async function validateContract(ctx: MutationCtx, input: ContractInput, p: AdminPrincipal) {
  const fieldErrors: Record<string, string> = {};
  const orgId = ctx.db.normalizeId("OrganizationTable", input.organizationId);
  const org = orgId ? await ctx.db.get(orgId) : null;
  if (!org) fieldErrors.organizationId = "Select an organization.";
  else if (org.status === "Archived") fieldErrors.organizationId = "Archived organizations can't have new contracts.";
  const name = input.name.trim().replace(/\s+/g, " ").slice(0, 120);
  if (!name) fieldErrors.name = "Contract name is required.";
  if (!Number.isFinite(input.termStart)) fieldErrors.termStart = "Enter a start date.";
  if (!Number.isFinite(input.termEnd)) fieldErrors.termEnd = "Enter an end date.";
  else if (input.termEnd <= input.termStart) fieldErrors.termEnd = "The end date must be after the start date.";
  const seat = input.seatCommitment;
  if (seat !== null && seat !== undefined && (!Number.isInteger(seat) || seat < 1 || seat > 1_000_000)) {
    fieldErrors.seatCommitment = "Enter a whole number of seats between 1 and 1,000,000.";
  }
  let planKey: string | undefined;
  if (input.planKey?.trim()) {
    planKey = input.planKey.trim().slice(0, 120);
    // Plans are identified by M7 plan keys; existence of Clerk plans is
    // checked by the API route (Clerk isn't reachable from Convex).
  }
  const hasValue = input.contractValue !== null && input.contractValue !== undefined;
  if (hasValue) {
    if (!principalHas(p, "billing.view")) throw new ConvexError({ code: "FORBIDDEN", message: "You can't set contract values." });
    if (!Number.isFinite(input.contractValue) || (input.contractValue as number) < 0 || (input.contractValue as number) > 1e10) {
      fieldErrors.contractValue = "Enter a valid amount.";
    }
  }
  const currency = (input.currency ?? "USD").trim().toUpperCase();
  if (hasValue && !/^[A-Z]{3}$/.test(currency)) fieldErrors.currency = "Use a 3-letter currency code, e.g. USD.";
  if (input.valuePeriod && !VALUE_PERIODS.includes(input.valuePeriod)) fieldErrors.valuePeriod = "Select a value period.";
  if (input.billingFrequency && !BILLING_FREQUENCIES.includes(input.billingFrequency)) fieldErrors.billingFrequency = "Select a billing frequency.";
  const notice = input.renewalNoticeDays;
  if (notice !== null && notice !== undefined && (!Number.isInteger(notice) || notice < 0 || notice > 365)) {
    fieldErrors.renewalNoticeDays = "Enter 0–365 days.";
  }
  const email = clean(input.customerContactEmail, 200)?.toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fieldErrors.customerContactEmail = "Enter a valid email address.";
  if (Object.keys(fieldErrors).length > 0) throw new ConvexError({ code: "VALIDATION", fieldErrors });
  return {
    org: org!,
    data: {
      organizationId: org!._id,
      name,
      description: clean(input.description, 1000),
      planKey,
      termStart: input.termStart,
      termEnd: input.termEnd,
      seatCommitment: seat ?? undefined,
      contractValueMinor: hasValue ? Math.round((input.contractValue as number) * 100) : undefined,
      currency: hasValue ? currency : undefined,
      valuePeriod: hasValue ? input.valuePeriod || "Annual" : undefined,
      billingFrequency: input.billingFrequency || undefined,
      paymentTerms: clean(input.paymentTerms, 80),
      autoRenew: input.autoRenew ?? false,
      renewalNoticeDays: notice ?? undefined,
      accountOwner: clean(input.accountOwner, 120),
      customerContactName: clean(input.customerContactName, 120),
      customerContactEmail: email,
      notes: clean(input.notes, 2000),
    },
  };
}

async function nextContractNumber(ctx: MutationCtx) {
  const year = new Date().getUTCFullYear();
  const prefix = `CTR-${year}-`;
  const all = await ctx.db.query("EnterpriseContractTable").collect();
  let n = all.filter((c) => c.contractNumber.startsWith(prefix)).length + 1;
  for (;;) {
    const candidate = `${prefix}${String(n).padStart(3, "0")}`;
    const taken = await ctx.db
      .query("EnterpriseContractTable")
      .withIndex("by_number", (q) => q.eq("contractNumber", candidate))
      .first();
    if (!taken) return candidate;
    n++;
  }
}

async function loadContract(ctx: QueryCtx | MutationCtx, id: string) {
  const cid = ctx.db.normalizeId("EnterpriseContractTable", id);
  const c = cid ? await ctx.db.get(cid) : null;
  if (!c) throw new ConvexError({ code: "NOT_FOUND", message: "Contract not found." });
  return c;
}

async function assertNoActiveOverlap(ctx: MutationCtx, c: { _id?: Id<"EnterpriseContractTable">; organizationId: Id<"OrganizationTable">; termStart: number; termEnd: number }) {
  const others = await ctx.db
    .query("EnterpriseContractTable")
    .withIndex("by_org", (q) => q.eq("organizationId", c.organizationId))
    .collect();
  const clash = others.find((o) => o._id !== c._id && o.status === "Active" && o.termStart < c.termEnd && c.termStart < o.termEnd);
  if (clash) {
    throw new ConvexError({
      code: "CONFLICT",
      message: `${clash.contractNumber} is already active for this organization during this term. Terminate or expire it first.`,
    });
  }
}

async function seatSummary(ctx: QueryCtx, orgId: Id<"OrganizationTable">) {
  const members = await ctx.db.query("OrganizationMemberTable").withIndex("by_org", (q) => q.eq("organizationId", orgId)).collect();
  return members.filter((m) => !!m.seatAssignedAt).length;
}

async function contractView(ctx: QueryCtx, c: Doc<"EnterpriseContractTable">, showValue: boolean, planNames: Map<string, string>) {
  const org = await ctx.db.get(c.organizationId);
  const now = Date.now();
  return {
    _id: c._id,
    contractNumber: c.contractNumber,
    organizationId: c.organizationId,
    organizationName: org?.name ?? "Unknown organization",
    organizationStatus: org?.status ?? null,
    name: c.name,
    description: c.description ?? null,
    status: c.status,
    planKey: c.planKey ?? null,
    planName: c.planKey ? planNames.get(c.planKey) ?? null : null,
    termStart: c.termStart,
    termEnd: c.termEnd,
    seatCommitment: c.seatCommitment ?? null,
    seatCapacity: org?.seatCapacity ?? null,
    seatsAssigned: org ? await seatSummary(ctx, org._id) : 0,
    contractValueMinor: showValue ? c.contractValueMinor ?? null : null,
    currency: showValue ? c.currency ?? null : null,
    valuePeriod: showValue ? c.valuePeriod ?? null : null,
    valueHidden: !showValue && c.contractValueMinor !== undefined,
    billingFrequency: c.billingFrequency ?? null,
    paymentTerms: c.paymentTerms ?? null,
    autoRenew: c.autoRenew ?? false,
    renewalNoticeDays: c.renewalNoticeDays ?? null,
    renewalNotes: c.renewalNotes ?? null,
    renewalCount: c.renewalCount ?? 0,
    accountOwner: c.accountOwner ?? null,
    customerContactName: c.customerContactName ?? org?.contactName ?? null,
    customerContactEmail: c.customerContactEmail ?? org?.contactEmail ?? null,
    notes: c.notes ?? null,
    activatedAt: c.activatedAt ?? null,
    endedAt: c.endedAt ?? null,
    endReason: c.endReason ?? null,
    // Derived flags (never stored).
    termEnded: c.status === "Active" && c.termEnd <= now,
    renewalDueSoon: c.status === "Active" && c.termEnd > now && c.termEnd - now <= 30 * DAY,
    createdBy: c.createdBy,
    createdAt: c.createdAt,
    updatedBy: c.updatedBy ?? null,
    updatedAt: c.updatedAt,
  };
}

async function planNameMap(ctx: QueryCtx) {
  const rows = await ctx.db.query("SubscriptionPlanConfigTable").collect();
  return new Map(rows.filter((r) => r.name).map((r) => [r.planKey, r.name as string]));
}

export const AdminListContracts = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const p = await requirePermission(ctx, args.token, "contracts.view");
    const showValue = principalHas(p, "billing.view");
    const names = await planNameMap(ctx);
    const rows = await ctx.db.query("EnterpriseContractTable").collect();
    rows.sort((a, b) => b.createdAt - a.createdAt);
    const contracts = [];
    for (const c of rows) contracts.push(await contractView(ctx, c, showValue, names));
    const orgs = (await ctx.db.query("OrganizationTable").collect())
      .filter((o) => o.status !== "Archived")
      .map((o) => ({ _id: o._id, name: o.name, status: o.status, seatCapacity: o.seatCapacity ?? null, contactName: o.contactName, contactEmail: o.contactEmail }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const customPlans = (await ctx.db.query("SubscriptionPlanConfigTable").collect())
      .filter((r) => r.source === "custom")
      .map((r) => ({ planKey: r.planKey, name: r.name ?? r.planKey, status: r.status ?? "Disabled" }));
    return { contracts, organizations: orgs, customPlans, access: accessOf(p) };
  },
});

export const AdminGetContract = query({
  args: { token: v.string(), contractId: v.string() },
  handler: async (ctx, args) => {
    const cid = ctx.db.normalizeId("EnterpriseContractTable", args.contractId);
    const c = cid ? await ctx.db.get(cid) : null;
    // Organization-scoped holders of contracts.view may read their own org's contracts.
    const p = await requirePermission(ctx, args.token, "contracts.view", c?.organizationId ?? null);
    if (!c) throw new ConvexError({ code: "NOT_FOUND", message: "Contract not found." });
    const view = await contractView(ctx, c, principalHas(p, "billing.view"), await planNameMap(ctx));
    const history = await ctx.db
      .query("BillingAuditLogTable")
      .withIndex("by_entity", (q) => q.eq("entityType", "contract").eq("entityId", c._id))
      .order("desc")
      .take(100);
    return {
      contract: view,
      history: history.map((h) => ({ action: h.action, summary: h.summary, actor: h.actor, createdAt: h.createdAt })),
    };
  },
});

export const AdminCreateContract = mutation({
  args: { token: v.string(), ...contractFields, actor: v.string() },
  handler: async (ctx, args) => {
    const p = await requirePermission(ctx, args.token, "contracts.create");
    const { org, data } = await validateContract(ctx, args, p);
    const now = Date.now();
    const contractNumber = await nextContractNumber(ctx);
    const id = await ctx.db.insert("EnterpriseContractTable", {
      ...data,
      contractNumber,
      status: "Pending",
      renewalCount: 0,
      createdBy: args.actor.slice(0, 120),
      createdAt: now,
      updatedAt: now,
    });
    await log(ctx, {
      entityType: "contract",
      entityId: id,
      action: "Created",
      summary: `${contractNumber} created for ${org.name} (Pending).`,
      organizationId: org._id,
      actor: args.actor,
    });
    return { contractId: id, contractNumber };
  },
});

export const AdminUpdateContract = mutation({
  args: { token: v.string(), contractId: v.string(), ...contractFields, actor: v.string() },
  handler: async (ctx, args) => {
    const p = await requirePermission(ctx, args.token, "contracts.update");
    const c = await loadContract(ctx, args.contractId);
    if (c.status !== "Pending" && c.status !== "Active") {
      throw new ConvexError({ code: "VALIDATION", message: `${c.status} contracts can't be edited.` });
    }
    const input: ContractInput = { ...args };
    // Values are kept as-is when the editor can't see them.
    if (!principalHas(p, "billing.view")) {
      input.contractValue = undefined;
    }
    const { data } = await validateContract(ctx, input, p);
    if (c.status === "Active" && data.organizationId !== c.organizationId) {
      throw new ConvexError({ code: "VALIDATION", fieldErrors: { organizationId: "The organization of an active contract can't be changed." } });
    }
    if (c.status === "Active") await assertNoActiveOverlap(ctx, { _id: c._id, organizationId: c.organizationId, termStart: data.termStart, termEnd: data.termEnd });
    const patch = principalHas(p, "billing.view")
      ? data
      : { ...data, contractValueMinor: c.contractValueMinor, currency: c.currency, valuePeriod: c.valuePeriod };
    await ctx.db.patch(c._id, { ...patch, updatedBy: args.actor.slice(0, 120), updatedAt: Date.now() });
    await log(ctx, {
      entityType: "contract",
      entityId: c._id,
      action: "Updated",
      summary: `${c.contractNumber} details updated.`,
      organizationId: c.organizationId,
      actor: args.actor,
    });
    return { ok: true };
  },
});

// Lifecycle transitions (contracts.manage):
//   activate  : Pending -> Active (term must not have ended; no overlapping Active contract)
//   expire    : Active -> Expired (only once the term end date has passed)
//   terminate : Pending/Active -> Terminated (reason required)
//   renew     : Active -> Active with a later term end (renewal recorded)
export const AdminContractAction = mutation({
  args: {
    token: v.string(),
    contractId: v.string(),
    action: v.string(),
    reason: v.optional(v.string()),
    newTermEnd: v.optional(v.number()),
    renewalNotes: v.optional(v.string()),
    actor: v.string(),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "contracts.manage");
    const c = await loadContract(ctx, args.contractId);
    const now = Date.now();
    const actor = args.actor.slice(0, 120);
    const base = { updatedBy: actor, updatedAt: now };

    if (args.action === "activate") {
      if (c.status !== "Pending") throw new ConvexError({ code: "VALIDATION", message: "Only pending contracts can be activated." });
      if (c.termEnd <= now) throw new ConvexError({ code: "VALIDATION", message: "This contract's term has already ended. Update the dates first." });
      const org = await ctx.db.get(c.organizationId);
      if (!org || org.status === "Archived") throw new ConvexError({ code: "VALIDATION", message: "The organization is archived." });
      await assertNoActiveOverlap(ctx, c);
      await ctx.db.patch(c._id, { ...base, status: "Active", activatedAt: now });
      await log(ctx, { entityType: "contract", entityId: c._id, action: "Activated", summary: `${c.contractNumber} activated.`, organizationId: c.organizationId, actor });
      return { status: "Active" };
    }
    if (args.action === "expire") {
      if (c.status !== "Active") throw new ConvexError({ code: "VALIDATION", message: "Only active contracts can be marked expired." });
      if (c.termEnd > now) {
        throw new ConvexError({ code: "VALIDATION", message: "The term hasn't ended yet. Terminate the contract to end it early." });
      }
      await ctx.db.patch(c._id, { ...base, status: "Expired", endedAt: now, endReason: "Term ended" });
      await log(ctx, { entityType: "contract", entityId: c._id, action: "Expired", summary: `${c.contractNumber} marked expired (term ended).`, organizationId: c.organizationId, actor });
      return { status: "Expired" };
    }
    if (args.action === "terminate") {
      if (c.status !== "Active" && c.status !== "Pending") throw new ConvexError({ code: "VALIDATION", message: `${c.status} contracts can't be terminated.` });
      const reason = (args.reason ?? "").trim().slice(0, 500);
      if (!reason) throw new ConvexError({ code: "VALIDATION", fieldErrors: { reason: "Enter a reason for terminating the contract." } });
      await ctx.db.patch(c._id, { ...base, status: "Terminated", endedAt: now, endReason: reason });
      await log(ctx, { entityType: "contract", entityId: c._id, action: "Terminated", summary: `${c.contractNumber} terminated: ${reason}`, organizationId: c.organizationId, actor });
      return { status: "Terminated" };
    }
    if (args.action === "renew") {
      if (c.status !== "Active") throw new ConvexError({ code: "VALIDATION", message: "Only active contracts can be renewed." });
      const end = args.newTermEnd;
      if (!end || !Number.isFinite(end) || end <= c.termEnd) {
        throw new ConvexError({ code: "VALIDATION", fieldErrors: { newTermEnd: "The new end date must be after the current end date." } });
      }
      await assertNoActiveOverlap(ctx, { _id: c._id, organizationId: c.organizationId, termStart: c.termStart, termEnd: end });
      const notes = clean(args.renewalNotes, 1000);
      await ctx.db.patch(c._id, { ...base, termEnd: end, renewalCount: (c.renewalCount ?? 0) + 1, renewalNotes: notes ?? c.renewalNotes });
      const fmt = (t: number) => new Date(t).toISOString().slice(0, 10);
      await log(ctx, {
        entityType: "contract",
        entityId: c._id,
        action: "Renewed",
        summary: `${c.contractNumber} renewed: term end ${fmt(c.termEnd)} → ${fmt(end)}.${notes ? ` ${notes}` : ""}`,
        organizationId: c.organizationId,
        actor,
      });
      return { status: "Active" };
    }
    throw new ConvexError({ code: "VALIDATION", message: "Unknown action." });
  },
});

/* ------------------------ Product: entitlement source ---------------------- */

// Enterprise plan that applies to a user through their organization (read by
// lib/entitlements.ts). Applies only when the user holds an assigned M5 seat
// in an active organization that has an Active contract within its term on
// a configured plan (custom plans must also be Active). Otherwise null.
export const GetEnterpriseEntitlementPlan = query({
  args: { userId: v.id("UserTable") },
  handler: async (ctx, args) => {
    const memberships = await ctx.db.query("OrganizationMemberTable").withIndex("by_user", (q) => q.eq("userId", args.userId)).collect();
    const now = Date.now();
    for (const m of memberships) {
      if (!m.seatAssignedAt) continue;
      const org = await ctx.db.get(m.organizationId);
      if (!org || org.status !== "Active") continue;
      const contracts = await ctx.db.query("EnterpriseContractTable").withIndex("by_org", (q) => q.eq("organizationId", org._id)).collect();
      const c = contracts.find((x) => x.status === "Active" && x.planKey && x.termStart <= now && now < x.termEnd);
      if (!c?.planKey) continue;
      const config = await ctx.db
        .query("SubscriptionPlanConfigTable")
        .withIndex("by_planKey", (q) => q.eq("planKey", c.planKey as string))
        .first();
      if (!config || (config.source === "custom" && config.status !== "Active")) continue;
      return {
        planKey: config.planKey,
        planName: config.name ?? config.planKey,
        organizationName: org.name,
        termStart: c.termStart,
        termEnd: c.termEnd,
        entitlements: config.entitlements,
      };
    }
    return null;
  },
});

