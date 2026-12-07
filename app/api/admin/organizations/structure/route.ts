import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { organizationErrorResponse } from "@/lib/adminOrganizations";

export const dynamic = "force-dynamic";

// GET /api/admin/organizations/structure?organizationId= - organizations,
// departments, teams and member counts (all organizations when omitted).
export async function GET(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  try {
    const structure = await getConvexClient().query(api.adminOrganizations.AdminGetOrganizationStructure, {
      token: session.token,
      organizationId: req.nextUrl.searchParams.get("organizationId") || undefined,
    });
    return NextResponse.json(structure);
  } catch (e) {
    return organizationErrorResponse(e, "Unable to load departments and teams.");
  }
}

// POST /api/admin/organizations/structure
//   { action: "createDepartment", organizationId, name, managerUserId? }
//   { action: "updateDepartment", departmentId, name?, managerUserId? (null clears) }
//   { action: "deleteDepartment", departmentId }
//   { action: "createTeam", departmentId, name, leadUserId? }
//   { action: "updateTeam", teamId, name?, leadUserId? (null clears) }
//   { action: "deleteTeam", teamId }
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const str = (k: string) => (typeof b?.[k] === "string" ? (b[k] as string) : undefined);
  // undefined = leave unchanged, null = clear
  const nullableId = (k: string) => (b && k in b ? (typeof b[k] === "string" && b[k] ? (b[k] as string) : null) : undefined);
  const token = session.token;
  const convex = getConvexClient();
  const m = api.adminOrganizations;
  try {
    switch (b?.action) {
      case "createDepartment": {
        const id = await convex.mutation(m.AdminCreateDepartment, {
          token,
          organizationId: str("organizationId") ?? "",
          name: str("name") ?? "",
          managerUserId: (str("managerUserId") || undefined) as Id<"UserTable"> | undefined,
        });
        return NextResponse.json({ ok: true, id });
      }
      case "updateDepartment": {
        await convex.mutation(m.AdminUpdateDepartment, {
          token,
          departmentId: str("departmentId") as Id<"OrganizationDepartmentTable">,
          name: str("name"),
          managerUserId: nullableId("managerUserId") as Id<"UserTable"> | null | undefined,
        });
        return NextResponse.json({ ok: true });
      }
      case "deleteDepartment": {
        const result = await convex.mutation(m.AdminDeleteDepartment, {
          token,
          departmentId: str("departmentId") as Id<"OrganizationDepartmentTable">,
        });
        return NextResponse.json({ ok: true, ...result });
      }
      case "createTeam": {
        const id = await convex.mutation(m.AdminCreateTeam, {
          token,
          departmentId: str("departmentId") as Id<"OrganizationDepartmentTable">,
          name: str("name") ?? "",
          leadUserId: (str("leadUserId") || undefined) as Id<"UserTable"> | undefined,
        });
        return NextResponse.json({ ok: true, id });
      }
      case "updateTeam": {
        await convex.mutation(m.AdminUpdateTeam, {
          token,
          teamId: str("teamId") as Id<"OrganizationTeamTable">,
          name: str("name"),
          leadUserId: nullableId("leadUserId") as Id<"UserTable"> | null | undefined,
        });
        return NextResponse.json({ ok: true });
      }
      case "deleteTeam": {
        const result = await convex.mutation(m.AdminDeleteTeam, {
          token,
          teamId: str("teamId") as Id<"OrganizationTeamTable">,
        });
        return NextResponse.json({ ok: true, ...result });
      }
      default:
        return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    }
  } catch (e) {
    return organizationErrorResponse(e, "Unable to update departments and teams.");
  }
}
