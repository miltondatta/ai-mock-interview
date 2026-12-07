import { NextRequest, NextResponse } from "next/server";
import { getAdminSession } from "@/lib/adminAuth";
import { AnalyticsInputError, analyticsToCsv, loadUsageAnalytics, parseAnalyticsQuery } from "@/lib/adminAnalytics";
import { planErrorResponse } from "@/lib/adminPlans";

export const dynamic = "force-dynamic";

// GET /api/admin/analytics/export?<same filters> - CSV usage report (M9).
// Requires analytics.export (resolved in Convex).
export async function GET(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  try {
    const data = await loadUsageAnalytics(session.token, parseAnalyticsQuery(req.nextUrl.searchParams), { allUsers: true });
    if (!data.access.canExport) {
      return NextResponse.json({ error: "You don't have permission to export usage reports (analytics.export)." }, { status: 403 });
    }
    const day = new Date().toISOString().slice(0, 10);
    return new NextResponse(analyticsToCsv(data), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="vivaloops-usage-${day}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof AnalyticsInputError) return NextResponse.json({ error: e.message }, { status: 400 });
    return planErrorResponse(e, "Unable to export the usage report. Please try again.");
  }
}
