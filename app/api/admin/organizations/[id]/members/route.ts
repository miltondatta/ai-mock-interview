import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { getOrganizationMembers, organizationErrorResponse } from "@/lib/adminOrganizations";

export const dynamic = "force-dynamic";

// GET /api/admin/organizations/:id/members            - organization members
// GET /api/admin/organizations/:id/members?available=1&q= - users without an organization (Add Members)
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  try {
    if (req.nextUrl.searchParams.get("available") === "1") {
      const users = await getConvexClient().query(api.adminOrganizations.AdminListUsersWithoutOrganization, {
        token: session.token,
        search: (req.nextUrl.searchParams.get("q") ?? "").slice(0, 100),
      });
      return NextResponse.json({ users });
    }
    const members = await getOrganizationMembers(id, session.token);
    return NextResponse.json({ members });
  } catch (e) {
    return organizationErrorResponse(e, "Unable to load members.");
  }
}

// POST /api/admin/organizations/:id/members
//   { action: "add", userIds, departmentId?, teamId? }
//   { action: "update", memberId, departmentId | null, teamId | null }
//   { action: "remove", memberIds }
// Membership never touches the user's account (Clerk identity or role).
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const action = body?.action;
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 200) : []);
  const optId = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  const convex = getConvexClient();
  try {
    if (action === "add") {
      const userIds = strings(body?.userIds) as Id<"UserTable">[];
      if (userIds.length === 0) return NextResponse.json({ error: "Select at least one user." }, { status: 400 });
      const result = await convex.mutation(api.adminOrganizations.AdminAddOrganizationMembers, {
        token: session.token,
        organizationId: id,
        userIds,
        departmentId: optId(body?.departmentId) as Id<"OrganizationDepartmentTable"> | undefined,
        teamId: optId(body?.teamId) as Id<"OrganizationTeamTable"> | undefined,
        addedBy: session.username,
      });
      return NextResponse.json({ ok: true, ...result });
    }
    if (action === "update") {
      const memberId = optId(body?.memberId) as Id<"OrganizationMemberTable"> | undefined;
      if (!memberId) return NextResponse.json({ error: "Member is required." }, { status: 400 });
      await convex.mutation(api.adminOrganizations.AdminUpdateOrganizationMember, {
        token: session.token,
        organizationId: id,
        memberId,
        departmentId: (optId(body?.departmentId) ?? null) as Id<"OrganizationDepartmentTable"> | null,
        teamId: (optId(body?.teamId) ?? null) as Id<"OrganizationTeamTable"> | null,
      });
      return NextResponse.json({ ok: true });
    }
    if (action === "remove") {
      const memberIds = strings(body?.memberIds) as Id<"OrganizationMemberTable">[];
      if (memberIds.length === 0) return NextResponse.json({ error: "Select at least one member." }, { status: 400 });
      const result = await convex.mutation(api.adminOrganizations.AdminRemoveOrganizationMembers, {
        token: session.token,
        organizationId: id,
        memberIds,
        performedBy: session.username,
      });
      return NextResponse.json({ ok: true, ...result });
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return organizationErrorResponse(e, "Unable to update members.");
  }
}
