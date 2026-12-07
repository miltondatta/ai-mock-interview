import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { rbacErrorResponse } from "@/lib/adminRbac";

export const dynamic = "force-dynamic";

// GET /api/admin/roles/users?q=&org=      - users for the assignment form
//     (with org: that organization's members only)
// GET /api/admin/roles/users?effective=<userId> - a user's effective permissions
export async function GET(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const sp = req.nextUrl.searchParams;
  const convex = getConvexClient();
  try {
    const effective = (sp.get("effective") ?? "").slice(0, 100);
    if (effective) {
      const permissions = await convex.query(api.adminRbac.AdminGetUserEffectivePermissions, {
        token: session.token,
        userId: effective as Id<"UserTable">,
      });
      return NextResponse.json({ permissions });
    }
    const users = await convex.query(api.adminRbac.AdminListAssignableUsers, {
      token: session.token,
      search: (sp.get("q") ?? "").slice(0, 100),
      organizationId: (sp.get("org") ?? "").slice(0, 100) || undefined,
    });
    return NextResponse.json({ users });
  } catch (e) {
    return rbacErrorResponse(e, "Unable to load users.");
  }
}
