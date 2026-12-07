import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { rbacErrorResponse, readString, readStringList } from "@/lib/adminRbac";

export const dynamic = "force-dynamic";

// GET /api/admin/roles - every role (system + custom) with assignment counts,
// organizations for scope labels and the viewer's permissions.
export async function GET() {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  try {
    const data = await getConvexClient().query(api.adminRbac.AdminGetRbacOverview, { token: session.token });
    return NextResponse.json(data);
  } catch (e) {
    return rbacErrorResponse(e, "Unable to load roles. Please try again.");
  }
}

// POST /api/admin/roles - create a custom role. Validation, duplicate names,
// permission scope and escalation checks are enforced in Convex.
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    const result = await getConvexClient().mutation(api.adminRbac.AdminCreateRole, {
      token: session.token,
      name: readString(body, "name", 200),
      description: readString(body, "description", 1000),
      scope: readString(body, "scope", 20),
      organizationId: readString(body, "organizationId", 100) || undefined,
      permissions: readStringList(body, "permissions", 500),
      status: readString(body, "status", 20) || "Active",
      actor: session.username,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return rbacErrorResponse(e, "Unable to create the role.");
  }
}
