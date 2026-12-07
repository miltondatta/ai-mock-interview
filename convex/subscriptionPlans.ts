import { mutation, query, MutationCtx, QueryCtx } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { Doc } from "./_generated/dataModel";
import { principalHas, requirePermission } from "./adminRbac";
import {
  PLAN_KEY_RE,
  PLAN_TYPES,
  TARGET_CUSTOMERS,
  describeEntitlement,
  getEntitlementFeature,
  normalizeEntitlements,
  type EntitlementValue,
} from "./entitlementCatalog";
import { diffChanges, recordAudit, type AuditChange } from "./auditLog";

// Per-feature entitlement differences for audit events (M9).
function entitlementChanges(before: EntitlementValue[], after: EntitlementValue[]): AuditChange[] {
  const out: AuditChange[] = [];
  const ids = new Set([...before.map((e) => e.feature), ...after.map((e) => e.feature)]);
  for (const id of ids) {
    const b = before.find((e) => e.feature === id);
    const a = after.find((e) => e.feature === id);
    if (JSON.stringify(b ?? null) === JSON.stringify(a ?? null)) continue;
    const f = getEntitlementFeature(id);
    out.push({
      field: f?.name ?? id,
      from: b ? (f ? describeEntitlement(f, b) : JSON.stringify(b)) : null,
      to: a ? (f ? describeEntitlement(f, a) : JSON.stringify(a)) : null,
    });
  }
  return out;
}

const PLAN_AUDIT_FIELDS: [string, string][] = [
  ["name", "Name"],
  ["description", "Description"],
  ["status", "Status"],
  ["planType", "Plan type"],
  ["targetCustomer", "Target customer"],
  ["seatLimit", "Seat limit"],
];

// Subscription plan configuration & feature entitlements (M7).
//
// Clerk Billing is authoritative for plans, prices, trials and subscriptions;
// none of that is stored here. This module stores the application-side layer:
// plan classification, seat limit, custom (Enterprise) plans and feature
// entitlements. Admin functions are RBAC-protected (M6 `plans.*`
// permissions); the two public queries at the end are read by the product's
// server-side entitlement resolution (lib/entitlements.ts).

const entitlementValidator = v.object({
  feature: v.string(),
  enabled: v.boolean(),
  limit: v.optional(v.union(v.number(), v.null())),
  values: v.optional(v.array(v.string())),
});

function validateEntitlements(list: EntitlementValue[]) {
  const { entitlements, errors } = normalizeEntitlements(list);
  if (Object.keys(errors).length > 0) {
    const [feature, message] = Object.entries(errors)[0];
    const name = getEntitlementFeature(feature)?.name ?? feature;
    throw new ConvexError({ code: "VALIDATION", message: `${name}: ${message}`, entitlementErrors: errors });
  }
  return entitlements;
}

function validateClassification(planType: string, targetCustomer: string, seatLimit: number | null | undefined) {
  const fieldErrors: Record<string, string> = {};
  if (!(PLAN_TYPES as readonly string[]).includes(planType)) fieldErrors.planType = "Select a plan type.";
  if (!(TARGET_CUSTOMERS as readonly string[]).includes(targetCustomer)) fieldErrors.targetCustomer = "Select a target customer.";
  if (seatLimit !== null && seatLimit !== undefined) {
    if (!Number.isInteger(seatLimit) || seatLimit < 1 || seatLimit > 1_000_000) {
      fieldErrors.seatLimit = "Enter a whole number of seats between 1 and 1,000,000.";
    } else if (targetCustomer === "Individual") {
      fieldErrors.seatLimit = "Seat limits apply to Team and Enterprise plans only.";
    }
  }
  return fieldErrors;
}

async function findByKey(ctx: QueryCtx | MutationCtx, planKey: string) {
  return ctx.db
    .query("SubscriptionPlanConfigTable")
    .withIndex("by_planKey", (q) => q.eq("planKey", planKey))
    .first();
}

function view(row: Doc<"SubscriptionPlanConfigTable">) {
  return {
    planKey: row.planKey,
    source: row.source === "custom" ? ("custom" as const) : ("clerk" as const),
    clerkPlanId: row.clerkPlanId ?? null,
    name: row.name ?? null,
    description: row.description ?? null,
    status: row.status ?? null,
    planType: row.planType,
    targetCustomer: row.targetCustomer,
    seatLimit: row.seatLimit ?? null,
    entitlements: row.entitlements,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedBy: row.updatedBy ?? null,
    updatedAt: row.updatedAt,
  };
}

/* ------------------------------ Admin queries ----------------------------- */

export const AdminListPlanConfigs = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "plans.view");
    const rows = await ctx.db.query("SubscriptionPlanConfigTable").collect();
    return rows.map(view);
  },
});

/* ----------------------------- Admin mutations ---------------------------- */

// Saves the app-side configuration of a Clerk plan (classification, seat
// limit, entitlements). Clerk data itself is never changed. The row is
// created on first save; planKey is the Clerk plan slug.
export const AdminSaveClerkPlanConfig = mutation({
  args: {
    token: v.string(),
    planKey: v.string(),
    clerkPlanId: v.string(),
    planType: v.string(),
    targetCustomer: v.string(),
    seatLimit: v.optional(v.union(v.number(), v.null())),
    entitlements: v.optional(v.array(entitlementValidator)),
    actor: v.string(),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "plans.update");
    const fieldErrors = validateClassification(args.planType, args.targetCustomer, args.seatLimit);
    if (Object.keys(fieldErrors).length > 0) throw new ConvexError({ code: "VALIDATION", fieldErrors });
    const existing = await findByKey(ctx, args.planKey);
    if (existing && existing.source !== "clerk") {
      throw new ConvexError({ code: "CONFLICT", message: `The identifier "${args.planKey}" is used by a custom plan.` });
    }
    const entitlements = args.entitlements ? validateEntitlements(args.entitlements) : existing?.entitlements ?? [];
    const now = Date.now();
    const data = {
      clerkPlanId: args.clerkPlanId,
      planType: args.planType,
      targetCustomer: args.targetCustomer,
      seatLimit: args.seatLimit ?? undefined,
      entitlements,
      updatedBy: args.actor.slice(0, 120),
      updatedAt: now,
    };
    if (existing) {
      await ctx.db.patch(existing._id, data);
    } else {
      await ctx.db.insert("SubscriptionPlanConfigTable", {
        ...data,
        planKey: args.planKey,
        source: "clerk",
        createdBy: args.actor.slice(0, 120),
        createdAt: now,
      });
    }
    const configChanges = [
      ...diffChanges(existing ?? {}, data, PLAN_AUDIT_FIELDS),
      ...entitlementChanges(existing?.entitlements ?? [], entitlements),
    ];
    if (configChanges.length > 0) {
      await recordAudit(ctx, {
        module: "Plans & Entitlements",
        action: existing ? "Plan configuration updated" : "Plan configuration created",
        summary: `Saved the app-side configuration of Clerk plan ${args.planKey}.`,
        targetType: "plan",
        targetId: args.planKey,
        targetLabel: `Plan: ${args.planKey}`,
        changes: configChanges,
      });
    }
    return { planKey: args.planKey };
  },
});

const customPlanFields = {
  name: v.string(),
  description: v.string(),
  status: v.string(),
  planType: v.string(),
  targetCustomer: v.string(),
  seatLimit: v.optional(v.union(v.number(), v.null())),
  entitlements: v.array(entitlementValidator),
};

function validateCustom(args: { name: string; description: string; status: string; planType: string; targetCustomer: string; seatLimit?: number | null }) {
  const name = args.name.trim().replace(/\s+/g, " ").slice(0, 80);
  const description = args.description.trim().slice(0, 500);
  const fieldErrors = validateClassification(args.planType, args.targetCustomer, args.seatLimit);
  if (!name) fieldErrors.name = "Plan name is required.";
  if (!description) fieldErrors.description = "Plan description is required.";
  if (args.status !== "Active" && args.status !== "Disabled") fieldErrors.status = "Select a status.";
  return { name, description, fieldErrors };
}

// Creates a custom plan defined in the app (e.g. an Enterprise plan sold by
// contract). It is not a Clerk plan and has no price or checkout; assigning
// it to customers belongs to subscription management (M8).
// clerkPlanKeys: the Clerk plan slugs (read by the API route) so a custom
// identifier can never shadow a Clerk plan.
export const AdminCreateCustomPlan = mutation({
  args: { token: v.string(), planKey: v.string(), ...customPlanFields, clerkPlanKeys: v.array(v.string()), actor: v.string() },
  handler: async (ctx, args) => {
    const p = await requirePermission(ctx, args.token, "plans.create");
    const planKey = args.planKey.trim().toLowerCase();
    const { name, description, fieldErrors } = validateCustom(args);
    if (!PLAN_KEY_RE.test(planKey)) fieldErrors.planKey = "Use 2–50 lowercase letters, numbers, dashes or underscores.";
    else if (args.clerkPlanKeys.includes(planKey) || (await findByKey(ctx, planKey))) {
      fieldErrors.planKey = `The identifier "${planKey}" is already used by another plan.`;
    }
    if (Object.keys(fieldErrors).length > 0) throw new ConvexError({ code: "VALIDATION", fieldErrors });
    if (args.status !== "Active" && !principalHas(p, "plans.manage")) {
      throw new ConvexError({ code: "FORBIDDEN", message: "You can't create a disabled plan." });
    }
    const entitlements = validateEntitlements(args.entitlements);
    const now = Date.now();
    await ctx.db.insert("SubscriptionPlanConfigTable", {
      planKey,
      source: "custom",
      name,
      description,
      status: args.status,
      planType: args.planType,
      targetCustomer: args.targetCustomer,
      seatLimit: args.seatLimit ?? undefined,
      entitlements,
      createdBy: args.actor.slice(0, 120),
      createdAt: now,
      updatedAt: now,
    });
    await recordAudit(ctx, {
      module: "Plans & Entitlements",
      action: "Custom plan created",
      summary: `Created custom plan ${name} (${planKey}), ${args.status}.`,
      targetType: "plan",
      targetId: planKey,
      targetLabel: `Plan: ${name}`,
      changes: entitlementChanges([], entitlements),
    });
    return { planKey };
  },
});

// Edits a custom plan. The identifier is fixed after creation.
export const AdminUpdateCustomPlan = mutation({
  args: { token: v.string(), planKey: v.string(), ...customPlanFields, actor: v.string() },
  handler: async (ctx, args) => {
    const p = await requirePermission(ctx, args.token, "plans.update");
    const row = await findByKey(ctx, args.planKey);
    if (!row || row.source !== "custom") throw new ConvexError({ code: "NOT_FOUND", message: "Custom plan not found." });
    const { name, description, fieldErrors } = validateCustom(args);
    if (Object.keys(fieldErrors).length > 0) throw new ConvexError({ code: "VALIDATION", fieldErrors });
    if (args.status !== row.status && !principalHas(p, "plans.manage")) {
      throw new ConvexError({ code: "FORBIDDEN", message: "You can't change a plan's status." });
    }
    const entitlements = validateEntitlements(args.entitlements);
    const next = {
      name,
      description,
      status: args.status,
      planType: args.planType,
      targetCustomer: args.targetCustomer,
      seatLimit: args.seatLimit ?? undefined,
      entitlements,
    };
    await ctx.db.patch(row._id, { ...next, updatedBy: args.actor.slice(0, 120), updatedAt: Date.now() });
    const planChanges = [...diffChanges(row, next, PLAN_AUDIT_FIELDS), ...entitlementChanges(row.entitlements, entitlements)];
    if (planChanges.length > 0) {
      await recordAudit(ctx, {
        module: "Plans & Entitlements",
        action: "Custom plan updated",
        summary: `Updated custom plan ${name}.`,
        targetType: "plan",
        targetId: row.planKey,
        targetLabel: `Plan: ${name}`,
        changes: planChanges,
      });
    }
    return { planKey: row.planKey };
  },
});

// Activate / disable a custom plan. Clerk plans are managed in Clerk.
export const AdminSetCustomPlanStatus = mutation({
  args: { token: v.string(), planKey: v.string(), status: v.string(), actor: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "plans.manage");
    if (args.status !== "Active" && args.status !== "Disabled") throw new ConvexError({ code: "VALIDATION", message: "Invalid status." });
    const row = await findByKey(ctx, args.planKey);
    if (!row) throw new ConvexError({ code: "NOT_FOUND", message: "Plan not found." });
    if (row.source !== "custom") {
      throw new ConvexError({ code: "VALIDATION", message: "Clerk plans are activated and hidden in the Clerk Dashboard, not here." });
    }
    await ctx.db.patch(row._id, { status: args.status, updatedBy: args.actor.slice(0, 120), updatedAt: Date.now() });
    if (row.status !== args.status) {
      await recordAudit(ctx, {
        module: "Plans & Entitlements",
        action: args.status === "Active" ? "Custom plan activated" : "Custom plan disabled",
        summary: `Custom plan ${row.name ?? row.planKey} is now ${args.status}.`,
        targetType: "plan",
        targetId: row.planKey,
        targetLabel: `Plan: ${row.name ?? row.planKey}`,
        changes: [{ field: "Status", from: row.status ?? null, to: args.status }],
      });
    }
    return { changed: row.status !== args.status };
  },
});

// Deletes a custom plan. Custom plans can't have subscribers yet (assignment
// arrives with subscription management, M8); it must be disabled first so a
// plan in use is never removed by a single click.
export const AdminDeleteCustomPlan = mutation({
  args: { token: v.string(), planKey: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "plans.delete");
    const row = await findByKey(ctx, args.planKey);
    if (!row) throw new ConvexError({ code: "NOT_FOUND", message: "Plan not found." });
    if (row.source !== "custom") {
      throw new ConvexError({ code: "VALIDATION", message: "Clerk plans can't be deleted from the admin panel." });
    }
    if (row.status !== "Disabled") {
      throw new ConvexError({ code: "VALIDATION", message: "Disable the plan before deleting it." });
    }
    await ctx.db.delete(row._id);
    await recordAudit(ctx, {
      module: "Plans & Entitlements",
      action: "Custom plan deleted",
      summary: `Deleted disabled custom plan ${row.name ?? row.planKey}.`,
      targetType: "plan",
      targetId: row.planKey,
      targetLabel: `Plan: ${row.name ?? row.planKey}`,
    });
    return { deleted: true };
  },
});

// Feature Entitlement Matrix save: entitlements of several plans at once
// (all-or-nothing). Clerk plans without a configuration row get one, using
// the classification the route derived from Clerk.
export const AdminSaveEntitlementMatrix = mutation({
  args: {
    token: v.string(),
    plans: v.array(
      v.object({
        planKey: v.string(),
        clerkPlanId: v.optional(v.string()),
        planType: v.string(),
        targetCustomer: v.string(),
        entitlements: v.array(entitlementValidator),
      })
    ),
    actor: v.string(),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "plans.update");
    const now = Date.now();
    let saved = 0;
    for (const item of args.plans.slice(0, 50)) {
      const entitlements = validateEntitlements(item.entitlements);
      const row = await findByKey(ctx, item.planKey);
      const matrixChanges = entitlementChanges(row?.entitlements ?? [], entitlements);
      if (matrixChanges.length > 0) {
        await recordAudit(ctx, {
          module: "Plans & Entitlements",
          action: "Entitlements updated",
          summary: `Updated entitlements of plan ${row?.name ?? item.planKey} from the Feature Entitlement Matrix.`,
          targetType: "plan",
          targetId: item.planKey,
          targetLabel: `Plan: ${row?.name ?? item.planKey}`,
          changes: matrixChanges,
        });
      }
      if (row) {
        await ctx.db.patch(row._id, { entitlements, updatedBy: args.actor.slice(0, 120), updatedAt: now });
      } else {
        if (!item.clerkPlanId) throw new ConvexError({ code: "NOT_FOUND", message: `Plan "${item.planKey}" not found.` });
        const fieldErrors = validateClassification(item.planType, item.targetCustomer, undefined);
        if (Object.keys(fieldErrors).length > 0) throw new ConvexError({ code: "VALIDATION", fieldErrors });
        await ctx.db.insert("SubscriptionPlanConfigTable", {
          planKey: item.planKey,
          source: "clerk",
          clerkPlanId: item.clerkPlanId,
          planType: item.planType,
          targetCustomer: item.targetCustomer,
          entitlements,
          createdBy: args.actor.slice(0, 120),
          createdAt: now,
          updatedAt: now,
        });
      }
      saved++;
    }
    return { saved };
  },
});

/* ---------------------- Product (entitlement resolution) ------------------ */

// Entitlement configuration of one plan, read by lib/entitlements.ts on the
// Next.js server. Plan configuration is not sensitive (no billing data).
// null = the plan has no configuration (no restrictions apply).
export const GetPlanEntitlements = query({
  args: { planKey: v.string() },
  handler: async (ctx, args) => {
    const row = await findByKey(ctx, args.planKey);
    if (!row) return null;
    return {
      planKey: row.planKey,
      source: row.source,
      status: row.status ?? null,
      entitlements: row.entitlements,
    };
  },
});

// Authoritative usage counts for limit-type entitlements, counted from the
// rows the features already write (no separate counters).
//   interview.sessions -> InterviewSessionTable rows created since `since`
// (Resume Match analyses are stored only when saved, so they aren't counted.)
export const GetEntitlementUsage = query({
  args: { userId: v.id("UserTable"), feature: v.string(), since: v.number() },
  handler: async (ctx, args) => {
    if (args.feature === "interview.sessions") {
      const rows = await ctx.db
        .query("InterviewSessionTable")
        .withIndex("by_user", (q) => q.eq("userId", args.userId))
        .filter((q) => q.gte(q.field("_creationTime"), args.since))
        .collect();
      return { used: rows.length };
    }
    return { used: null };
  },
});
