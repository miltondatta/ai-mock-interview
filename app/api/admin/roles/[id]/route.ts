import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { rbacErrorResponse, readString, readStringList } from "@/lib/adminRbac";

export const dynamic = "force-dynamic";

function roleKeyFrom(id: string) {
  try {
    return decodeURIComponent(id).slice(0, 100);
  } catch {
    return id.slice(0, 100);
  }
}

// PATCH /api/admin/roles/:id
//   { action: "update", name, description, permissions, status } - Edit Role
//   { action: "permissions", permissions }                       - Permission Matrix
//   { action: "status", status: "Active" | "Inactive" }          - activate / deactivate
// System roles are rejected in Convex (protected, read-only).
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  const key = roleKeyFrom(id);
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const convex = getConvexClient();
  try {
    const action = body?.action;
    if (action === "update") {
      const result = await convex.mutation(api.adminRbac.AdminUpdateRole, {
        token: session.token,
        key,
        name: readString(body, "name", 200),
        description: readString(body, "description", 1000),
        permissions: readStringList(body, "permissions", 500),
        status: readString(body, "status", 20),
        actor: session.username,
      });
      return NextResponse.json({ ok: true, ...result });
    }
    if (action === "permissions") {
      const result = await convex.mutation(api.adminRbac.AdminSetRolePermissions, {
        token: session.token,
        key,
        permissions: readStringList(body, "permissions", 500),
        actor: session.username,
      });
      return NextResponse.json({ ok: true, ...result });
    }
    if (action === "status") {
      const result = await convex.mutation(api.adminRbac.AdminSetRoleStatus, {
        token: session.token,
        key,
        status: readString(body, "status", 20),
        actor: session.username,
      });
      return NextResponse.json({ ok: true, ...result });
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return rbacErrorResponse(e, "Unable to update the role.");
  }
}

// DELETE /api/admin/roles/:id - delete an unassigned custom role.
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  try {
    await getConvexClient().mutation(api.adminRbac.AdminDeleteRole, {
      token: session.token,
      key: roleKeyFrom(id),
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return rbacErrorResponse(e, "Unable to delete the role.");
  }
}
