import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { readString } from "@/lib/adminRbac";
import { listClerkPlans, loadAdminPlans, planErrorResponse, readEntitlements, readSeatLimit } from "@/lib/adminPlans";

export const dynamic = "force-dynamic";

// GET /api/admin/subscription-plans[?fresh=1] - Clerk Billing plans merged
// with the app-side configuration, plus custom plans (M7).
export async function GET(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  try {
    const data = await loadAdminPlans(session.token, { fresh: req.nextUrl.searchParams.get("fresh") === "1" });
    return NextResponse.json(data);
  } catch (e) {
    return planErrorResponse(e, "Unable to load subscription plans. Please try again.");
  }
}

// POST /api/admin/subscription-plans - create a custom (Enterprise) plan.
// Custom plans live in the app only; nothing is created in Clerk.
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  let clerkPlanKeys: string[];
  try {
    clerkPlanKeys = (await listClerkPlans({ fresh: true })).map((p) => p.slug);
  } catch {
    // Without Clerk's plan list a custom identifier could clash with a Clerk slug.
    return NextResponse.json({ error: "Clerk Billing plans couldn't be checked. Please try again." }, { status: 503 });
  }
  try {
    const result = await getConvexClient().mutation(api.subscriptionPlans.AdminCreateCustomPlan, {
      token: session.token,
      planKey: readString(body, "planKey", 60),
      name: readString(body, "name", 200),
      description: readString(body, "description", 1000),
      status: readString(body, "status", 20) || "Active",
      planType: readString(body, "planType", 40),
      targetCustomer: readString(body, "targetCustomer", 40),
      seatLimit: readSeatLimit(body),
      entitlements: readEntitlements(body),
      clerkPlanKeys,
      actor: session.username,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return planErrorResponse(e, "Unable to create the plan.");
  }
}
