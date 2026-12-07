import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";

export const dynamic = "force-dynamic";

// GET /api/admin/organizations/check-code?code=&excludeId= - code availability.
export async function GET(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const code = (req.nextUrl.searchParams.get("code") ?? "").slice(0, 40);
  const excludeId = req.nextUrl.searchParams.get("excludeId") || undefined;
  try {
    const existing = await getConvexClient().query(api.adminOrganizations.AdminCheckOrganizationCode, {
      token: session.token,
      code,
      excludeId,
    });
    return NextResponse.json({ available: !existing, existing });
  } catch {
    return NextResponse.json({ error: "Unable to check the code." }, { status: 500 });
  }
}
