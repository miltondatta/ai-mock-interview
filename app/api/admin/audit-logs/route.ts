import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { planErrorResponse } from "@/lib/adminPlans";
import { auditListArgs } from "@/lib/adminAudit";

export const dynamic = "force-dynamic";

// GET /api/admin/audit-logs?search=&module=&result=&actor=&org=&from=&to=&sort=&page=
// Activity & Audit Logs directory (M9). Read-only; authorised in Convex
// (audit_logs.view, tenant-scoped).
export async function GET(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  try {
    const data = await getConvexClient().query(api.auditLog.AdminListAuditEvents, {
      token: session.token,
      ...auditListArgs(req.nextUrl.searchParams),
    });
    return NextResponse.json(data);
  } catch (e) {
    return planErrorResponse(e, "Unable to load audit events. Please try again.");
  }
}
