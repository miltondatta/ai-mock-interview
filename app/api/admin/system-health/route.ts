import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/adminAuth";
import { planErrorResponse } from "@/lib/adminPlans";
import { getSystemHealth } from "@/lib/systemHealth";

export const dynamic = "force-dynamic";

// GET /api/admin/system-health - latest health checks (cached 60 s).
// POST /api/admin/system-health - manual refresh (at most once per 30 s).
// Requires system_health.view (checked in Convex).
export async function GET() {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  try {
    return NextResponse.json(await getSystemHealth(session.token));
  } catch (e) {
    return planErrorResponse(e, "Unable to check system health. Please try again.");
  }
}

export async function POST() {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  try {
    return NextResponse.json(await getSystemHealth(session.token, { refresh: true }));
  } catch (e) {
    return planErrorResponse(e, "Unable to check system health. Please try again.");
  }
}
