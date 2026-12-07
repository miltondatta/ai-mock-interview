import { NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { api } from "@/convex/_generated/api";
import { getConvexClient } from "@/lib/adminAuth";
import type { EntitlementValue } from "@/convex/entitlementCatalog";

// Server-side helpers for the Subscription Plans & Entitlements admin API (M7).
//
// Clerk Billing is the authoritative plan catalogue. It is read here with the
// supported Backend API (billing.getPlanList) and never written: the Clerk
// Backend API has no create/update plan operation, so prices, billing
// periods, trials, visibility and Clerk features stay managed in the Clerk
// Dashboard. The app-side configuration (classification, seat limit,
// entitlements, custom plans) comes from convex/subscriptionPlans.ts.

type Money = { amount: number; amountFormatted: string; currencySymbol: string; currency: string } | null;

export type AdminPlan = {
  key: string; // Clerk plan slug, or custom plan identifier
  source: "clerk" | "custom";
  clerkPlanId: string | null;
  name: string;
  description: string;
  planType: string;
  targetCustomer: string;
  payerType: "user" | "org" | null;
  // Clerk: "Active" (publicly visible) / "Hidden" (managed in Clerk).
  // Custom: "Active" / "Disabled".
  status: string;
  isDefault: boolean;
  monthlyPrice: string | null; // formatted, from Clerk; null = Contact Us
  annualPrice: string | null;
  monthlyAmount: number | null; // minor units, for sorting only
  billingCycle: string;
  freeTrialDays: number | null;
  clerkFeatures: string[];
  seatLimit: number | null;
  entitlements: EntitlementValue[];
  configured: boolean; // has an app-side configuration row
  missingInClerk: boolean; // configured Clerk plan no longer returned by Clerk
  updatedAt: number | null;
  updatedBy: string | null;
};

const money = (m: Money) => (m ? `${m.currencySymbol}${m.amountFormatted}` : null);

const CLERK_PLAN_TTL_MS = 60 * 1000;
let clerkPlanCache: { at: number; plans: ClerkPlan[] } | null = null;

type ClerkPlan = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  isDefault: boolean;
  hasBaseFee: boolean;
  publiclyVisible: boolean;
  fee: Money;
  annualFee: Money;
  forPayerType: "user" | "org";
  features: { name: string }[];
  freeTrialEnabled: boolean;
  freeTrialDays: number | null;
};

// Every Clerk Billing plan (user and organization payer types).
export async function listClerkPlans({ fresh = false } = {}): Promise<ClerkPlan[]> {
  if (!fresh && clerkPlanCache && Date.now() - clerkPlanCache.at < CLERK_PLAN_TTL_MS) return clerkPlanCache.plans;
  const client = await clerkClient();
  const plans: ClerkPlan[] = [];
  for (const payerType of ["user", "org"] as const) {
    let offset = 0;
    // Paginated; plan catalogues are small, but follow totalCount anyway.
    for (let page = 0; page < 10; page++) {
      const res = await client.billing.getPlanList({ payerType, limit: 100, offset });
      plans.push(...(res.data as unknown as ClerkPlan[]));
      offset += res.data.length;
      if (res.data.length === 0 || offset >= res.totalCount) break;
    }
  }
  clerkPlanCache = { at: Date.now(), plans };
  return plans;
}

// Classification suggested from Clerk data when a plan has no configuration.
export function defaultClassification(p: Pick<ClerkPlan, "isDefault" | "hasBaseFee" | "fee" | "forPayerType">) {
  const free = p.isDefault || !p.hasBaseFee || (p.fee?.amount ?? 0) === 0;
  return {
    planType: free ? "Free Tier" : "Paid",
    targetCustomer: p.forPayerType === "org" ? "Team" : "Individual",
  };
}

function clerkBillingCycle(p: ClerkPlan) {
  if (p.isDefault || !p.hasBaseFee || (p.fee?.amount ?? 0) === 0) return "N/A (Free)";
  return p.annualFee && p.annualFee.amount > 0 ? "Monthly or Annual" : "Monthly only";
}

type ConfigRow = {
  planKey: string;
  source: "clerk" | "custom";
  clerkPlanId: string | null;
  name: string | null;
  description: string | null;
  status: string | null;
  planType: string;
  targetCustomer: string;
  seatLimit: number | null;
  entitlements: EntitlementValue[];
  updatedAt: number;
  updatedBy: string | null;
};

// Merges Clerk plans with the app-side configuration. When Clerk can't be
// read, custom plans are still returned and clerkError explains why.
export async function loadAdminPlans(token: string, { fresh = false } = {}) {
  const configs = (await getConvexClient().query(api.subscriptionPlans.AdminListPlanConfigs, { token })) as ConfigRow[];
  let clerkPlans: ClerkPlan[] = [];
  let clerkError: string | null = null;
  try {
    clerkPlans = await listClerkPlans({ fresh });
  } catch (e) {
    console.error("Clerk plan list failed", e instanceof Error ? e.message : e);
    clerkError = "Clerk Billing plans couldn't be loaded. Showing app-defined plans only.";
  }
  const byKey = new Map(configs.map((c) => [c.planKey, c]));
  const plans: AdminPlan[] = [];

  for (const p of clerkPlans) {
    const c = byKey.get(p.slug);
    const cfg = c && c.source === "clerk" ? c : undefined;
    const cls = defaultClassification(p);
    const free = cls.planType === "Free Tier";
    plans.push({
      key: p.slug,
      source: "clerk",
      clerkPlanId: p.id,
      name: p.name,
      description: p.description ?? "",
      planType: cfg?.planType ?? cls.planType,
      targetCustomer: cfg?.targetCustomer ?? cls.targetCustomer,
      payerType: p.forPayerType,
      status: p.publiclyVisible ? "Active" : "Hidden",
      isDefault: p.isDefault,
      monthlyPrice: free ? money(p.fee) ?? "$0" : money(p.fee),
      annualPrice: p.annualFee && p.annualFee.amount > 0 ? money(p.annualFee) : null,
      monthlyAmount: p.fee?.amount ?? 0,
      billingCycle: clerkBillingCycle(p),
      freeTrialDays: p.freeTrialEnabled ? p.freeTrialDays : null,
      clerkFeatures: (p.features ?? []).map((f) => f.name),
      seatLimit: cfg?.seatLimit ?? null,
      entitlements: cfg?.entitlements ?? [],
      configured: !!cfg,
      missingInClerk: false,
      updatedAt: cfg?.updatedAt ?? null,
      updatedBy: cfg?.updatedBy ?? null,
    });
  }

  const clerkSlugs = new Set(clerkPlans.map((p) => p.slug));
  for (const c of configs) {
    if (c.source === "custom") {
      plans.push({
        key: c.planKey,
        source: "custom",
        clerkPlanId: null,
        name: c.name ?? c.planKey,
        description: c.description ?? "",
        planType: c.planType,
        targetCustomer: c.targetCustomer,
        payerType: null,
        status: c.status ?? "Disabled",
        isDefault: false,
        monthlyPrice: null,
        annualPrice: null,
        monthlyAmount: null,
        billingCycle: "Custom (Enterprise)",
        freeTrialDays: null,
        clerkFeatures: [],
        seatLimit: c.seatLimit,
        entitlements: c.entitlements,
        configured: true,
        missingInClerk: false,
        updatedAt: c.updatedAt,
        updatedBy: c.updatedBy,
      });
    } else if (!clerkError && !clerkSlugs.has(c.planKey)) {
      // Configuration kept for a plan Clerk no longer returns (deleted or
      // renamed slug). Shown so it can be reviewed; it grants nothing.
      plans.push({
        key: c.planKey,
        source: "clerk",
        clerkPlanId: c.clerkPlanId,
        name: c.planKey,
        description: "This plan is no longer returned by Clerk Billing.",
        planType: c.planType,
        targetCustomer: c.targetCustomer,
        payerType: null,
        status: "Hidden",
        isDefault: false,
        monthlyPrice: null,
        annualPrice: null,
        monthlyAmount: null,
        billingCycle: "—",
        freeTrialDays: null,
        clerkFeatures: [],
        seatLimit: c.seatLimit,
        entitlements: c.entitlements,
        configured: true,
        missingInClerk: true,
        updatedAt: c.updatedAt,
        updatedBy: c.updatedBy,
      });
    }
  }
  return { plans, clerkError, clerkPlanKeys: clerkPlans.map((p) => p.slug), clerkAvailable: !clerkError };
}

/* --------------------------------- Requests -------------------------------- */

export function readEntitlements(body: Record<string, unknown> | null, key = "entitlements"): EntitlementValue[] {
  const raw = body?.[key];
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 100).flatMap((e) => {
    if (!e || typeof e !== "object") return [];
    const o = e as Record<string, unknown>;
    if (typeof o.feature !== "string" || typeof o.enabled !== "boolean") return [];
    const out: EntitlementValue = { feature: o.feature.slice(0, 80), enabled: o.enabled };
    if (o.limit === null) out.limit = null;
    else if (typeof o.limit === "number" && Number.isFinite(o.limit)) out.limit = o.limit;
    if (Array.isArray(o.values)) out.values = o.values.filter((x): x is string => typeof x === "string").slice(0, 20);
    return [out];
  });
}

export function readSeatLimit(body: Record<string, unknown> | null) {
  const v = body?.seatLimit;
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : -1; // -1 fails validation with a clear message
}

type ConvexErrorData = { code?: string; message?: string; fieldErrors?: Record<string, string>; entitlementErrors?: Record<string, string> };

export function planErrorResponse(e: unknown, fallback: string) {
  const data = (e as { data?: unknown })?.data as ConvexErrorData | undefined;
  if (data && typeof data === "object" && data.code) {
    const status = data.code === "NOT_FOUND" ? 404 : data.code === "FORBIDDEN" ? 403 : data.code === "CONFLICT" ? 409 : 400;
    const error = data.message ?? (data.fieldErrors ? Object.values(data.fieldErrors)[0] : null) ?? "Please fix the highlighted fields.";
    return NextResponse.json(
      { error, code: data.code, fieldErrors: data.fieldErrors, entitlementErrors: data.entitlementErrors },
      { status }
    );
  }
  if (e instanceof Error && e.message.includes("Unauthorized")) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  console.error(fallback, e instanceof Error ? e.message : e);
  return NextResponse.json({ error: fallback }, { status: 500 });
}
