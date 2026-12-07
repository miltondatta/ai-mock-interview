import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { organizationErrorResponse, readOrganizationBody } from "@/lib/adminOrganizations";

export const dynamic = "force-dynamic";

// GET /api/admin/organizations/:id
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  try {
    const organization = await getConvexClient().query(api.adminOrganizations.AdminGetOrganization, {
      token: session.token,
      id,
    });
    if (!organization) return NextResponse.json({ error: "Organization not found." }, { status: 404 });
    return NextResponse.json({ organization });
  } catch (e) {
    return organizationErrorResponse(e, "Unable to load the organization.");
  }
}

// PATCH /api/admin/organizations/:id - update an organization.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    await getConvexClient().mutation(api.adminOrganizations.AdminUpdateOrganization, {
      token: session.token,
      id,
      ...readOrganizationBody(body),
      removeLogo: body?.removeLogo === true,
    });
    return NextResponse.json({ ok: true, id });
  } catch (e) {
    return organizationErrorResponse(e, "Unable to save the organization.");
  }
}
