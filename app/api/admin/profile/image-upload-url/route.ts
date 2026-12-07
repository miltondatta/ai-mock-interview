import { NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";

export const dynamic = "force-dynamic";

// POST /api/admin/profile/image-upload-url - short-lived Convex storage upload
// URL for the administrator's profile image (same mechanism as organization
// logos). The file is only attached, after type/size checks, when the profile is saved.
export async function POST() {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  try {
    const uploadUrl = await getConvexClient().mutation(api.adminSettings.AdminGenerateProfileImageUploadUrl, {
      token: session.token,
    });
    return NextResponse.json({ uploadUrl });
  } catch {
    return NextResponse.json({ error: "Unable to prepare the image upload." }, { status: 500 });
  }
}
