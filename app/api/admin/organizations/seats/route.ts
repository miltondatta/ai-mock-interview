import { NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { organizationErrorResponse } from "@/lib/adminOrganizations";

export const dynamic = "force-dynamic";

// GET /api/admin/organizations/seats - organizations with seat summaries.
export async function GET() {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  try {
    const organizations = await getConvexClient().query(api.adminSeats.AdminListSeatOrganizations, { token: session.token });
    return NextResponse.json({ organizations });
  } catch (e) {
    return organizationErrorResponse(e, "Unable to load seat allocation.");
  }
}
