import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { readString } from "@/lib/adminRbac";
import { listClerkPlans, planErrorResponse, readEntitlements, readSeatLimit } from "@/lib/adminPlans";

export const dynamic = "force-dynamic";

function planKeyFrom(raw: string) {
  try {
    return decodeURIComponent(raw).slice(0, 120);
  } catch {
    return "";
  }
}

// PATCH /api/admin/subscription-plans/:key
//   action "config" : Clerk plan - save classification, seat limit and
//                     entitlements (app-side only; Clerk is not modified)
//   action "custom" : custom plan - save all fields
//   action "status" : custom plan - Active / Disabled
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const planKey = planKeyFrom((await params).key);
  if (!planKey) return NextResponse.json({ error: "Plan not found." }, { status: 404 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const action = readString(body, "action", 20);
  const convex = getConvexClient();
  try {
    if (action === "config") {
      let clerkPlan;
      try {
        clerkPlan = (await listClerkPlans({ fresh: true })).find((p) => p.slug === planKey);
      } catch {
        return NextResponse.json({ error: "Clerk Billing plans couldn't be loaded. Please try again." }, { status: 503 });
      }
      if (!clerkPlan) return NextResponse.json({ error: "This plan no longer exists in Clerk Billing." }, { status: 404 });
      const result = await convex.mutation(api.subscriptionPlans.AdminSaveClerkPlanConfig, {
        token: session.token,
        planKey,
        clerkPlanId: clerkPlan.id,
        planType: readString(body, "planType", 40),
        targetCustomer: readString(body, "targetCustomer", 40),
        seatLimit: readSeatLimit(body),
        entitlements: Array.isArray(body?.entitlements) ? readEntitlements(body) : undefined,
        actor: session.username,
      });
      return NextResponse.json({ ok: true, ...result });
    }
    if (action === "custom") {
      const result = await convex.mutation(api.subscriptionPlans.AdminUpdateCustomPlan, {
        token: session.token,
        planKey,
        name: readString(body, "name", 200),
        description: readString(body, "description", 1000),
        status: readString(body, "status", 20),
        planType: readString(body, "planType", 40),
        targetCustomer: readString(body, "targetCustomer", 40),
        seatLimit: readSeatLimit(body),
        entitlements: readEntitlements(body),
        actor: session.username,
      });
      return NextResponse.json({ ok: true, ...result });
    }
    if (action === "status") {
      const result = await convex.mutation(api.subscriptionPlans.AdminSetCustomPlanStatus, {
        token: session.token,
        planKey,
        status: readString(body, "status", 20),
        actor: session.username,
      });
      return NextResponse.json({ ok: true, ...result });
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return planErrorResponse(e, "Unable to save the plan.");
  }
}

// DELETE /api/admin/subscription-plans/:key - disabled custom plans only.
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const planKey = planKeyFrom((await params).key);
  if (!planKey) return NextResponse.json({ error: "Plan not found." }, { status: 404 });
  try {
    const result = await getConvexClient().mutation(api.subscriptionPlans.AdminDeleteCustomPlan, { token: session.token, planKey });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return planErrorResponse(e, "Unable to delete the plan.");
  }
}
