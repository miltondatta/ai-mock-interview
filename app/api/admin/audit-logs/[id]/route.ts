import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { planErrorResponse } from "@/lib/adminPlans";

export const dynamic = "force-dynamic";

// GET /api/admin/audit-logs/:id - one audit event with its recorded changes.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  try {
    const data = await getConvexClient().query(api.auditLog.AdminGetAuditEvent, { token: session.token, id: decodeURIComponent(id) });
    return NextResponse.json(data);
  } catch (e) {
    return planErrorResponse(e, "Unable to load the audit event. Please try again.");
  }
}
