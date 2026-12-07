import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { organizationErrorResponse } from "@/lib/adminOrganizations";

export const dynamic = "force-dynamic";

// POST /api/admin/organizations/status { ids: string[], action: "suspend" | "activate" | "archive" | "restore" }
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { ids?: unknown; action?: unknown } | null;
  const ids = Array.isArray(body?.ids) ? body.ids.filter((x): x is string => typeof x === "string").slice(0, 200) : [];
  const action = typeof body?.action === "string" ? body.action : "";
  if (ids.length === 0) return NextResponse.json({ error: "No organizations selected." }, { status: 400 });
  if (!["suspend", "activate", "archive", "restore"].includes(action)) {
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  }
  try {
    const result = await getConvexClient().mutation(api.adminOrganizations.AdminSetOrganizationStatus, {
      token: session.token,
      ids,
      action,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return organizationErrorResponse(e, "Unable to change the organization status.");
  }
}
