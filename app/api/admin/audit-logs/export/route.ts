import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { planErrorResponse } from "@/lib/adminPlans";
import { auditEventsToCsv, auditListArgs } from "@/lib/adminAudit";

export const dynamic = "force-dynamic";

// GET /api/admin/audit-logs/export?<same filters> - CSV (audit_logs.export).
export async function GET(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  try {
    const data = await getConvexClient().query(api.auditLog.AdminListAuditEvents, {
      token: session.token,
      ...auditListArgs(req.nextUrl.searchParams),
      page: 1,
      exporting: true,
    });
    const day = new Date().toISOString().slice(0, 10);
    return new NextResponse(auditEventsToCsv(data.events), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="vivaloops-audit-log-${day}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return planErrorResponse(e, "Unable to export audit events. Please try again.");
  }
}
