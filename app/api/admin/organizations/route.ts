import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { organizationErrorResponse, readOrganizationBody } from "@/lib/adminOrganizations";

export const dynamic = "force-dynamic";

// GET /api/admin/organizations - organization directory.
export async function GET() {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  try {
    const organizations = await getConvexClient().query(api.adminOrganizations.AdminListOrganizations, {
      token: session.token,
    });
    return NextResponse.json({ organizations });
  } catch (e) {
    return organizationErrorResponse(e, "Unable to load organizations. Please try again.");
  }
}

// POST /api/admin/organizations - create an organization. Code uniqueness is
// enforced atomically in Convex; a same-name organization needs explicit
// confirmation (allowDuplicateName) to prevent accidental duplicates.
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    const id = await getConvexClient().mutation(api.adminOrganizations.AdminCreateOrganization, {
      token: session.token,
      ...readOrganizationBody(body),
      createdBy: session.username,
    });
    return NextResponse.json({ ok: true, id });
  } catch (e) {
    return organizationErrorResponse(e, "Unable to create the organization.");
  }
}
