import { NextRequest, NextResponse } from "next/server";
import { getAdminSession } from "@/lib/adminAuth";
import { planErrorResponse } from "@/lib/adminPlans";
import { loadSubscriptionOverview } from "@/lib/adminSubscriptions";

export const dynamic = "force-dynamic";
// Reading every subscriber from Clerk can take a while on a cold snapshot.
export const maxDuration = 120;

// GET /api/admin/billing/subscriptions[?fresh=1] - subscription directory and
// dashboard metrics (Clerk Billing + enterprise contracts), M8.
export async function GET(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  try {
    const data = await loadSubscriptionOverview(session.token, { fresh: req.nextUrl.searchParams.get("fresh") === "1" });
    return NextResponse.json(data);
  } catch (e) {
    return planErrorResponse(e, "Unable to load subscriptions from Clerk Billing. Please try again.");
  }
}
