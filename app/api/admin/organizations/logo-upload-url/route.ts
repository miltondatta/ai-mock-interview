import { NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";

export const dynamic = "force-dynamic";

// POST /api/admin/organizations/logo-upload-url - short-lived Convex storage
// upload URL for an organization logo. The uploaded file is only attached
// (and checked: image type, 2 MB max) when the organization is saved.
export async function POST() {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  try {
    const uploadUrl = await getConvexClient().mutation(api.adminOrganizations.AdminGenerateOrganizationLogoUploadUrl, {
      token: session.token,
    });
    return NextResponse.json({ uploadUrl });
  } catch {
    return NextResponse.json({ error: "Unable to prepare the logo upload." }, { status: 500 });
  }
}
