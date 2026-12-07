import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { defaultClassification, listClerkPlans, planErrorResponse, readEntitlements } from "@/lib/adminPlans";

export const dynamic = "force-dynamic";

// PUT /api/admin/subscription-plans/entitlements - Feature Entitlement Matrix
// save: { plans: [{ planKey, entitlements }] }, applied all-or-nothing.
export async function PUT(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const raw = Array.isArray(body?.plans) ? (body!.plans as unknown[]).slice(0, 50) : [];
  if (raw.length === 0) return NextResponse.json({ error: "Nothing to save." }, { status: 400 });

  let clerkPlans: Awaited<ReturnType<typeof listClerkPlans>> = [];
  try {
    clerkPlans = await listClerkPlans({ fresh: true });
  } catch {
    clerkPlans = [];
  }
  const bySlug = new Map(clerkPlans.map((p) => [p.slug, p]));

  const plans = raw.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const o = item as Record<string, unknown>;
    if (typeof o.planKey !== "string") return [];
    const clerk = bySlug.get(o.planKey);
    // Only used when a Clerk plan has no configuration row yet.
    const cls = clerk ? defaultClassification(clerk) : { planType: "Paid", targetCustomer: "Individual" };
    return [
      {
        planKey: o.planKey.slice(0, 120),
        clerkPlanId: clerk?.id,
        planType: cls.planType,
        targetCustomer: cls.targetCustomer,
        entitlements: readEntitlements(o),
      },
    ];
  });

  try {
    const result = await getConvexClient().mutation(api.subscriptionPlans.AdminSaveEntitlementMatrix, {
      token: session.token,
      plans,
      actor: session.username,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return planErrorResponse(e, "Unable to save entitlements.");
  }
}
