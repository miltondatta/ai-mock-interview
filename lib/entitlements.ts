import { NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import type { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getEntitlementFeature, type EntitlementValue } from "@/convex/entitlementCatalog";

// Effective feature entitlements of a signed-in VivaLoops user (M7).
//
// Resolution (server-side only):
//   1. Clerk Billing subscription of the user -> the active subscription
//      item's plan slug and billing period (Clerk stays authoritative).
//      No active item -> Clerk's default (free) plan.
//   2. SubscriptionPlanConfigTable row for that plan -> entitlements.
//   3. No configuration row, or a feature missing from it -> no restriction.
//      This keeps today's behaviour until an administrator configures a plan.
//   If Clerk can't be read, nothing is restricted (fail open) so a Clerk
//   outage never locks candidates out; the error is logged.
//
// Organization-level entitlements (M8): enterprise contracts. A seat holder
// in an organization with an Active contract on a configured plan resolves
// to that plan (convex/billing.ts GetEnterpriseEntitlementPlan) before the
// Clerk plan is consulted. Clerk organizations aren't used by the app.
//
// Relationship with RBAC (M6): RBAC governs admin-panel capabilities;
// candidates hold the implicit Candidate role. A product capability is
// allowed only when the request is authenticated (Clerk) AND the user's plan
// entitles it; an administrator permission never grants a product feature,
// and a plan entitlement never grants an admin permission.

export type EffectiveEntitlements = {
  planKey: string | null;
  planName: string | null;
  configured: boolean;
  periodStart: number | null;
  periodEnd: number | null;
  values: Map<string, EntitlementValue>;
};

const UNRESTRICTED: EffectiveEntitlements = {
  planKey: null,
  planName: null,
  configured: false,
  periodStart: null,
  periodEnd: null,
  values: new Map(),
};

const SUB_TTL_MS = 60 * 1000;
const subCache = new Map<string, { at: number; plan: { slug: string; name: string; periodStart: number | null; periodEnd: number | null } | null }>();
let defaultPlanCache: { at: number; plan: { slug: string; name: string } | null } | null = null;

async function activePlanOf(clerkUserId: string) {
  const hit = subCache.get(clerkUserId);
  if (hit && Date.now() - hit.at < SUB_TTL_MS) return hit.plan;
  const client = await clerkClient();
  const sub = await client.billing.getUserBillingSubscription(clerkUserId);
  const item = sub.subscriptionItems.find((i) => i.status === "active");
  let plan: { slug: string; name: string; periodStart: number | null; periodEnd: number | null } | null = null;
  if (item?.plan) {
    plan = { slug: item.plan.slug, name: item.plan.name, periodStart: item.periodStart ?? null, periodEnd: item.periodEnd ?? null };
  } else {
    if (!defaultPlanCache || Date.now() - defaultPlanCache.at > SUB_TTL_MS) {
      const list = await client.billing.getPlanList({ payerType: "user", limit: 100 });
      const d = list.data.find((p) => p.isDefault);
      defaultPlanCache = { at: Date.now(), plan: d ? { slug: d.slug, name: d.name } : null };
    }
    plan = defaultPlanCache.plan ? { ...defaultPlanCache.plan, periodStart: null, periodEnd: null } : null;
  }
  if (subCache.size > 5000) subCache.clear();
  subCache.set(clerkUserId, { at: Date.now(), plan });
  return plan;
}

export async function resolveUserEntitlements(
  convex: ConvexHttpClient,
  clerkUserId: string,
  appUserId?: Id<"UserTable">
): Promise<EffectiveEntitlements> {
  // Enterprise access (M8): an assigned seat in an organization with an
  // Active, in-term contract on a configured plan takes precedence over the
  // user's own Clerk plan. A contract has no authoritative billing period,
  // so billing-period usage limits aren't applied to enterprise access.
  if (appUserId) {
    try {
      const ent = await convex.query(api.billing.GetEnterpriseEntitlementPlan, { userId: appUserId });
      if (ent) {
        return {
          planKey: ent.planKey,
          planName: ent.planName,
          configured: true,
          periodStart: null,
          periodEnd: null,
          values: new Map(ent.entitlements.map((e) => [e.feature, e as EntitlementValue])),
        };
      }
    } catch (e) {
      console.error("Entitlements: enterprise lookup failed", e instanceof Error ? e.message : e);
    }
  }
  let plan;
  try {
    plan = await activePlanOf(clerkUserId);
  } catch (e) {
    console.error("Entitlements: Clerk subscription unavailable", e instanceof Error ? e.message : e);
    return UNRESTRICTED;
  }
  if (!plan) return UNRESTRICTED;
  const config = await convex.query(api.subscriptionPlans.GetPlanEntitlements, { planKey: plan.slug });
  if (!config || config.source !== "clerk") {
    return { ...UNRESTRICTED, planKey: plan.slug, planName: plan.name, periodStart: plan.periodStart, periodEnd: plan.periodEnd };
  }
  return {
    planKey: plan.slug,
    planName: plan.name,
    configured: true,
    periodStart: plan.periodStart,
    periodEnd: plan.periodEnd,
    values: new Map(config.entitlements.map((e) => [e.feature, e as EntitlementValue])),
  };
}

// Drops the cached Clerk subscription of a user (M8: called after an admin
// subscription action so entitlements follow the new Clerk state at once in
// this server instance; other instances refresh within the 60 s cache).
export function invalidateUserEntitlements(clerkUserId: string) {
  subCache.delete(clerkUserId);
}

/* --------------------------------- Checks ---------------------------------- */

const UPGRADE_HINT = "Upgrade your plan to unlock it.";

function denied(message: string, status = 403, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error: message, code: "ENTITLEMENT_REQUIRED", ...extra }, { status });
}

// Feature switched off for the plan -> 403 response, otherwise null.
export function requireFeature(ent: EffectiveEntitlements, featureId: string) {
  const e = ent.values.get(featureId);
  if (!e || e.enabled) return null;
  const name = getEntitlementFeature(featureId)?.name ?? "This feature";
  return denied(`${name} isn't included in your ${ent.planName ?? "current"} plan. ${UPGRADE_HINT}`, 403, { feature: featureId });
}

// Option-type entitlement: value must be one of the allowed values.
export function requireOption(ent: EffectiveEntitlements, featureId: string, value: string) {
  const off = requireFeature(ent, featureId);
  if (off) return off;
  const e = ent.values.get(featureId);
  if (!e?.values || e.values.includes(value)) return null;
  const f = getEntitlementFeature(featureId);
  const label = f?.values?.find((v) => v.value === value)?.label ?? value;
  return denied(`${label} isn't included in your ${ent.planName ?? "current"} plan. ${UPGRADE_HINT}`, 403, { feature: featureId });
}

// Per-use limit (e.g. questions per interview).
export function requireWithinPerUseLimit(ent: EffectiveEntitlements, featureId: string, requested: number) {
  const off = requireFeature(ent, featureId);
  if (off) return off;
  const e = ent.values.get(featureId);
  if (!e || e.limit === null || e.limit === undefined || requested <= e.limit) return null;
  const f = getEntitlementFeature(featureId);
  return denied(
    `Your ${ent.planName ?? "current"} plan allows up to ${e.limit} ${f?.unit ?? ""}. ${UPGRADE_HINT}`.replace(/\s+\./, "."),
    403,
    { feature: featureId, limit: e.limit }
  );
}

// Billing-period limit counted from authoritative rows. Enforced only when
// Clerk reports the subscription item's period start; without it there is
// no billing period to count against, so the limit isn't applied.
export async function requireWithinPeriodLimit(
  convex: ConvexHttpClient,
  ent: EffectiveEntitlements,
  featureId: string,
  userId: Id<"UserTable">
) {
  const off = requireFeature(ent, featureId);
  if (off) return off;
  const e = ent.values.get(featureId);
  if (!e || e.limit === null || e.limit === undefined) return null;
  if (!ent.periodStart) {
    console.warn(`Entitlements: ${featureId} limit not applied - no billing period for plan ${ent.planKey}`);
    return null;
  }
  const usage = await convex.query(api.subscriptionPlans.GetEntitlementUsage, { userId, feature: featureId, since: ent.periodStart });
  if (usage.used === null || usage.used < e.limit) return null;
  const f = getEntitlementFeature(featureId);
  const resets = ent.periodEnd ? ` It resets on ${new Date(ent.periodEnd).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}.` : "";
  return denied(
    `You've used all ${e.limit} ${f?.unit ?? ""} included in your ${ent.planName ?? "current"} plan for this billing period.${resets} ${UPGRADE_HINT}`.replace(/\s+\./, "."),
    429,
    { feature: featureId, limit: e.limit, used: usage.used }
  );
}
