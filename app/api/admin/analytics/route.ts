import { NextRequest, NextResponse } from "next/server";
import { getAdminSession } from "@/lib/adminAuth";
import { AnalyticsInputError, loadUsageAnalytics, parseAnalyticsQuery } from "@/lib/adminAnalytics";
import { planErrorResponse } from "@/lib/adminPlans";

export const dynamic = "force-dynamic";

// GET /api/admin/analytics?range=&from=&to=&org=&department=&plan=&segment=&search=&page=
// Usage Analytics (M9). Aggregated server-side; authorised in Convex
// (analytics.view, tenant-scoped).
export async function GET(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  try {
    const data = await loadUsageAnalytics(session.token, parseAnalyticsQuery(req.nextUrl.searchParams));
    return NextResponse.json(data);
  } catch (e) {
    if (e instanceof AnalyticsInputError) return NextResponse.json({ error: e.message }, { status: 400 });
    return planErrorResponse(e, "Unable to load usage analytics. Please try again.");
  }
}
