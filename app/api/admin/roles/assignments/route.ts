import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { rbacErrorResponse, readString, readStringList } from "@/lib/adminRbac";

export const dynamic = "force-dynamic";

// GET /api/admin/roles/assignments[?org=<organizationId>] - current role assignments.
export async function GET(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  try {
    const assignments = await getConvexClient().query(api.adminRbac.AdminListRoleAssignments, {
      token: session.token,
      organizationId: (req.nextUrl.searchParams.get("org") ?? "").slice(0, 100) || undefined,
    });
    return NextResponse.json({ assignments });
  } catch (e) {
    return rbacErrorResponse(e, "Unable to load role assignments.");
  }
}

// POST /api/admin/roles/assignments
//   { action: "assign", userIds, roleKey, organizationId?, replaceExisting? }
//   { action: "change", assignmentId, roleKey }
//   { action: "remove", assignmentIds }
// Scope, membership, duplicate and escalation checks run in Convex.
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const convex = getConvexClient();
  try {
    const action = body?.action;
    if (action === "assign") {
      const userIds = readStringList(body, "userIds") as Id<"UserTable">[];
      if (userIds.length === 0) return NextResponse.json({ error: "Select at least one user." }, { status: 400 });
      const roleKey = readString(body, "roleKey", 100);
      if (!roleKey) return NextResponse.json({ error: "Select a role." }, { status: 400 });
      const result = await convex.mutation(api.adminRbac.AdminAssignRole, {
        token: session.token,
        userIds,
        roleKey,
        organizationId: readString(body, "organizationId", 100) || undefined,
        replaceExisting: body?.replaceExisting === true,
        actor: session.username,
      });
      return NextResponse.json({ ok: true, ...result });
    }
    if (action === "change") {
      const assignmentId = readString(body, "assignmentId", 100) as Id<"RoleAssignmentTable">;
      const roleKey = readString(body, "roleKey", 100);
      if (!assignmentId || !roleKey) return NextResponse.json({ error: "Select a role." }, { status: 400 });
      const result = await convex.mutation(api.adminRbac.AdminChangeRoleAssignment, {
        token: session.token,
        assignmentId,
        roleKey,
        actor: session.username,
      });
      return NextResponse.json({ ok: true, ...result });
    }
    if (action === "remove") {
      const assignmentIds = readStringList(body, "assignmentIds") as Id<"RoleAssignmentTable">[];
      if (assignmentIds.length === 0) return NextResponse.json({ error: "Select an assignment." }, { status: 400 });
      const result = await convex.mutation(api.adminRbac.AdminRemoveRoleAssignments, {
        token: session.token,
        assignmentIds,
      });
      return NextResponse.json({ ok: true, ...result });
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return rbacErrorResponse(e, "Unable to update role assignments.");
  }
}
